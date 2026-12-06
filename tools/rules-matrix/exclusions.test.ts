/**
 * The gate of the frozen exclusion list (SPEC 3.5): unique ids, engine evidence for every rule, every
 * probe passes on the clean engine, the probes can fail (negative controls), and the counts are pinned.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { W, loadEngine } from './bundle';
import { HOOKS, cards, pairUniverse, powers, type Pair } from './factors';
import { EXCLUSIONS, REJECTED, excluded, exclusionTable, probeAdmission, probeAdmissionMeets, probeTypeGate } from './exclusions';
import type { Api } from './types';

/**
 * The frozen counts: a change to the list changes these and needs a dated note in SPEC section 9.
 * Changed once, before the first coverage run (SPEC 9 note 2): admission.sacrifice joined. Frozen since.
 */
const FROZEN: Record<string, number> = {
  'setup.nextToKing': 48,
  'setup.onePerArmy': 44,
  'admission.strike-haste-flight': 81,
  'admission.freeze': 6,
  'admission.icewall': 13,
  'admission.sacrifice': 7,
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
    const ids = [...EXCLUSIONS.map(r => r.id), ...REJECTED.map(r => r.id)];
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
    for (const r of [...EXCLUSIONS, ...REJECTED]) {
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
    for (const r of EXCLUSIONS) expect(byRule[r.id].length, r.id).toBeGreaterThan(0);
    // A rejected pair stays valid.
    for (const r of REJECTED) for (const id of r.pairs) expect(excluded(universe.find(p => p.id === id)!), id).toBeNull();
  });

  it('gives a probe to every type-gate and dedup rule, and to every rule here', () => {
    for (const r of EXCLUSIONS) expect(typeof r.probe, r.id).toBe('function');
  });

  it('passes every probe on the clean engine', () => {
    for (const r of EXCLUSIONS) expect(r.probe!(api), r.id).toBeNull();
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
    // The meet probe of active.ts: a Curse can move the piece a White capture puts in the reserve.
    expect(probeAdmissionMeets(api, 'Sacrifice', ['Curse'], 6)).toMatch(/Curse x Sacrifice meets at .*the same piece/);
  }, 30_000);

  it('pins the frozen counts and prints them per family', () => {
    const { counts, byRule } = exclusionTable(universe);
    const lines = (['HxC', 'HxP', 'CxP', 'all'] as const).map(k => `${k.padEnd(4)} raw ${counts[k].raw}  excluded ${counts[k].excluded}  valid ${counts[k].valid}`);
    console.log(`exclusions:\n${lines.join('\n')}\n${Object.entries(byRule).map(([id, ps]) => `${id}: ${ps.length}`).join('\n')}`);
    expect(counts.all.raw).toBe(1296);
    expect(counts.HxC.raw + counts.HxP.raw + counts.CxP.raw).toBe(1296);
    expect(Object.fromEntries(Object.entries(byRule).map(([id, ps]) => [id, ps.length]))).toEqual(FROZEN);
    expect(counts.all.excluded).toBe(Object.values(FROZEN).reduce((a, b) => a + b, 0));
    expect([counts.all.excluded, counts.all.valid, counts.CxP.valid]).toEqual([263, 1033, 325]);
  });
});
