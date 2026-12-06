/**
 * The gate of active.ts (SPEC 3.3, 3.4, change notes 1 and 3): the normal form, and the verified
 * cases of the scout maps. A Black Freeze removes the shot of a frozen archer (shot intercepted, Freeze
 * intercept); a Haste-tagged maester swap covers swap x Haste in one move; the Sacrifice power beside
 * a quiet Flight card does not meet after the normal form; a plain king step does not fire royal.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { Rules } from '../../src/rules/rules';
import { activeKinds, intercept, normalForm, pairMeets, sameResult } from './active';
import { loadEngine } from './bundle';
import { cardDetectors } from './detect-cards';
import { HOOK_DETECTORS } from './detect-hooks';
import { POWER_DETECTORS, kingChoice } from './detect-powers';
import { fixtureScenario, type Fixture } from './fixtures-hooks';
import { ITEM_STEPS, STEPS, itemLayers } from './layers';
import { HOOKS, cards, powers } from './factors';
import { canon, findLegal, scenarioStart, type Api, type Detector, type Ply, type Position, type SideContext } from './types';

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
    expect(meet.layers).toEqual(['L1', 'L2', 'L3', 'L4']);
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
