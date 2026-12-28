/**
 * The controls of the causal test core (causal.ts, SPEC 14 draft 2). Each rule of the rework has at
 * least one positive and one negative control on a real engine position (a stored witness or a line
 * built from LAN in causal-probes.ts). The hook switch is the real one (hook-off.ts through
 * `realHookOff`); one control injects a switch that removes nothing, to show the co-move control.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { loadEngine } from './bundle';
import {
  causalVerdict, differsInAct, fromWitness, realHookOff, seededStart, sequenceState, singlePlyVerdict,
  type CausalScenario, type CausalVerdict, type HookOffProvider,
} from './causal';
import { CONTROLS, PROBES, buildScenario } from './causal-probes';
import { loadCausalStores } from './causal-store';
import { CP_BASE } from './causal-setups-cp';
import { pairOfId, readWitnesses } from './witness-store';
import { findLegal, scenarioStart, type Api, type ItemRef, type Ply } from './types';

let api: Api;
let hookOff: HookOffProvider;
beforeAll(async () => {
  api = (await loadEngine()).api;
  hookOff = await realHookOff();
}, 120_000);

const WITNESSES = readWitnesses();

/** The causal scenario and items of a stored witness (by pair id and executed LAN line). */
function stored(pair: string, lan?: string): { sc: CausalScenario; items: [ItemRef, ItemRef] } {
  const w = WITNESSES.find(x => x.pair === pair && (!lan || x.lan.join(' ') === lan));
  if (!w) throw new Error(`no stored witness ${pair}`);
  return { sc: fromWitness(w.scenario, w.plyIndex), items: w.items };
}

const items = (pair: string): [ItemRef, ItemRef] => pairOfId(pair).items;
const verdict = (sc: CausalScenario, it: [ItemRef, ItemRef], provider: HookOffProvider = hookOff): CausalVerdict => causalVerdict(api, sc, it[0], it[1], { hookOff: provider });
const built = (c: { rules: CausalScenario['rules']; fen: string; lans: string[] }): CausalScenario => buildScenario(api, c.rules, c.fen, c.lans);
const has = (v: CausalVerdict, text: string): boolean => v.reasons.some(r => r.includes(text));
const hitsWith = (v: CausalVerdict, dir: string, tag?: string) => v.hits.filter(h => h.direction === dir && (!tag || h.tags.includes(tag)));

describe('14.2 seeded start: en passant square, spent piece, reserve', () => {
  it('reads each play-made field of the start', () => {
    const base = '4k3/8/8/8/3N4/8/8/4K3 w - - 0 1';
    api.setRules({});
    expect(seededStart(api, base)).toEqual({ seeded: false, fields: [], extra: [] });
    expect(seededStart(api, `${base} lN`)).toEqual({ seeded: true, fields: ['lost'], extra: [] });
    // The engine reads the en passant field only under classic chess rules.
    api.setRules({ classicChess: true });
    expect(seededStart(api, '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1').fields).toEqual(['ep']);
    expect(seededStart(api, '4k3/8/8/3pP3/8/8/8/4K3 w - - 0 1').seeded).toBe(false);
    api.setRules({});
    expect(seededStart(api, '4k3/8/8/8/3H4/8/8/4K3 w - - 0 1').fields).toEqual(['spent-piece']);
    for (const [token, field] of [['md4b', 'mark'], ['d1.0', 'drawn'], ['f', 'free'], ['hd4', 'haste'], ['yHaste.', 'last'], ['u1.0', 'used']]) {
      expect(seededStart(api, `${base} ${token}`).fields).toEqual([field]);
    }
  });

  it('negative: a stored co-move from a start with a reserve keeps its class and is not covered', () => {
    const { sc, items: it } = stored('card:Salvation|power:Mercy');
    const v = verdict(sc, it);
    expect(v).toMatchObject({ covered: false, class: 'co-move', seeded: true });
    expect(has(v, 'seeded: lost')).toBe(true);
  });

  it('positive: the same kind of co-move from a clean start is covered', () => {
    const { sc, items: it } = stored('hook:promotes|card:Haste');
    expect(verdict(sc, it)).toMatchObject({ covered: true, class: 'co-move', direction: 'both', seeded: false, defects: [] });
  });
});

describe('14.5 limit 1: own-tag', () => {
  it('negative: Haste off removes a Haste promotion that carries the card itself', () => {
    const v = verdict(built(CONTROLS.ownTag), items('hook:promotes|card:Haste'));
    expect(v.covered).toBe(false);
    expect(hitsWith(v, 'card:Haste -> hook:promotes', 'own-tag').length).toBeGreaterThan(0);
    expect(hitsWith(v, 'hook:promotes -> card:Haste', 'own-tag').length).toBeGreaterThan(0);
    expect(v.hits.every(h => !h.counts)).toBe(true);
  });

  it('positive: the Freeze mark blocks a promotion in which Freeze does not act', () => {
    const { sc, items: it } = stored('hook:promotes|card:Freeze');
    const v = verdict(sc, it);
    expect(v).toMatchObject({ covered: true, class: 'intercept', direction: 'card:Freeze -> hook:promotes' });
    expect(v.tags).not.toContain('own-tag');
  });
});

describe('14.5 limit 2: twin', () => {
  it('negative: zoneMode off lets the Strike copy of the templar move appear; the plain move had the same board effect', () => {
    const { sc, items: it } = stored('hook:zoneMode|card:Strike');
    const v = verdict(sc, it);
    expect(v).toMatchObject({ covered: false, class: 'intercept' });
    expect(v.tags).toContain('twin');
  });

  it('positive: immune off lets a Vault capture of a guard appear; no move of the same shape exists with immunity on', () => {
    const { sc, items: it } = stored('hook:immune|card:Vault');
    const v = verdict(sc, it);
    expect(v).toMatchObject({ covered: true, class: 'intercept', direction: 'hook:immune -> card:Vault', tags: [] });
  });
});

describe('14.5 limit 3: via-royal, tested by the mediator (pseudo-legal in both worlds)', () => {
  it('a pin by a non-royal X (a Leap ray over the own pawn) is via-royal and blocked', () => {
    const sc = built(CONTROLS.pinByLeap);
    const v = verdict(sc, items('card:Flight|power:Leap'));
    expect(v).toMatchObject({ covered: false, class: 'intercept', direction: 'power:Leap -> card:Flight' });
    expect(v.tags).toEqual(['via-royal']);
  });

  it('the same pin counts for the royal pair', () => {
    const v = verdict(built(CONTROLS.pinByLeap), items('hook:royal|card:Flight'));
    expect(v).toMatchObject({ covered: true, class: 'intercept', direction: 'hook:royal -> card:Flight', tags: ['via-royal'] });
  });

  it('a check by a non-royal X (DeathTouch reach) is via-royal and blocked', () => {
    const { sc, items: it } = stored('hook:promotes|power:DeathTouch');
    const v = verdict(sc, it);
    expect(v).toMatchObject({ covered: false, class: 'intercept', direction: 'power:DeathTouch -> hook:promotes' });
    expect(v.tags).toEqual(['via-royal']);
  });

  it('the same check counts for the royal pair (royal as Y: its rejection of the promotion changes)', () => {
    const { sc } = stored('hook:promotes|power:DeathTouch');
    const v = verdict(sc, items('hook:royal|power:DeathTouch'));
    expect(v).toMatchObject({ covered: true, class: 'intercept', direction: 'power:DeathTouch -> hook:royal', tags: ['via-royal'] });
    expect(v.hits.find(h => h.counts)?.path).toBe('rejected-on');
  });

  it('noKingCapture off makes paladins check: the Rage king step changes only through king safety (blocked)', () => {
    const { sc, items: it } = stored('hook:noKingCapture|card:Rage');
    const v = verdict(sc, it);
    expect(v).toMatchObject({ covered: false, class: 'intercept', tags: ['via-royal'] });
  });
});

describe('repair a: via-royal holds for every class (an always-on power that acts only through king safety)', () => {
  // Holy Light keeps the White king safe on g2 beside the h3 pawn; without it the swap is pseudo-legal and illegal.
  const sc: CausalScenario = {
    rules: { hands: [[], []], kings: [{ king: 'Spirit', power: 'HolyLight' }, null] },
    fen: '7k/8/8/8/8/7p/6M1/7K w - - 0 1', prefix: [], test: { from: 14, to: 7, swap: true, captures: [] },
  };

  it('negative: the co-move of swap and Holy Light passes only through king safety: tagged via-royal, not covered', () => {
    const v = verdict(sc, items('hook:swap|power:HolyLight'));
    expect(v.covered).toBe(false);
    const cm = v.hits.find(h => h.class === 'co-move')!;
    expect(cm).toMatchObject({ counts: false });
    expect(cm.tags).toContain('via-royal');
    expect(v.hits.some(h => h.counts)).toBe(false);
  });

  it('positive: the same king-safety act counts for the royal pair (royal off, Holy Light loses its act)', () => {
    const v = verdict(sc, items('hook:royal|power:HolyLight'));
    expect(v).toMatchObject({ covered: true, class: 'intercept', direction: 'hook:royal -> power:HolyLight', tags: ['via-royal'] });
  });

  it('positive: an always-on power that acts in the move itself (Death Touch with a Rage move) stays a counting co-move', () => {
    const { sc: w, items: it } = stored('card:Rage|power:DeathTouch');
    expect(verdict(w, it)).toMatchObject({ covered: true, class: 'co-move', tags: [] });
  });
});

describe('repair b: a hidden twin (the other-world copy is illegal only by king safety)', () => {
  const rules = { hands: [[], []], kings: [{ king: 'Flame', power: 'Strike' }, { king: 'Flame', power: 'Strike' }], strikeCaptures: true, strikePawns: false } as CausalScenario['rules'];
  const sc: CausalScenario = { rules, fen: '6K1/8/8/3t1l1k/2QT4/5M2/3t4/8 w - - 0 1', prefix: [], test: { from: 26, to: 35, captures: [35] } };

  it('negative: zoneMode off lets Strike offer Td4-f4!; the home copy Td4-f4 is pseudo-legal and illegal by a check: twin, not covered', () => {
    const v = verdict(sc, items('hook:zoneMode|power:Strike'));
    expect(v.covered).toBe(false);
    const td = v.hits.filter(h => h.lan === 'Td4-f4!');
    expect(td.length).toBeGreaterThan(0);
    expect(td.every(h => h.tags.includes('twin') && !h.counts)).toBe(true);
  });

  it('positive: a move with no copy of its shape in the other world, legal or pseudo-legal, stays untagged (immune x Vault)', () => {
    const { sc: w, items: it } = stored('hook:immune|card:Vault');
    expect(verdict(w, it)).toMatchObject({ covered: true, class: 'intercept', direction: 'hook:immune -> card:Vault', tags: [] });
  });

  it('positive: a move that is itself pseudo-legal in both worlds stays via-royal and counts for royal (royal x Rally)', () => {
    const { sc: w, items: it } = stored('hook:royal|card:Rally');
    expect(verdict(w, it)).toMatchObject({ covered: true, class: 'intercept', direction: 'hook:royal -> card:Rally', tags: ['via-royal'] });
  });
});

describe('repair c: only a mark tag writes a mark, and only in the mover\'s slot', () => {
  const plyOf = (sc: CausalScenario, k: number): Ply => {
    api.setRules(JSON.parse(JSON.stringify(sc.rules)));
    let pos = scenarioStart(api, sc);
    const moves = [...sc.prefix, sc.test];
    for (let i = 0; i < k; i++) pos = api.makeMove(pos, findLegal(api.legalMoves(pos), moves[i])!);
    const legalBefore = api.legalMoves(pos), move = findLegal(legalBefore, moves[k])!;
    return { index: k, before: pos, move, after: api.makeMove(pos, move), legalBefore };
  };
  // The ward on the knight follows it when Flight moves the knight.
  const ward = (): CausalScenario => built({ rules: { hands: [['IceWall', 'Flight'], []], kings: [null, null], markTurns: 2 }, fen: '7k/8/8/8/8/8/8/N3K3 w - - 0 1', lans: ['!W:a1', 'Kh8-g8', 'Na1~b3'] });

  it('negative: a Flight of a warded knight moves the ward; S holds no mark', () => {
    const sc = ward();
    const s = sequenceState(api, plyOf(sc, 2));
    expect(s.created.some(p => p.kind === 'field' && p.field === 'marks')).toBe(false);
  });

  it('positive: the Ice Wall ply sets the ward in the mover\'s slot', () => {
    const s = sequenceState(api, plyOf(ward(), 0));
    expect(s.created).toEqual([{ kind: 'field', field: 'marks', slot: 0, back: undefined }]);
  });

  it('negative: a Flight while the opponent\'s two-turn ward counts down is no sequence hit (card Flight, power Ice Wall)', () => {
    const rules = { ...CP_BASE, hands: [['Flight'], []], kings: [null, { king: 'Frost', power: 'IceWall' }], markTurns: 2 } as CausalScenario['rules'];
    const sc = built({ rules, fen: '2R2r1g/8/6n1/7P/1a1Q4/Q7/8/1K5k b - - 0 1', lans: ['!W:f8', 'Ab4-c5', 'Qd4~f2', '!W:c5'] });
    const v = verdict(sc, items('card:Flight|power:IceWall'));
    expect(v.covered).toBe(false);
    expect(v.hits.some(h => h.class === 'sequence' && h.direction === 'card:Flight -> power:IceWall')).toBe(false);
  });

  // Further repairs of the same kind: rewritten() and putBack() of a mark slot.
  const seqReasons = (rules: CausalScenario['rules'], fen: string, lans: string[]): string[] =>
    verdict(built({ rules, fen, lans }), items('hook:jumpsFriends|card:IceWall')).reasons.filter(r => r.startsWith('sequence card:IceWall'));

  it('negative (rewritten): a later Flight that only carries the ward along does not rewrite S', () => {
    const r = seqReasons({ hands: [['IceWall', 'Flight'], []], kings: [null, null], markTurns: 2 }, '7k/8/8/8/8/8/8/N3K3 w - - 0 1', ['!W:a1', 'Kh8-g8', 'Na1~b3', 'Kg8-h8']);
    expect(r.some(x => x.includes('rewritten'))).toBe(false);
    expect(r.some(x => x.includes('X acts at ply 0 (creates-or-changes)'))).toBe(true);
  });

  it('negative (putBack): a ward that has ended is not put back, so an older mark of the slot does not come back', () => {
    // Freeze on h7 (two turns), then the Ice Wall ward replaces it; the ward ends before the test ply.
    const r = seqReasons({ hands: [['Freeze', 'IceWall'], []], kings: [null, null], markTurns: 2 }, '7k/7p/8/8/8/8/8/N3K3 w - - 0 1', ['!F:h7', 'Kh8-g8', '!W:a1', 'Kg8-f8', 'Ke1-d1', 'Kf8-e8', 'Na1-b3']);
    expect(r).toEqual(['sequence card:IceWall -> hook:jumpsFriends: putting S back changes nothing at the test position']);
  });

  it('positive (putBack): a ward that still lives at the test ply is put back', () => {
    const r = seqReasons({ hands: [['IceWall'], []], kings: [null, null], markTurns: 2 }, '7k/8/8/8/8/8/8/N3K3 w - - 0 1', ['!W:a1', 'Kh8-g8', 'Na1-b3']);
    expect(r.some(x => x.includes('changes nothing'))).toBe(false);
    expect(r.some(x => x.includes('X acts at ply 0 (creates-or-changes)'))).toBe(true);
  });

  it('positive: a sequence through a mark that a mark tag set still counts (Ice Wall card ward blocks a Death Touch capture)', () => {
    const { sc: w, items: it } = stored('card:IceWall|power:DeathTouch');
    expect(verdict(w, it).covered).toBe(true);
  });
});

describe('repair d: the switch limits of hook-off.ts act inside the verdict', () => {
  const base = (): { sc: CausalScenario; it: [ItemRef, ItemRef] } => { const w = stored('hook:firstDoubleStep|card:Haste'); return { sc: w.sc, it: w.items }; };

  it('positive: the Haste copy of a start-rank double step is a counting co-move', () => {
    const { sc, it } = base();
    expect(verdict(sc, it)).toMatchObject({ covered: true, class: 'co-move', unknown: false });
  });

  it('negative: beside an always-on March king the firstDoubleStep switch cannot speak: unknown, hit tagged switch-limit', () => {
    const { sc, it } = base();
    const withMarch: CausalScenario = { ...sc, rules: { ...sc.rules, kings: [{ king: 'Mud', power: 'March' }, null], marchUses: 0 } };
    const v = verdict(withMarch, it);
    expect(v).toMatchObject({ covered: false, unknown: true });
    expect(v.hits.find(h => h.class === 'co-move')?.tags).toContain('switch-limit');
    expect(has(v, 'firstDoubleStep switch, coupled')).toBe(true);
  });
});

describe('14.4 / 14.5: a restriction hook as Y', () => {
  it('positive: royal with DeathTouch: the reach makes royal reject the king step Kg4-f4', () => {
    // The launch reading (KD-2026-12-27-NEAR): only the second square forward reaches f4 from f2.
    const rules = { kings: [null, { king: 'Shadow', power: 'DeathTouch' }] as CausalScenario['rules']['kings'], deathTouchReach: true, deathTouchReachOrtho: true, deathTouchReachForwardBack: true };
    const v = verdict(built({ rules, fen: '8/6r1/8/5pR1/6K1/8/5k2/8 w - - 0 1', lans: ['Kg4-h4'] }), items('hook:royal|power:DeathTouch'));
    expect(v).toMatchObject({ covered: true, class: 'intercept', direction: 'power:DeathTouch -> hook:royal' });
    expect(has(v, 'rejected-on Kg4-f4')).toBe(true);
  });

  it('negative: immune with DeathTouch: the DeathTouch king may take the guard either way; DeathTouch off changes no rejection of immune', () => {
    const { sc, items: it } = stored('hook:immune|power:DeathTouch');
    const v = verdict(sc, it);
    expect(v).toMatchObject({ covered: false, class: null, unknown: false });
    expect(has(v, "intercept power:DeathTouch -> hook:immune: no move of Y's act changes")).toBe(true);
  });
});

describe('14.5 standing and limit 4: third-card', () => {
  it('positive: a ward from the IceWall card two plies back blocks a DeathTouch capture (standing counts)', () => {
    const { sc, items: it } = stored('card:IceWall|power:DeathTouch');
    const v = verdict(sc, it);
    expect(v).toMatchObject({ covered: true, class: 'intercept', direction: 'card:IceWall -> power:DeathTouch' });
    expect(v.tags).toEqual(['standing']);
  });

  it('negative: Rescue renewed a Freeze mark; the cleared mark carries the Freeze card (third-card)', () => {
    const { sc, items: it } = stored('card:Rescue|power:Haste');
    const v = verdict(sc, it);
    expect(v.covered).toBe(false);
    expect(v.tags).toEqual(expect.arrayContaining(['standing', 'third-card']));
    expect(v.hits.every(h => h.tags.includes('third-card'))).toBe(true);
  });

  it('negative: MirrorB copied Freeze onto the knight; the cleared mark carries the copied Freeze card (third-card)', () => {
    const { sc, items: it } = stored('card:MirrorB|power:Strike');
    const v = verdict(sc, it);
    expect(v.covered).toBe(false);
    expect(v.hits.every(h => h.tags.includes('third-card'))).toBe(true);
  });
});

describe('14.5 limit 5: position-level', () => {
  it('negative: a result that differs only off the move\'s squares is outside the act; positive: a difference on them is inside', () => {
    api.setRules({});
    const before = api.fromFen('4k3/8/8/8/8/8/P7/4K3 w - - 0 1'), offBefore = api.fromFen('4k2n/8/8/8/8/8/P7/4K3 w - - 0 1');
    const m = findLegal(api.legalMoves(before), { from: 8, to: 16, captures: [] })!;
    const after = api.makeMove(before, m), offAfter = api.makeMove(offBefore, m);
    expect(differsInAct(m, before, after, offBefore, offAfter, after)).toEqual({ inAct: false, outside: ['sq63'] });
    const other = api.fromFen('4k3/8/8/8/8/8/8/4K3 w - - 0 1');
    expect(differsInAct(m, before, after, before, other, after).inAct).toBe(true);
  });
});

describe('14.5 limit 6: tempo', () => {
  it('negative: Haste off ends the follow-up; a second pawn may then promote, which comes only from who is to move', () => {
    const v = verdict(built(CONTROLS.hasteFollowUp), items('hook:promotes|card:Haste'));
    expect(v.covered).toBe(false);
    const tempo = hitsWith(v, 'card:Haste -> hook:promotes', 'tempo');
    expect(tempo.map(h => h.lan)).toContain('g7-g8=Q');
    expect(hitsWith(v, 'card:Haste -> hook:promotes').filter(h => h.class === 'intercept').every(h => h.tags.includes('tempo'))).toBe(true);
  });

  it('positive: a standing mark cleared with no move-right token still counts (no tempo tag)', () => {
    const { sc, items: it } = stored('hook:promotes|card:Freeze');
    const v = verdict(sc, it);
    expect(v.covered).toBe(true);
    expect(v.tags).not.toContain('tempo');
  });
});

describe('14.5 sequence (replaces the substitute-move test)', () => {
  it('positive: Morph makes the archer that then shoots (creates-or-changes)', () => {
    const v = verdict(built(CONTROLS.morph), items('hook:shot|card:Morph'));
    expect(v).toMatchObject({ covered: true, class: 'sequence', direction: 'card:Morph -> hook:shot', subTag: 'creates-or-changes' });
  });

  it('negative: a relocation only (Flight moves the beast that then chains) is reported apart', () => {
    const p = PROBES[1];
    const v = verdict(buildScenario(api, p.rules, p.fen, p.lans), items(p.pair));
    expect(v).toMatchObject({ covered: false, class: 'sequence', subTag: 'relocates', direction: 'card:Flight -> hook:chain' });
  });

  it('negative: S rewritten by a later prefix ply (Rescue renews the Freeze mark) gives no sequence hit for Freeze', () => {
    const { sc } = stored('hook:promotes|card:Rescue');
    const v = verdict(sc, items('hook:promotes|card:Freeze'));
    expect(has(v, 'sequence card:Freeze -> hook:promotes: S of ply 0 is rewritten at ply 3')).toBe(true);
    expect(v.hits.some(h => h.class === 'sequence')).toBe(false);
  });

  it('mixed S: a promotion puts back only the created part (the queen becomes a pawn on a8); the vacated a7 is relocation', () => {
    api.setRules({});
    const before = api.fromFen('7k/P7/8/8/8/8/8/4K3 w - - 0 1');
    const m = api.legalMoves(before).find(x => api.toLan(before, x) === 'a7-a8=Q')!;
    const ply: Ply = { index: 0, before, move: m, after: api.makeMove(before, m), legalBefore: [] };
    const s = sequenceState(api, ply);
    expect(s.created).toEqual([{ kind: 'sq', sq: 56, back: before.board[48] }]);
    expect(s.relocated).toEqual([{ kind: 'sq', sq: 48, back: before.board[48] }]);
    const plain = api.legalMoves(before).find(x => api.toLan(before, x) === 'Ke1-e2')!;
    const s2 = sequenceState(api, { index: 0, before, move: plain, after: api.makeMove(before, plain), legalBefore: [] });
    expect(s2.created).toEqual([]);
  });
});

describe('14.5 co-move control', () => {
  it('positive: every stored co-move loses each item\'s act in that item\'s off world', () => {
    const { sc, items: it } = stored('hook:promotes|card:Haste');
    expect(verdict(sc, it).defects).toEqual([]);
  });

  it('negative: a hook switch that removes nothing keeps the hook\'s act: unknown, with the defect named', () => {
    const { sc, items: it } = stored('hook:promotes|card:Haste');
    const inert: HookOffProvider = h => (h === 'promotes' ? { api } : hookOff(h));
    const v = verdict(sc, it, inert);
    expect(v).toMatchObject({ covered: false, class: 'co-move', unknown: true });
    expect(v.defects.some(d => d.includes('with hook:promotes off') && d.includes('still acts'))).toBe(true);
  });
});

describe('14.3 swap off also removes king swaps', () => {
  it('negative: a change of a king swap does not count for swap', () => {
    const v = verdict(built(CONTROLS.kingSwapHaste), items('hook:swap|card:Haste'));
    const ks = hitsWith(v, 'hook:swap -> card:Haste', 'king-swap');
    expect(ks.length).toBeGreaterThan(0);
    expect(ks.every(h => !h.counts)).toBe(true);
  });

  it('positive: a change of a swap with another piece carries no king-swap tag', () => {
    const { sc, items: it } = stored('hook:swap|card:Haste');
    const v = verdict(sc, it);
    expect(v).toMatchObject({ covered: true, class: 'co-move' });
    const plain = v.hits.filter(h => h.lan === 'Ma8<>a7!H');
    expect(plain.length).toBeGreaterThan(0);
    expect(plain.some(h => h.tags.includes('king-swap'))).toBe(false);
    // The long swap with the e8 king in the same position is tagged.
    expect(v.hits.some(h => h.lan === 'Ma8<>e8!H' && h.tags.includes('king-swap'))).toBe(true);
  });
});

describe('point 9 probes', () => {
  it('jumpsFriends x Haste: a Haste copy of a paladin jump over a friend is a co-move', () => {
    const p = PROBES[0];
    expect(verdict(buildScenario(api, p.rules, p.fen, p.lans), items(p.pair))).toMatchObject({ covered: true, class: 'co-move', defects: [] });
  });

  it('chain x Flight and shot x Leap: only relocations and via-royal hits, none counts', () => {
    for (const p of PROBES.slice(1)) {
      const v = verdict(buildScenario(api, p.rules, p.fen, p.lans), items(p.pair));
      expect(v.covered).toBe(false);
      expect(v.tags.some(t => t === 'relocates' || t === 'via-royal')).toBe(true);
    }
  });
});

describe('repair e: the sequence result follows a created piece that the test move carries (carried byte)', () => {
  // Strike makes a guard capture under guardCaptureLimit 1: the guard lands SPENT on d6 (S). The maester
  // swap then carries the spent guard to e6. The swap does not depend on the SPENT bit.
  const strikeSwap = (): CausalScenario => built({ rules: { guardCaptures: 'any', guardCaptureLimit: 1, hands: [['Strike'], []] }, fen: '7k/8/3nM3/8/8/8/3G4/K7 w - - 0 1', lans: ['Gd2xd6!', 'Kh8-g8', 'Me6<>d6'] });
  const storeRow = (pair: string): CausalScenario => loadCausalStores().find(r => r.pair === pair)!.scenario;

  it('negative: the swap that carries the spent guard is no sequence hit of card:Strike -> hook:swap', () => {
    const v = verdict(strikeSwap(), items('hook:swap|card:Strike'));
    expect(v.covered).toBe(false);
    expect(v.hits.some(h => h.class === 'sequence' && h.direction === 'card:Strike -> hook:swap')).toBe(false);
    expect(has(v, 'sequence card:Strike -> hook:swap: X acts at ply 0 (creates-or-changes); with S put back no move of Y\'s act changes')).toBe(true);
  });

  it('negative: the same carried byte through an ogre shove (card Strike) is no hit either', () => {
    const sc = built({ rules: { guardCaptures: 'any', guardCaptureLimit: 1, hands: [['Strike'], []] }, fen: '7k/8/3nO3/8/8/8/3G4/K7 w - - 0 1', lans: ['Gd2xd6!', 'Kh8-g8', 'Oe6>d6-c6'] });
    expect(verdict(sc, items('hook:shove|card:Strike')).covered).toBe(false);
  });

  it('positive: a swap with a created pawn that exists only with the pawn still counts (swap x Spawn2)', () => {
    const v = verdict(storeRow('hook:swap|card:Spawn2'), items('hook:swap|card:Spawn2'));
    expect(v.covered).toBe(true);
    expect(v.hits.find(h => h.counts)).toMatchObject({ class: 'sequence', direction: 'card:Spawn2 -> hook:swap' });
  });

  it('positive: a test move that takes the created piece is not followed; its result difference still counts (Burn x Sacrifice)', () => {
    const v = causalVerdict(api, storeRow('card:Burn|power:Sacrifice'), ...items('card:Burn|power:Sacrifice'));
    const h = v.hits.find(x => x.counts)!;
    expect(v.covered).toBe(true);
    expect(h).toMatchObject({ class: 'sequence', path: 'result-differs' });
    expect(h.facts?.diff).toEqual(['lost']);
  });
});

describe('causal timing', () => {
  it('times the verdicts over every stored witness', () => {
    const t: number[] = [];
    for (const w of WITNESSES) {
      const sc = fromWitness(w.scenario, w.plyIndex);
      const t0 = performance.now();
      causalVerdict(api, sc, w.items[0], w.items[1], { hookOff });
      t.push(performance.now() - t0);
    }
    t.sort((a, b) => a - b);
    const total = t.reduce((a, b) => a + b, 0);
    console.log(`causal timing over ${t.length} witnesses (ms): median ${t[t.length >> 1].toFixed(2)}, p95 ${t[Math.floor(t.length * 0.95)].toFixed(2)}, max ${t[t.length - 1].toFixed(2)}, total ${total.toFixed(0)}`);
    expect(total).toBeLessThan(60_000);
    // The single-ply verdict stays available.
    const { sc, items: it } = stored('hook:promotes|card:Haste');
    expect(singlePlyVerdict(api, sc, it[0], it[1], { hookOff }).class).toBe('co-move');
    expect(scenarioStart(api, sc)).toBeTruthy();
  }, 120_000);
});
