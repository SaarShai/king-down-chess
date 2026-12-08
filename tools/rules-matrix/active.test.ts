/**
 * The gate of active.ts (SPEC 3.3, 3.4, 9 notes 1 and 3, 12 notes 1 and 2): the normal form, and the
 * verified cases of the scout maps. A Black Freeze removes the shot of a frozen archer (shot
 * intercepted, Freeze intercept); a Haste-tagged maester swap covers swap x Haste in one move; the
 * Sacrifice power beside a quiet Flight card does not meet; a plain king step does not fire royal.
 * Round 3: the three leak cases of stage 2 give "not active" under the commutation test; a Mirror
 * copy, a Rescue renewal and a Sacrifice return stay active; every off switch changes only its item's
 * own fields; and on random walks a spent item is never active by intercept on a plain move.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { Rules } from '../../src/rules/rules';
import type { CardName, KingChoice, PowerName } from '../../src/rules/rules';
import type { GameMode } from '../../src/rules/game-config';
import { activeKinds, intercept, normalForm, pairMeets, sameResult } from './active';
import { loadEngine } from './bundle';
import { cardDetectors, clearStanding, fullRules, heldOf, unplayedCopy } from './detect-cards';
import { HOOK_DETECTORS } from './detect-hooks';
import { POWER_DETECTORS, POWER_NAMES, alwaysOn, kingChoice } from './detect-powers';
import { statusDetectors, type StatusId } from './detect-status';
import { cardFixtures, playFixture, productCards, shapeFixture, shapeOf } from './fixtures-cards';
import { fixtureScenario, type Fixture } from './fixtures-hooks';
import { POWER_FIXTURES, POWER_STATE_FIXTURES } from './fixtures-powers';
import { statusFixtures } from './fixtures-status';
import { ITEM_STEPS, STEPS, itemLayers } from './layers';
import { HOOKS, cards, powers } from './factors';
import { canon, findLegal, scenarioStart, type Api, type Color, type Detector, type Move, type Ply, type Position, type SideContext } from './types';

let api: Api;
beforeAll(async () => { api = (await loadEngine()).api; }, 30_000);

/** Play a fixture line; the fixture's rules stay in force. Returns the plies and the patch. */
function play(f: Fixture): { plies: Ply[]; patch: Partial<Rules> } {
  const s = fixtureScenario(api, f);
  let pos = scenarioStart(api, s);
  const plies: Ply[] = [];
  s.moves.forEach((mj, index) => {
    const legalBefore = api.legalMoves(pos), move = findLegal(legalBefore, mj)!, after = api.makeMove(pos, move);
    plies.push({ index, before: pos, move, after, legalBefore });
    pos = after;
  });
  return { plies, patch: s.rules };
}

const line = (id: string, extra: Partial<Fixture> & Pick<Fixture, 'fen' | 'lan'>): Fixture =>
  ({ id, item: { factor: 'hook', id: 'royal' }, colour: extra.fen.split(' ')[1] === 'w' ? 0 : 1, mode: 'pieces', ply: extra.lan.length - 1, note: id, ...extra });
const ctxOf = (ply: Ply, patch: Partial<Rules>, other?: Detector): SideContext & { other?: Detector } => ({ mover: ply.before.turn, rules: api.RULES, patch, ...(other ? { other } : {}) });
const cardOf = (id: string): Detector => cardDetectors(api).find(d => d.item.id === id)!;

describe('active and covered (SPEC 3.3, 3.4)', () => {
  it('compares results after the normal form of change note 1', () => {
    const base: Position = api.fromFen('4k3/8/8/8/8/8/8/4K3 w - - 0 1');
    const zeros = { ...base, lost: new Array<number>(32).fill(0) };
    expect(sameResult(base, zeros)).toBe(true);
    expect(sameResult(base, { ...base, lost: zeros.lost.map((_, i) => (i === 3 ? 1 : 0)) })).toBe(false);
    expect(sameResult(base, { ...base, last: ['Haste', undefined] })).toBe(true);
    expect(sameResult(base, { ...base, marks: [{ sq: 4, left: 0 }, undefined] })).toBe(true);
    expect(sameResult(base, { ...base, marks: [{ sq: 4 }, undefined] })).toBe(false);
    expect(sameResult(base, { ...base, used: [1, 0] })).toBe(false);
    expect(canon(normalForm({ ...base, marks: [{ sq: 4, left: 0 }, { sq: 60 }] }).marks)).toBe(canon([undefined, { sq: 60 }]));
  });

  it('has layer data for every hook, card and power, with step ids of layers.ts', () => {
    const keys = [...HOOKS.map(h => `hook:${h}`), ...cards(api).map(c => `card:${c}`), ...powers(api).map(p => `power:${p}`)];
    expect(Object.keys(ITEM_STEPS).sort()).toEqual(keys.sort());
    const ids = new Set(STEPS.map(s => s.id));
    for (const [k, steps] of Object.entries(ITEM_STEPS)) for (const s of steps) expect(ids.has(s), `${k}: ${s}`).toBe(true);
    for (const k of keys) if (k !== 'hook:nextToKing') expect(itemLayers(k).length, k).toBeGreaterThan(0);
  });

  it('a Black Freeze removes the shot of a frozen archer: shot is intercepted, Freeze is intercept, and the pair meets', () => {
    const f = line('freeze.archer', { mode: 'powers', kings: [null, kingChoice('Freeze')], fen: 'k7/8/3p4/8/3A4/8/8/K7 b - - 0 1', lan: ['!F:d4', '--', 'Ka1-b1'] });
    const { plies, patch } = play(f);
    const ply = plies[2], shot = HOOK_DETECTORS.shot, freeze = POWER_DETECTORS.Freeze;
    expect(ply.before.turn).toBe(0);
    expect(ply.before.marks?.[1]?.sq).toBe(27);
    expect(activeKinds(api, ply, shot, ctxOf(ply, patch, freeze))).toEqual(['intercepted']);
    expect(activeKinds(api, ply, freeze, ctxOf(ply, patch, shot))).toEqual(['intercept']);
    const i = intercept(api, ply, freeze, patch)!;
    expect(i.onlyOff.map(m => api.toLan(i.pos, m))).toContain('Ad4*d6');
    const meet = pairMeets(api, ply, shot, freeze, { patch });
    expect(meet.met, meet.reason).toBe(true);
    expect(meet.witness).toEqual(['intercepted', 'intercept']);
    expect(meet.reason).toMatch(/intercept test of power:Freeze changes a move of hook:shot/);
    expect(meet.layers).toEqual(expect.arrayContaining(['L2', 'L3']));
    expect(api.RULES.kings[1]?.power).toBe('Freeze');
    // Control: the Freeze on the pawn's neighbour square elsewhere leaves the archer free, so the shot is not intercepted.
    const g = line('freeze.other', { mode: 'powers', kings: [null, kingChoice('Freeze')], fen: 'k7/8/3p4/8/3A4/8/7N/K7 b - - 0 1', lan: ['!F:h2', '--', 'Ka1-b1'] });
    const q = play(g);
    expect(activeKinds(api, q.plies[2], shot, ctxOf(q.plies[2], q.patch, freeze))).toEqual([]);
    api.setRules();
  });

  it('a Haste-tagged maester swap covers swap x Haste by one move', () => {
    const f = line('haste.swap', { mode: 'powers', kings: [kingChoice('Haste'), null], fen: 'k7/8/8/8/8/8/3N4/K2M4 w - - 0 1', lan: ['Md1<>d2!H'] });
    const { plies, patch } = play(f);
    const meet = pairMeets(api, plies[0], HOOK_DETECTORS.swap, POWER_DETECTORS.Haste, { patch });
    expect(meet.met, meet.reason).toBe(true);
    expect(meet.witness).toEqual(['direct', 'direct']);
    expect(meet.reason).toMatch(/same move/);
    expect(meet.layers).toEqual(['L2', 'L3', 'L4']);
    api.setRules();
  });

  it('tags each meet with its clause (SPEC 13 note 2): same-move, intercept-changes, same-piece, position-level', () => {
    // same-move: the Haste-tagged swap; intercept-changes: the Freeze bind of the archer's shot.
    const h = play(line('haste.swap', { mode: 'powers', kings: [kingChoice('Haste'), null], fen: 'k7/8/8/8/8/8/3N4/K2M4 w - - 0 1', lan: ['Md1<>d2!H'] }));
    expect(pairMeets(api, h.plies[0], HOOK_DETECTORS.swap, POWER_DETECTORS.Haste, { patch: h.patch }).clause).toBe('same-move');
    const f = play(line('freeze.archer', { mode: 'powers', kings: [null, kingChoice('Freeze')], fen: 'k7/8/3p4/8/3A4/8/8/K7 b - - 0 1', lan: ['!F:d4', '--', 'Ka1-b1'] }));
    expect(pairMeets(api, f.plies[2], HOOK_DETECTORS.shot, POWER_DETECTORS.Freeze, { patch: f.patch }).clause).toBe('intercept-changes');
    // same-piece (coverage-honesty F1): the shot takes d2, and the only Freeze change is its own unplayed mark on d2.
    const ply = (fen: string, hands: Rules['hands'], pick: (m: Move) => boolean): { ply: Ply; patch: Partial<Rules> } => {
      const patch = rulesOf('cards', [null, null], hands);
      api.setRules(JSON.parse(JSON.stringify(patch)));
      const before = api.fromFen(fen), legalBefore = api.legalMoves(before), move = legalBefore.find(pick)!;
      expect(move, fen).toBeDefined();
      return { ply: { index: 0, before, move, after: api.makeMove(before, move), legalBefore }, patch };
    };
    const shot = ply('4k3/8/8/8/3a4/8/3N4/4K3 b - - 0 1', [[], ['Freeze']], m => m.from === 27 && m.captures.includes(11));
    const m1 = pairMeets(api, shot.ply, HOOK_DETECTORS.shot, cardOf('Freeze'), { patch: shot.patch });
    expect([m1.met, m1.clause]).toEqual([true, 'same-piece']);
    // position-level (coverage-honesty F2): a Spawn drop beside a guard that the immunity shields, and beside a pinned rook.
    const drop = (m: Move) => m.drop !== undefined && m.to === 48 && m.power === 'spawn';
    const immune = ply('4k3/8/8/8/8/7r/8/4K2G b - - 0 1', [[], ['Spawn']], drop);
    const m2 = pairMeets(api, immune.ply, HOOK_DETECTORS.immune, cardOf('Spawn'), { patch: immune.patch });
    expect([m2.met, m2.clause]).toEqual([true, 'position-level']);
    const royal = ply('8/8/7k/7r/8/7R/8/4K3 b - - 0 1', [[], ['Spawn']], drop);
    const m3 = pairMeets(api, royal.ply, HOOK_DETECTORS.royal, cardOf('Spawn'), { patch: royal.patch });
    expect([m3.met, m3.clause]).toEqual([true, 'position-level']);
    // A meet that fails carries no clause.
    expect(pairMeets(api, shot.ply, HOOK_DETECTORS.chain, cardOf('Freeze'), { patch: shot.patch }).clause).toBeUndefined();
    api.setRules();
  });

  it('tags a meet through a card outside the pair as third-card (coverage-honesty F3)', () => {
    // Growth draws a Haste; the Haste copy of the maester swap is a move of a card outside the pair.
    const patch = { ...rulesOf('cards', [null, null], [['Growth'], []]), piles: [['Haste'], []] as Rules['piles'] };
    api.setRules(JSON.parse(JSON.stringify(patch)));
    let pos = api.fromFen('k7/8/8/8/8/8/3N4/K2M4 w - - 0 1');
    pos = api.makeMove(pos, api.legalMoves(pos).find(m => m.power === 'growth')!);
    if (pos.turn === 0) pos = api.makeMove(pos, api.legalMoves(pos).find(m => m.pass) ?? api.legalMoves(pos)[0]);
    pos = api.makeMove(pos, api.legalMoves(pos).find(m => api.typeOf(pos.board[m.from]) === api.K)!);
    const legalBefore = api.legalMoves(pos), move = legalBefore.find(m => m.swap && m.power === 'haste');
    expect(move, 'a Haste-tagged swap from the drawn card').toBeDefined();
    const ply: Ply = { index: 0, before: pos, move: move!, after: api.makeMove(pos, move!), legalBefore };
    const meet = pairMeets(api, ply, HOOK_DETECTORS.swap, cardOf('Growth'), { patch });
    expect([meet.met, meet.clause]).toEqual([true, 'third-card']);
    api.setRules();
  });

  it('the Sacrifice power beside a quiet Flight card does not meet after the normal form', () => {
    const patch0 = api.gameConfig('play').rules('both', [null, kingChoice('Sacrifice')], [['Flight'], []]);
    api.setRules(JSON.parse(JSON.stringify(patch0)) as Partial<Rules>);
    const fen = '4k3/8/8/8/8/8/8/N3K3 w - - 0 1', before = api.fromFen(fen), legal = api.legalMoves(before);
    const flight = legal.find(m => m.power === 'flight')!;
    expect(flight).toBeDefined();
    const f = line('sacrifice.flight', { mode: 'both', kings: [null, kingChoice('Sacrifice')], hands: [['Flight'], []], fen, lan: [api.toLan(before, flight)] });
    const { plies, patch } = play(f);
    const ply = plies[0], card = cardOf('Flight'), sacrifice = POWER_DETECTORS.Sacrifice;
    // The raw result keeps an all-zero reserve that the power alone writes: bookkeeping, not an interaction.
    expect(ply.after.lost?.every(n => n === 0)).toBe(true);
    const i = intercept(api, ply, sacrifice, patch)!;
    expect(i.onlyOn).toEqual([]);
    expect(i.onlyOff).toEqual([]);
    expect(i.stillLegal).toBe(true);
    expect(i.resultDiffers).toBe(false);
    expect(activeKinds(api, ply, card, ctxOf(ply, patch, sacrifice))).toContain('direct');
    expect(activeKinds(api, ply, sacrifice, ctxOf(ply, patch, card))).toEqual([]);
    const meet = pairMeets(api, ply, card, sacrifice, { patch });
    expect(meet.met).toBe(false);
    expect(meet.reason).toMatch(/power:Sacrifice is not active/);
    api.setRules();
  });

  it('a plain king step does not fire royal; a check, a check evasion and a rejected pseudo move do', () => {
    const royal = HOOK_DETECTORS.royal;
    const kinds = (f: Fixture): string[] => { const { plies, patch } = play(f); return activeKinds(api, plies[f.ply], royal, ctxOf(plies[f.ply], patch)); };
    expect(kinds(line('king.step', { fen: 'k7/8/8/8/8/8/8/4K3 w - - 0 1', lan: ['Ke1-e2'] }))).toEqual([]);
    expect(kinds(line('gives.check', { fen: 'k7/8/8/8/8/8/8/4K2R w - - 0 1', lan: ['Rh1-h8'] }))).toEqual(['direct']);
    expect(kinds(line('in.check', { fen: 'k7/8/8/8/8/8/8/K3r3 w - - 0 1', lan: ['Ka1-b2'] }))).toEqual(['direct']);
    expect(kinds(line('pinned', { fen: 'k3r3/8/8/8/8/8/4R3/4K3 w - - 0 1', lan: ['Re2-e5'] }))).toEqual(['direct']);
    api.setRules();
  });

  it('restores the patch after every intercept test, a refused one too', () => {
    const f = line('restore', { mode: 'powers', kings: [kingChoice('Haste'), null], fen: 'k7/8/8/8/8/8/3N4/K2M4 w - - 0 1', lan: ['Md1<>d2!H'] });
    const { plies, patch } = play(f);
    const before = canon(api.RULES);
    // An off switch whose rules setRules refuses: a hand beside the spendable Haste power on one side.
    const refusing: Detector = { item: { factor: 'card', id: 'Spawn' }, direct: () => false, off: (_a, rules, pos) => ({ rules: { ...rules, hands: [['Spawn'], []] }, pos }) };
    const i = intercept(api, plies[0], refusing, patch)!;
    expect(i.refused).toMatch(/hand and the king power/);
    expect(i.active).toBe(false);
    expect(canon(api.RULES)).toBe(before);
    pairMeets(api, plies[0], HOOK_DETECTORS.swap, POWER_DETECTORS.Haste, { patch });
    expect(canon(api.RULES)).toBe(before);
    api.setRules();
  });
});

// --- Round 3 (SPEC 12 notes 1 and 2) ------------------------------------------------------------

/** Play a line under `patch`: each step is a LAN or a predicate on the legal moves (exactly one match). */
function line3(patch: Partial<Rules>, fen: string, steps: (string | ((m: Move, pos: Position) => boolean))[]): Ply[] {
  api.setRules(JSON.parse(JSON.stringify(patch)) as Partial<Rules>);
  let pos = api.fromFen(fen);
  const plies: Ply[] = [];
  steps.forEach((step, index) => {
    const legalBefore = api.legalMoves(pos);
    const hits = legalBefore.filter(m => (typeof step === 'string' ? api.toLan(pos, m) === step : step(m, pos)));
    if (hits.length !== 1) throw new Error(`step ${index}: ${hits.length} matches in ${api.toFen(pos)}: ${legalBefore.map(m => api.toLan(pos, m)).join(' ')}`);
    const after = api.makeMove(pos, hits[0]);
    plies.push({ index, before: pos, move: hits[0], after, legalBefore });
    pos = after;
  });
  return plies;
}

const rulesOf = (mode: GameMode, kings: Rules['kings'], hands: Rules['hands']): Partial<Rules> =>
  JSON.parse(JSON.stringify(api.gameConfig('play').rules(mode, kings, hands))) as Partial<Rules>;
const spawnAt = (sq: string) => (m: Move): boolean => m.power === 'spawn' && api.sqName(m.to) === sq;

describe('the commutation test (SPEC 12 note 1)', () => {
  it('leak 1: Black spends Haste, then White plays a Spawn drop: the spent Haste is not active', () => {
    const patch = rulesOf('both', [null, kingChoice('Haste')], [['Spawn'], []]);
    const plies = line3(patch, 'r3k3/8/8/8/8/8/8/4K3 b - - 0 1', ['Ra8-a4!H', m => !!m.pass, spawnAt('e2')]);
    const ply = plies[2], haste = POWER_DETECTORS.Haste, spawn = cardOf('Spawn');
    expect(ply.before.used).toEqual([0, 1]);
    const i = intercept(api, ply, haste, patch)!;
    expect([i.onlyOn.length, i.onlyOff.length, i.stillLegal, i.resultDiffers, i.active]).toEqual([0, 0, true, false, false]);
    // The old test compared makeMove(off(before), m) with the raw result: the spent use made it differ.
    expect(sameResult(i.offAfter!, ply.after)).toBe(false);
    expect(activeKinds(api, ply, haste, ctxOf(ply, patch, spawn))).toEqual([]);
    expect(pairMeets(api, ply, spawn, haste, { patch }).met).toBe(false);
    api.setRules();
  });

  it('leak 2: a Black Freeze mark with used [0, 1] beside a White Spawn: not active where the mark binds no move', () => {
    const patch = rulesOf('both', [null, kingChoice('Freeze')], [['Spawn'], []]);
    const freeze = POWER_DETECTORS.Freeze, spawn = cardOf('Spawn');
    // The mark holds a blocked pawn: it binds no legal move, and the spent use is the power's own field.
    const plies = line3(patch, '4k3/8/8/8/8/p7/P7/4K3 b - - 0 1', ['!F:a2', 'Ke8-d8', spawnAt('e2')]);
    const ply = plies[2];
    expect(ply.before.used).toEqual([0, 1]);
    expect(ply.before.marks?.[1]?.sq).toBe(8);
    const i = intercept(api, ply, freeze, patch)!;
    expect([i.onlyOn.length, i.onlyOff.length, i.stillLegal, i.resultDiffers, i.active]).toEqual([0, 0, true, false, false]);
    expect(sameResult(i.offAfter!, ply.after)).toBe(false);
    expect(activeKinds(api, ply, freeze, ctxOf(ply, patch, spawn))).toEqual([]);
    expect(pairMeets(api, ply, spawn, freeze, { patch }).met).toBe(false);
    // Control: the mark binds a knight. Freeze is active by the legal set (a real bind), the result
    // commutes, and the pair still does not meet: the bind and the drop touch no common piece or move.
    const q = line3(patch, '4k3/8/8/8/8/8/8/1N2K3 b - - 0 1', ['!F:b1', 'Ke8-d8', spawnAt('e2')])[2];
    const j = intercept(api, q, freeze, patch)!;
    expect(j.onlyOff.length).toBeGreaterThan(0);
    expect([j.stillLegal, j.resultDiffers]).toEqual([true, false]);
    expect(pairMeets(api, q, spawn, freeze, { patch }).met).toBe(false);
    api.setRules();
  });

  it('leak 3: the other side plays a card after a played Flight: the spent Flight power and the played Flight card are not active', () => {
    const patch = rulesOf('both', [kingChoice('Flight'), null], [[], ['Haste']]);
    const plies = line3(patch, 'r3k3/8/8/8/8/8/8/1N2K3 w - - 0 1', ['Nb1~h4', 'Ra8-a4!H']);
    const ply = plies[1], flight = POWER_DETECTORS.Flight, haste = cardOf('Haste');
    expect(ply.before.used).toEqual([1, 0]);
    const i = intercept(api, ply, flight, patch)!;
    expect([i.onlyOn.length, i.onlyOff.length, i.resultDiffers, i.active]).toEqual([0, 0, false, false]);
    expect(sameResult(i.offAfter!, ply.after)).toBe(false);
    expect(pairMeets(api, ply, haste, flight, { patch }).met).toBe(false);
    // The card reading: a White Flight card, played; Black plays its Haste card.
    const cp = productCards(api, [['Flight'], ['Haste']]);
    const c = line3(cp, 'r3k3/8/8/8/8/8/8/1N2K3 w - - 0 1', [m => m.power === 'flight' && api.sqName(m.to) === 'h4', 'Ra8-a4!H'])[1];
    expect(intercept(api, c, cardOf('Flight'), cp)).toBeNull();
    expect(activeKinds(api, c, cardOf('Flight'), ctxOf(c, cp))).toEqual([]);
    api.setRules();
  });

  it('keeps a Mirror copy, a Rescue renewal and a Sacrifice return active through the legal set', () => {
    for (const card of ['Mirror', 'Rescue', 'Sacrifice'] as const) {
      const f = shapeFixture(api, shapeOf(card)!, 0), { plies } = playFixture(api, f), ply = plies[f.fire];
      api.setRules(JSON.parse(JSON.stringify(f.rules)) as Partial<Rules>);
      const i = intercept(api, ply, cardOf(card), f.rules)!;
      expect(i.onlyOn.length, card).toBeGreaterThan(0);
      expect(i.onlyOn.some(m => canon(m) === canon(ply.move)), card).toBe(true);
      expect(activeKinds(api, ply, cardOf(card), ctxOf(ply, f.rules)), card).toContain('intercept');
    }
    const f = POWER_FIXTURES.find(x => x.id === 'Sacrifice')!, { plies, patch } = play(f);
    const i = intercept(api, plies[0], POWER_DETECTORS.Sacrifice, patch)!;
    expect(i.onlyOn.map(m => canon(m))).toContain(canon(plies[0].move));
    api.setRules();
  });

  it('compares a result with the removal applied to it: a spent Sacrifice keeps no reserve on either side of a capture', () => {
    const patch = rulesOf('powers', [kingChoice('Sacrifice'), kingChoice('Strike')], [[], []]);
    const plies = line3(patch, '4k3/8/8/8/3n4/8/4P3/4K3 w - - 0 1 lN', ['!S:e2=N', 'Ke8-d7', m => m.captures.length === 1 && !m.power]);
    const ply = plies[2];
    expect(ply.after.lost?.some(n => n > 0)).toBe(true);
    const i = intercept(api, ply, POWER_DETECTORS.Sacrifice, patch)!;
    expect(i.offAfter?.lost).toBeUndefined();
    expect(i.onAfter?.lost).toBeUndefined();
    expect(i.resultDiffers).toBe(false);
    api.setRules();
  });
});

// --- Own fields (SPEC 12 note 2) ----------------------------------------------------------------

type Field = string;

/**
 * A view of a (rules, position) pair by meaning, field by field. Played bits read as card names: a
 * re-index keeps the names, so a legitimate re-index changes no field. `x` is the removed card: its
 * copies leave every name list. A handless side's `used` entry reads as a king power use count.
 */
function view(rules: Partial<Rules>, pos: Position, x?: CardName): Record<Field, string> {
  const r = fullRules(api, rules), out: Record<Field, string> = {};
  const keep = (n: CardName) => n !== x;
  out.board = canon(Array.from(pos.board, b => b & ~api.SPENT));
  out.spent = canon(Array.from(pos.board, b => b & api.SPENT));
  for (const k of ['turn', 'halfmove', 'ply', 'move', 'free', 'haste', 'rage', 'last', 'lost', 'waiting', 'castle', 'ep'] as const) out[k] = canon(pos[k] ?? null);
  for (const c of [0, 1] as Color[]) {
    out[`mark${c}`] = canon(pos.marks?.[c] ?? null);
    const held = heldOf(r, pos, c), n = r.hands[c].length, u = pos.used?.[c] ?? 0;
    if (!n) { out[`uses${c}`] = String(u); out[`played${c}`] = '[]'; out[`drawnPlayed${c}`] = '[]'; out[`drawn${c}`] = canon(held.filter(keep)); continue; }
    out[`uses${c}`] = '0';
    out[`played${c}`] = canon(held.slice(0, n).filter((y, k) => (u >> k & 1) && keep(y)).sort());
    out[`drawnPlayed${c}`] = canon(held.slice(n).filter((y, k) => (u >> (n + k) & 1) && keep(y)));
    out[`drawn${c}`] = canon(held.slice(n).filter(keep));
  }
  const rest: Record<string, unknown> = { ...r };
  for (const k of ['hands', 'piles', 'kings'] as const) delete rest[k];
  out.rules = canon(rest);
  out.kings0 = canon(r.kings[0]);
  out.kings1 = canon(r.kings[1]);
  out.hands = canon(r.hands.map(h => h.filter(keep)));
  out.piles = canon(r.piles.map(h => h.filter(keep)));
  return out;
}

const MARK_CARDS: readonly string[] = ['Freeze', 'IceWall', 'Firewall', 'Rescue', 'Mirror', 'MirrorB'];
const HOLD_CARDS: readonly string[] = ['Haste', 'Rage', 'RageB', 'Rally', 'Mirror', 'MirrorB'];
const DRAW_CARDS: readonly string[] = ['Growth', 'GrowthB', 'Mirror', 'MirrorB'];
const LOST_CARDS: readonly string[] = ['Sacrifice', 'Salvation', 'Mirror'];

/** The fields an item's off switch may change (its own rule keys and position fields), under the rules in force. */
function ownFields(d: Detector, rules: Partial<Rules>): Set<Field> {
  const id = d.item.id, own = new Set<Field>();
  const both = (f: string) => { own.add(`${f}0`); own.add(`${f}1`); };
  if (d.item.factor === 'power') {
    for (const c of [0, 1]) if (rules.kings?.[c]?.power === id) {
      own.add(`kings${c}`);
      own.add(`uses${c}`);
      if (id === 'Freeze' || id === 'IceWall') { own.add(`mark${c}`); own.add('free'); }
      if (id === 'Haste') own.add('haste');
    }
    if (id === 'Sacrifice') own.add('lost');
  } else if (d.item.factor === 'card') {
    if (MARK_CARDS.includes(id)) { both('mark'); own.add('free'); }
    if (HOLD_CARDS.includes(id)) { own.add('haste'); own.add('rage'); }
    if (DRAW_CARDS.includes(id)) { both('drawn'); both('drawnPlayed'); own.add('free'); }
    if (id === 'Mirror') own.add('last');
    if (LOST_CARDS.includes(id)) own.add('lost');
  } else {
    const map: Partial<Record<StatusId, Field[]>> = {
      halfmoveClock: ['halfmove'], plyCount: ['ply'], moveNumber: ['move'], usedPowers: ['uses0', 'uses1', 'played0', 'played1', 'drawnPlayed0', 'drawnPlayed1'],
      frozen: ['mark0', 'mark1'], warded: ['mark0', 'mark1'], firewalled: ['mark0', 'mark1'], markLeft: ['mark0', 'mark1'], rescueWindow: ['mark0', 'mark1'],
      freeMark: ['free'], hasted: ['haste', 'rage'], raging: ['rage'], rageMust: ['rage'], rallying: ['rage'], lastCard: ['last'],
      drawnCard: ['drawn0', 'drawn1', 'drawnPlayed0', 'drawnPlayed1'], lostReserve: ['lost'], waitingGuard: ['waiting'], castleRight: ['castle'], enPassant: ['ep'], spent: ['spent'],
    };
    for (const f of map[id as StatusId] ?? []) own.add(f);
  }
  return own;
}

/** The fields outside the item's own fields that `off` changes at (rules, pos); the rules are in force. */
function foreignChanges(d: Detector, rules: Partial<Rules>, pos: Position): string[] {
  const off = d.off?.(api, rules, pos);
  if (!off) return [];
  const x = d.item.factor === 'card' ? (d.item.id as CardName) : undefined;
  const a = view(rules, pos, x), b = view(off.rules, off.pos, x), own = ownFields(d, rules);
  const bad = Object.keys(a).filter(k => a[k] !== b[k] && !own.has(k)).map(k => `${k}: ${a[k]} -> ${b[k]}`);
  // `same` applies the chosen removal to another position: here, to the position itself.
  if (off.same && canon(off.same(pos)) !== canon(off.pos)) bad.push('same(pos) differs from off(pos)');
  return bad;
}

// --- A small walker with spent uses, played cards and marks -------------------------------------

interface WalkPly { patch: Partial<Rules>; ply: Ply; lab: boolean }

/** A seeded walk: product games of the powers, cards and both modes, or lab games; power moves come first often, so uses get spent. */
function walkPlies(seed: number, count: number, lab: boolean): WalkPly[] {
  const rng = api.mulberry32(seed), cfg = api.gameConfig('play');
  const pick = <X>(xs: readonly X[]): X => xs[Math.floor(rng() * xs.length)];
  const out: WalkPly[] = [];
  const modes: GameMode[] = ['powers', 'cards', 'both'];
  for (let game = 0; out.length < count; game++) {
    const mode = modes[game % 3];
    let patch: Partial<Rules> | null = null;
    for (let tries = 0; !patch && tries < 50; tries++) {
      // White's king cycles through the choices of the mode, so every power plays; Black's is random.
      const choices = cfg.hasPowers(mode) ? cfg.kingChoices(mode) : [];
      const kings = (choices.length ? [{ ...choices[Math.floor(game / 3) % choices.length] }, { ...pick(choices) }] : [null, null]) as (KingChoice | null)[];
      let hand: CardName[] = cfg.hasCards(mode) ? cfg.dealHand(rng() < 0.5 ? cfg.canon.fairBand : cfg.canon.releasedDeal, { kings }, rng) : [];
      let hands: Rules['hands'] = [hand, [...hand]];
      const extra: Partial<Rules> = {};
      if (lab) {
        if (cfg.hasCards(mode) && rng() < 0.6) { hand = api.shuffle([...api.ALL_CARDS], rng).slice(0, 4); hands = [hand, [...hand]]; }
        // One side's spendable power beside the other side's hand (admitted per side).
        if (mode === 'both' && rng() < 0.5) {
          const c = Math.floor(rng() * 2), spendable = POWER_NAMES.filter(p => !alwaysOn(api, p, api.DEFAULT_RULES));
          kings[c] = kingChoice(pick(spendable)) as KingChoice; kings[c ^ 1] = null;
          hands = (c === 0 ? [[], hand] : [hand, []]) as Rules['hands'];
        }
        if (rng() < 0.3) extra.markTurns = 2;
        if (rng() < 0.3) extra.marchUses = 3;
        if (cfg.hasCards(mode) && rng() < 0.3) extra.piles = [api.shuffle([...api.ALL_CARDS], rng).slice(0, 2), api.shuffle([...api.ALL_CARDS], rng).slice(0, 2)] as Rules['piles'];
        if (rng() < 0.2) extra.maesterSwapEnemy = true;
      }
      const p = JSON.parse(JSON.stringify({ ...cfg.rules(mode, kings as unknown as Rules['kings'], hands), ...extra })) as Partial<Rules>;
      try { api.setRules(JSON.parse(JSON.stringify(p))); patch = p; } catch { /* refused: draw again */ }
    }
    if (!patch) throw new Error(`no admitted rules for ${mode}`);
    let pos = api.startPosition(cfg.drawArmy(rng));
    for (let n = 0; n < 60 && out.length < count; n++) {
      const legalBefore = api.legalMoves(pos);
      if (!legalBefore.length || api.status(pos, () => legalBefore) !== 'playing') break;
      const powered = legalBefore.filter(m => m.power);
      const move = powered.length && rng() < 0.5 ? pick(powered) : pick(legalBefore);
      const after = api.makeMove(pos, move);
      out.push({ patch, ply: { index: n, before: pos, move, after, legalBefore }, lab });
      pos = after;
    }
  }
  api.setRules();
  return out;
}

let walked: WalkPly[] | undefined;
const walkedPlies = (): WalkPly[] => (walked ??= [...walkPlies(31, 2000, false), ...walkPlies(32, 2000, true)]);

describe('off switches remove only their item (SPEC 12 note 2)', () => {
  const all = (): Detector[] => [...cardDetectors(api), ...POWER_NAMES.map(p => POWER_DETECTORS[p]), ...statusDetectors()];

  it('hooks have no off switch', () => {
    for (const h of HOOKS) expect(HOOK_DETECTORS[h as keyof typeof HOOK_DETECTORS]?.off, h).toBeUndefined();
  });

  it('flags a foreign change: the old drawnCard switch and the old removeCard reset a king power use', () => {
    const patch = { ...rulesOf('both', [kingChoice('Haste'), null], [[], ['Growth']]), piles: [[], ['Flight', 'Strike']] as Rules['piles'] };
    api.setRules(JSON.parse(JSON.stringify(patch)));
    const pos: Position = { ...api.fromFen('4k3/8/8/8/8/8/8/R3K3 w - - 0 1'), used: [1, 0b11], drawn: [0, 1] };
    const drawn = statusDetectors().find(d => d.item.id === 'drawnCard')!;
    const old: Detector = { ...drawn, off: (_a, rules, p) => ({ rules, pos: { ...p, drawn: undefined, used: [0, (p.used?.[1] ?? 0) & 1] } }) };
    expect(foreignChanges(old, patch, pos)).toEqual(['uses0: 1 -> 0']);
    expect(foreignChanges(drawn, patch, pos)).toEqual([]);
    // Hand means hand (SPEC 13 note 4): Strike sits only in Black's undrawn pile, so it has no off switch.
    expect(cardOf('Strike').off!(api, patch, pos)).toBeNull();
    // The drawn Flight is in the hand: its removal keeps the undrawn Strike and White's power use.
    const held: Position = { ...pos, used: [1, 0b01] };
    const flight = cardOf('Flight'), off = flight.off!(api, patch, held)!;
    expect(off.rules.piles).toEqual([[], ['Strike']]);
    expect(off.pos.used).toEqual([1, 0b01]);
    expect(off.pos.drawn).toEqual([0, 0]);
    expect(foreignChanges(flight, patch, held)).toEqual([]);
    api.setRules();
  });

  it('hand means hand: a card only in the undrawn pile has no off switch, and a pile-only card is never active (SPEC 13 note 4)', () => {
    // The stored witness of coverage-honesty F6: Leap only in White's pile, Growth in the hand.
    const patch = { ...rulesOf('cards', [null, null], [['Growth'], ['Haste']]), piles: [['Leap'], []] as Rules['piles'] };
    api.setRules(JSON.parse(JSON.stringify(patch)));
    const before = api.fromFen('k7/8/8/2n5/8/8/P7/KMR5 w - - 0 1');
    const legalBefore = api.legalMoves(before);
    expect(legalBefore.some(m => m.power === 'growth'), 'the Growth draw gate is open').toBe(true);
    const leap = cardOf('Leap');
    expect(leap.off!(api, patch, before)).toBeNull();
    const move = legalBefore.find(m => m.swap)!;
    const ply: Ply = { index: 0, before, move, after: api.makeMove(before, move), legalBefore };
    expect(intercept(api, ply, leap, patch)).toBeNull();
    expect(pairMeets(api, ply, HOOK_DETECTORS.kingSwap, leap, { patch }).met).toBe(false);
    // After a draw the copy is held, and the off switch removes it from the drawn part only.
    const drawn: Position = { ...before, drawn: [1, 0] };
    const off = leap.off!(api, patch, drawn)!;
    expect(off.rules.piles).toEqual([[], []]);
    expect(off.pos.drawn).toEqual([0, 0]);
    api.setRules();
  });

  it('hand means hand commutes with a draw: a copy that the ply draws stays on both sides of the test', () => {
    // Salvation in the hand and in the pile; the Growth move draws the pile copy.
    const patch = { ...rulesOf('cards', [null, null], [['Salvation', 'Growth'], []]), piles: [['Salvation'], []] as Rules['piles'] };
    api.setRules(JSON.parse(JSON.stringify(patch)));
    const before = api.fromFen('k7/8/8/8/8/8/8/3MK3 w - - 0 1');
    const legalBefore = api.legalMoves(before);
    const move = legalBefore.find(m => m.power === 'growth')!;
    expect(move).toBeDefined();
    const ply: Ply = { index: 0, before, move, after: api.makeMove(before, move), legalBefore };
    expect(ply.after.drawn).toEqual([1, 0]);
    const i = intercept(api, ply, cardOf('Salvation'), patch)!;
    expect(i.stillLegal).toBe(true);
    expect(i.resultDiffers).toBe(false);
    api.setRules();
  });

  it('every off switch on its fixtures and on walk positions with spent uses, played cards and marks', () => {
    const cases: { patch: Partial<Rules>; pos: Position; src: string }[] = [];
    for (const f of [...cardFixtures(api), ...statusFixtures(api)]) {
      const { plies } = playFixture(api, f);
      for (const p of plies) cases.push({ patch: f.rules, pos: p.before, src: f.id }, { patch: f.rules, pos: p.after, src: f.id });
    }
    for (const f of [...POWER_FIXTURES, ...POWER_STATE_FIXTURES.map(x => x.fixture)]) {
      const { plies, patch } = play(f);
      for (const p of plies) cases.push({ patch, pos: p.before, src: f.id }, { patch, pos: p.after, src: f.id });
    }
    const w = walkedPlies();
    for (let k = 0; k < w.length; k += 3) cases.push({ patch: w[k].patch, pos: w[k].ply.after, src: `walk ${w[k].lab ? 'lab' : 'product'} ${k}` });
    const spent = cases.filter(c => (c.pos.used?.[0] ?? 0) || (c.pos.used?.[1] ?? 0)).length;
    const marked = cases.filter(c => c.pos.marks?.[0] || c.pos.marks?.[1]).length;
    expect(spent, 'positions with spent uses or played cards').toBeGreaterThan(200);
    expect(marked, 'positions with a mark').toBeGreaterThan(20);
    const bad: string[] = [];
    let offs = 0;
    for (const c of cases) {
      api.setRules(JSON.parse(JSON.stringify(c.patch)));
      for (const d of all()) {
        const changes = foreignChanges(d, c.patch, c.pos);
        if (d.off?.(api, c.patch, c.pos)) offs++;
        if (changes.length && bad.length < 12) bad.push(`${d.item.factor}:${d.item.id} at ${c.src} ${api.toFen(c.pos)}: ${changes.join('; ')}`);
      }
    }
    api.setRules();
    console.log(`own fields: ${cases.length} positions (${spent} with spent bits, ${marked} with a mark), ${offs} off states checked`);
    expect(bad).toEqual([]);
  }, 60_000);
});

// --- A spent item is never active by intercept on a plain move (SPEC 12 note 1) ------------------

/**
 * "No remaining effect" (stated rule):
 * - A tagged power (not always on under the rules) where every holder side has spent all its uses
 *   (`used[c] >= uses`), and the position holds none of its state: no mark in the holder's slot, no
 *   `free` and no `haste` on the holder's turn. A reserve may stand: under Sacrifice it is the power's
 *   own field, and it must commute.
 * - A card with no unplayed held copy on either side (dealt or drawn) and no standing effect it claims
 *   (`clearStanding` gives null). Its off switch then has nothing to remove.
 * A plain move: no power tag, no drop, no pass (a capture counts: the reserve is the cross-check).
 * An always-on power never qualifies: it acts on every ply.
 */
function noRemainingEffect(d: Detector, rules: Partial<Rules>, pos: Position): boolean {
  const r = fullRules(api, rules);
  if (d.item.factor === 'power') {
    const p = d.item.id as PowerName;
    if (alwaysOn(api, p, rules)) return false;
    const key = api.USES_RULE[p]!, limit = r[key] as number;
    const sides = ([0, 1] as Color[]).filter(c => r.kings[c]?.power === p);
    return sides.length > 0 && sides.every(c => (pos.used?.[c] ?? 0) >= limit && !pos.marks?.[c] && !(pos.turn === c && (pos.free || pos.haste !== undefined)));
  }
  const card = d.item.id as CardName;
  return ![0, 1].some(c => unplayedCopy(r, pos, c, card)) && clearStanding(r, pos, card) === null
    && [0, 1].some(c => heldOf(r, pos, c).includes(card));
}

/**
 * The card reading that can fail (the product deal gives both sides one hand): the side to move holds
 * the card and has played every copy, the card claims no standing effect, and the other side still
 * holds an unplayed copy. The off switch then takes the hand path (`removeCard`) on both positions,
 * and the mover's plain move must commute with it.
 */
function spentByMover(d: Detector, rules: Partial<Rules>, pos: Position): boolean {
  if (d.item.factor !== 'card') return false;
  const r = fullRules(api, rules), card = d.item.id as CardName, c = pos.turn, o = (c ^ 1) as Color;
  return heldOf(r, pos, c).includes(card) && !unplayedCopy(r, pos, c, card) && clearStanding(r, pos, card) === null && unplayedCopy(r, pos, o, card);
}

describe('a spent item on a plain move of another piece (SPEC 12 note 1)', () => {
  it('is never active by intercept, on 2,000 product plies and 2,000 lab plies', () => {
    const w = walkedPlies();
    const detectors = [...cardDetectors(api), ...POWER_NAMES.map(p => POWER_DETECTORS[p])];
    const checked: Record<string, number> = {}, bad: string[] = [];
    let product = 0, lab = 0;
    for (const { patch, ply, lab: isLab } of w) {
      if (isLab) lab++; else product++;
      const m = ply.move;
      if (m.power || m.drop !== undefined || m.pass) continue;
      api.setRules(JSON.parse(JSON.stringify(patch)));
      for (const d of detectors) {
        const mover = spentByMover(d, patch, ply.before);
        if (!mover && !noRemainingEffect(d, patch, ply.before)) continue;
        const k = `${mover ? 'mover-spent ' : ''}${d.item.factor}:${d.item.id}`;
        checked[k] = (checked[k] ?? 0) + 1;
        const i = intercept(api, ply, d, patch);
        if (i?.active && bad.length < 10) bad.push(`${k} at ${api.toFen(ply.before)} ${api.toLan(ply.before, m)}: onlyOn ${i.onlyOn.length}, onlyOff ${i.onlyOff.length}, result ${i.resultDiffers} under ${canon(patch)}`);
      }
    }
    api.setRules();
    console.log(`spent items: ${product} product plies, ${lab} lab plies; checks ${canon(checked)}`);
    expect([product, lab]).toEqual([2000, 2000]);
    expect(bad).toEqual([]);
    // Non-vacuity: spent tagged powers of each product reading were checked.
    for (const p of ['Freeze', 'IceWall', 'Strike', 'Haste', 'Flight', 'Sacrifice', 'Leap']) expect(checked[`power:${p}`] ?? 0, p).toBeGreaterThan(0);
    expect(Object.keys(checked).filter(k => k.startsWith('card:')).length).toBeGreaterThan(5);
    expect(Object.keys(checked).filter(k => k.startsWith('mover-spent card:')).length).toBeGreaterThan(5);
  }, 60_000);
});
