/**
 * The pairwise composer, the witness store and the matrix replay oracle.
 *
 * Default mode replays the stored witnesses (witnesses.json): a clean replay, valid pairs only, the
 * measured count, the refusal of a witness for an excluded pair, mismatches on a bundle with one
 * planted fault and the store format. pairwise-built.test.ts runs the built cases. Full mode (KINGDOWN_RULES_MATRIX_FULL=1) runs
 * the fresh search: the default seed writes the same bytes as the store, and seed 2 covers within 1%.
 */
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { W, loadEngine } from './bundle';
import { excluded, validPairs } from './exclusions';
import { FINDINGS } from './findings';
import { pairUniverse, type Pair } from './factors';
import { replayWitnesses, runPairwiseParallel, type PairWitness } from './pairwise';
import { canon } from './types';
import { compactWitnesses, expandWitnesses, readStore, storeText, WITNESS_FILE } from './witness-store';

const FULL = process.env.KINGDOWN_RULES_MATRIX_FULL === '1';
const SEED = 20261206;
const T = 15_000;
const LONG = 300_000;

/** The frozen valid set (SPEC 12, with the 37 pairs the membership sweep gave back): 1,059 valid pairs. */
const VALID = { HxC: 539, HxP: 197, CxP: 323, all: 1059 };
/** The amended valid set (exclusions.ts AMENDED): 968 valid pairs. */
const AMENDED_VALID = { HxC: 506, HxP: 180, CxP: 282, all: 968 };
/** The measured store of seed 20261206: below the 95% bar on the frozen set (1,007 of 1,059), above it on the amended set (bar 920 of 968; stored 927). */
const STORED = { HxC: 476, HxP: 175, CxP: 276, all: 927 };

/** The planted fault: the frozen mark no longer holds a knight (filterMarks, engine.ts). */
const FROZEN_KNIGHT = {
  file: 'src/rules/engine.ts',
  from: "blocked = (m.from === mark && m.power !== 'ward'",
  to: "blocked = (m.from === mark && !(board && typeOf(board[mark]) === N) && m.power !== 'ward'",
};

describe('pairwise witness store', () => {
  let api: Awaited<ReturnType<typeof loadEngine>>['api'];
  let universe: Pair[];
  let stored: PairWitness[];

  beforeAll(async () => {
    ({ api } = await loadEngine(W));
    universe = pairUniverse(api);
    stored = expandWitnesses(readStore());
  }, T);

  it('replays every stored witness on a clean bundle with no mismatch and no violation', () => {
    const r = replayWitnesses(api, stored);
    expect(r.witnesses).toBe(stored.length);
    expect(r.mismatches, 'stale store? run: node_modules/.bin/tsx tools/rules-matrix/cli.ts pairwise --store').toEqual([]);
    // A violation of a known lab finding (a witness with lab keys) is KNOWN, not FAIL; each one names its finding.
    expect(r.violations.filter(v => !v.finding)).toEqual([]);
    for (const v of r.violations) expect(FINDINGS.find(f => f.id === v.finding)?.scope.lab, `${v.pair} ${v.finding}`).toBe(true);
  }, T);

  it('stores one witness per valid, non-excluded pair, each with a meet of its own kinds', () => {
    const byId = new Map(universe.map(p => [p.id, p]));
    const seen = new Set<string>();
    for (const w of stored) {
      const p = byId.get(w.pair);
      expect(p, w.pair).toBeDefined();
      expect(excluded(p!), w.pair).toBeNull();
      expect(seen.has(w.pair), w.pair).toBe(false);
      seen.add(w.pair);
      expect(w.plyIndex, w.pair).toBeLessThan(w.scenario.moves.length);
    }
    // replayWitnesses recomputes the meet of each witness and wants a meet with the stored kinds: a changed kind is a mismatch.
    const changed = stored.filter(w => w.kinds[0] !== w.kinds[1]).slice(0, 20).map(w => ({ ...w, kinds: [w.kinds[1], w.kinds[0]] as PairWitness['kinds'] }));
    expect(changed.length).toBe(20);
    const r = replayWitnesses(api, changed);
    expect(r.mismatches.map(m => m.pair)).toEqual(changed.map(w => w.pair));
    expect(r.mismatches.every(m => /the kinds differ/.test(m.what))).toBe(true);
  }, T);

  it('stores 927 of 1,059 frozen valid pairs: below the 95% bar (1,007); 927 of 968 amended valid pairs', () => {
    const valid = universe.filter(p => !excluded(p));
    const count = (k?: Pair['kind']): number => valid.filter(p => !k || p.kind === k).length;
    expect({ HxC: count('HxC'), HxP: count('HxP'), CxP: count('CxP'), all: count() }).toEqual(VALID);
    const got = (k?: Pair['kind']): number => stored.filter(w => !k || w.family === k).length;
    expect({ HxC: got('HxC'), HxP: got('HxP'), CxP: got('CxP'), all: got() }).toEqual(STORED);
    expect(STORED.all / VALID.all).toBeLessThan(0.95);
    expect(readStore().valid).toBe(VALID.all);
    const amended = validPairs(universe, 'amended');
    const acount = (k?: Pair['kind']): number => amended.filter(p => !k || p.kind === k).length;
    expect({ HxC: acount('HxC'), HxP: acount('HxP'), CxP: acount('CxP'), all: acount() }).toEqual(AMENDED_VALID);
    expect(STORED.all / AMENDED_VALID.all).toBeGreaterThanOrEqual(0.95);
    // Every stored witness covers an amended valid pair: no witness for a pair a refuter upheld as empty.
    const ids = new Set(amended.map(p => p.id));
    expect(stored.filter(w => !ids.has(w.pair)).map(w => w.pair)).toEqual([]);
  }, T);

  it('reports a witness for an excluded pair as an error', () => {
    const pair = universe.find(p => excluded(p))!;
    const fake: PairWitness = { ...stored[0], pair: pair.id, items: pair.items };
    const r = replayWitnesses(api, [fake]);
    expect(r.mismatches).toHaveLength(1);
    expect(r.mismatches[0].what).toMatch(/excluded pair/);
  }, T);

  it('reports tampered lab keys, a changed clause, a second witness of a pair and a count off the store header (coverage-honesty F5)', () => {
    const withLab = stored.find(w => w.labKeys.length)!;
    const [plain, other] = stored.filter(w => !w.labKeys.length);
    const tampered: PairWitness[] = [
      { ...withLab, labKeys: [] },
      { ...plain, labKeys: ['strikePawns'] },
      { ...other, clause: other.clause === 'same-move' ? 'same-piece' : 'same-move' },
    ];
    const r = replayWitnesses(api, tampered);
    expect(r.mismatches.map(m => m.what)).toEqual([
      expect.stringMatching(/the lab keys differ/), expect.stringMatching(/the lab keys differ/), expect.stringMatching(/the clause differs/),
    ]);
    const dup = replayWitnesses(api, [stored[0], stored[0]], { count: 2 });
    expect(dup.mismatches.map(m => m.what)).toEqual(['a second witness of the pair']);
    const short = replayWitnesses(api, stored.slice(0, 3), { count: readStore().count });
    expect(short.mismatches.map(m => m.pair)).toEqual(['(store)']);
    expect(readStore().count).toBe(stored.length);
  }, T);

  it('tags every stored witness with its clause', () => {
    expect(stored.filter(w => !w.clause).map(w => w.pair)).toEqual([]);
  });

  it('reports mismatches on a bundle where the frozen mark does not hold a knight', async () => {
    const { api: bad } = await loadEngine(W, { mutations: [FROZEN_KNIGHT] });
    expect(replayWitnesses(bad, stored).mismatches.length).toBeGreaterThan(0);
  }, T);

  it('keeps the store compact, byte-stable and equal after a round trip', () => {
    const text = readFileSync(WITNESS_FILE, 'utf8');
    expect(Buffer.byteLength(text)).toBeLessThan(500_000);
    const file = readStore();
    expect(storeText(file)).toBe(text);
    expect(file.seed).toBe(SEED);
    const again = compactWitnesses(stored, { seed: file.seed, valid: file.valid });
    expect(storeText(again)).toBe(text);
    expect(expandWitnesses(again).map(w => canon(w))).toEqual(stored.map(w => canon(w)));
  }, T);
});

describe.runIf(FULL)('pairwise fresh search (full mode)', () => {
  let first: PairWitness[];

  it('writes the stored bytes again with the default seed', async () => {
    const { api } = await loadEngine(W);
    const r = await runPairwiseParallel(api, { seed: SEED, checkout: W });
    first = r.witnesses;
    expect(Object.values(r.fail).reduce((a, b) => a + b, 0)).toBe(0);
    expect(storeText(compactWitnesses(r.witnesses, { seed: SEED, valid: r.counts.all.valid }))).toBe(readFileSync(WITNESS_FILE, 'utf8'));
  }, LONG);

  it('covers within 1% of the default seed on seed 2', async () => {
    const { api } = await loadEngine(W);
    const r = await runPairwiseParallel(api, { seed: 2, checkout: W });
    expect(Object.values(r.fail).reduce((a, b) => a + b, 0)).toBe(0);
    expect(Math.abs(r.witnesses.length - first.length) / first.length).toBeLessThanOrEqual(0.01);
  }, LONG);
});
