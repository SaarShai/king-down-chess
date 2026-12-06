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
import { HOOK_SWITCH, INERT_TAG_MUTATION, hookOffProvider, hookOffWorld, preloadHookOff, type HookOffWorld } from './hook-off';
import { canon, type Api, type Rules } from './types';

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

  it('loads all 18 off worlds in a few seconds', () => {
    expect(loadMs).toBeLessThan(10_000);
    expect(HOOKS.every(h => worlds.get(h) !== null)).toBe(true);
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
