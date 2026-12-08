/**
 * The gate of the amended exclusion list (SPEC 12 note 4): 91 frozen-valid pairs in 10 rules, each
 * pair in one rule, each rule upheld by its refuter with its proof file, engine evidence lines, a meet
 * probe that passes on the clean engine, and a negative control of that probe.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { W, loadEngine } from './bundle';
import { AMENDED, excluded, excludedBy, exclusionTable, labelOf, probeNoMeet, validPairs } from './exclusions';
import { pairUniverse, type Pair } from './factors';
import type { Api } from './types';

/** The pairs of each amended rule (SPEC 12 note 4, round 3 residual proofs). */
const AMENDED_COUNTS: Record<string, number> = {
  'amended.march-power-cards': 16,
  'amended.march-power-hooks': 9,
  'amended.sacrifice-power-meet': 17,
  'amended.sacrifice-power-quiet': 4,
  'amended.reserve-drop-quiet': 3,
  'amended.reserve-drop-meet': 19,
  'amended.spawn-pawn-hooks': 8,
  'amended.firstDoubleStep-cards': 8,
  'amended.growth-draw': 6,
  'amended.shove-salvation': 1,
};

const EVIDENCE = /^(src\/[\w/.-]+\.ts):(\d+)(?:-(\d+))?$/;

let api: Api;
let universe: Pair[];

describe('amended exclusions', () => {
  beforeAll(async () => {
    api = (await loadEngine()).api;
    universe = pairUniverse(api);
  }, 30_000);

  it('pins the amended list: 91 frozen-valid pairs in 10 rules, each pair in one rule, each rule upheld with its proof', () => {
    const ids = AMENDED.flatMap(r => r.pairs);
    expect(ids).toHaveLength(91);
    expect(new Set(ids).size).toBe(91);
    expect(new Set(AMENDED.map(r => r.id)).size).toBe(AMENDED.length);
    expect(Object.fromEntries(AMENDED.map(r => [r.id, r.pairs.length]))).toEqual(AMENDED_COUNTS);
    const byId = new Map(universe.map(p => [p.id, p]));
    for (const r of AMENDED) {
      expect(r.refuter.verdict, r.id).toBe('upheld');
      expect(['no interaction', 'no single-ply meet'], r.id).toContain(r.label);
      for (const [id, label] of Object.entries(r.pairLabels ?? {})) {
        expect(r.pairs, `${r.id}: label of ${id}`).toContain(id);
        expect(labelOf(r, id)).toBe(label);
      }
      expect(existsSync(join(W, 'tools/rules-matrix', r.proof)), `${r.id}: ${r.proof}`).toBe(true);
      expect(r.argument.length, r.id).toBeGreaterThan(100);
      for (const e of r.evidence) {
        const m = EVIDENCE.exec(e);
        expect(m, `${r.id}: ${e}`).not.toBeNull();
        const lines = readFileSync(join(W, m![1]), 'utf8').split('\n').length;
        expect(Number(m![2]) <= Number(m![3] ?? m![2]) && Number(m![3] ?? m![2]) <= lines, `${r.id}: ${e}`).toBe(true);
      }
      for (const id of r.pairs) {
        expect(byId.has(id), `${r.id}: ${id}`).toBe(true);
        expect(excluded(byId.get(id)!), `${r.id}: ${id} is frozen-excluded`).toBeNull();
        expect(excludedBy(byId.get(id)!, 'amended')?.id, id).toBe(r.id);
      }
    }
    const { counts } = exclusionTable(universe, 'amended');
    expect([counts.all.excluded, counts.all.valid]).toEqual([328, 968]);
    expect([counts.HxC.valid, counts.HxP.valid, counts.CxP.valid]).toEqual([506, 180, 282]);
    expect(validPairs(universe, 'amended')).toHaveLength(968);
  });

  it('passes every amended probe on the clean engine', () => {
    for (const r of AMENDED) expect(r.probe(api), r.id).toBeNull();
    expect(api.RULES.hands).toEqual([[], []]);
  }, 60_000);

  it('has a meet probe that fails on a meet and on an empty family', () => {
    // The Death Touch reach pins the pawn e3 that MorphP changes (proofs/deathTouch-in-place.md).
    expect(probeNoMeet(api, ['card:MorphP|power:DeathTouch'], 1, { extra: ['8/8/8/8/3bk3/4P3/4K3/8 w - - 0 1'] })).toMatch(/meets at .*the same piece: e3/);
    expect(probeNoMeet(api, ['card:MorphP|power:DeathTouch'], 1)).toMatch(/vacuous probe/);
  }, 30_000);

});
