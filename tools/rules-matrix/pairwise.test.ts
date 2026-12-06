/**
 * The pairwise composer and the matrix replay oracle: the coverage bar on two seeds, a clean replay
 * of every witness on a fresh bundle, the refusal of a witness for an excluded pair, and mismatches
 * on a bundle with one planted fault.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { W, loadEngine } from './bundle';
import { excluded } from './exclusions';
import { pairUniverse } from './factors';
import { replayWitnesses, runPairwiseParallel, type PairWitness, type PairwiseResult } from './pairwise';

const BAR = 0.95;
const SECONDS = 60;
const LONG = 90_000;

/** The planted fault: the frozen mark no longer holds a knight (filterMarks, engine.ts). */
const FROZEN_KNIGHT = {
  file: 'src/rules/engine.ts',
  from: "blocked = (m.from === mark && m.power !== 'ward'",
  to: "blocked = (m.from === mark && !(board && typeOf(board[mark]) === N) && m.power !== 'ward'",
};

const failCount = (r: PairwiseResult): number => Object.values(r.fail).reduce((a, b) => a + b, 0);

/** One timed run: the bundle load and the search, as the CLI measures it. */
async function timedRun(seed: number): Promise<{ r: PairwiseResult; wall: number }> {
  const t0 = performance.now();
  const { api } = await loadEngine(W);
  const r = await runPairwiseParallel(api, { seed, checkout: W });
  return { r, wall: (performance.now() - t0) / 1000 };
}

describe('pairwise composer', () => {
  let first: { r: PairwiseResult; wall: number };

  beforeAll(async () => { first = await timedRun(20261206); }, LONG);

  it('covers at least 95% of the valid pairs in under 60 s with no FAIL', () => {
    const c = first.r.counts.all;
    expect(c.valid).toBe(1033);
    expect(failCount(first.r)).toBe(0);
    expect(first.wall).toBeLessThan(SECONDS);
    expect(c.covered / c.valid, `covered ${c.covered} of ${c.valid}`).toBeGreaterThanOrEqual(BAR);
  });

  it('gives no witness for an excluded pair, and every uncovered pair has a reason', async () => {
    const { api } = await loadEngine(W);
    const byId = new Map(pairUniverse(api).map(p => [p.id, p]));
    for (const w of first.r.witnesses) expect(excluded(byId.get(w.pair)!), w.pair).toBeNull();
    for (const u of first.r.uncovered) expect(u.reason.length, u.pair).toBeGreaterThan(0);
  }, LONG);

  it('replays every witness on a fresh clean bundle with no mismatch', async () => {
    const { api } = await loadEngine(W);
    const replay = replayWitnesses(api, first.r.witnesses);
    expect(replay.witnesses).toBe(first.r.witnesses.length);
    expect(replay.mismatches).toEqual([]);
    expect(replay.violations.filter(v => !v.finding)).toEqual([]);
  }, LONG);

  it('reports a witness for an excluded pair as an error', async () => {
    const { api } = await loadEngine(W);
    const pair = pairUniverse(api).find(p => excluded(p))!;
    const fake: PairWitness = { ...first.r.witnesses[0], pair: pair.id, items: pair.items };
    const replay = replayWitnesses(api, [fake]);
    expect(replay.mismatches).toHaveLength(1);
    expect(replay.mismatches[0].what).toMatch(/excluded pair/);
  }, LONG);

  it('reports mismatches on a bundle where the frozen mark does not hold a knight', async () => {
    const { api } = await loadEngine(W, { mutations: [FROZEN_KNIGHT] });
    const replay = replayWitnesses(api, first.r.witnesses);
    expect(replay.mismatches.length).toBeGreaterThan(0);
  }, LONG);

  it('covers at least 95% on a second seed too', async () => {
    const second = await timedRun(1);
    const c = second.r.counts.all;
    expect(failCount(second.r)).toBe(0);
    expect(c.covered / c.valid, `covered ${c.covered} of ${c.valid}`).toBeGreaterThanOrEqual(BAR);
  }, LONG);
});

