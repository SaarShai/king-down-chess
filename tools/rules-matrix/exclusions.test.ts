/**
 * The gate of the exclusion lists (SPEC 3.5, 12 note 4): unique ids, engine evidence for every rule,
 * every probe passes on the clean engine, the probes can fail (negative controls), and the counts of
 * the frozen list are pinned. exclusions-amended.test.ts gates the amended list; exclusions-sacrifice.test.ts
 * runs the one slow frozen probe.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { W, loadEngine } from './bundle';
import { HOOKS, cards, pairUniverse, powers, type Pair } from './factors';
import { POWER_DETECTORS, powerOff } from './detect-powers';
import { FROZEN, REJECTED, SACRIFICE_CAPTURE, SACRIFICE_CARDS, excluded, excludedBy, exclusionTable, probeAdmission, probeAdmissionMeets, probeTypeGate, validPairs } from './exclusions';
import type { Api, Detector } from './types';

/**
 * The counts of the frozen list, from execution. Changed before the first coverage run (SPEC 9 note 2:
 * admission.sacrifice joined with 7 cards), and once more under SPEC 12 note 4: the repaired pair test
 * decides the 11 capture cards beside the Sacrifice power, and all 11 hold, so the rule has 18 pairs.
 */
const FROZEN_COUNTS: Record<string, number> = {
  'setup.nextToKing': 48,
  'setup.onePerArmy': 44,
  'admission.strike-haste-flight': 81,
  'admission.freeze': 6,
  'admission.icewall': 13,
  'admission.sacrifice': 18,
  'type-gate.pawn-free-cards': 10,
  'type-gate.quiet-pawn-cards': 14,
  'type-gate.spawn-cards': 38,
  'dedup.burn-selfRemove': 2,
};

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
    for (const r of FROZEN) expect(byRule[r.id].length, r.id).toBeGreaterThan(0);
    // A rejected pair stays valid.
    for (const r of REJECTED) for (const id of r.pairs) expect(excluded(universe.find(p => p.id === id)!), id).toBeNull();
  });

  it('gives a probe to every type-gate and dedup rule, and to every rule here', () => {
    for (const r of FROZEN) expect(typeof r.probe, r.id).toBe('function');
  });

  it('passes every probe on the clean engine (admission.sacrifice: exclusions-sacrifice.test.ts)', () => {
    for (const r of FROZEN) if (r.id !== 'admission.sacrifice') expect(r.probe!(api), r.id).toBeNull();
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
  }, 30_000);

  it('pins the frozen counts and prints them per family', () => {
    const { counts, byRule } = exclusionTable(universe);
    const lines = (['HxC', 'HxP', 'CxP', 'all'] as const).map(k => `${k.padEnd(4)} raw ${counts[k].raw}  excluded ${counts[k].excluded}  valid ${counts[k].valid}`);
    console.log(`exclusions:\n${lines.join('\n')}\n${Object.entries(byRule).map(([id, ps]) => `${id}: ${ps.length}`).join('\n')}`);
    expect(counts.all.raw).toBe(1296);
    expect(counts.HxC.raw + counts.HxP.raw + counts.CxP.raw).toBe(1296);
    expect(Object.fromEntries(Object.entries(byRule).map(([id, ps]) => [id, ps.length]))).toEqual(FROZEN_COUNTS);
    expect(counts.all.excluded).toBe(Object.values(FROZEN_COUNTS).reduce((a, b) => a + b, 0));
    expect([counts.all.excluded, counts.all.valid]).toEqual([274, 1022]);
    expect([counts.HxC.valid, counts.HxP.valid, counts.CxP.valid]).toEqual([516, 192, 314]);
    expect(validPairs(universe, 'frozen')).toHaveLength(1022);
  });

  it('reads the frozen list through excluded() and excludedBy(pair, frozen) alike', () => {
    for (const pair of universe) expect(excludedBy(pair, 'frozen'), pair.id).toBe(excluded(pair));
  });

  it('puts all 18 Sacrifice cards in admission.sacrifice', () => {
    expect(SACRIFICE_CARDS).toHaveLength(18);
    for (const c of SACRIFICE_CARDS) expect(excluded(universe.find(p => p.id === `card:${c}|power:Sacrifice`)!)?.id, c).toBe('admission.sacrifice');
  });
});
