/**
 * The controls of the causal test core (causal.ts): one positive control per class and one negative
 * control per known hollow class, on real engine positions (stored witnesses or built lines).
 * A negative control passes only when the verdict is not covered, for the stated reason.
 *
 * The hook off world is injected. The stub here switches two restriction hooks by their rule keys
 * (`noKingCapture` by `paladinChecks`, `immune` by `guardImmune`); every other hook has no switch,
 * so its direction is `unknown` and never covered. A negative control that the stub leaves undecided
 * asserts the rejection of the decided direction; the last block reruns every negative control with
 * the real switch (hook-off.ts through `realHookOff`) and asks for a decided rejection.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { Rules } from '../../src/rules/rules';
import { intercept } from './active';
import { loadEngine } from './bundle';
import {
  actsAtMoveLevel, causalVerdict, detectorOf, differsInAct, fromWitness, memoHookOff, realHookOff, seededStart, singlePlyVerdict,
  type CausalScenario, type CausalVerdict, type HookOffProvider,
} from './causal';
import { playedCard } from './detect-cards';
import { pairOfId, readWitnesses } from './witness-store';
import { findLegal, moveToJson, scenarioStart, type Api, type ItemRef, type MoveJson, type Ply } from './types';

let api: Api;
let hookOff: HookOffProvider;
beforeAll(async () => {
  api = (await loadEngine()).api;
  hookOff = memoHookOff(h => (h === 'noKingCapture' ? { api, rules: { paladinChecks: true } } : h === 'immune' ? { api, rules: { guardImmune: false } } : null));
}, 30_000);

const WITNESSES = readWitnesses();

/** The causal scenario and items of a stored witness (by pair id and executed LAN line). */
function stored(pair: string, lan?: string): { sc: CausalScenario; items: [ItemRef, ItemRef] } {
  const w = WITNESSES.find(x => x.pair === pair && (!lan || x.lan.join(' ') === lan));
  if (!w) throw new Error(`no stored witness ${pair}`);
  return { sc: fromWitness(w.scenario, w.plyIndex), items: w.items };
}

/** A scenario built from LAN: the last move is the test ply. */
function built(rules: Partial<Rules>, fen: string, lans: string[]): CausalScenario {
  api.setRules(JSON.parse(JSON.stringify(rules)));
  let pos = api.fromFen(fen);
  const moves: MoveJson[] = [];
  for (const l of lans) {
    const m = api.legalMoves(pos).find(x => api.toLan(pos, x) === l);
    if (!m) throw new Error(`${l} is not legal in ${api.toFen(pos)}`);
    moves.push(moveToJson(m));
    pos = api.makeMove(pos, m);
  }
  return { rules, fen, prefix: moves.slice(0, -1), test: moves[moves.length - 1] };
}

const verdict = (sc: CausalScenario, items: [ItemRef, ItemRef], extra = {}): CausalVerdict => causalVerdict(api, sc, items[0], items[1], { hookOff, ...extra });
const has = (v: CausalVerdict, text: string): boolean => v.reasons.some(r => r.includes(text));
const items = (pair: string): [ItemRef, ItemRef] => pairOfId(pair).items;

/** The test ply of a scenario, with its rules in force. */
function testPly(sc: CausalScenario): Ply {
  api.setRules(JSON.parse(JSON.stringify(sc.rules)));
  let pos = scenarioStart(api, sc);
  let ply: Ply | undefined;
  for (const [k, mj] of [...sc.prefix, sc.test].entries()) {
    const legalBefore = api.legalMoves(pos), move = findLegal(legalBefore, mj)!;
    const after = api.makeMove(pos, move);
    ply = { index: k, before: pos, move, after, legalBefore };
    pos = after;
  }
  return ply!;
}

const OWN_TAG_LINE = { rules: { hands: [[], ['Haste']], kings: [null, null] } as Partial<Rules>, fen: 'r3k3/8/8/8/8/8/1p6/4K3 b - - 0 1', lans: ['Ke8-f8'] };

/** Every negative control as a scenario and its pair (for the rerun with the real hook switch). */
const NEGATIVES: [string, () => { sc: CausalScenario; items: [ItemRef, ItemRef] }][] = [
  ['same piece', () => stored('hook:firstDoubleStep|card:FirewallB')],
  ['same square', () => stored('card:IceWall|power:Freeze')],
  ['availability', () => stored('hook:promotes|card:Strike')],
  ['position-level', () => stored('hook:noKingCapture|card:Freeze')],
  ['third card (Growth)', () => stored('hook:promotes|card:Growth')],
  ['third card (Burn)', () => stored('hook:zoneMode|card:Burn')],
  ['own tag', () => ({ sc: built(OWN_TAG_LINE.rules, OWN_TAG_LINE.fen, OWN_TAG_LINE.lans), items: items('hook:promotes|card:Haste') })],
  ['relocation', () => stored('card:FirewallB|power:HolyLight')],
  ['broken prefix', () => stored('hook:selfRemove|card:Growth')],
  ['tempo', () => stored('hook:promotes|card:GrowthB', '!G+ a7-a8=Q')],
];

const MORPH_LINE = { rules: { hands: [['Morph'], []], kings: [null, null] } as Partial<Rules>, fen: '7k/8/3p4/8/3N4/8/8/4K3 w - - 0 1', lans: ['!I:d4=A', 'Kh8-h7', 'Ad4*d6'] };

describe('causal positive controls', () => {
  it('co-move: a Haste promotion carries both the card and the hook', () => {
    const { sc, items } = stored('hook:promotes|card:Haste');
    const v = verdict(sc, items);
    expect(v).toMatchObject({ covered: true, class: 'co-move', direction: 'both', seeded: false });
  });

  it('intercept, card as X: the Freeze mark blocks a promotion (an unplayed move of Y legal only with X off)', () => {
    const { sc, items } = stored('hook:promotes|card:Freeze');
    const v = verdict(sc, items);
    expect(v).toMatchObject({ covered: true, class: 'intercept', direction: 'card:Freeze -> hook:promotes' });
    expect(has(v, 'legal only with X off')).toBe(true);
  });

  it('intercept, restriction hook as X: noKingCapture makes the Rage king step legal (injected switch)', () => {
    const { sc, items } = stored('hook:noKingCapture|card:Rage');
    const v = verdict(sc, items);
    expect(v).toMatchObject({ covered: true, class: 'intercept', direction: 'hook:noKingCapture -> card:Rage' });
    // The first measurement tags this witness same-move; at move level a restriction hook never co-moves.
    expect(has(v, 'hook:noKingCapture does not act in the move')).toBe(true);
    // With no hook switch the same witness is unknown, never covered.
    const none = causalVerdict(api, sc, items[0], items[1], {});
    expect(none).toMatchObject({ covered: false, class: null, unknown: true });
  });

  it('sequence: Morph makes the archer that then shoots (creates-or-changes)', () => {
    const sc = built(MORPH_LINE.rules, MORPH_LINE.fen, MORPH_LINE.lans);
    const v = verdict(sc, items('hook:shot|card:Morph'));
    expect(v).toMatchObject({ covered: true, class: 'sequence', direction: 'card:Morph -> hook:shot', subTag: 'creates-or-changes' });
  });
});

describe('causal negative controls (each must be rejected)', () => {
  it('same piece without a shared move: a pawn that FirewallB touched earlier double-steps later', () => {
    const { sc, items } = stored('hook:firstDoubleStep|card:FirewallB');
    const v = verdict(sc, items);
    expect(v.covered).toBe(false);
    expect(has(v, 'intercept card:FirewallB -> hook:firstDoubleStep: no move of Y\'s act changes')).toBe(true);
    expect(v.unknown).toBe(true); // the stub has no firstDoubleStep switch: decided in the last block
    expect(has(v, 'card:FirewallB does not act in the move')).toBe(true);
  });

  it('same square only: Ice Wall wards the square that the Freeze power marked; no IceWall move changes', () => {
    const { sc, items } = stored('card:IceWall|power:Freeze');
    const v = verdict(sc, items);
    expect(v).toMatchObject({ covered: false, class: null, unknown: false });
  });

  it('availability only: Strike\'s off switch removes only its own unplayed moves', () => {
    const { sc, items } = stored('hook:promotes|card:Strike');
    const ply = testPly(sc);
    const i = intercept(api, ply, detectorOf(api, { factor: 'card', id: 'Strike' }), sc.rules)!;
    expect(i.onlyOn.length).toBeGreaterThan(0);
    expect(i.onlyOn.every(m => playedCard(api, m) === 'Strike')).toBe(true);
    expect(i.onlyOff.length + (i.resultDiffers ? 1 : 0)).toBe(0);
    const v = verdict(sc, items);
    expect(v.covered).toBe(false);
    expect(has(v, 'intercept card:Strike -> hook:promotes: no move of Y\'s act changes')).toBe(true);
  });

  it('position-level change outside Y\'s act: noKingCapture is active by position, the Freeze move does not touch it', () => {
    const { sc, items } = stored('hook:noKingCapture|card:Freeze');
    const v = verdict(sc, items);
    expect(v).toMatchObject({ covered: false, class: null, unknown: false });
    expect(has(v, 'intercept hook:noKingCapture -> card:Freeze: no move of Y\'s act changes')).toBe(true);
  });

  it('position-level change outside Y\'s act: a result that differs only off the move\'s squares is outside the act', () => {
    api.setRules({});
    const before = api.fromFen('4k3/8/8/8/8/8/P7/4K3 w - - 0 1'), offBefore = api.fromFen('4k2n/8/8/8/8/8/P7/4K3 w - - 0 1');
    const m = findLegal(api.legalMoves(before), { from: 8, to: 16, captures: [] })!;
    const after = api.makeMove(before, m), offAfter = api.makeMove(offBefore, m);
    expect(differsInAct(m, before, after, offBefore, offAfter, after)).toEqual({ inAct: false, outside: ['sq63'] });
    const other = api.fromFen('4k3/8/8/8/8/8/8/4K3 w - - 0 1');
    expect(differsInAct(m, before, after, before, other, after).inAct).toBe(true);
  });

  it('third-card effects: a promotion that needs the drawn Haste, and a Burn move that lends a templar step', () => {
    const g = stored('hook:promotes|card:Growth');
    const vg = verdict(g.sc, g.items);
    expect(vg.covered).toBe(false);
    expect(has(vg, 'intercept card:Growth -> hook:promotes: no move of Y\'s act changes')).toBe(true);
    const b = stored('hook:zoneMode|card:Burn');
    const vb = verdict(b.sc, b.items);
    expect(vb.covered).toBe(false);
    expect(has(vb, 'co-move: the move plays a third card')).toBe(true);
  });

  it('own-tag co-move posing as intercept: Haste off removes a Haste promotion, which carries the card itself', () => {
    const sc = built(OWN_TAG_LINE.rules, OWN_TAG_LINE.fen, OWN_TAG_LINE.lans);
    const v = verdict(sc, items('hook:promotes|card:Haste'));
    expect(v.covered).toBe(false);
    expect(has(v, 'intercept card:Haste -> hook:promotes: own-tag')).toBe(true);
  });

  it('relocation only: the HolyLight knight step that FirewallB later swaps is reported apart, not covered', () => {
    const { sc, items } = stored('card:FirewallB|power:HolyLight');
    const v = verdict(sc, items);
    expect(v).toMatchObject({ covered: false, class: 'sequence', subTag: 'relocates', direction: 'power:HolyLight -> card:FirewallB' });
  });

  it('broken prefix: a substitute for the Growth draw makes the later prefix ply illegal', () => {
    const { sc, items } = stored('hook:selfRemove|card:Growth');
    const v = verdict(sc, items);
    expect(v.covered).toBe(false);
    expect(has(v, 'sequence card:Growth -> hook:selfRemove: broken-prefix')).toBe(true);
  });

  it('seeded start: a co-move from a start with a mark is graded but not covered', () => {
    const { sc, items } = stored('hook:promotes|card:Haste');
    const v = verdict({ ...sc, fen: `${sc.fen} ma8w` }, items);
    expect(v).toMatchObject({ covered: false, class: 'co-move', seeded: true });
    expect(has(v, 'seeded: mark')).toBe(true);
  });

  it('tempo only: a turn-keeping GrowthB before a promotion is no cause (omit reading); the literal reading accepts it', () => {
    const { sc, items } = stored('hook:promotes|card:GrowthB', '!G+ a7-a8=Q');
    expect(verdict(sc, items).covered).toBe(false);
    const literal = verdict(sc, items, { holdReading: 'literal' });
    expect(literal).toMatchObject({ covered: true, class: 'sequence' });
  });

  it('truncated fan-out is unknown, never covered', () => {
    const sc = built(MORPH_LINE.rules, MORPH_LINE.fen, MORPH_LINE.lans);
    const v = verdict(sc, items('hook:shot|card:Morph'), { maxSubstitutes: 2 });
    expect(v).toMatchObject({ covered: false, class: null, unknown: true });
    expect(has(v, 'truncated')).toBe(true);
  });
});

describe('causal controls with the real hook switch (hook-off.ts)', () => {
  let real: HookOffProvider;
  beforeAll(async () => {
    real = await realHookOff();
  }, 120_000);

  it('rejects every negative control with both directions decided', () => {
    const bad: string[] = [];
    for (const [name, make] of NEGATIVES) {
      const { sc, items } = make();
      const v = causalVerdict(api, sc, items[0], items[1], { hookOff: real });
      if (v.covered || v.unknown) bad.push(`${name}: ${JSON.stringify(v)}`);
    }
    expect(bad).toEqual([]);
  });

  it('own tag through a move hook: with promotes off, the stripped twin of the Haste promotion is no block', () => {
    const sc = built(OWN_TAG_LINE.rules, OWN_TAG_LINE.fen, OWN_TAG_LINE.lans);
    const v = causalVerdict(api, sc, items('hook:promotes|card:Haste')[0], items('hook:promotes|card:Haste')[1], { hookOff: real });
    expect(v.covered).toBe(false);
    expect(has(v, 'intercept hook:promotes -> card:Haste: own-tag')).toBe(true);
  });

  it('keeps the positive controls covered', () => {
    for (const pair of ['hook:promotes|card:Haste', 'hook:promotes|card:Freeze', 'hook:noKingCapture|card:Rage']) {
      const { sc, items } = stored(pair);
      expect(causalVerdict(api, sc, items[0], items[1], { hookOff: real }).covered).toBe(true);
    }
    const sc = built(MORPH_LINE.rules, MORPH_LINE.fen, MORPH_LINE.lans);
    expect(causalVerdict(api, sc, items('hook:shot|card:Morph')[0], items('hook:shot|card:Morph')[1], { hookOff: real }).covered).toBe(true);
  });
});

describe('causal parts', () => {
  it('seededStart reads every draft field and lists the others apart', () => {
    const base = '4k3/8/8/8/3N4/8/8/4K3 w - - 0 1';
    api.setRules({});
    expect(seededStart(api, base)).toEqual({ seeded: false, fields: [], extra: [] });
    const cases: [string, string][] = [['md4b', 'mark'], ['d1.0', 'drawn'], ['f', 'free'], ['hd4', 'haste'], ['hd4r', 'haste'], ['yHaste.', 'last'], ['u1.0', 'used']];
    for (const [token, field] of cases) expect(seededStart(api, `${base} ${token}`).fields).toEqual([field]);
    expect(seededStart(api, '4k3/8/8/8/3H4/8/8/4K3 w - - 0 1').fields).toEqual(['spent-piece']);
    expect(seededStart(api, `${base} lN`)).toEqual({ seeded: false, fields: [], extra: ['lost'] });
    expect(seededStart(api, '4k3/8/8/8/3N4/8/8/4K3 w - - 0 1', { ply: 5 }).extra).toEqual(['ply']);
  });

  it('a restriction hook never acts at move level, even in check', () => {
    const { sc } = stored('hook:royal|card:Strike');
    const ply = testPly(sc);
    for (const h of ['royal', 'noKingCapture', 'immune', 'noCapture', 'onePerArmy', 'nextToKing']) expect(actsAtMoveLevel(api, ply, detectorOf(api, { factor: 'hook', id: h }))).toBe(false);
  });

  it('times the verdicts over every stored witness', () => {
    const time = (f: (sc: CausalScenario, it: [ItemRef, ItemRef]) => CausalVerdict): { median: number; p95: number; max: number; covered: number } => {
      const t: number[] = [];
      let covered = 0;
      for (const w of WITNESSES) {
        const sc = fromWitness(w.scenario, w.plyIndex);
        const t0 = performance.now();
        if (f(sc, w.items).covered) covered++;
        t.push(performance.now() - t0);
      }
      t.sort((a, b) => a - b);
      return { median: t[t.length >> 1], p95: t[Math.floor(t.length * 0.95)], max: t[t.length - 1], covered };
    };
    const single = time((sc, it) => singlePlyVerdict(api, sc, it[0], it[1], { hookOff }));
    const full = time((sc, it) => causalVerdict(api, sc, it[0], it[1], { hookOff }));
    console.log(`causal timing over ${WITNESSES.length} witnesses (ms): single-ply ${JSON.stringify(single)}; full ${JSON.stringify(full)}`);
    expect(single.median).toBeLessThan(5);
  }, 120_000);
});
