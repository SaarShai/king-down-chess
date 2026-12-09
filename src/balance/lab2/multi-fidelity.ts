/**
 * Multi-fidelity race for the balance solver (contract: docs/specs/coev-balance-solver/spec.md).
 *
 * A candidate arm moves through stages. A `screen` or `sequence` stage is a race: an
 * `AdaptiveMatchmaker` picks the arms of each round, and each arm has its own confidence sequence at
 * level alpha / K. A decided arm stays decided and gets no more pairs. A `holdout` stage plays a fixed
 * number of fresh pairs for each surviving arm and gives a pair-blocked t-interval. Every claim rests on
 * the held-out stage alone; a race stage is a filter and can only lose a good arm.
 *
 * The unit is one colour-swapped pair. Its pair score is a multiple of 0.25 in [0, 1]. The module is
 * pure: it imports no rules, search or game code. The sampler plays the pairs.
 */
import { AdaptiveMatchmaker, DEFAULT_BAND, type ArmState, type ArmView, type Band } from './adaptive-matchmaker';

export interface PairRequest { arm: string; stage: string; fidelity: string; pair: number }
/** Returns one pair score for each request, in request order. It may return a promise. */
export type PairSampler = (batch: readonly PairRequest[]) => number[] | Promise<number[]>;

/** The sd of one pair score when the two games have no draw and the mean is 1/2: 0.5 / sqrt 2. */
export const PAIR_SD_FLOOR = 0.5 / Math.SQRT2;

export interface StageConfig {
  name: string;
  kind: 'screen' | 'sequence' | 'holdout';
  fidelity: string;
  /** Screen: the caller gives the band already widened by its margin. */
  band: Band;
  /** Family level of the confidence sequences (Bonferroni over the arms of the stage). */
  alpha: number;
  /** Pairs each arm gets first. */
  floor: number;
  /** Picks for each open arm in one round. */
  batch: number;
  /** Most pairs for one arm. Holdout: the fixed pair count of each arm. */
  capPairs: number;
  /** Most pairs for the stage. */
  budgetPairs?: number;
  /** Most arms that go to the next stage. */
  keep?: number;
  pairOffset: number;
  /** Relative cost of one pair at this fidelity (default 1). */
  costPerPair?: number;
  /** Group rule; the default judges each arm alone. */
  judge?: Judge;
  seed: number;
  /** Holdout: confidence level of each interval before the Bonferroni split (default 0.95). */
  level?: number;
  /**
   * Holdout: the Bonferroni divisor of the level (default: the number of arms). Each interval is at
   * level 1 - (1 - level) / split. A caller passes a smaller divisor only when its claim needs every arm
   * of a group to pass (an intersection-union test), so that only the groups share the error.
   */
  split?: number;
  /** Holdout: floor of the pair sd (default and minimum 0.5 / sqrt 2). */
  sdFloor?: number;
}

/** What the judge sees of one arm after a round. `capped`: the arm played `capPairs` pairs. */
export interface JudgeView extends ArmView { id: string; dropped: boolean; capped: boolean }
export interface JudgeDrop { id: string; reason: string }
/**
 * The judge's answer. `drop` removes arms from the race (state `dropped`). `stop` ends the stage after
 * this round and names the reason. The stop field is an addition to the contract (see `racingJudge`).
 */
export interface JudgeVerdict { drop?: readonly JudgeDrop[]; stop?: string }
/** Called after each round with every arm of the stage. `round` counts from 1. */
export type Judge = (views: readonly JudgeView[], round: number) => JudgeVerdict;

export type StageArmState = ArmState | 'dropped';
export type HoldoutVerdict = 'IN_BAND' | 'OUT_OF_BAND' | 'UNRESOLVED';

/**
 * One arm at the end of a stage. `decidedAt` is the pair count at which the arm left `undecided` (by a
 * flag, a clear or a drop), or null. `lo` and `hi` are the confidence sequence of a race stage and the
 * held-out interval of a holdout stage.
 */
export interface ArmOutcome {
  id: string; state: StageArmState; reason?: string; pairs: number; mean: number; lo: number; hi: number;
  decidedAt: number | null; capped: boolean;
}

export interface HoldoutRow {
  id: string; pairs: number; mean: number; sd: number; sdUsed: number; df: number; t: number; half: number;
  lo: number; hi: number; level: number; verdict: HoldoutVerdict;
}

export interface StageResult {
  name: string; kind: StageConfig['kind']; fidelity: string;
  pairs: number; games: number; rounds: number; cost: number;
  /** `no-open-arm`, `budget`, `held-out` or `judge: <reason>`. */
  stopReason: string;
  arms: ArmOutcome[];
  /** Race: the arms that go on, in order. Holdout: the IN_BAND arms. */
  survivors: string[];
  /** Holdout only: one row for each arm, in arm order. */
  rows?: HoldoutRow[];
  /** Race only: the family level of the stage, and the level of each confidence sequence (alpha / K). */
  alpha?: number;
  alphaPerArm?: number;
}

export interface MultiFidelityResult {
  stages: StageResult[];
  holdout: HoldoutRow[];
  /** The IN_BAND arms of the held-out stage. */
  claims: string[];
  pairs: number; games: number; cost: number;
}

/* ------------------------------------------------------------------ Student t */

const LANCZOS = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
  12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];

/** ln Gamma(x) for x > 0 (Lanczos, g = 7, n = 9; relative error near 1e-15). */
export function lnGamma(x: number): number {
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lnGamma(1 - x);
  const z = x - 1;
  let a = LANCZOS[0];
  const t = z + 7.5;
  for (let i = 1; i < 9; i++) a += LANCZOS[i] / (z + i);
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(a);
}

/** Continued fraction of the incomplete beta function (modified Lentz). */
function betaFraction(x: number, a: number, b: number): number {
  const tiny = 1e-300, eps = 1e-15;
  const qab = a + b, qap = a + 1, qam = a - 1;
  let c = 1, d = 1 - (qab * x) / qap;
  if (Math.abs(d) < tiny) d = tiny;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 100_000; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c; if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d; h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d; if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c; if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < eps) return h;
  }
  throw new Error(`regIncBeta: the continued fraction did not converge for x ${x}, a ${a}, b ${b}`);
}

/** The regularized incomplete beta function I_x(a, b), for a, b > 0 and x in [0, 1]. */
export function regIncBeta(x: number, a: number, b: number): number {
  if (!(a > 0 && b > 0)) throw new Error(`regIncBeta: a ${a} and b ${b} must be > 0`);
  if (!(x >= 0 && x <= 1)) throw new Error(`regIncBeta: x ${x} is not in [0, 1]`);
  if (x === 0 || x === 1) return x;
  const lnFront = lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log1p(-x);
  if (x < (a + 1) / (a + b + 2)) return Math.exp(lnFront) * betaFraction(x, a, b) / a;
  return 1 - Math.exp(lnFront) * betaFraction(1 - x, b, a) / b;
}

/** The Student t distribution function P(T <= t) with `df` > 0 degrees of freedom. */
export function studentTCdf(t: number, df: number): number {
  if (!(df > 0)) throw new Error(`studentTCdf: df ${df} must be > 0`);
  if (Number.isNaN(t)) return NaN;
  if (t === Infinity) return 1;
  if (t === -Infinity) return 0;
  const tail = 0.5 * regIncBeta(df / (df + t * t), df / 2, 0.5);
  return t > 0 ? 1 - tail : tail;
}

/**
 * The quantile q with P(T <= q) = p for the Student t distribution with `df` > 0 degrees of freedom.
 * It inverts `studentTCdf` by bisection on a doubling bracket, to a relative width of 1e-13. The two-sided
 * critical value of a confidence level L is `studentTQuantile(1 - (1 - L) / 2, df)`.
 */
export function studentTQuantile(p: number, df: number): number {
  if (!(p > 0 && p < 1)) throw new Error(`studentTQuantile: p ${p} is not in (0, 1)`);
  if (!(df > 0)) throw new Error(`studentTQuantile: df ${df} must be > 0`);
  if (p === 0.5) return 0;
  if (p < 0.5) return -studentTQuantile(1 - p, df);
  let lo = 0, hi = 1;
  while (studentTCdf(hi, df) < p) { lo = hi; hi *= 2; if (hi > 1e300) return Infinity; }
  for (let i = 0; i < 400 && hi - lo > 1e-13 * hi; i++) {
    const mid = (lo + hi) / 2;
    if (studentTCdf(mid, df) < p) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/* --------------------------------------------------------------- held-out */

// All arms at one holdout stage use the same confidence level and sample size.
let lastCritical: { df: number; level: number; t: number } | undefined;
function criticalValue(df: number, level: number): number {
  if (!lastCritical || lastCritical.df !== df || lastCritical.level !== level) {
    lastCritical = { df, level, t: studentTQuantile(1 - (1 - level) / 2, df) };
  }
  return lastCritical.t;
}

/**
 * Throws when `sdFloor` is below `PAIR_SD_FLOOR`. A lower floor lets a short stream of equal pair scores
 * (for example all draws) give a near-zero width and a false IN_BAND. A caller may raise the floor.
 */
export function checkSdFloor(what: string, sdFloor: number): void {
  if (!(Number.isFinite(sdFloor) && sdFloor >= PAIR_SD_FLOOR)) throw new Error(`${what}: sdFloor ${sdFloor} is below the minimum ${PAIR_SD_FLOOR} (0.5 / sqrt 2)`);
}

/**
 * The pair-blocked t-interval of the mean pair score at confidence `level` (two-sided), with the pair sd
 * floored at `sdFloor` (at least `PAIR_SD_FLOOR`). The bounds are clipped to [0, 1]. Needs at least two
 * pair scores.
 */
export function holdoutInterval(pairScores: readonly number[], level: number, sdFloor = PAIR_SD_FLOOR):
  { n: number; mean: number; sd: number; sdUsed: number; df: number; t: number; half: number; lo: number; hi: number; level: number } {
  const n = pairScores.length;
  if (n < 2) throw new Error(`holdoutInterval: needs at least 2 pair scores, got ${n}`);
  if (!(level > 0 && level < 1)) throw new Error(`holdoutInterval: level ${level} is not in (0, 1)`);
  checkSdFloor('holdoutInterval', sdFloor);
  let s = 0;
  for (const x of pairScores) s += x;
  const mean = s / n;
  let ss = 0;
  for (const x of pairScores) ss += (x - mean) * (x - mean);
  const sd = Math.sqrt(ss / (n - 1)), sdUsed = Math.max(sd, sdFloor), df = n - 1;
  const t = criticalValue(df, level), half = (t * sdUsed) / Math.sqrt(n);
  return { n, mean, sd, sdUsed, df, t, half, lo: Math.max(0, mean - half), hi: Math.min(1, mean + half), level };
}

/** IN_BAND: the whole interval is inside the band. OUT_OF_BAND: it is wholly outside. Else UNRESOLVED. */
export function bandVerdict(lo: number, hi: number, band: Band): HoldoutVerdict {
  if (lo >= band.lo && hi <= band.hi) return 'IN_BAND';
  if (hi < band.lo || lo > band.hi) return 'OUT_OF_BAND';
  return 'UNRESOLVED';
}

/* ---------------------------------------------------------------- checks */

function checkBand(what: string, band: Band): void {
  if (!(band && band.lo >= 0 && band.lo < band.hi && band.hi <= 1)) throw new Error(`${what}: band [${band?.lo}, ${band?.hi}] is not inside [0, 1]`);
}

function wholeAtLeast(what: string, name: string, x: number, min: number): void {
  if (!(Number.isSafeInteger(x) && x >= min)) throw new Error(`${what}: ${name} ${x} is not a whole number >= ${min}`);
}

function checkArms(what: string, arms: readonly string[]): void {
  const seen = new Set<string>();
  for (const id of arms) {
    if (typeof id !== 'string' || !id) throw new Error(`${what}: an arm id is empty`);
    if (seen.has(id)) throw new Error(`${what}: arm id ${id} is not unique`);
    seen.add(id);
  }
}

function checkStage(cfg: StageConfig, holdout: boolean): void {
  const what = `stage ${cfg.name}`;
  if (typeof cfg.name !== 'string' || !cfg.name) throw new Error('stage: name is empty');
  if (!['screen', 'sequence', 'holdout'].includes(cfg.kind)) throw new Error(`${what}: unknown kind ${cfg.kind}`);
  if ((cfg.kind === 'holdout') !== holdout) throw new Error(`${what}: kind ${cfg.kind} does not fit ${holdout ? 'holdoutStage' : 'raceStage'}`);
  if (typeof cfg.fidelity !== 'string' || !cfg.fidelity) throw new Error(`${what}: fidelity is empty`);
  checkBand(what, cfg.band);
  if (!(cfg.alpha > 0 && cfg.alpha < 1)) throw new Error(`${what}: alpha ${cfg.alpha} is not in (0, 1)`);
  wholeAtLeast(what, 'floor', cfg.floor, 0);
  wholeAtLeast(what, 'batch', cfg.batch, 1);
  wholeAtLeast(what, 'capPairs', cfg.capPairs, holdout ? 2 : 1);
  wholeAtLeast(what, 'pairOffset', cfg.pairOffset, 0);
  if (cfg.budgetPairs !== undefined) wholeAtLeast(what, 'budgetPairs', cfg.budgetPairs, 0);
  if (cfg.keep !== undefined) wholeAtLeast(what, 'keep', cfg.keep, 0);
  if (cfg.costPerPair !== undefined && !(cfg.costPerPair >= 0 && Number.isFinite(cfg.costPerPair))) throw new Error(`${what}: costPerPair ${cfg.costPerPair} must be a finite number >= 0`);
  if (cfg.level !== undefined && !(cfg.level > 0 && cfg.level < 1)) throw new Error(`${what}: level ${cfg.level} is not in (0, 1)`);
  if (cfg.sdFloor !== undefined) checkSdFloor(what, cfg.sdFloor);
  if (cfg.split !== undefined) wholeAtLeast(what, 'split', cfg.split, 1);
  if (!Number.isFinite(cfg.seed)) throw new Error(`${what}: seed is not a number`);
}

async function play(sampler: PairSampler, batch: readonly PairRequest[], what: string): Promise<number[]> {
  const out = await sampler(batch);
  if (!Array.isArray(out) || out.length !== batch.length) throw new Error(`${what}: the sampler returned ${Array.isArray(out) ? out.length : 'no'} scores for ${batch.length} requests`);
  out.forEach((x, i) => {
    if (!(x >= 0 && x <= 1 && Number.isInteger(x * 4))) throw new Error(`${what}: pair score ${x} of arm ${batch[i].arm} pair ${batch[i].pair} is not a multiple of 0.25 in [0, 1]`);
  });
  return out;
}

const isFlag = (s: StageArmState): boolean => s === 'flagged-high' || s === 'flagged-low';
const distance = (m: number): number => (Number.isNaN(m) ? Infinity : Math.abs(m - 0.5));

/** Survivor order: cleared first, then nearest to 0.5 (no data last), then by id. */
function survivorOrder(arms: readonly ArmOutcome[], keep?: number): string[] {
  const out = arms.filter(a => !isFlag(a.state) && a.state !== 'dropped')
    .sort((a, b) => Number(b.state === 'cleared') - Number(a.state === 'cleared') || distance(a.mean) - distance(b.mean) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map(a => a.id);
  return keep === undefined ? out : out.slice(0, keep);
}

/* ------------------------------------------------------------------ race */

/**
 * One race stage (`screen` or `sequence`). An `AdaptiveMatchmaker` (policy `adaptive`, the stage band,
 * floor, alpha and seed) picks `batch` x (open arms) arms each round, and the stage sends one sampler
 * batch for each round. Each arm takes its pairs in index order from `pairOffset`, with no gap, also when
 * a round picks it more than once. A pick past `capPairs` or past `budgetPairs` is cancelled. After the
 * round, the stage retires each decided arm, each arm at `capPairs` and each arm that the judge drops.
 * The stage ends when no arm is open, at `budgetPairs`, or when the judge stops it.
 *
 * The result depends only on the arm order, the config and the sampler results.
 */
export async function raceStage(arms: readonly string[], cfg: StageConfig, sampler: PairSampler): Promise<StageResult> {
  checkStage(cfg, false);
  checkArms(`stage ${cfg.name}`, arms);
  const cost = cfg.costPerPair ?? 1, what = `stage ${cfg.name}`;
  const base = { name: cfg.name, kind: cfg.kind, fidelity: cfg.fidelity };
  if (!arms.length) return { ...base, pairs: 0, games: 0, rounds: 0, cost: 0, stopReason: 'no-open-arm', arms: [], survivors: [], alpha: cfg.alpha, alphaPerArm: cfg.alpha };
  const mm = new AdaptiveMatchmaker({ ids: arms, seed: cfg.seed, band: cfg.band, floor: cfg.floor, alpha: cfg.alpha, policy: 'adaptive' });
  const requested = new Map<string, number>(arms.map(id => [id, 0]));
  const decidedAt = new Map<string, number>();
  const dropped = new Map<string, string>();
  let total = 0, rounds = 0, stopReason = 'no-open-arm';
  for (;;) {
    const open = mm.summary().open;
    if (open === 0) break;
    let want = cfg.batch * open;
    if (cfg.budgetPairs !== undefined) {
      const left = cfg.budgetPairs - total;
      if (left <= 0) { stopReason = 'budget'; break; }
      want = Math.min(want, left);
    }
    const picks = mm.nextBatch(want);
    if (!picks.length) break;
    const batch: PairRequest[] = [];
    for (const id of picks) {
      const n = requested.get(id)!;
      if (n >= cfg.capPairs) { mm.cancel(id, 1); continue; }
      batch.push({ arm: id, stage: cfg.name, fidelity: cfg.fidelity, pair: cfg.pairOffset + n });
      requested.set(id, n + 1);
    }
    if (batch.length) {
      const scores = await play(sampler, batch, what);
      rounds++;
      total += batch.length;
      batch.forEach((r, i) => {
        mm.observe(r.arm, scores[i]);
        if (!decidedAt.has(r.arm) && mm.stateOf(r.arm) !== 'undecided') decidedAt.set(r.arm, mm.state(r.arm).pairs);
      });
    }
    for (const id of arms) {
      if (mm.state(id).retired) continue;
      if (mm.stateOf(id) !== 'undecided' || requested.get(id)! >= cfg.capPairs) mm.retire(id);
    }
    if (!batch.length || !cfg.judge) continue;
    const views: JudgeView[] = arms.map(id => ({ id, ...mm.state(id), dropped: dropped.has(id), capped: requested.get(id)! >= cfg.capPairs }));
    const verdict = cfg.judge(views, rounds) ?? {};
    for (const d of verdict.drop ?? []) {
      if (!requested.has(d.id)) throw new Error(`${what}: the judge dropped an unknown arm ${d.id}`);
      if (dropped.has(d.id)) continue;
      const s = mm.stateOf(d.id);
      if (s === 'flagged-high' || s === 'flagged-low') continue;
      dropped.set(d.id, d.reason || 'judge');
      if (!decidedAt.has(d.id)) decidedAt.set(d.id, mm.state(d.id).pairs);
      mm.retire(d.id);
    }
    if (verdict.stop) { stopReason = `judge: ${verdict.stop}`; break; }
  }
  const outcomes: ArmOutcome[] = arms.map(id => {
    const v = mm.state(id), reason = dropped.get(id);
    const o: ArmOutcome = { id, state: reason !== undefined ? 'dropped' : v.state, pairs: v.pairs, mean: v.mean, lo: v.lo, hi: v.hi, decidedAt: decidedAt.get(id) ?? null, capped: v.pairs >= cfg.capPairs };
    if (reason !== undefined) o.reason = reason;
    return o;
  });
  return {
    ...base, pairs: total, games: 2 * total, rounds, cost: total * cost, stopReason, arms: outcomes, survivors: survivorOrder(outcomes, cfg.keep),
    alpha: mm.alpha, alphaPerArm: mm.alpha / arms.length,
  };
}

/* --------------------------------------------------------------- holdout */

/**
 * The held-out stage. Each arm plays exactly `capPairs` pairs from `pairOffset`; no arm stops early.
 * Each round asks for up to `batch` pairs of every arm in one sampler batch. Each interval is the
 * pair-blocked t-interval at level 1 - (1 - level) / m, m = `split` or else the number of arms (Bonferroni).
 */
export async function holdoutStage(arms: readonly string[], cfg: StageConfig, sampler: PairSampler): Promise<StageResult> {
  checkStage(cfg, true);
  checkArms(`stage ${cfg.name}`, arms);
  const what = `stage ${cfg.name}`, m = arms.length, cost = cfg.costPerPair ?? 1;
  const base = { name: cfg.name, kind: cfg.kind, fidelity: cfg.fidelity };
  if (!m) return { ...base, pairs: 0, games: 0, rounds: 0, cost: 0, stopReason: 'held-out', arms: [], survivors: [], rows: [] };
  const scores = new Map<string, number[]>(arms.map(id => [id, []]));
  let rounds = 0;
  for (let done = 0; done < cfg.capPairs; done += cfg.batch) {
    const k = Math.min(cfg.batch, cfg.capPairs - done), batch: PairRequest[] = [];
    for (const id of arms) for (let j = 0; j < k; j++) batch.push({ arm: id, stage: cfg.name, fidelity: cfg.fidelity, pair: cfg.pairOffset + done + j });
    const out = await play(sampler, batch, what);
    batch.forEach((r, i) => scores.get(r.arm)!.push(out[i]));
    rounds++;
  }
  const band = cfg.band, level = 1 - (1 - (cfg.level ?? 0.95)) / (cfg.split ?? m), sdFloor = cfg.sdFloor ?? PAIR_SD_FLOOR;
  const rows: HoldoutRow[] = arms.map(id => {
    const iv = holdoutInterval(scores.get(id)!, level, sdFloor);
    return { id, pairs: iv.n, mean: iv.mean, sd: iv.sd, sdUsed: iv.sdUsed, df: iv.df, t: iv.t, half: iv.half, lo: iv.lo, hi: iv.hi, level, verdict: bandVerdict(iv.lo, iv.hi, band) };
  });
  const total = m * cfg.capPairs;
  return {
    ...base, pairs: total, games: 2 * total, rounds, cost: total * cost, stopReason: 'held-out',
    arms: rows.map(r => ({ id: r.id, state: 'undecided', pairs: r.pairs, mean: r.mean, lo: r.lo, hi: r.hi, decidedAt: null, capped: true })),
    survivors: rows.filter(r => r.verdict === 'IN_BAND').map(r => r.id), rows,
  };
}

/* -------------------------------------------------------------- pipeline */

/**
 * Throws when two stages can share a pair index of one arm. A race stage may use pairs
 * pairOffset .. pairOffset + capPairs - 1 (or up to its budget); a holdout stage uses exactly that range.
 * Two race stages may share indices only at different fidelities (a race is a filter). A holdout stage
 * may share no index with any other stage at any fidelity: a sampler may seed the opening and the army of
 * a pair from the arm and the pair index alone, so pair i at a cheap fidelity and pair i at the target
 * fidelity can be correlated. The held-out claim needs pairs that the search never saw.
 */
export function checkStreams(stages: readonly StageConfig[]): void {
  const ranges = stages.map(s => ({ name: s.name, fid: s.fidelity, holdout: s.kind === 'holdout', lo: s.pairOffset, hi: s.pairOffset + Math.min(s.capPairs, s.budgetPairs ?? Infinity) }));
  for (let i = 0; i < ranges.length; i++) for (let j = i + 1; j < ranges.length; j++) {
    const a = ranges[i], b = ranges[j];
    if (!(a.lo < b.hi && b.lo < a.hi)) continue;
    if (a.fid === b.fid) throw new Error(`multiFidelity: stages ${a.name} and ${b.name} share pair indices ${Math.max(a.lo, b.lo)}.. at fidelity ${a.fid}`);
    if (a.holdout || b.holdout) throw new Error(`multiFidelity: stages ${a.name} and ${b.name} share pair indices ${Math.max(a.lo, b.lo)}.. across fidelities ${a.fid} and ${b.fid}; a holdout stage needs pair indices that no other stage uses`);
  }
}

/**
 * Runs the stages in order. Each stage takes the survivors of the stage before it. At most one holdout
 * stage is allowed, and it must be the last. Totals count every stage.
 */
export async function multiFidelity(arms: readonly string[], stages: readonly StageConfig[], sampler: PairSampler): Promise<MultiFidelityResult> {
  if (!stages.length) throw new Error('multiFidelity: no stage');
  checkArms('multiFidelity', arms);
  const names = new Set<string>();
  stages.forEach((s, i) => {
    if (names.has(s.name)) throw new Error(`multiFidelity: stage name ${s.name} is not unique`);
    names.add(s.name);
    if (s.kind === 'holdout' && i !== stages.length - 1) throw new Error(`multiFidelity: holdout stage ${s.name} must be the last stage`);
  });
  checkStreams(stages);
  const out: StageResult[] = [];
  let current: readonly string[] = arms;
  for (const s of stages) {
    const r = s.kind === 'holdout' ? await holdoutStage(current, s, sampler) : await raceStage(current, s, sampler);
    out.push(r);
    current = r.survivors;
  }
  const last = out[out.length - 1], holdout = last.rows ?? [];
  return {
    stages: out, holdout, claims: holdout.filter(r => r.verdict === 'IN_BAND').map(r => r.id),
    pairs: out.reduce((a, r) => a + r.pairs, 0), games: out.reduce((a, r) => a + r.games, 0), cost: out.reduce((a, r) => a + r.cost, 0),
  };
}

export interface FixedSampleOptions {
  fidelity: string;
  pairsPerArm: number;
  /** Arms nearest 0.5 that play the held-out stage. */
  top: number;
  holdoutPairs: number;
  band?: Band;
  level?: number;
  sdFloor?: number;
  pairOffset: number;
  holdoutOffset: number;
  costPerPair?: number;
  /** Pairs of each arm in one sampler batch (default 50). */
  batch?: number;
}

/**
 * The old method, the comparator of the benchmark: every arm plays `pairsPerArm` pairs from `pairOffset`,
 * and the `top` arms nearest 0.5 (ties by id) play the held-out stage of `holdoutStage`.
 */
export async function fixedSampleOptimizer(arms: readonly string[], o: FixedSampleOptions, sampler: PairSampler): Promise<MultiFidelityResult> {
  checkArms('fixedSampleOptimizer', arms);
  wholeAtLeast('fixedSampleOptimizer', 'pairsPerArm', o.pairsPerArm, 1);
  wholeAtLeast('fixedSampleOptimizer', 'top', o.top, 0);
  wholeAtLeast('fixedSampleOptimizer', 'pairOffset', o.pairOffset, 0);
  wholeAtLeast('fixedSampleOptimizer', 'holdoutOffset', o.holdoutOffset, 0);
  if (o.holdoutOffset < o.pairOffset + o.pairsPerArm && o.pairOffset < o.holdoutOffset + o.holdoutPairs) throw new Error('fixedSampleOptimizer: the held-out pairs overlap the search pairs');
  const band = o.band ?? DEFAULT_BAND, cost = o.costPerPair ?? 1, batchSize = o.batch ?? 50;
  checkBand('fixedSampleOptimizer', band);
  wholeAtLeast('fixedSampleOptimizer', 'batch', batchSize, 1);
  const sums = new Map<string, number>(arms.map(id => [id, 0]));
  let rounds = 0;
  for (let done = 0; done < o.pairsPerArm; done += batchSize) {
    const k = Math.min(batchSize, o.pairsPerArm - done), batch: PairRequest[] = [];
    for (const id of arms) for (let j = 0; j < k; j++) batch.push({ arm: id, stage: 'fixed', fidelity: o.fidelity, pair: o.pairOffset + done + j });
    const out = await play(sampler, batch, 'fixedSampleOptimizer');
    batch.forEach((r, i) => sums.set(r.arm, sums.get(r.arm)! + out[i]));
    rounds++;
  }
  const total = arms.length * o.pairsPerArm;
  const armsOut: ArmOutcome[] = arms.map(id => ({ id, state: 'undecided', pairs: o.pairsPerArm, mean: sums.get(id)! / o.pairsPerArm, lo: NaN, hi: NaN, decidedAt: null, capped: true }));
  const search: StageResult = {
    name: 'fixed', kind: 'screen', fidelity: o.fidelity, pairs: total, games: 2 * total, rounds, cost: total * cost,
    stopReason: 'no-open-arm', arms: armsOut, survivors: survivorOrder(armsOut, o.top),
  };
  const held = await holdoutStage(search.survivors, {
    name: 'holdout', kind: 'holdout', fidelity: o.fidelity, band, alpha: 0.05, floor: 0, batch: batchSize, capPairs: o.holdoutPairs,
    pairOffset: o.holdoutOffset, costPerPair: cost, seed: 0, level: o.level ?? 0.95, sdFloor: o.sdFloor ?? PAIR_SD_FLOOR,
  }, sampler);
  const rows = held.rows ?? [];
  return {
    stages: [search, held], holdout: rows, claims: rows.filter(r => r.verdict === 'IN_BAND').map(r => r.id),
    pairs: search.pairs + held.pairs, games: search.games + held.games, cost: search.cost + held.cost,
  };
}

/* ----------------------------------------------------------------- judges */

export interface RacingJudgeOptions {
  /** Width of each racing interval in sds of the mean. */
  z: number;
  /** Stop the stage when at most this many arms are left (not flagged, not dropped). */
  stopAt: number;
  /** Pair sd that sets the interval width (default 0.5 / sqrt 2). */
  sd?: number;
  /** Arms with fewer pairs are not judged yet (default 1). */
  minPairs?: number;
  /** Extra width early / pairs in score units, so a few noisy pairs do not drop a good arm (default 0). */
  early?: number;
  /** The stop waits until each left arm has this many pairs, or is capped or cleared (default 0). */
  stopPairs?: number;
}

/**
 * A racing judge for a filter stage. The distance of an arm is |mean - 0.5|, and its interval is the
 * distance +- (z sd / sqrt(pairs) + early / pairs). The judge drops each arm whose lower distance bound is
 * above the smallest upper distance bound (reason `racing`). It stops the stage when at most `stopAt` arms
 * are left and each of them has `stopPairs` pairs (or is capped or cleared). Its intervals are not
 * anytime-valid, so it can drop a good arm (a miss). It can never make a false claim, because each claim
 * rests on the held-out stage. With `early` and `stopPairs` at 0 it is the judge of the first audit.
 */
export function racingJudge(o: RacingJudgeOptions): Judge {
  if (!(o.z >= 0 && Number.isFinite(o.z))) throw new Error(`racingJudge: z ${o.z} must be a finite number >= 0`);
  wholeAtLeast('racingJudge', 'stopAt', o.stopAt, 1);
  const sd = o.sd ?? PAIR_SD_FLOOR, minPairs = o.minPairs ?? 1, early = o.early ?? 0, stopPairs = o.stopPairs ?? 0;
  if (!(sd > 0)) throw new Error(`racingJudge: sd ${sd} must be > 0`);
  if (!(early >= 0 && Number.isFinite(early))) throw new Error(`racingJudge: early ${early} must be a finite number >= 0`);
  wholeAtLeast('racingJudge', 'minPairs', minPairs, 1);
  wholeAtLeast('racingJudge', 'stopPairs', stopPairs, 0);
  const width = (n: number): number => (o.z * sd) / Math.sqrt(n) + early / n;
  return views => {
    const left = views.filter(v => !v.dropped && v.state !== 'flagged-high' && v.state !== 'flagged-low');
    const judged = left.filter(v => v.pairs >= minPairs);
    let best = Infinity;
    for (const v of judged) best = Math.min(best, distance(v.mean) + width(v.pairs));
    const dropped = new Set(judged.filter(v => distance(v.mean) - width(v.pairs) > best).map(v => v.id));
    const drop = [...dropped].map(id => ({ id, reason: 'racing' }));
    const rest = left.filter(v => !dropped.has(v.id));
    const ready = rest.every(v => v.pairs >= stopPairs || v.capped || v.state === 'cleared');
    return rest.length <= o.stopAt && ready ? { drop, stop: `${rest.length} arms left` } : { drop };
  };
}

/**
 * The racing judge of the matched benchmark, frozen before its final run. It won among 11 settings on
 * development seeds. The `early` term and the wait for 1000 pairs keep early noise from dropping a core arm.
 */
export const BENCHMARK_RACING_JUDGE: Readonly<Required<Omit<RacingJudgeOptions, 'sd'>>> = Object.freeze({ z: 1, early: 0.75, minPairs: 20, stopAt: 2, stopPairs: 1000 });
