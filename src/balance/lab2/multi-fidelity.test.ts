import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../sim/rng';
import { DEFAULT_BAND, type Band } from './adaptive-matchmaker';
import {
  BENCHMARK_RACING_JUDGE, checkStreams, fixedSampleOptimizer, holdoutInterval, holdoutStage, lnGamma, multiFidelity, PAIR_SD_FLOOR, racingJudge, raceStage,
  regIncBeta, studentTCdf, studentTQuantile, type Judge, type JudgeView, type MultiFidelityResult, type PairRequest, type PairSampler, type StageConfig,
} from './multi-fidelity';

/* ------------------------------------------------------------ test sampler */

/** Draw share of one game. The two games of a pair are independent. */
const DRAW = 0.2;

function mix(h: number, x: number): number {
  h = Math.imul(h ^ (x >>> 0), 0x01000193);
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b);
  return h ^ (h >>> 13);
}
const streamKey = (seed: number, arm: number, fid: number) => mix(mix(mix(0x811c9dc5, seed), arm), fid);

/** One game: win 1 with P = m - DRAW/2, draw 0.5 with P = DRAW, loss 0 otherwise. Needs m in [0.1, 0.9]. */
const game = (u: number, m: number): number => (u < m - DRAW / 2 ? 1 : u < m + DRAW / 2 ? 0.5 : 0);

/**
 * A pure keyed pair score: a function of (seed, arm, fidelity, pair) alone, so a stream gives the same
 * pair to every method that asks for it. The pair score is a multiple of 0.25.
 */
function keyedScore(stream: number, pair: number, m: number): number {
  const r = mulberry32(mix(mix(stream, pair), pair / 4294967296));
  return (game(r(), m) + game(r(), m)) / 2;
}

const FIDS = ['full', 'cheap'];
/** A planted landscape. `atFidelity` maps the target mean to the mean at a fidelity (default: the same). */
function landscape(seed: number, means: ReadonlyMap<string, number>, atFidelity: (fid: string, m: number) => number = (_f, m) => m) {
  const streams = new Map([...means.keys()].map((id, i) => [id, FIDS.map((_, f) => streamKey(seed, i, f))]));
  const log: PairRequest[][] = [];
  const sampler: PairSampler = batch => {
    log.push([...batch]);
    return batch.map(r => {
      const keys = streams.get(r.arm), f = FIDS.indexOf(r.fidelity);
      if (!keys || f < 0) throw new Error(`unknown arm ${r.arm} or fidelity ${r.fidelity}`);
      return keyedScore(keys[f], r.pair, atFidelity(r.fidelity, means.get(r.arm)!));
    });
  };
  return { sampler, log };
}

const inBand = (m: number, band: Band = DEFAULT_BAND): boolean => m >= band.lo && m <= band.hi;
const mean = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
const se = (p: number, n: number): number => Math.sqrt((p * (1 - p)) / n);

/* ------------------------------------------------------------- Student t */

describe('Student t quantile', () => {
  it('matches known critical values and the closed forms of df 1 and df 2', () => {
    expect(studentTQuantile(0.975, 10)).toBeCloseTo(2.228139, 5);
    expect(studentTQuantile(0.995, 1000)).toBeCloseTo(2.580755, 5);
    expect(studentTQuantile(0.995, 30)).toBeCloseTo(2.749996, 5);
    expect(studentTQuantile(0.975, 4)).toBeCloseTo(2.776445, 5);
    expect(studentTQuantile(0.95, 20)).toBeCloseTo(1.724718, 5);
    expect(studentTQuantile(0.975, 1e7)).toBeCloseTo(1.959964, 5);
    for (const p of [0.6, 0.9, 0.975, 0.99375, 0.999]) {
      expect(studentTQuantile(p, 1)).toBeCloseTo(Math.tan(Math.PI * (p - 0.5)), 6);
      expect(studentTQuantile(p, 2)).toBeCloseTo((2 * p - 1) / Math.sqrt(2 * p * (1 - p)), 8);
    }
  });

  it('inverts the distribution function at Bonferroni levels for small and large df', () => {
    for (const level of [0.95, 0.975, 0.9875, 0.99375, 0.999]) {
      const p = 1 - (1 - level) / 2;
      for (const df of [1, 2, 3, 5, 9, 29, 99, 999, 99999]) {
        const q = studentTQuantile(p, df);
        expect(studentTCdf(q, df)).toBeCloseTo(p, 10);
        expect(studentTQuantile(1 - p, df)).toBeCloseTo(-q, 10);
      }
    }
    expect(studentTQuantile(0.5, 7)).toBe(0);
    expect(lnGamma(1)).toBeCloseTo(0, 13);
    expect(lnGamma(0.5)).toBeCloseTo(0.5 * Math.log(Math.PI), 13);
    expect(lnGamma(10)).toBeCloseTo(Math.log(362880), 12);
    expect(regIncBeta(0.1, 0.5, 0.5)).toBeCloseTo((2 / Math.PI) * Math.asin(Math.sqrt(0.1)), 13);
    expect(regIncBeta(0.3, 1, 1)).toBeCloseTo(0.3, 12);
    expect(regIncBeta(0.25, 2, 3)).toBeCloseTo(0.26171875, 12);
    expect(() => studentTQuantile(1, 5)).toThrow();
    expect(() => studentTQuantile(0.9, 0)).toThrow();
  });
});

/* -------------------------------------------------------------- held-out */

describe('holdoutInterval and holdoutStage', () => {
  it('gives the pair-blocked t-interval with the sd floor', () => {
    const xs = [0, 1, 0.25, 0.75, 1, 0, 0.5, 1];
    const n = xs.length, m = mean(xs), sd = Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (n - 1));
    expect(sd).toBeGreaterThan(PAIR_SD_FLOOR);
    const iv = holdoutInterval(xs, 0.95);
    expect(iv.mean).toBeCloseTo(m, 12);
    expect(iv.sd).toBeCloseTo(sd, 12);
    expect(iv.sdUsed).toBe(iv.sd);
    expect(iv.t).toBeCloseTo(2.364624, 5);
    expect(iv.half).toBeCloseTo((2.364624 * sd) / Math.sqrt(n), 5);
    const floored = holdoutInterval([0.5, 0.5, 0.5, 0.5], 0.95);
    expect(floored.sd).toBe(0);
    expect(floored.sdUsed).toBe(PAIR_SD_FLOOR);
    expect(floored.half).toBeCloseTo((3.182446 * PAIR_SD_FLOOR) / 2, 5);
    expect(() => holdoutInterval([0.5], 0.95)).toThrow();
  });

  it('refuses an sd floor below 0.5 / sqrt 2, so two equal pair scores never give a zero-width IN_BAND', async () => {
    for (const f of [0, -0.1, 1e-9, PAIR_SD_FLOOR - 1e-9, NaN]) expect(() => holdoutInterval([0.5, 0.5], 0.95, f)).toThrow(/sdFloor .* is below the minimum/);
    const iv = holdoutInterval([0.5, 0.5], 0.95);
    expect(iv.half).toBeGreaterThan(0.5);
    expect(holdoutInterval([0.5, 0.5], 0.95, 0.5).sdUsed).toBe(0.5);
    const { sampler } = landscape(1, new Map([['a', 0.5]]));
    const cfg: StageConfig = { name: 'ho', kind: 'holdout', fidelity: 'full', band: DEFAULT_BAND, alpha: 0.05, floor: 0, batch: 2, capPairs: 2, pairOffset: 0, seed: 1 };
    await expect(holdoutStage(['a'], { ...cfg, sdFloor: 0 }, sampler)).rejects.toThrow(/sdFloor 0 is below the minimum/);
    await expect(holdoutStage(['a'], { ...cfg, sdFloor: 0.2 }, sampler)).rejects.toThrow(/below the minimum/);
    await expect(fixedSampleOptimizer(['a'], { fidelity: 'full', pairsPerArm: 2, top: 1, holdoutPairs: 2, sdFloor: 0, pairOffset: 0, holdoutOffset: 10 }, sampler)).rejects.toThrow(/below the minimum/);
  });

  it('splits the level over `split` groups when the caller gives it, else over every arm', async () => {
    const { sampler } = landscape(4, new Map([['a', 0.5], ['b', 0.5], ['c', 0.5], ['d', 0.5]]));
    const cfg: StageConfig = { name: 'ho', kind: 'holdout', fidelity: 'full', band: DEFAULT_BAND, alpha: 0.05, floor: 0, batch: 50, capPairs: 100, pairOffset: 0, seed: 1, level: 0.9 };
    const all = await holdoutStage(['a', 'b', 'c', 'd'], cfg, sampler);
    expect(all.rows!.map(r => r.level)).toEqual([1, 2, 3, 4].map(() => 1 - 0.1 / 4));
    const two = await holdoutStage(['a', 'b', 'c', 'd'], { ...cfg, split: 2 }, sampler);
    expect(two.rows!.map(r => r.level)).toEqual([1, 2, 3, 4].map(() => 1 - 0.1 / 2));
    expect(two.rows!.map(r => r.mean)).toEqual(all.rows!.map(r => r.mean));
    for (const split of [0, 1.5]) await expect(holdoutStage(['a'], { ...cfg, split }, sampler)).rejects.toThrow(/split/);
  });

  it('plays exactly capPairs fresh pairs for each arm at the Bonferroni level and gives the verdicts', async () => {
    const means = new Map([['a', 0.5], ['b', 0.3], ['c', 0.46]]);
    const { sampler, log } = landscape(3, means);
    const r = await holdoutStage(['a', 'b', 'c'], { name: 'ho', kind: 'holdout', fidelity: 'full', band: DEFAULT_BAND, alpha: 0.05, floor: 0, batch: 64, capPairs: 1500, pairOffset: 5000, seed: 1, level: 0.9 }, sampler);
    const reqs = log.flat();
    expect(reqs.length).toBe(4500);
    for (const id of ['a', 'b', 'c']) expect(reqs.filter(q => q.arm === id).map(q => q.pair)).toEqual(Array.from({ length: 1500 }, (_, i) => 5000 + i));
    expect(r.rows!.map(x => x.level)).toEqual([1 - 0.1 / 3, 1 - 0.1 / 3, 1 - 0.1 / 3]);
    expect(r.rows!.map(x => x.verdict)).toEqual(['IN_BAND', 'OUT_OF_BAND', 'UNRESOLVED']);
    expect(r.survivors).toEqual(['a']);
    expect(r.games).toBe(9000);
  });
});

/* ------------------------------------------------------------------ race */

const raceCfg = (o: Partial<StageConfig> = {}): StageConfig => ({ name: 'race', kind: 'sequence', fidelity: 'full', band: DEFAULT_BAND, alpha: 0.05, floor: 10, batch: 4, capPairs: 600, pairOffset: 0, seed: 11, ...o });

describe('raceStage', () => {
  it('asks for the pairs of each arm in index order with no gap, also with repeated picks in a round', async () => {
    const means = new Map([['x', 0.38], ['y', 0.5], ['z', 0.6]]);
    const { sampler, log } = landscape(5, means);
    const r = await raceStage(['x', 'y', 'z'], raceCfg({ floor: 0, batch: 8, capPairs: 300, pairOffset: 70 }), sampler);
    const seen = new Set<string>(), next = new Map<string, number>();
    let repeats = 0;
    for (const round of log) {
      const inRound = new Map<string, number>();
      for (const q of round) {
        expect(q.stage).toBe('race');
        const key = `${q.arm}|${q.pair}`;
        expect(seen.has(key)).toBe(false);
        seen.add(key);
        expect(q.pair).toBe(next.get(q.arm) ?? 70);
        next.set(q.arm, q.pair + 1);
        inRound.set(q.arm, (inRound.get(q.arm) ?? 0) + 1);
      }
      if ([...inRound.values()].some(c => c > 1)) repeats++;
    }
    expect(repeats).toBeGreaterThan(0);
    for (const a of r.arms) {
      expect(a.pairs).toBe((next.get(a.id) ?? 70) - 70);
      expect(a.pairs).toBeLessThanOrEqual(300);
    }
  });

  it('gives a decided arm no pair after the round of its decision and records the pair count at the decision', async () => {
    const means = new Map([['lo', 0.36], ['mid', 0.5], ['hi', 0.64], ['edge', 0.53]]);
    const { sampler, log } = landscape(8, means);
    const r = await raceStage([...means.keys()], raceCfg({ capPairs: 2000 }), sampler);
    const byId = new Map(r.arms.map(a => [a.id, a]));
    expect(byId.get('lo')!.state).toBe('flagged-low');
    expect(byId.get('hi')!.state).toBe('flagged-high');
    for (const a of r.arms) {
      if (a.decidedAt === null) { expect(a.state).toBe('undecided'); continue; }
      let count = 0, decidedRound = -1;
      log.forEach((round, i) => { for (const q of round) if (q.arm === a.id) { count++; if (count === a.decidedAt) decidedRound = i; } });
      expect(decidedRound).toBeGreaterThanOrEqual(0);
      for (let i = decidedRound + 1; i < log.length; i++) expect(log[i].some(q => q.arm === a.id)).toBe(false);
    }
    expect(r.survivors).not.toContain('lo');
    expect(r.survivors).not.toContain('hi');
    expect(r.games).toBe(2 * r.pairs);
    expect(r.rounds).toBe(log.length);
  });

  it('keeps the budget, the cap and the keep cut, and orders survivors cleared first then by distance', async () => {
    const means = new Map([['a', 0.5], ['b', 0.52], ['c', 0.47], ['d', 0.45]]);
    const { sampler } = landscape(9, means);
    const capped = await raceStage([...means.keys()], raceCfg({ capPairs: 50, keep: 2 }), sampler);
    expect(capped.arms.every(a => a.pairs <= 50)).toBe(true);
    expect(capped.survivors.length).toBe(2);
    const budget = await raceStage([...means.keys()], raceCfg({ capPairs: 5000, budgetPairs: 777, seed: 4 }), sampler);
    expect(budget.pairs).toBe(777);
    expect(budget.stopReason).toBe('budget');
    const order = budget.arms.filter(a => budget.survivors.includes(a.id));
    const sorted = [...order].sort((x, y) => Number(y.state === 'cleared') - Number(x.state === 'cleared') || Math.abs(x.mean - 0.5) - Math.abs(y.mean - 0.5));
    expect(budget.survivors).toEqual(sorted.map(a => a.id));
  });

  it('applies judge drops and a judge stop, and an async sampler gives the same result', async () => {
    const means = new Map([['a', 0.5], ['b', 0.48], ['c', 0.43], ['d', 0.57]]);
    const judge: Judge = (views, round) => round === 3 ? { drop: [{ id: 'b', reason: 'test-drop' }] } : round === 6 ? { stop: 'enough' } : {};
    const { sampler } = landscape(2, means);
    const sync = await raceStage([...means.keys()], raceCfg({ judge }), sampler);
    const asyncSampler: PairSampler = async batch => sampler(batch);
    const later = await raceStage([...means.keys()], raceCfg({ judge }), asyncSampler);
    expect(later).toEqual(sync);
    const b = sync.arms.find(a => a.id === 'b')!;
    expect(b.state).toBe('dropped');
    expect(b.reason).toBe('test-drop');
    expect(sync.rounds).toBe(6);
    expect(sync.stopReason).toBe('judge: enough');
    expect(sync.survivors).not.toContain('b');
  });

  it('refuses bad configs and bad sampler output', async () => {
    const { sampler } = landscape(1, new Map([['a', 0.5]]));
    await expect(raceStage(['a', 'a'], raceCfg(), sampler)).rejects.toThrow(/not unique/);
    await expect(raceStage(['a'], raceCfg({ kind: 'holdout' }), sampler)).rejects.toThrow(/does not fit/);
    await expect(raceStage(['a'], raceCfg({ batch: 0 }), sampler)).rejects.toThrow(/batch/);
    await expect(raceStage(['a'], raceCfg(), b => b.map(() => 0.3))).rejects.toThrow(/multiple of 0.25/);
    await expect(raceStage(['a'], raceCfg(), () => [])).rejects.toThrow(/returned 0 scores/);
  });

  it('a null grid on the band edges gives a false flag rate within alpha + 2 SE (10 arms, alpha 0.5, 200 runs)', async () => {
    const RUNS = 200, ALPHA = 0.5, grid = [0.46, 0.46, 0.46, 0.46, 0.46, 0.54, 0.54, 0.54, 0.54, 0.54];
    const ids = grid.map((_, i) => `e${i}`), means = new Map(ids.map((id, i) => [id, grid[i]]));
    let bad = 0;
    for (let s = 1; s <= RUNS; s++) {
      const { sampler } = landscape(30000 + s, means);
      const r = await raceStage(ids, raceCfg({ alpha: ALPHA, floor: 10, batch: 4, capPairs: 20000, budgetPairs: 20000, seed: 100 + s }), sampler);
      if (r.arms.some(a => a.state === 'flagged-high' || a.state === 'flagged-low')) bad++;
    }
    const rate = bad / RUNS;
    console.log(`NULL raceStage arms=10 alpha=${ALPHA} runs=${RUNS} falseFlagRate=${rate.toFixed(3)} bound=${(ALPHA + 2 * se(ALPHA, RUNS)).toFixed(3)}`);
    expect(rate).toBeLessThanOrEqual(ALPHA + 2 * se(ALPHA, RUNS));
  }, 60_000);

  it('records the stage alpha and the per-arm level that its matchmaker uses', async () => {
    const { sampler } = landscape(6, new Map([['a', 0.5], ['b', 0.4], ['c', 0.6]]));
    const r = await raceStage(['a', 'b', 'c'], raceCfg({ alpha: 0.03, capPairs: 40 }), sampler);
    expect(r.alpha).toBe(0.03);
    expect(r.alphaPerArm).toBeCloseTo(0.01, 15);
  });
});

/* ------------------------------------------------------------- streams */

describe('checkStreams', () => {
  const st = (o: Partial<StageConfig>): StageConfig => ({ name: 's', kind: 'sequence', fidelity: 'full', band: DEFAULT_BAND, alpha: 0.05, floor: 0, batch: 1, capPairs: 5, pairOffset: 0, seed: 1, ...o });

  it('refuses a holdout stage that shares a pair index with any other stage at any fidelity', async () => {
    const screen = st({ name: 'screen', kind: 'screen', fidelity: 'cheap' }), held = st({ name: 'held', kind: 'holdout', fidelity: 'full' });
    expect(() => checkStreams([screen, held])).toThrow(/across fidelities cheap and full/);
    await expect(multiFidelity(['a'], [screen, held], () => [])).rejects.toThrow(/holdout stage needs pair indices that no other stage uses/);
    expect(() => checkStreams([screen, { ...held, pairOffset: 5 }])).not.toThrow();
    expect(() => checkStreams([st({ name: 'r1' }), { ...held, pairOffset: 4 }])).toThrow(/share pair indices 4\.\. at fidelity full/);
  });

  it('lets two race stages share pair indices only at different fidelities', () => {
    expect(() => checkStreams([st({ name: 'a', kind: 'screen', fidelity: 'cheap' }), st({ name: 'b' })])).not.toThrow();
    expect(() => checkStreams([st({ name: 'a', kind: 'screen' }), st({ name: 'b' })])).toThrow(/share pair indices 0\.\. at fidelity full/);
    expect(() => checkStreams([st({ name: 'a', budgetPairs: 3 }), st({ name: 'b', pairOffset: 3 })])).not.toThrow();
  });
});

/* ---------------------------------------------------------- the benchmark */

/**
 * The default case of the contract: 24 arms. Two inside the band near 0.5, four near the band edges (0.47
 * and 0.53 inside, 0.45 and 0.55 outside), 18 clearly outside (9 from 0.36 to 0.44, 9 from 0.56 to 0.66).
 * Fixed before any benchmark run.
 */
const LANDSCAPE: readonly number[] = [0.495, 0.505, 0.47, 0.53, 0.45, 0.55,
  ...Array.from({ length: 9 }, (_, i) => 0.36 + 0.01 * i), ...Array.from({ length: 9 }, (_, i) => 0.56 + 0.0125 * i)];

/** Arms in a seeded order, so the arm order carries no hint. */
function benchArms(seed: number): Map<string, number> {
  const a = LANDSCAPE.map((m, i) => ({ m, i })), rng = mulberry32(424242 + seed);
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return new Map(a.map((x, k) => [`arm${String(k).padStart(2, '0')}`, x.m]));
}

/**
 * Solver stage settings. The race gives every open arm 10 pairs a round (floor = cap, so the matchmaker
 * spreads the picks evenly), and its confidence sequences flag arms at alpha 0.05. Its judge is
 * `BENCHMARK_RACING_JUDGE`, chosen among 11 settings on the development seeds 4,100,001 to 4,104,000 and
 * frozen before the final run. The one arm left nearest 0.5 plays the held-out stage.
 */
const HOLDOUT_PAIRS = 1000, HOLDOUT_OFFSET = 1_000_000, TOP = 1, LEVEL = 0.95;
const solverRace = (seed: number, o: Partial<StageConfig> = {}): StageConfig => ({
  name: 'race', kind: 'sequence', fidelity: 'full', band: DEFAULT_BAND, alpha: 0.05, floor: 3000, batch: 10, capPairs: 3000, keep: TOP,
  pairOffset: 0, seed, judge: racingJudge(BENCHMARK_RACING_JUDGE), ...o,
});
const solverHoldout = (seed: number): StageConfig => ({
  name: 'holdout', kind: 'holdout', fidelity: 'full', band: DEFAULT_BAND, alpha: 0.05, floor: 0, batch: 100, capPairs: HOLDOUT_PAIRS,
  pairOffset: HOLDOUT_OFFSET, seed, level: LEVEL, sdFloor: PAIR_SD_FLOOR,
});
const solverStages = (seed: number): StageConfig[] => [solverRace(seed), solverHoldout(seed)];

/** Success: at least one IN_BAND arm, and every IN_BAND arm is truly inside the band. */
function judgeRun(r: MultiFidelityResult, means: ReadonlyMap<string, number>): { success: boolean; falseInBand: boolean } {
  const falseInBand = r.claims.some(id => !inBand(means.get(id)!));
  return { success: r.claims.length > 0 && !falseInBand, falseInBand };
}

/* ----------------------------------------------------------- comparator */

/** Comparator sizes of rule A of the final measurement: 200 to 2000 pairs per arm, step 50. */
const GRID = Array.from({ length: 37 }, (_, i) => 200 + 50 * i);
const comparatorGames = (pairsPerArm: number): number => 2 * (LANDSCAPE.length * pairsPerArm + HOLDOUT_PAIRS * TOP);

/**
 * The top-1 fixed-sample optimizer at every grid size, from one stream per arm. Pair i of an arm is the
 * same keyed score at every size, so the mean at size p is a prefix sum in pair order, as in
 * `fixedSampleOptimizer`. Ties go by id, as in its survivor order. Only the picked arms play the held-out
 * stage. A test below checks the picks and the claims against `fixedSampleOptimizer`.
 */
async function comparatorCurve(seed: number, means: ReadonlyMap<string, number>): Promise<{ pick: string; claims: string[] }[]> {
  const ids = [...means.keys()], { sampler } = landscape(seed, means);
  // Sum the same keyed samples directly. The 2,000-seed benchmark used to allocate
  // a request object, a logged copy and a separate score for every arm and pair.
  const prefix = ids.map((id, arm) => {
    const mean = means.get(id)!, key = streamKey(seed, arm, 0);
    let total = 0, pair = 0;
    return GRID.map(limit => {
      for (; pair < limit; pair++) total += keyedScore(key, pair, mean);
      return Math.abs(total / limit - 0.5);
    });
  });
  const held = new Map<string, string[]>();
  const rows = [];
  for (const index of GRID.keys()) {
    let best = 0;
    for (let k = 1; k < ids.length; k++) {
      const d = prefix[k][index], b = prefix[best][index];
      if (d < b || (d === b && ids[k] < ids[best])) best = k;
    }
    const pick = ids[best];
    if (!held.has(pick)) held.set(pick, (await holdoutStage([pick], solverHoldout(0), sampler)).survivors);
    rows.push({ pick, claims: held.get(pick)! });
  }
  return rows;
}

interface BenchTotals { n: number; success: number; falseInBand: number; games: number; cost: number; compSuccess: number[]; compFalseInBand: number[] }
const newTotals = (): BenchTotals => ({ n: 0, success: 0, falseInBand: 0, games: 0, cost: 0, compSuccess: GRID.map(() => 0), compFalseInBand: GRID.map(() => 0) });

/** Adds one seed: the solver result and the comparator curve on the same keyed streams. */
async function addSeed(t: BenchTotals, seed: number, means: ReadonlyMap<string, number>, r: MultiFidelityResult): Promise<void> {
  const j = judgeRun(r, means);
  t.n++; t.success += +j.success; t.falseInBand += +j.falseInBand; t.games += r.games; t.cost += r.cost;
  (await comparatorCurve(seed, means)).forEach((c, i) => {
    const bad = c.claims.some(id => !inBand(means.get(id)!));
    t.compSuccess[i] += +(c.claims.length > 0 && !bad);
    t.compFalseInBand[i] += +bad;
  });
}

/**
 * Rule A: the smallest grid size whose comparator success count reaches the solver's. With no match up to
 * 2000 pairs per arm, the ratio is only a lower bound: the comparator games at 2000 over the solver games.
 */
function matchRuleA(t: BenchTotals): { ppa: number | null; ratio: number; compFalseInBand: number; text: string } {
  const i = t.compSuccess.findIndex(s => s >= t.success), last = GRID.length - 1, solverGames = t.games / t.n;
  if (i < 0) {
    const ratio = comparatorGames(GRID[last]) / solverGames;
    return { ppa: null, ratio, compFalseInBand: t.compFalseInBand[last] / t.n, text: `noMatchUpTo=${GRID[last]} ratioAbove=${ratio.toFixed(3)}` };
  }
  const ratio = comparatorGames(GRID[i]) / solverGames;
  return { ppa: GRID[i], ratio, compFalseInBand: t.compFalseInBand[i] / t.n, text: `pairsPerArm=${GRID[i]} ratio=${ratio.toFixed(3)} comparatorSuccess=${(t.compSuccess[i] / t.n).toFixed(4)}` };
}

/**
 * The benchmark block of this test: 2000 seeds, fixed before the first run with the frozen judge, apart
 * from the development, final and audit seeds. The floor sits below the lower bound of the final
 * measurement (3.954), so the measurement supports it. The 4x bar is not met (see the spec).
 */
const BENCH_SEEDS = Array.from({ length: 2000 }, (_, i) => 6_000_001 + i);
const RATIO_FLOOR = 3;
/** Seeds of the cheap-screen case (print only for the ratios). */
const SCREEN_SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);

describe('multiFidelity', () => {
  it('is deterministic: the same seed gives the same picks and the same result', async () => {
    const means = benchArms(7);
    const a = landscape(7, means), b = landscape(7, means);
    const ra = await multiFidelity([...means.keys()], solverStages(7), a.sampler);
    const rb = await multiFidelity([...means.keys()], solverStages(7), b.sampler);
    expect(rb).toEqual(ra);
    expect(b.log).toEqual(a.log);
    expect(JSON.stringify(rb)).toBe(JSON.stringify(ra));
  });

  it('keeps stream discipline: no repeated (arm, stage, pair), no gap, and held-out pairs apart from search pairs', async () => {
    for (const seed of [1, 2, 3]) {
      const means = benchArms(seed), { sampler, log } = landscape(seed, means);
      const r = await multiFidelity([...means.keys()], solverStages(seed), sampler);
      const seen = new Set<string>(), next = new Map<string, number>();
      let maxSearch = -1, minHeld = Infinity;
      for (const q of log.flat()) {
        const key = `${q.arm}|${q.fidelity}|${q.pair}`;
        expect(seen.has(key)).toBe(false);
        seen.add(key);
        const stream = `${q.arm}|${q.stage}`, start = q.stage === 'holdout' ? HOLDOUT_OFFSET : 0;
        expect(q.pair).toBe(next.get(stream) ?? start);
        next.set(stream, q.pair + 1);
        if (q.stage === 'holdout') minHeld = Math.min(minHeld, q.pair); else maxSearch = Math.max(maxSearch, q.pair);
      }
      expect(maxSearch).toBeLessThan(minHeld);
      expect(r.pairs).toBe(log.flat().length);
      expect(r.games).toBe(2 * r.pairs);
    }
    const st = solverStages(1);
    await expect(multiFidelity(['a'], [st[0], { ...st[1], pairOffset: 100 }], () => [])).rejects.toThrow(/share pair indices/);
    await expect(multiFidelity(['a'], [st[1], st[0]], () => [])).rejects.toThrow(/must be the last/);
  });

  it('racingJudge with no early term and no stop wait keeps the old judge, and refuses bad new options', () => {
    const view = (id: string, pairs: number, m: number): JudgeView => ({ id, state: 'undecided', retired: false, pairs, mean: m, lo: 0, hi: 1, dropped: false, capped: false });
    const views = [view('a', 40, 0.5), view('b', 40, 0.62), view('c', 40, 0.53)];
    expect(racingJudge({ z: 1, stopAt: 2 })(views, 1)).toEqual({ drop: [{ id: 'b', reason: 'racing' }], stop: '2 arms left' });
    expect(racingJudge({ z: 1, stopAt: 2, stopPairs: 41 })(views, 1)).toEqual({ drop: [{ id: 'b', reason: 'racing' }] });
    expect(racingJudge({ z: 1, stopAt: 2, early: 4 })(views, 1)).toEqual({ drop: [] });
    expect(() => racingJudge({ z: 1, stopAt: 2, early: -1 })).toThrow(/early/);
    expect(() => racingJudge({ z: 1, stopAt: 2, stopPairs: 1.5 })).toThrow(/stopPairs/);
  });

  it('the comparator fast path gives the picks, claims and games of fixedSampleOptimizer', async () => {
    let claimed = 0, empty = 0;
    for (let seed = 6_000_001; seed <= 6_000_010; seed++) {
      const means = benchArms(seed), curve = await comparatorCurve(seed, means);
      for (const ppa of [200, 900, 1350, 2000]) {
        const { sampler } = landscape(seed, means);
        const r = await fixedSampleOptimizer([...means.keys()], { fidelity: 'full', pairsPerArm: ppa, top: TOP, holdoutPairs: HOLDOUT_PAIRS, band: DEFAULT_BAND, level: LEVEL, sdFloor: PAIR_SD_FLOOR, pairOffset: 0, holdoutOffset: HOLDOUT_OFFSET, batch: 100 }, sampler);
        const c = curve[GRID.indexOf(ppa)];
        expect(r.stages[0].survivors).toEqual([c.pick]);
        expect(r.claims).toEqual(c.claims);
        expect(r.games).toBe(comparatorGames(ppa));
        if (c.claims.length > 0) claimed++; else empty++;
      }
    }
    expect(claimed).toBeGreaterThan(0);
    expect(empty).toBeGreaterThan(0);
  }, 60_000);

  it('uses at least 3x fewer games than the matched top-1 fixed-sample optimizer on the default 24-arm case (2000 seeds)', async () => {
    const t = newTotals();
    let raceStops = 0;
    for (const seed of BENCH_SEEDS) {
      const means = benchArms(seed), { sampler } = landscape(seed, means);
      const r = await multiFidelity([...means.keys()], solverStages(seed), sampler);
      if (r.stages[0].stopReason.startsWith('judge')) raceStops++;
      await addSeed(t, seed, means, r);
    }
    const m = matchRuleA(t), solverFalse = t.falseInBand / t.n;
    console.log(`BENCH default seeds=${t.n} arms=24 ${m.text} solverSuccess=${(t.success / t.n).toFixed(4)} `
      + `solverGames=${(t.games / t.n).toFixed(1)} solverFalseInBand=${solverFalse.toFixed(4)} comparatorFalseInBand=${m.compFalseInBand.toFixed(4)} judgeStops=${raceStops} (block ratio only; final measured 4.42, 95% interval 3.954 to 5.059)`);
    console.log(`BENCH default comparatorCurve ${GRID.filter((_, i) => i % 4 === 0).map(p => `${p}:${(t.compSuccess[GRID.indexOf(p)] / t.n).toFixed(4)}`).join(' ')}`);
    expect(t.n).toBe(2000);
    expect(solverFalse).toBeLessThanOrEqual(0.05);
    expect(m.compFalseInBand).toBeLessThanOrEqual(0.05);
    expect(m.ratio).toBeGreaterThanOrEqual(RATIO_FLOOR);
  }, 120_000);

  it('counts cost units apart from games with a cheap screen fidelity (second case)', async () => {
    const CHEAP = 0.25, cheapMean = (fid: string, m: number): number => (fid === 'cheap' ? 0.5 + 0.9 * (m - 0.5) : m);
    const t = newTotals();
    for (const seed of SCREEN_SEEDS) {
      const means = benchArms(seed), { sampler } = landscape(seed, means, cheapMean);
      const stages: StageConfig[] = [
        { name: 'screen', kind: 'screen', fidelity: 'cheap', band: { lo: 0.42, hi: 0.58 }, alpha: 0.5, floor: 60, batch: 20, capPairs: 60, keep: 8, pairOffset: 0, costPerPair: CHEAP, seed },
        solverRace(seed + 1),
        solverHoldout(seed),
      ];
      const r = await multiFidelity([...means.keys()], stages, sampler);
      expect(r.cost).toBeCloseTo(r.stages[0].pairs * CHEAP + r.stages[1].pairs + r.stages[2].pairs, 9);
      await addSeed(t, seed, means, r);
    }
    // The comparator plays only full pairs at cost 1 each, so its cost is its games / 2.
    const m = matchRuleA(t), solverGames = t.games / t.n, solverCost = t.cost / t.n;
    const compGames = m.ratio * solverGames;
    console.log(`BENCH cheap-screen seeds=${t.n} ${m.text} costRatio=${(compGames / 2 / solverCost).toFixed(3)} solverSuccess=${(t.success / t.n).toFixed(3)} `
      + `solverFalseInBand=${(t.falseInBand / t.n).toFixed(3)} solverGames=${solverGames.toFixed(1)} solverCost=${solverCost.toFixed(1)}`);
    expect(t.falseInBand / t.n).toBeLessThanOrEqual(0.05);
    expect(t.cost).toBeLessThan(t.games / 2);
  }, 60_000);
});
