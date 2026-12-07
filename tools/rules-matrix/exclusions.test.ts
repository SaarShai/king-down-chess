/**
 * The gate of the exclusion lists (SPEC 3.5, 12 note 4): unique ids, engine evidence for every rule,
 * every probe passes on the clean engine, the probes can fail (negative controls), and the counts of
 * the frozen list are pinned. exclusions-amended.test.ts gates the amended list; exclusions-sacrifice.test.ts
 * and exclusions-oneperarmy.test.ts run the two slow frozen probes.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { W, loadEngine } from './bundle';
import { HOOKS, cards, pairUniverse, powers, type Pair } from './factors';
import { POWER_DETECTORS, powerOff } from './detect-powers';
import { FROZEN, REJECTED, SACRIFICE_CAPTURE, SACRIFICE_CARDS, SWEEP_FENS, SWEEP_RETURNED, excluded, excludedBy, exclusionTable, probeAdmission, probeAdmissionMeets, probeTypeGate, sweepPair, validPairs } from './exclusions';
import type { Api, Detector } from './types';

/**
 * The counts of the frozen list, from execution. Changed before the first coverage run (SPEC 9 note 2:
 * admission.sacrifice joined with 7 cards), once under SPEC 12 note 4 (the repaired pair test decides
 * the 11 capture cards beside the Sacrifice power: the rule has 18 pairs), and once under SPEC 13 note
 * 3: the membership sweep meets 37 pairs of four rules, and they are valid again (onePerArmy 44 -> 18,
 * freeze 6 -> 5, icewall 13 -> 5, the dedup 2 -> 0). No rule joins; no valid pair leaves.
 */
const FROZEN_COUNTS: Record<string, number> = {
  'setup.nextToKing': 48,
  'setup.onePerArmy': 18,
  'admission.strike-haste-flight': 81,
  'admission.freeze': 5,
  'admission.icewall': 5,
  'admission.sacrifice': 18,
  'type-gate.pawn-free-cards': 10,
  'type-gate.quiet-pawn-cards': 14,
  'type-gate.spawn-cards': 38,
  'dedup.burn-selfRemove': 0,
};
/** The frozen probes that run in their own files (exclusions-sacrifice.test.ts, exclusions-oneperarmy.test.ts). */
const SLOW = ['admission.sacrifice', 'setup.onePerArmy'];

/** The rule that the sweep emptied: it stays in the list with its narrower probe, and excludes no pair. */
const EMPTIED = ['dedup.burn-selfRemove'];

const EVIDENCE = /^(src\/[\w/.-]+\.ts):(\d+)(?:-(\d+))?$/;

let api: Api;
let universe: Pair[];

describe('exclusions', () => {
  beforeAll(async () => {
    api = (await loadEngine()).api;
    universe = pairUniverse(api);
  }, 30_000);

  it('has unique rule ids and names only known items', () => {
    const ids = [...FROZEN.map(r => r.id), ...REJECTED.map(r => r.id)];
    expect(new Set(ids).size).toBe(ids.length);
    const known = new Set(universe.map(p => p.id));
    for (const r of REJECTED) for (const p of r.pairs) expect(known.has(p), `${r.id}: ${p}`).toBe(true);
    expect(HOOKS).toHaveLength(18);
    expect(cards(api)).toHaveLength(36);
    expect(powers(api)).toHaveLength(12);
  });

  it('gives every rule engine evidence lines that exist', () => {
    const lengths = new Map<string, number>();
    const lineCount = (file: string): number => {
      if (!lengths.has(file)) lengths.set(file, readFileSync(join(W, file), 'utf8').split('\n').length);
      return lengths.get(file)!;
    };
    for (const r of [...FROZEN, ...REJECTED]) {
      expect(r.evidence.length, r.id).toBeGreaterThan(0);
      expect(r.reason.length, r.id).toBeGreaterThan(20);
      for (const e of r.evidence) {
        const m = EVIDENCE.exec(e);
        expect(m, `${r.id}: ${e}`).not.toBeNull();
        const from = Number(m![2]), to = Number(m![3] ?? m![2]);
        expect(from <= to && to <= lineCount(m![1]), `${r.id}: ${e}`).toBe(true);
      }
    }
  });

  it('excludes no pair without a rule that has evidence, and every rule excludes a pair', () => {
    const { byRule } = exclusionTable(universe);
    for (const pair of universe) {
      const rule = excluded(pair);
      if (rule) expect(rule.evidence.length, pair.id).toBeGreaterThan(0);
    }
    for (const r of FROZEN) {
      if (EMPTIED.includes(r.id)) expect(byRule[r.id], r.id).toEqual([]);
      else expect(byRule[r.id].length, r.id).toBeGreaterThan(0);
    }
    // A rejected pair stays valid.
    for (const r of REJECTED) for (const id of r.pairs) expect(excluded(universe.find(p => p.id === id)!), id).toBeNull();
  });

  it('gives a probe to every type-gate and dedup rule, and to every rule here', () => {
    for (const r of FROZEN) expect(typeof r.probe, r.id).toBe('function');
  });

  it('passes every probe on the clean engine (admission.sacrifice and setup.onePerArmy: their own files)', () => {
    for (const r of FROZEN) if (!SLOW.includes(r.id)) expect(r.probe!(api), r.id).toBeNull();
    for (const r of REJECTED) expect(r.probe(api), r.id).toBeNull();
    expect(api.RULES.hands).toEqual([[], []]);
  }, 60_000);

  it('has probes that fail on a pair that is not empty', () => {
    // Mimic moves an archer; a Black Freeze binds White's Strike card; a Black Ice Wall stops a White Curse;
    // a White Salvation changes Black's captures.
    expect(probeTypeGate(api, [{ hooks: ['shot'], cards: ['Mimic'] }])).toMatch(/touches a shot piece/);
    expect(probeAdmission(api, ['Freeze'], ['Strike'], false, 6)).toMatch(/changes White's Strike moves/);
    expect(probeAdmission(api, ['IceWall'], ['Curse'], false, 8)).toMatch(/changes White's Curse moves/);
    expect(probeAdmission(api, ['Strike'], ['Salvation'], true, 6)).toMatch(/changes Black's Strike game/);
    // The meet probe of active.ts can fail: with the old Sacrifice off switch, which keeps the reserve,
    // a White capture's reserve entry counts as a power effect, and a capture card meets it.
    const keepsReserve: Detector = { ...POWER_DETECTORS.Sacrifice, off: (a, rules, pos) => { const o = powerOff(a, 'Sacrifice', rules, pos); return o && { ...o, pos: pos.lost ? { ...o.pos, lost: pos.lost } : o.pos }; } };
    expect(SACRIFICE_CAPTURE).toContain('Curse');
    expect(probeAdmissionMeets(api, 'Sacrifice', ['Curse'], 6, keepsReserve)).toMatch(/Curse x Sacrifice meets at .*the same piece/);
    // The admission half: an always-on power is admitted beside a hand.
    expect(probeAdmissionMeets(api, 'Mercy', ['Flight'], 2)).toMatch(/admitted/);
    // The hand-off half of a type gate can fail: a reserve-reading card changes a hook piece's result (exclusions-frozen F5).
    expect(probeTypeGate(api, [{ hooks: ['shot'], cards: ['Salvation'] }])).toMatch(/in the hand changes a hook piece's move/);
  }, 30_000);

  it('has negative controls for nextToKing, onePerArmy and the dedup probe on a sabotaged engine (exclusions-frozen F5)', () => {
    const probe = (id: string) => FROZEN.find(r => r.id === id)!.probe!;
    const sabotaged = (over: Partial<Api>): Api => new Proxy(api, { get: (t, k) => (k in over ? over[k as keyof Api] : t[k as keyof Api]) });
    // nextToKing: a legal set that loses a move while the rule is on.
    const next = sabotaged({ legalMoves: (pos: Parameters<Api['legalMoves']>[0]) => { const l = api.legalMoves(pos); return api.RULES.guardNextToKing ? l.slice(1) : l; } });
    expect(probe('setup.nextToKing')(next)).toMatch(/guardNextToKing changes a legal set/);
    // onePerArmy: a Morph move to a beast on a side that has one.
    const morph = sabotaged({ legalMoves: (pos: Parameters<Api['legalMoves']>[0]) => [...api.legalMoves(pos), { from: 1, to: 1, captures: [], promo: api.S, power: 'morph' }] });
    expect(probe('setup.onePerArmy')(morph)).toMatch(/Morph offers a second beast/);
    // The dedup: a Burn move that removes its own piece.
    const burn = sabotaged({ pseudoMoves: (pos: Parameters<Api['pseudoMoves']>[0]) => api.pseudoMoves(pos).map(m => (m.power === 'burn' ? { ...m, selfRemove: true } : m)) });
    expect(probe('dedup.burn-selfRemove')(burn)).toMatch(/removes its own piece/);
  }, 30_000);

  it('meets each returned pair on a pinned line of the membership sweep (SPEC 13 note 3)', () => {
    const at = (id: string, helpers: string[] = []) => sweepPair(api, id, { fens: SWEEP_FENS, count: 0, helpers: helpers as never });
    expect(at('card:Curse|power:Freeze').met ?? 'no meet').toMatch(/!F:a1 -- .*the same piece: a7/);
    expect(at('card:Flight|power:IceWall').met ?? 'no meet').toMatch(/!W:a7 -- .*the same piece/);
    expect(at('card:March|power:IceWall').met ?? 'no meet').toMatch(/!W:a7 -- .*the same piece: b6/);
    expect(at('hook:selfRemove|card:Burn').met ?? 'no meet').toMatch(/Le6xe4 .*the same piece: e4/);
    expect(at('hook:selfRemove|card:FireStarter').met ?? 'no meet').toMatch(/Lc6xc8 .*the same piece: c8/);
    expect(at('hook:onePerArmy|power:HolyLight', ['Morph']).met ?? 'no meet').toMatch(/Morph in White's hand: .*hook:onePerArmy/);
    // Without the helper card the beast pair has no Morph move, and nothing meets.
    expect(at('hook:onePerArmy|power:HolyLight').met).toBeNull();
    // Rescue renews its side's own mark: only a played helper Freeze and a reply make it active.
    const rescue = (playHelpers: ('Freeze')[]) => sweepPair(api, 'hook:onePerArmy|card:Rescue', { helpers: [['Morph', 'Freeze'], ['MorphB', 'Freeze']], playHelpers, must: a => [a.S, a.G], count: 1, maxFirst: 3, pieces: 8 });
    expect(rescue([]).active[1]).toBe(0);
    const played = rescue(['Freeze']);
    expect(played.active[1]).toBeGreaterThan(0);
    expect(played.met).toBeNull();
    expect(api.RULES.hands).toEqual([[], []]);
  }, 30_000);

  it('pins the frozen counts and prints them per family', () => {
    const { counts, byRule } = exclusionTable(universe);
    const lines = (['HxC', 'HxP', 'CxP', 'all'] as const).map(k => `${k.padEnd(4)} raw ${counts[k].raw}  excluded ${counts[k].excluded}  valid ${counts[k].valid}`);
    console.log(`exclusions:\n${lines.join('\n')}\n${Object.entries(byRule).map(([id, ps]) => `${id}: ${ps.length}`).join('\n')}`);
    expect(counts.all.raw).toBe(1296);
    expect(counts.HxC.raw + counts.HxP.raw + counts.CxP.raw).toBe(1296);
    expect(Object.fromEntries(Object.entries(byRule).map(([id, ps]) => [id, ps.length]))).toEqual(FROZEN_COUNTS);
    expect(counts.all.excluded).toBe(Object.values(FROZEN_COUNTS).reduce((a, b) => a + b, 0));
    expect([counts.all.excluded, counts.all.valid]).toEqual([237, 1059]);
    expect([counts.HxC.valid, counts.HxP.valid, counts.CxP.valid]).toEqual([539, 197, 323]);
    expect(validPairs(universe, 'frozen')).toHaveLength(1059);
    // The sweep gave back exactly the pairs of SWEEP_RETURNED: each is valid now, under both lists.
    const back = Object.values(SWEEP_RETURNED).flat();
    expect(back).toHaveLength(37);
    for (const id of back) expect(excludedBy(universe.find(p => p.id === id)!, 'amended'), id).toBeNull();
  });

  it('reads the frozen list through excluded() and excludedBy(pair, frozen) alike', () => {
    for (const pair of universe) expect(excludedBy(pair, 'frozen'), pair.id).toBe(excluded(pair));
  });

  it('puts all 18 Sacrifice cards in admission.sacrifice', () => {
    expect(SACRIFICE_CARDS).toHaveLength(18);
    for (const c of SACRIFICE_CARDS) expect(excluded(universe.find(p => p.id === `card:${c}|power:Sacrifice`)!)?.id, c).toBe('admission.sacrifice');
  });
});
