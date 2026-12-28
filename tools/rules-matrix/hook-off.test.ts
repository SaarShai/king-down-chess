/**
 * The controls of the hook off switch (hook-off.ts). Per hook: a positive control (the legal list of
 * the real engine and of the off world differ by exactly the hook's moves), a negative control (a move
 * of the same piece type that does not use the hook is legal in both worlds with the same position
 * after it), and for hooks with an attack mirror a check control. Every mutation anchor matches once
 * in the raw source, at a stated engine line. The draft's tag removal is shown to change nothing.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { PieceHook } from '../../src/rules/registry';
import { W, countOf, loadEngine } from './bundle';
import { HOOK_DETECTORS } from './detect-hooks';
import { HOOKS } from './factors';
import { kingChoice } from './detect-powers';
import {
  HOOK_SWITCH, HOOK_SWITCH_LIMITS, INERT_TAG_MUTATION, SUB_SWITCH, hookOffProvider, hookOffWorld, preloadHookOff, subSwitchWorld,
  switchLimits, switchUnknown, type HookOffWorld,
} from './hook-off';
import { canon, type Api, type Move, type Position, type Rules } from './types';
import type { CardName, PowerName } from '../../src/rules/rules';

interface Control {
  fen: string;
  patch?: Partial<Rules>;
  /** LAN of the moves legal in the real engine only, and in the off world only. */
  removed: string[];
  added: string[];
  /** LAN of a move of the hook owner's piece type that does not use the hook. */
  same: string;
  /** The position of `same` when it is not `fen` (the owner must be the side to move). */
  sameFen?: string;
}

const CONTROLS: Record<PieceHook, Control> = {
  royal: { fen: 'k3r3/8/8/8/8/8/4R3/4K3 w - - 0 1', removed: [], added: ['Re2-a2', 'Re2-b2', 'Re2-c2', 'Re2-d2', 'Re2-f2', 'Re2-g2', 'Re2-h2'], same: 'Ke1-d1' },
  promotes: { fen: 'k7/4P3/8/8/8/8/3P4/K7 w - - 0 1', removed: ['e7-e8=B', 'e7-e8=N', 'e7-e8=Q', 'e7-e8=R'], added: ['e7-e8'], same: 'd2-d3' },
  firstDoubleStep: { fen: 'k7/8/8/8/8/8/4P3/K7 w - - 0 1', removed: ['e2-e4'], added: [], same: 'e2-e3' },
  shot: { fen: 'k7/8/3p4/8/3A4/8/8/K7 w - - 0 1', removed: ['Ad4*d6'], added: [], same: 'Ad4-d5' },
  jumpsFriends: { fen: 'k7/8/8/8/8/8/3P4/K2L4 w - - 0 1', removed: ['Ld1-d3', 'Ld1-d4', 'Ld1-d5', 'Ld1-d6', 'Ld1-d7', 'Ld1-d8'], added: [], same: 'Ld1-e2' },
  // The capture keeps its squares and loses the flag: the same LAN on both sides, two move objects.
  selfRemove: { fen: 'k7/8/8/3n4/8/8/8/K2L4 w - - 0 1', removed: ['Ld1xd5'], added: ['Ld1xd5'], same: 'Ld1-d3' },
  noKingCapture: { fen: 'k7/8/8/8/8/8/8/KL6 b - - 0 1', removed: ['Ka8-b7', 'Ka8-b8'], added: [], same: 'Lb1-c2', sameFen: 'k7/8/8/8/8/8/8/KL6 w - - 0 1' },
  // The king's capture of the guard (Ke1xe2) stays: the positive control holds it as a common move.
  immune: { fen: 'k7/8/8/8/8/8/R3g3/4K3 w - - 0 1', removed: [], added: ['Ra2xe2'], same: 'Ge1-f2', sameFen: 'k7/8/8/8/8/8/8/K3G3 w - - 0 1' },
  noCapture: { fen: 'k7/8/8/3p4/3G4/8/8/K7 w - - 0 1', removed: [], added: ['Gd4xd5'], same: 'Gd4-c4' },
  // Swap off removes the long king swap too (kingSwap is a subset of swap).
  swap: { fen: 'k7/8/8/8/8/8/3N4/K2M4 w - - 0 1', removed: ['Md1<>a1', 'Md1<>d2'], added: [], same: 'Md1-e1' },
  kingSwap: { fen: 'k7/8/8/8/8/8/6N1/K6M w - - 0 1', removed: ['Mh1<>a1'], added: [], same: 'Mh1<>g2' },
  chain: { fen: 'k7/8/3p4/3p4/3S4/8/8/K7 w - - 0 1', removed: ['Sd4xd5xd6'], added: [], same: 'Sd4xd5' },
  shove: { fen: 'k7/8/8/3p4/3O4/8/8/K7 w - - 0 1', removed: ['Od4>d5-d6'], added: [], same: 'Od4-c4' },
  lob: { fen: 'k7/8/3n4/8/8/3p4/8/K2C4 w - - 0 1', removed: ['Cd1*d6'], added: [], same: 'Cd1-d2' },
  afterCaptureStep: { fen: 'k7/8/4p3/8/3V4/8/8/K7 w - - 0 1', removed: ['Vd4xe6-d6', 'Vd4xe6-e5', 'Vd4xe6-e7', 'Vd4xe6-f6'], added: [], same: 'Vd4xe6' },
  zoneMode: {
    fen: 'k7/8/8/8/3T4/8/8/K7 w - - 0 1', added: [], same: 'Td4-d5',
    removed: ['Td4-a4', 'Td4-a7', 'Td4-b2', 'Td4-b4', 'Td4-b6', 'Td4-d1', 'Td4-d2', 'Td4-d6', 'Td4-d7', 'Td4-d8', 'Td4-f2', 'Td4-f4', 'Td4-f6', 'Td4-g1', 'Td4-g4', 'Td4-g7', 'Td4-h4', 'Td4-h8'],
  },
  onePerArmy: { fen: 'k7/8/8/8/8/8/8/KN4S1 w - - 0 1', patch: { hands: [['Morph'], []] }, removed: [], added: ['!I:b1=S'], same: '!I:b1=R' },
  nextToKing: { fen: 'k7/8/8/8/8/8/8/KG6 w - - 0 1', removed: [], added: [], same: 'Gb1-b2' },
};

/** A king on a square the hook attacks: in check in one world only. [fen, real, off]. */
const MIRRORS: Partial<Record<PieceHook, [string, boolean, boolean]>> = {
  shot: ['8/8/3k4/8/3A4/8/8/K7 b - - 0 1', true, false],
  lob: ['3k4/8/8/8/8/3p4/8/K2C4 b - - 0 1', true, false],
  zoneMode: ['3k4/8/8/8/3T4/8/8/K7 b - - 0 1', true, false],
  noKingCapture: ['1k6/8/8/8/8/8/8/KL6 b - - 0 1', false, true],
  noCapture: ['k7/8/8/8/8/4g3/4K3/8 w - - 0 1', false, true],
};

/** A position with no hook piece but the kings: every off world but royal gives the same perft. */
const NEUTRAL = '4k3/8/8/2nb4/8/2NBRQ2/8/4K3 w - - 0 1';

/**
 * The off world of one hook on the control position of another: equal legal lists and positions after,
 * except where the first hook acts on that position too. Each exception is "<off hook> on <control>".
 */
const CROSS_EXCEPTIONS: readonly string[] = [
  'firstDoubleStep on promotes', // the pawn on d2 loses d2-d4
  'firstDoubleStep on jumpsFriends', // the pawn on d2 loses d2-d4
  'noCapture on immune', // the black guard on e2 attacks the white king
  'swap on kingSwap', // Mh1<>g2 goes with every swap
  'kingSwap on swap', // the long king swap Md1<>a1
];

/** The move hooks: in the off world no legal move of the positive control fires the detector. */
const SILENT_OFF: readonly PieceHook[] = [
  'promotes', 'firstDoubleStep', 'shot', 'jumpsFriends', 'selfRemove', 'noKingCapture', 'immune', 'noCapture',
  'swap', 'kingSwap', 'chain', 'shove', 'lob', 'afterCaptureStep', 'zoneMode',
];

type Listed = Map<string, { lan: string; after: string; move: unknown }>;

function listed(api: Api, rules: Partial<Rules>, fen: string): Listed {
  api.setRules(rules);
  try {
    const pos = api.fromFen(fen), out: Listed = new Map();
    for (const m of api.legalMoves(pos)) out.set(canon(m), { lan: api.toLan(pos, m), after: canon(api.makeMove(pos, m)), move: m });
    return out;
  } finally { api.setRules(); }
}

const offRules = (w: HookOffWorld, patch: Partial<Rules> = {}): Partial<Rules> => ({ ...patch, ...(w.rules ?? {}) });

let real: Api;
const worlds = new Map<PieceHook, HookOffWorld | null>();
let loadMs = 0;

beforeAll(async () => {
  real = (await loadEngine()).api;
  loadMs = await preloadHookOff();
  for (const h of HOOKS) worlds.set(h, await hookOffWorld(h));
}, 60_000);

describe('hook off switch: the table', () => {
  it('has one switch per hook, and every bundle anchor matches once in the raw source at a stated line', () => {
    expect(Object.keys(HOOK_SWITCH).sort()).toEqual([...HOOKS].sort());
    for (const h of HOOKS) {
      const s = HOOK_SWITCH[h];
      expect(s.hook).toBe(h);
      expect(s.kind === 'bundle' ? (s.mutations ?? []).length > 0 : s.kind === 'ruleKey' ? !!s.rules : true).toBe(true);
      const ranges = s.engineLines.filter(l => /^\d/.test(l)).map(l => l.match(/^(\d+)(?:-(\d+))?/)!).map(x => [Number(x[1]), Number(x[2] ?? x[1])]);
      for (const m of s.mutations ?? []) {
        const text = readFileSync(join(W, m.file), 'utf8');
        expect(countOf(text, m.from), `${h}: ${m.from}`).toBe(1);
        const line = text.slice(0, text.indexOf(m.from)).split('\n').length;
        expect(ranges.some(([a, b]) => line >= a && line <= b), `${h}: anchor at line ${line}`).toBe(true);
      }
    }
  });

  it('loads all 18 off worlds within the 60 s preload budget', () => {
    expect(loadMs).toBeLessThan(60_000);
    expect(HOOKS.every(h => worlds.get(h) !== null)).toBe(true);
    expect(new Set([real.RULES, ...HOOKS.map(h => worlds.get(h)!.api.RULES)]).size).toBe(HOOKS.length + 1);
  });

  it('gives the causal test a synchronous provider over the same cached worlds', async () => {
    const provide = await hookOffProvider();
    for (const h of HOOKS) expect(provide(h)?.api).toBe(worlds.get(h)!.api);
    expect(provide('noSuchHook')).toBeNull();
  });
});

describe('the draft switch (tag removal in the registry) is inert', () => {
  it('empties every hook list and changes no legal list or position', async () => {
    expect(countOf(readFileSync(join(W, INERT_TAG_MUTATION.file), 'utf8'), INERT_TAG_MUTATION.from)).toBe(1);
    const tagless = (await loadEngine(W, { mutations: [INERT_TAG_MUTATION] })).api;
    expect(tagless.PIECES.every(p => p.hooks.length === 0)).toBe(true);
    expect(real.PIECES.some(p => p.hooks.length > 0)).toBe(true);
    for (const h of HOOKS) {
      const c = CONTROLS[h], a = listed(real, c.patch ?? {}, c.fen), b = listed(tagless, c.patch ?? {}, c.fen);
      expect([...b.entries()].map(([k, v]) => [k, v.after]), h).toEqual([...a.entries()].map(([k, v]) => [k, v.after]));
    }
  });
});

describe.each([...HOOKS])('hook off: %s', hook => {
  const c = CONTROLS[hook];

  it('positive: the legal lists differ by exactly the hook\'s moves', () => {
    const w = worlds.get(hook)!;
    const a = listed(real, c.patch ?? {}, c.fen), b = listed(w.api, offRules(w, c.patch), c.fen);
    const removed = [...a.keys()].filter(k => !b.has(k)).map(k => a.get(k)!.lan).sort();
    const added = [...b.keys()].filter(k => !a.has(k)).map(k => b.get(k)!.lan).sort();
    expect({ removed, added }).toEqual({ removed: [...c.removed].sort(), added: [...c.added].sort() });
    // Every move legal in both worlds leaves the same position.
    for (const [k, v] of a) if (b.has(k)) expect(b.get(k)!.after, `${hook} ${v.lan}`).toBe(v.after);
  });

  it('negative: a move of the same piece type without the hook is the same in both worlds', () => {
    const w = worlds.get(hook)!;
    const fen = c.sameFen ?? c.fen;
    const a = [...listed(real, c.patch ?? {}, fen).values()].find(x => x.lan === c.same);
    const b = [...listed(w.api, offRules(w, c.patch), fen).values()].find(x => x.lan === c.same);
    expect(a, `${hook}: ${c.same} legal in the real engine`).toBeDefined();
    expect(b && canon(b.move)).toBe(canon(a!.move));
    expect(b!.after).toBe(a!.after);
  });

  it.runIf(SILENT_OFF.includes(hook))('the detector fires in the real world and never in the off world', () => {
    const w = worlds.get(hook)!, d = HOOK_DETECTORS[hook];
    const fires = (api: Api, rules: Partial<Rules>): number => {
      api.setRules(rules);
      try { const pos = api.fromFen(c.fen); return api.legalMoves(pos).filter(m => d.hookMove!(api, pos, m)).length; } finally { api.setRules(); }
    };
    expect(fires(real, c.patch ?? {})).toBeGreaterThan(0);
    expect(fires(w.api, offRules(w, c.patch))).toBe(0);
  });

  it.runIf(MIRRORS[hook] !== undefined)('mirror: the attack set follows the switch', () => {
    const [fen, inReal, inOff] = MIRRORS[hook]!, w = worlds.get(hook)!;
    real.setRules();
    expect(real.inCheck(real.fromFen(fen))).toBe(inReal);
    w.api.setRules(offRules(w));
    try { expect(w.api.inCheck(w.api.fromFen(fen))).toBe(inOff); } finally { w.api.setRules(); }
  });

  it.runIf(hook !== 'royal')('collateral: perft 2 of a position without the hook piece is unchanged', () => {
    const w = worlds.get(hook)!;
    real.setRules();
    const want = real.perft(real.fromFen(NEUTRAL), 2);
    w.api.setRules(offRules(w));
    try { expect(w.api.perft(w.api.fromFen(NEUTRAL), 2)).toBe(want); } finally { w.api.setRules(); }
  });
});

describe('hook off: no collateral on the other hooks\' controls', () => {
  it('gives the real legal lists on every other control, except the listed cases', () => {
    const sig = (api: Api, rules: Partial<Rules>, fen: string): string =>
      canon([...listed(api, rules, fen).entries()].map(([k, v]) => [k, v.after]).sort());
    const differs: string[] = [];
    for (const h of HOOKS) {
      const w = worlds.get(h)!;
      for (const g of HOOKS) {
        if (g === h) continue;
        const c = CONTROLS[g];
        if (sig(real, c.patch ?? {}, c.fen) !== sig(w.api, offRules(w, c.patch), c.fen)) differs.push(`${h} on ${g}`);
      }
    }
    expect(differs.sort()).toEqual([...CROSS_EXCEPTIONS].sort());
  });
});

describe('nextToKing: the set-up control', () => {
  it('the key moves the guard next to its king on the real draw and not on the off draw', () => {
    const w = worlds.get('nextToKing')!;
    const apart = (api: Api, rules: Rules): number => {
      const rng = api.mulberry32(20261206);
      let n = 0;
      for (let i = 0; i < 2000; i++) {
        const row = api.randomBackRank(rng, api.POOL, rules), g = row.indexOf('G'), k = row.indexOf('K');
        if (g >= 0 && Math.abs(g - k) !== 1) n++;
      }
      return n;
    };
    expect(apart(real, { ...real.DEFAULT_RULES })).toBe(0);
    expect(apart(w.api, { ...w.api.DEFAULT_RULES, ...offRules(w) } as Rules)).toBeGreaterThan(0);
  });
});

/*
 * Card and power paths (hook-switch.md section 3). Each control plays one card or power path on a real
 * position. `removed` and `added` are the LAN of the moves legal in the real engine only and in the
 * off world only; every move legal in both gives the same position after. In the off world the hook's
 * detector fires on no legal move, except where a limit says so (`offFires`). The lists were written
 * from the engine source before the first run.
 */
interface PathControl {
  id: string;
  hook: PieceHook;
  fen: string;
  hand?: CardName[];
  power?: PowerName;
  rules?: Partial<Rules>;
  /** Moves played first (LAN), in each world: the control reads the position after them. */
  prep?: string[];
  removed?: string[];
  added?: string[];
  /** `detector`: `removed` is every real move on which the hook's detector fires; `added` its `twin`-suffixed copies. */
  expect?: 'lists' | 'detector';
  twin?: string;
  /** The detector still fires in the off world: a recorded limit. */
  offFires?: true;
}

const both = (l: string[], suffix: string): string[] => [...l, ...l.map(x => x + suffix)];
const PROMO = ['e7-e8=B', 'e7-e8=N', 'e7-e8=Q', 'e7-e8=R'];
const ZONE = CONTROLS.zoneMode.removed;
const JUMP = CONTROLS.jumpsFriends.removed;
const STEP = CONTROLS.afterCaptureStep.removed;
const F = {
  pawn7: 'k7/4P3/8/8/8/8/8/K7 w - - 0 1', pawn6: 'k7/8/4P3/8/8/8/8/K7 w - - 0 1', pawn2: 'k7/8/8/8/8/8/4P3/K7 w - - 0 1',
  archer: CONTROLS.shot.fen, paladin: CONTROLS.jumpsFriends.fen, kamikaze: CONTROLS.selfRemove.fen, maester: CONTROLS.swap.fen,
  beast: CONTROLS.chain.fen, ogre: CONTROLS.shove.fen, catapult: CONTROLS.lob.fen, reaver: CONTROLS.afterCaptureStep.fen, templar: CONTROLS.zoneMode.fen,
  morph: CONTROLS.onePerArmy.fen,
};

const PATH_CONTROLS: readonly PathControl[] = [
  // promotes: copies, the Haste second move, counted and always-on March, Darkness.
  { id: 'promotes.haste', hook: 'promotes', fen: F.pawn7, hand: ['Haste'], removed: both(PROMO, '!H'), added: ['e7-e8', 'e7-e8!H'] },
  { id: 'promotes.rage', hook: 'promotes', fen: F.pawn7, hand: ['Rage'], removed: both(PROMO, '!A'), added: ['e7-e8', 'e7-e8!A'] },
  { id: 'promotes.rally', hook: 'promotes', fen: F.pawn7, hand: ['Rally'], removed: both(PROMO, '!J'), added: ['e7-e8', 'e7-e8!J'] },
  { id: 'promotes.hasteSecond', hook: 'promotes', fen: F.pawn6, hand: ['Haste'], prep: ['e6-e7!H'], removed: PROMO, added: ['e7-e8'] },
  { id: 'promotes.marchCounted', hook: 'promotes', fen: F.pawn6, power: 'March', removed: ['e6-e8=B!M', 'e6-e8=N!M', 'e6-e8=Q!M', 'e6-e8=R!M'], added: ['e6-e8!M'] },
  { id: 'promotes.marchAlways', hook: 'promotes', fen: F.pawn6, power: 'March', rules: { marchUses: 0 }, removed: ['e6-e8=B', 'e6-e8=N', 'e6-e8=Q', 'e6-e8=R'], added: ['e6-e8'] },
  { id: 'promotes.darkness', hook: 'promotes', fen: F.pawn7, power: 'Darkness', removed: ['e7-d8=B', 'e7-d8=N', 'e7-d8=Q', 'e7-d8=R', 'e7-f8=B', 'e7-f8=N', 'e7-f8=Q', 'e7-f8=R'], added: ['e7-d8', 'e7-f8'] },
  // firstDoubleStep: copies, the Rally second move, Darkness, March both readings, the Strike twin.
  { id: 'firstDoubleStep.haste', hook: 'firstDoubleStep', fen: F.pawn2, hand: ['Haste'], removed: both(['e2-e4'], '!H') },
  { id: 'firstDoubleStep.rally', hook: 'firstDoubleStep', fen: F.pawn2, hand: ['Rally'], removed: both(['e2-e4'], '!J') },
  { id: 'firstDoubleStep.rallySecond', hook: 'firstDoubleStep', fen: F.pawn2, hand: ['Rally'], prep: ['Ka1-b1!J'], removed: ['e2-e4'] },
  { id: 'firstDoubleStep.darknessMoves', hook: 'firstDoubleStep', fen: F.pawn2, power: 'Darkness', rules: { darknessMoves: true }, removed: ['e2-e4'] },
  { id: 'firstDoubleStep.marchCounted', hook: 'firstDoubleStep', fen: 'k7/8/8/8/8/2P5/4P3/K7 w - - 0 1', power: 'March', removed: ['e2-e4'] },
  // Limit: always-on March keeps the start-rank double step, and the detector fires in both worlds.
  { id: 'firstDoubleStep.marchAlways', hook: 'firstDoubleStep', fen: F.pawn2, power: 'March', rules: { marchUses: 0 }, removed: [], offFires: true },
  { id: 'firstDoubleStep.strikeTwin', hook: 'firstDoubleStep', fen: F.pawn2, hand: ['Strike'], removed: ['e2-e4'], added: ['e2-e4!'] },
  // shot: copies (card and king power), the Haste second move, the Control lend through MirrorB, the Strike twin, the attack test of a Curse.
  { id: 'shot.haste', hook: 'shot', fen: F.archer, hand: ['Haste'], removed: both(['Ad4*d6'], '!H') },
  { id: 'shot.hastePower', hook: 'shot', fen: F.archer, power: 'Haste', removed: both(['Ad4*d6'], '!H') },
  { id: 'shot.rage', hook: 'shot', fen: F.archer, hand: ['Rage'], removed: both(['Ad4*d6'], '!A') },
  { id: 'shot.hasteSecond', hook: 'shot', fen: 'k7/8/3p4/8/8/3A4/8/K7 w - - 0 1', hand: ['Haste'], prep: ['Ad3-d4!H'], removed: ['Ad4*d6'] },
  { id: 'shot.control', hook: 'shot', fen: 'k7/8/3p4/8/2AN4/8/8/K7 w - - 0 1', hand: ['Control'], removed: ['Nd4*d6!O'] },
  { id: 'shot.mirrorbControl', hook: 'shot', fen: 'k7/8/3p4/8/2AN4/8/8/K7 w - - 0 1', hand: ['MirrorB', 'Control'], removed: ['Nd4*d6!O', 'Nd4*d6!O!Z'] },
  { id: 'shot.strikeTwin', hook: 'shot', fen: F.archer, hand: ['Strike'], rules: { strikeMode: 'capture' }, removed: ['Ad4*d6'], added: ['Ad4*d6!'] },
  { id: 'shot.rageB', hook: 'shot', fen: F.archer, hand: ['RageB'], removed: both(['Ad4*d6'], '!B') },
  { id: 'shot.rageSecond', hook: 'shot', fen: 'k7/8/3p4/8/8/3A4/8/K7 w - - 0 1', hand: ['Rage'], prep: ['Ad3-d4!A'], removed: ['Ad4*d6'] },
  { id: 'shot.rageBSecond', hook: 'shot', fen: 'k7/8/3p4/8/8/3A4/8/K7 w - - 0 1', hand: ['RageB'], prep: ['Ad3-d4!B'], removed: ['Ad4*d6'] },
  // Mirror copies the card the opponent played last (here Black's Haste).
  { id: 'shot.mirror', hook: 'shot', fen: '7k/8/3p4/8/3A4/8/8/K7 b - - 0 1', rules: { hands: [['Mirror'], ['Haste']] }, prep: ['Kh8-g8!H', '--'], removed: ['Ad4*d6', 'Ad4*d6!H!Y'] },
  { id: 'shot.curseAttack', hook: 'shot', fen: 'k7/8/8/8/4a3/8/8/4K3 w - - 0 1', hand: ['Curse'], added: ['!C:e4-e3', 'Ke1-e2'] },
  // jumpsFriends: copies, the Control and Mimic lends, Strike (which never jumps).
  { id: 'jumpsFriends.haste', hook: 'jumpsFriends', fen: F.paladin, hand: ['Haste'], removed: both(JUMP, '!H') },
  { id: 'jumpsFriends.control', hook: 'jumpsFriends', fen: 'k7/8/8/8/8/8/3P4/K2RL3 w - - 0 1', hand: ['Control'], removed: ['Rd1-d3!O', 'Rd1-d4!O', 'Rd1-d5!O', 'Rd1-d6!O', 'Rd1-d7!O', 'Rd1-d8!O', 'Rd1-f1!O', 'Rd1-g1!O', 'Rd1-h1!O', 'Le1-c3', 'Le1-b4', 'Le1-a5', 'Le1-c1', 'Le1-b1'] },
  { id: 'jumpsFriends.mimic', hook: 'jumpsFriends', fen: 'k7/8/8/8/8/8/3P4/K2R3L w - - 0 1', hand: ['Mimic'], removed: ['Rd1-d3!X', 'Rd1-d4!X', 'Rd1-d5!X', 'Rd1-d6!X', 'Rd1-d7!X', 'Rd1-d8!X', 'Lh1-c1', 'Lh1-b1'] },
  // The attack test on an empty square: a Darkness king may not step two over a square the enemy attacks.
  { id: 'jumpsFriends.darknessStepSafe', hook: 'jumpsFriends', fen: '4l2k/8/8/4p3/8/8/8/4K3 w - - 0 1', power: 'Darkness', rules: { darknessKingStep2: true, darknessKingStepSafe: true }, added: ['Ke1-e3'] },
  { id: 'jumpsFriends.strike', hook: 'jumpsFriends', fen: F.paladin, hand: ['Strike'], removed: JUMP },
  // selfRemove: Haste and Rage withhold a capture that removes the paladin; Strike (capture mode), Control and FireStarter set the flag.
  { id: 'selfRemove.haste', hook: 'selfRemove', fen: F.kamikaze, hand: ['Haste'], removed: ['Ld1xd5'], added: ['Ld1xd5', 'Ld1xd5!H'] },
  { id: 'selfRemove.rage', hook: 'selfRemove', fen: F.kamikaze, hand: ['Rage'], removed: ['Ld1xd5'], added: ['Ld1xd5', 'Ld1xd5!A'] },
  { id: 'selfRemove.strikeCapture', hook: 'selfRemove', fen: F.kamikaze, hand: ['Strike'], rules: { strikeMode: 'capture' }, removed: ['Ld1*d5!', 'Ld1xd5'], added: ['Ld1*d5!', 'Ld1xd5'] },
  { id: 'selfRemove.control', hook: 'selfRemove', fen: 'k7/8/4n3/8/2NL4/8/8/K7 w - - 0 1', hand: ['Control'], removed: ['Ld4xe6!O'], added: ['Ld4xe6!O'] },
  { id: 'selfRemove.fireStarter', hook: 'selfRemove', fen: 'k2n4/8/8/8/8/8/8/K2L4 w - - 0 1', hand: ['FireStarter'], removed: ['Ld1xd8'], added: ['Ld1xd8'] },
  // noKingCapture: the attack test of a Curse, and hasteNoCheck (a Haste copy may not give check).
  { id: 'noKingCapture.curseAttack', hook: 'noKingCapture', fen: '7k/8/8/8/l7/8/8/4K3 w - - 0 1', hand: ['Curse'], removed: ['!C:a4-a5', '!C:a4-b4', 'Ke1-d1'] },
  { id: 'noKingCapture.hasteNoCheck', hook: 'noKingCapture', fen: 'k7/8/8/8/8/8/8/K2L4 w - - 0 1', hand: ['Haste'], rules: { hasteNoCheck: true }, removed: ['Ld1-a4!H', 'Ld1-d5!H', 'Ld1-d8!H', 'Ld1-f3!H', 'Ld1-h1!H'] },
  // immune: every capture path asks canCapture.
  { id: 'immune.haste', hook: 'immune', fen: CONTROLS.immune.fen, hand: ['Haste'], added: both(['Ra2xe2'], '!H') },
  { id: 'immune.strike', hook: 'immune', fen: 'k7/8/8/8/8/8/8/K1N2g2 w - - 0 1', hand: ['Strike'], added: ['Nc1xf1!'] },
  { id: 'immune.vault', hook: 'immune', fen: 'k7/8/8/8/8/8/8/K1R1Pg2 w - - 0 1', hand: ['Vault'], added: ['Rc1xf1!V'] },
  { id: 'immune.leap', hook: 'immune', fen: 'k7/8/8/8/8/8/8/K1R1Pg2 w - - 0 1', power: 'Leap', added: ['Rc1xf1!L'] },
  { id: 'immune.burn', hook: 'immune', fen: 'k7/8/8/8/3g4/8/8/K2N4 w - - 0 1', hand: ['Burn'], added: ['Nd1xd4!N'] },
  // Cannot show: a Death Touch or Mercy king takes a guard in both worlds.
  { id: 'immune.deathTouch', hook: 'immune', fen: 'k7/8/8/8/8/8/4g3/4K3 w - - 0 1', power: 'DeathTouch' },
  { id: 'immune.mercy', hook: 'immune', fen: 'k7/8/8/8/8/8/4g3/4K3 w - - 0 1', power: 'Mercy' },
  { id: 'immune.control', hook: 'immune', fen: 'k7/8/8/8/8/8/1R6/KN2g3 w - - 0 1', hand: ['Control'], added: ['Nb1xe1!O'] },
  // noCapture: the guard as a capturer on every path, as a Control lender, and its attack under a Curse.
  { id: 'noCapture.haste', hook: 'noCapture', fen: CONTROLS.noCapture.fen, hand: ['Haste'], added: both(['Gd4xd5'], '!H') },
  { id: 'noCapture.strike', hook: 'noCapture', fen: 'k7/8/8/8/8/8/8/K1G2n2 w - - 0 1', hand: ['Strike'], added: ['Gc1xf1!'] },
  { id: 'noCapture.burn', hook: 'noCapture', fen: 'k7/8/8/8/3n4/8/8/K2G4 w - - 0 1', hand: ['Burn'], added: ['Gd1xd4!N'] },
  { id: 'noCapture.controlMover', hook: 'noCapture', fen: 'k7/8/4n3/8/2NG4/8/8/K7 w - - 0 1', hand: ['Control'], added: ['Gd4xe6!O'] },
  { id: 'noCapture.controlLender', hook: 'noCapture', fen: 'k7/8/8/3p4/2GN4/8/8/K7 w - - 0 1', hand: ['Control'], added: ['Gc4xd5', 'Nd4xd5!O'] },
  { id: 'noCapture.curseAttack', hook: 'noCapture', fen: 'k7/8/8/8/8/2g5/8/4K3 w - - 0 1', hand: ['Curse'], removed: ['!C:c3-d2', 'Ke1-d2'] },
  // swap and kingSwap: copies and the Rally second move; SkyLift and Strike keep their own moves.
  { id: 'swap.haste', hook: 'swap', fen: F.maester, hand: ['Haste'], removed: both(['Md1<>a1', 'Md1<>d2'], '!H') },
  { id: 'swap.rally', hook: 'swap', fen: F.maester, hand: ['Rally'], removed: both(['Md1<>a1', 'Md1<>d2'], '!J') },
  { id: 'swap.rallySecond', hook: 'swap', fen: F.maester, hand: ['Rally'], prep: ['Ka1-a2!J'], removed: ['Md1<>d2'] },
  { id: 'swap.skyLift', hook: 'swap', fen: F.maester, hand: ['SkyLift'], removed: ['Md1<>a1', 'Md1<>d2'] },
  { id: 'swap.strike', hook: 'swap', fen: F.maester, hand: ['Strike'], removed: ['Md1<>a1', 'Md1<>d2'] },
  { id: 'kingSwap.haste', hook: 'kingSwap', fen: CONTROLS.kingSwap.fen, hand: ['Haste'], removed: both(['Mh1<>a1'], '!H') },
  // chain: copies, the Control lend, Strike.
  { id: 'chain.haste', hook: 'chain', fen: F.beast, hand: ['Haste'], removed: both(['Sd4xd5xd6'], '!H') },
  { id: 'chain.rage', hook: 'chain', fen: F.beast, hand: ['Rage'], removed: both(['Sd4xd5xd6'], '!A') },
  { id: 'chain.control', hook: 'chain', fen: 'k7/8/3p4/3p4/2SN4/8/8/K7 w - - 0 1', hand: ['Control'], removed: ['Nd4xd5xd6!O', 'Sc4xd5xd6'] },
  { id: 'chain.strike', hook: 'chain', fen: F.beast, hand: ['Strike'], removed: ['Sd4xd5xd6'] },
  // shove: copies; Earth Quake keeps its pushes.
  { id: 'shove.haste', hook: 'shove', fen: F.ogre, hand: ['Haste'], removed: both(['Od4>d5-d6'], '!H') },
  { id: 'shove.rally', hook: 'shove', fen: F.ogre, hand: ['Rally'], removed: both(['Od4>d5-d6'], '!J') },
  { id: 'shove.earthQuake', hook: 'shove', fen: F.ogre, hand: ['EarthQuake'], removed: ['Od4>d5-d6'] },
  // lob: copies, the Control lend, Strike, the attack test of a Curse.
  { id: 'lob.haste', hook: 'lob', fen: F.catapult, hand: ['Haste'], removed: both(['Cd1*d6'], '!H') },
  { id: 'lob.control', hook: 'lob', fen: 'k7/8/3n4/8/8/3p4/8/K1CN4 w - - 0 1', hand: ['Control'], removed: ['Nd1*d6!O'] },
  { id: 'lob.strikeCapture', hook: 'lob', fen: F.catapult, hand: ['Strike'], rules: { strikeMode: 'capture' }, removed: ['Cd1*d6'] },
  { id: 'lob.curseAttack', hook: 'lob', fen: '7k/8/8/5c2/8/4P3/8/4K3 w - - 0 1', hand: ['Curse'], added: ['!C:f5-e4', '!C:f5-e5', '!C:f5-e6'] },
  // afterCaptureStep: copies, the Control lend.
  { id: 'afterCaptureStep.haste', hook: 'afterCaptureStep', fen: F.reaver, hand: ['Haste'], removed: both(STEP, '!H') },
  { id: 'afterCaptureStep.control', hook: 'afterCaptureStep', fen: 'k7/8/4p3/8/2VB4/8/8/K7 w - - 0 1', hand: ['Control'], removed: ['Bd4xe6-d6!O', 'Bd4xe6-e5!O', 'Bd4xe6-e7!O', 'Bd4xe6-f6!O'] },
  // zoneMode: copies, the Control and Mimic lends, the Strike and Control twins, the attack test of a Curse.
  { id: 'zoneMode.haste', hook: 'zoneMode', fen: F.templar, hand: ['Haste'], removed: both(ZONE, '!H') },
  { id: 'zoneMode.rally', hook: 'zoneMode', fen: F.templar, hand: ['Rally'], removed: both(ZONE, '!J') },
  { id: 'zoneMode.control', hook: 'zoneMode', fen: 'k7/8/8/8/3TN3/8/8/K7 w - - 0 1', hand: ['Control'], expect: 'detector' },
  { id: 'zoneMode.mimic', hook: 'zoneMode', fen: 'k7/8/8/8/4N3/8/8/K5T1 w - - 0 1', hand: ['Mimic'], expect: 'detector' },
  { id: 'zoneMode.controlTwin', hook: 'zoneMode', fen: 'k7/8/8/8/2QT4/8/8/K7 w - - 0 1', hand: ['Control'], expect: 'detector', twin: '!O' },
  { id: 'zoneMode.strikeTwin', hook: 'zoneMode', fen: F.templar, hand: ['Strike'], removed: ZONE, added: ZONE.map(x => x + '!') },
  { id: 'zoneMode.curseAttack', hook: 'zoneMode', fen: '7k/8/8/2t5/8/8/8/3K4 w - - 0 1', hand: ['Curse'], added: ['!C:c5-d4', '!C:c5-d5'] },
  // onePerArmy: MorphB, and Morph through MirrorB. Limit: the detector reads availability and fires in the off world.
  { id: 'onePerArmy.morphB', hook: 'onePerArmy', fen: F.morph, hand: ['MorphB'], added: ['!I+:b1=S'], offFires: true },
  { id: 'onePerArmy.mirrorbMorph', hook: 'onePerArmy', fen: F.morph, hand: ['MirrorB', 'Morph'], added: ['!I:b1=S', '!I:b1=S!Z'], offFires: true },
];

const rulesOf = (c: Pick<PathControl, 'hand' | 'power' | 'rules'>): Partial<Rules> => ({
  ...(c.hand ? { hands: [c.hand, []] as Rules['hands'] } : {}),
  ...(c.power ? { kings: [kingChoice(c.power), null] as Rules['kings'] } : {}),
  ...(c.rules ?? {}),
});

interface Seen { lan: string; after: string; move: Move; pos: Position }

/** The legal moves after `prep` (LAN, each legal in this world), keyed by the canonical move. */
function playedList(api: Api, rules: Partial<Rules>, fen: string, prep: readonly string[] = []): Map<string, Seen> {
  api.setRules(rules);
  try {
    let pos = api.fromFen(fen);
    for (const lan of prep) {
      const m = api.legalMoves(pos).find(x => api.toLan(pos, x) === lan);
      if (!m) throw new Error(`prep move ${lan} is not legal`);
      pos = api.makeMove(pos, m);
    }
    const out = new Map<string, Seen>();
    for (const m of api.legalMoves(pos)) out.set(canon(m), { lan: api.toLan(pos, m), after: canon(api.makeMove(pos, m)), move: m, pos });
    return out;
  } finally { api.setRules(); }
}

function firing(api: Api, rules: Partial<Rules>, hook: PieceHook, list: Map<string, Seen>): string[] {
  const d = HOOK_DETECTORS[hook];
  api.setRules(rules);
  try { return [...list.values()].filter(v => d.hookMove!(api, v.pos, v.move)).map(v => v.lan).sort(); } finally { api.setRules(); }
}

describe('hook off on card and power paths', () => {
  it('has a control for every hook with a move in play', () => {
    const hooks = new Set(PATH_CONTROLS.map(c => c.hook));
    expect(HOOKS.filter(h => !hooks.has(h))).toEqual(['royal', 'nextToKing']); // royal: its own controls below; nextToKing: set-up only
    expect(new Set(PATH_CONTROLS.map(c => c.id)).size).toBe(PATH_CONTROLS.length);
  });

  it.each(PATH_CONTROLS.map(c => [c.id, c] as const))('%s', (_id, c) => {
    const w = worlds.get(c.hook)!, patch = rulesOf(c);
    const a = playedList(real, patch, c.fen, c.prep), b = playedList(w.api, offRules(w, patch), c.fen, c.prep);
    const removed = [...a.keys()].filter(k => !b.has(k)).map(k => a.get(k)!.lan).sort();
    const added = [...b.keys()].filter(k => !a.has(k)).map(k => b.get(k)!.lan).sort();
    let want: { removed: string[]; added: string[] };
    if (c.expect === 'detector') {
      const fires = firing(real, patch, c.hook, a);
      expect(fires.length).toBeGreaterThan(0);
      want = { removed: fires, added: c.twin ? fires.map(x => x + c.twin).sort() : [] };
    } else want = { removed: [...(c.removed ?? [])].sort(), added: [...(c.added ?? [])].sort() };
    expect({ removed, added }).toEqual(want);
    for (const [k, v] of a) if (b.has(k)) expect(b.get(k)!.after, `${c.id} ${v.lan}`).toBe(v.after);
    const offFires = firing(w.api, offRules(w, patch), c.hook, b);
    if (c.offFires) expect(offFires.length).toBeGreaterThan(0);
    else expect(offFires).toEqual([]);
  });
});

describe('hook off: the attack test after a card move', () => {
  // A Morph puts the hook's piece on the board; whether the move gives check is the hook's attack set.
  // Flight and SkyLift move the hook's own piece onto a checking square.
  const cases: [PieceHook, string, CardName, string, boolean][] = [
    ['shot', 'k7/8/N7/8/8/8/8/K7 w - - 0 1', 'Morph', '!I:a6=A', true],
    ['shot', '8/8/8/4k3/8/8/8/KA6 w - - 0 1', 'Flight', 'Ab1~e3', true],
    ['shot', 'k7/8/N7/8/8/8/8/KA6 w - - 0 1', 'SkyLift', '!K:b1<>a6', true],
    ['noKingCapture', 'k7/8/8/8/8/8/8/K6N w - - 0 1', 'Morph', '!I:h1=L', false],
    ['noKingCapture', '8/8/8/8/k7/8/8/KL6 w - - 0 1', 'Flight', 'Lb1~d1', false],
    ['noCapture', 'k7/1N6/8/8/8/8/8/K7 w - - 0 1', 'Morph', '!I:b7=G', false],
  ];
  it.each(cases)('%s: the %s move %s gives check in one world only', (hook, fen, card, lan, inReal) => {
    const w = worlds.get(hook)!, patch: Partial<Rules> = { hands: [[card], []] };
    const check = (api: Api, rules: Partial<Rules>): boolean => {
      const seen = [...playedList(api, rules, fen).values()].find(v => v.lan === lan);
      expect(seen, `${hook}: ${lan}`).toBeDefined();
      api.setRules(rules);
      try { return api.inCheck(api.makeMove(seen!.pos, seen!.move), 1); } finally { api.setRules(); }
    };
    expect(check(real, patch)).toBe(inReal);
    expect(check(w.api, offRules(w, patch))).toBe(!inReal);
  });
});

describe('royal off on card and power paths', () => {
  // The king-safety filter is the same for every card and power move: off, the pseudo moves that leave
  // the king in check come back, and nothing else changes.
  const cases: [string, string, Partial<Rules>][] = [
    ['Flight in check', 'k3r3/8/8/8/8/8/8/R3K3 w - - 0 1', { hands: [['Flight'], []] }],
    ['Haste in check', 'k3r3/8/8/8/8/8/8/R3K3 w - - 0 1', { hands: [['Haste'], []] }],
    ['Control with a pin', 'k3r3/8/8/8/8/8/3NR3/4K3 w - - 0 1', { hands: [['Control'], []] }],
    ['Strike power with a pin', 'k3r3/8/8/8/8/8/4R3/4K3 w - - 0 1', { kings: [kingChoice('Strike'), null] }],
    ['Flight power in check', 'k3r3/8/8/8/8/8/8/R3K3 w - - 0 1', { kings: [kingChoice('Flight'), null] }],
  ];
  it.each(cases)('%s: the off list is the pseudo list, the extra moves leave the king in check', (_name, fen, patch) => {
    const w = worlds.get('royal')!;
    const a = playedList(real, patch, fen), b = playedList(w.api, offRules(w, patch), fen);
    real.setRules(patch);
    try {
      const pos = real.fromFen(fen), pseudo = real.pseudoMoves(pos);
      expect([...b.keys()].sort()).toEqual(pseudo.map(m => canon(m)).sort());
      const extra = [...b.keys()].filter(k => !a.has(k));
      expect(extra.length).toBeGreaterThan(0);
      expect(extra.some(k => b.get(k)!.move.power !== undefined)).toBe(true);
      for (const k of extra) expect(real.inCheck(real.makeMove(pos, b.get(k)!.move), 0), b.get(k)!.lan).toBe(true);
      for (const k of a.keys()) expect(b.get(k)?.after, a.get(k)!.lan).toBe(a.get(k)!.after);
    } finally { real.setRules(); }
  });
});

describe('selfRemove off: the Sacrifice reserve', () => {
  it.each([['card', { hands: [['Sacrifice'], []] }], ['king power', { kings: [kingChoice('Sacrifice'), null] }]] as [string, Partial<Rules>][])('%s: the paladin joins its side\'s reserve in the real world only', (_name, patch) => {
    const w = worlds.get('selfRemove')!;
    const reserve = (api: Api, rules: Partial<Rules>): number => {
      const seen = [...playedList(api, rules, CONTROLS.selfRemove.fen).values()].find(v => v.lan === 'Ld1xd5')!;
      return JSON.parse(seen.after).lost[api.L];
    };
    expect(reserve(real, patch)).toBe(1);
    expect(reserve(w.api, offRules(w, patch))).toBe(0);
  });
});

describe('hook off: no collateral on card paths', () => {
  // A position with no hook piece and a full hand of carrier cards: every off world but royal gives
  // the same legal list, positions after and perft 2.
  const hand: CardName[] = ['Haste', 'Rage', 'Rally', 'Control', 'Mimic', 'Strike', 'Curse', 'Burn'];
  it.each(HOOKS.filter(h => h !== 'royal'))('%s', hook => {
    const w = worlds.get(hook)!, patch: Partial<Rules> = { hands: [hand, []] };
    const sig = (api: Api, rules: Partial<Rules>): string => canon([...playedList(api, rules, NEUTRAL).entries()].map(([k, v]) => [k, v.after]).sort());
    expect(sig(w.api, offRules(w, patch))).toBe(sig(real, patch));
    real.setRules(patch);
    const want = real.perft(real.fromFen(NEUTRAL), 2);
    real.setRules();
    w.api.setRules(offRules(w, patch));
    try { expect(w.api.perft(w.api.fromFen(NEUTRAL), 2)).toBe(want); } finally { w.api.setRules(); }
  });
});

describe('swap without kingSwap (SUB_SWITCH.swapExceptKing)', () => {
  // Positions with a neighbour own swap, a neighbour king swap, a long king swap, and the lab enemy and far swaps.
  const cases: [string, Partial<Rules>][] = [
    [CONTROLS.swap.fen, {}],
    [CONTROLS.kingSwap.fen, {}],
    ['k7/8/8/8/8/8/2KN4/3M4 w - - 0 1', {}],
    ['k7/8/8/8/8/8/3Nn3/K2M3R w - - 0 1', { maesterSwapEnemy: true, maesterSwapAny: true }],
    ['k7/8/8/8/8/8/3N4/K2M4 w - - 0 1', { hands: [['Haste'], []] }],
  ];
  it('every anchor matches once at a stated line', () => {
    const s = SUB_SWITCH.swapExceptKing, text = readFileSync(join(W, 'src/rules/engine.ts'), 'utf8');
    const ranges = s.engineLines.map(l => l.match(/^(\d+)(?:-(\d+))?/)!).map(x => [Number(x[1]), Number(x[2] ?? x[1])]);
    for (const m of s.mutations) {
      expect(countOf(text, m.from), m.from).toBe(1);
      const line = text.slice(0, text.indexOf(m.from)).split('\n').length;
      expect(ranges.some(([a, b]) => line >= a && line <= b), `anchor at line ${line}`).toBe(true);
    }
  });
  it.each(cases)('%s: its removed moves and kingSwap\'s are disjoint and make up swap\'s', async (fen, patch) => {
    const sub = await subSwitchWorld('swapExceptKing');
    const a = playedList(real, patch, fen);
    const gone = (api: Api, rules: Partial<Rules>): string[] => { const b = playedList(api, rules, fen); return [...a.keys()].filter(k => !b.has(k)).sort(); };
    const exceptKing = gone(sub.api, patch), king = gone(worlds.get('kingSwap')!.api, patch), all = gone(worlds.get('swap')!.api, patch);
    expect(exceptKing.filter(k => king.includes(k))).toEqual([]);
    expect([...exceptKing, ...king].sort()).toEqual(all);
    // No move appears in the sub-switch world, and every common move leaves the same position.
    const b = playedList(sub.api, patch, fen);
    expect([...b.keys()].filter(k => !a.has(k))).toEqual([]);
    for (const [k, v] of b) expect(v.after, v.lan).toBe(a.get(k)!.after);
    // The king swaps stay: kingSwap's detector fires on the same moves in both worlds.
    expect(firing(sub.api, patch, 'kingSwap', b)).toEqual(firing(real, patch, 'kingSwap', a));
  });
  it('removes something on the first control and keeps the long king swap', async () => {
    const sub = await subSwitchWorld('swapExceptKing');
    const lans = [...playedList(sub.api, {}, CONTROLS.swap.fen).values()].map(v => v.lan);
    expect(lans).toContain('Md1<>a1');
    expect(lans).not.toContain('Md1<>d2');
  });
});

describe('hook switch limits (HOOK_SWITCH_LIMITS)', () => {
  const full = (patch: Partial<Rules>): Rules => ({ ...real.DEFAULT_RULES, ...patch } as Rules);
  it('hangs each hook\'s limits on its HOOK_SWITCH entry', () => {
    for (const h of HOOKS) expect(HOOK_SWITCH[h].limitList).toEqual(HOOK_SWITCH_LIMITS.filter(l => l.hook === h));
  });
  it('makes draw verdicts unknown where insufficientMaterial still counts the off piece', () => {
    for (const h of ['shot', 'lob', 'zoneMode']) expect(switchUnknown(h, 'status', full({})), h).not.toBeNull();
    expect(switchUnknown('nextToKing', 'ordinary', full({}))).not.toBeNull();
  });
  it('names only known hooks and gives every hook the search scope limit', () => {
    for (const l of HOOK_SWITCH_LIMITS) expect(HOOKS).toContain(l.hook);
    for (const h of HOOKS) expect(switchUnknown(h, 'search', full({})), h).not.toBeNull();
  });
  it('makes firstDoubleStep pairs with always-on March unknown, and counted March not', () => {
    const on = full({ kings: [kingChoice('March'), null], marchUses: 0 }), counted = full({ kings: [kingChoice('March'), null] });
    expect(switchUnknown('firstDoubleStep', 'March', on)).toMatch(/coupled/);
    expect(switchUnknown('firstDoubleStep', 'ordinary', on)).toMatch(/coupled/);
    expect(switchUnknown('firstDoubleStep', 'March', counted)).toBeNull();
    // A world-level limit: every path of a March side's pair is unknown, the cards included.
    for (const path of ['Strike', 'Control', 'Curse', 'Mirror', 'Flight']) expect(switchUnknown('firstDoubleStep', path, on), path).not.toBeNull();
    // The balanced power set holds always-on March, so a standard March king hits this limit.
    expect(switchUnknown('firstDoubleStep', 'ordinary', full({ ...real.POWERS_BALANCED, kings: [null, kingChoice('March')] }))).not.toBeNull();
    expect(switchLimits('firstDoubleStep', counted).map(l => l.kind)).toContain('coupled');
  });
  it('keeps the royal legality verdicts and makes royal status verdicts unknown', () => {
    expect(switchUnknown('royal', 'Flight', full({}))).toBeNull();
    expect(switchUnknown('royal', 'status', full({}))).not.toBeNull();
  });
  it('makes the onePerArmy draw unknown and states the detector limit on Morph', () => {
    expect(switchUnknown('onePerArmy', 'setup', full({}))).not.toBeNull();
    expect(switchLimits('onePerArmy', full({})).some(l => l.kind === 'detector' && l.paths.includes('Morph'))).toBe(true);
  });
  it('records a twin wherever a path control shows one', () => {
    const twins = PATH_CONTROLS.filter(c => c.id.endsWith('Twin')).map(c => c.hook);
    for (const h of new Set(twins)) expect(HOOK_SWITCH_LIMITS.some(l => l.hook === h && l.kind === 'twin'), h).toBe(true);
  });
});

describe('onePerArmy: Sacrifice and Salvation (cannot show)', () => {
  // Neither card has a one-per-army filter in either world: with a beast lost and one on the board, both
  // offer a second beast. The hook cannot show through them, and the real engine allows two beasts there.
  it.each(['Sacrifice', 'Salvation'] as CardName[])('%s offers a second beast in both worlds alike', card => {
    const w = worlds.get('onePerArmy')!, patch: Partial<Rules> = { hands: [[card], []] };
    const second = (api: Api): string[] => {
      api.setRules(patch);
      try {
        const pos = api.fromFen('k7/8/8/8/8/8/4P3/K5S1 w - - 0 1'), lost = new Array<number>(32).fill(0);
        lost[api.S] = 1;
        const at = { ...pos, lost };
        return api.legalMoves(at).map(m => api.toLan(at, m)).filter(x => x.includes('=S') || x.includes('S@')).sort();
      } finally { api.setRules(); }
    };
    const a = second(real);
    expect(a.length).toBeGreaterThan(0);
    expect(second(w.api)).toEqual(a);
  });
});
