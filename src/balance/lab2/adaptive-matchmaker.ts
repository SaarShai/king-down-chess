/**
 * Adaptive matchmaker for large arm grids (card pairs, power grids, powers x cards). It picks the arm
 * that plays the next colour-swapped pair, so games go to borderline or out-of-band arms, each arm
 * keeps a minimum floor, and out-of-band arms are found sooner than with a uniform round-robin.
 *
 * The unit is one colour-swapped pair. Its pair score is the mean of the subject's two game scores,
 * so it is one of 0, 0.25, 0.5, 0.75, 1. Arm ids are inputs: this module keeps no list of arms.
 *
 * The decision rule is the same for every policy, so the false-positive control does not depend on
 * the allocation. Each arm has a time-uniform confidence sequence for its mean pair score, built from
 * its own observations in its own order, at level alpha / K (Bonferroni over K arms). An arm whose
 * observations are i.i.d. keeps this guarantee under any allocation rule, because the sequence is
 * valid at every stopping time. A decided arm stays decided.
 */
import { mulberry32 } from '../../sim/rng';
import type { LabJob, LabRecord } from './types';

export interface Band { lo: number; hi: number }
/** The fair band of the mean pair score. */
export const DEFAULT_BAND: Band = Object.freeze({ lo: 0.46, hi: 0.54 });

export type ArmState = 'undecided' | 'flagged-high' | 'flagged-low' | 'cleared';
const STATES: readonly ArmState[] = ['undecided', 'flagged-high', 'flagged-low', 'cleared'];
const UNDECIDED = 0, HIGH = 1, LOW = 2, CLEARED = 3;

/** Truncation of the betting fraction (the paper's default c = 1/2). */
const LAMBDA_MAX = 0.5;

/**
 * Predictable plug-in empirical-Bernstein confidence sequence (PrPl-EB) for the mean of [0, 1]-valued
 * data: Waudby-Smith and Ramdas, "Estimating means of bounded random variables by betting", JRSS-B
 * 2024 (arXiv 2010.09686), Theorem 2 and eq. (15), with c = 1/2:
 *   C_t = sum lambda_i x_i / sum lambda_i +- (log(2/alpha) + sum v_i psi_E(lambda_i)) / sum lambda_i
 *   v_i = 4 (x_i - muhat_{i-1})^2,  psi_E(l) = (-log(1 - l) - l) / 4
 *   lambda_i = min(sqrt(2 log(2/alpha) / (sigmahat2_{i-1} i log(1 + i))), c)
 *   muhat_t = (1/2 + sum x_i) / (t + 1),  sigmahat2_t = (1/4 + sum (x_i - muhat_i)^2) / (t + 1)
 * `lo` and `hi` hold the running intersection of every C_i clipped to [0, 1]; it is also a (1 - alpha) CS.
 * Each push is O(1) and allocates nothing.
 */
export class ConfidenceSequence {
  readonly alpha: number;
  private readonly logTerm: number;
  private t = 0;
  private sumX = 0;
  private sumDev2 = 0;
  private muPrev = 0.5;
  private sig2Prev = 0.25;
  private sumL = 0;
  private sumLX = 0;
  private sumVPsi = 0;
  private lower = 0;
  private upper = 1;

  constructor(alpha: number) {
    if (!(alpha > 0 && alpha < 1)) throw new Error(`ConfidenceSequence: alpha ${alpha} is not in (0, 1)`);
    this.alpha = alpha;
    this.logTerm = Math.log(2 / alpha);
  }

  push(x: number): void {
    if (!(x >= 0 && x <= 1)) throw new Error(`ConfidenceSequence: observation ${x} is not in [0, 1]`);
    const i = this.t + 1;
    const lam = Math.min(Math.sqrt((2 * this.logTerm) / (this.sig2Prev * i * Math.log(1 + i))), LAMBDA_MAX);
    const d = x - this.muPrev;
    this.sumVPsi += 4 * d * d * ((-Math.log1p(-lam) - lam) / 4);
    this.sumL += lam;
    this.sumLX += lam * x;
    this.sumX += x;
    this.t = i;
    const mu = (0.5 + this.sumX) / (i + 1);
    this.sumDev2 += (x - mu) * (x - mu);
    this.muPrev = mu;
    this.sig2Prev = (0.25 + this.sumDev2) / (i + 1);
    const center = this.sumLX / this.sumL, radius = (this.logTerm + this.sumVPsi) / this.sumL;
    this.lower = Math.max(this.lower, center - radius);
    this.upper = Math.min(this.upper, center + radius);
  }

  get n(): number { return this.t; }
  /** The sample mean (NaN before the first observation). */
  get mean(): number { return this.t ? this.sumX / this.t : NaN; }
  get lo(): number { return this.lower; }
  get hi(): number { return this.upper; }
}

export interface MatchmakerOptions {
  ids: readonly string[];
  seed: number;
  band?: Band;
  /** Adaptive policy: pairs every arm gets before the screen starts (default 10). */
  floor?: number;
  /** Family-wise error rate over all arms (default 0.05). Each arm uses alpha / K. */
  alpha?: number;
  policy?: 'adaptive' | 'uniform' | 'uniform-elim';
  posterior?: 'normal' | 'beta';
}

/** `retired`: the caller called `retire` (the arm has no unplayed pair left); its state does not change. */
export interface ArmView { state: ArmState; retired: boolean; pairs: number; mean: number; lo: number; hi: number }

/** Prior variance of one pair score for the normal posterior (a pair score lies in [0, 1]). */
const PRIOR_VAR = 1 / 16;

/**
 * Picks the arm for the next colour-swapped pair.
 *
 * - `uniform`: round-robin over all arms in the order of `ids`, decided arms included (the fixed-N grid).
 * - `uniform-elim`: round-robin over the undecided arms only.
 * - `adaptive` (default): (1) floor: while an arm has fewer than `floor` pairs (played or pending),
 *   pick the arm with the fewest (ties: the order of `ids`), whatever its state. (2) Screen the
 *   undecided arms with a UCB index on band breach, index_k = max(m_k + c_t s_k - hi, lo - (m_k - c_t s_k)),
 *   c_t = sqrt(2 ln t), t = total pairs; the candidates are the arms with index_k > 0 (all undecided
 *   arms if there is none). (3) Thompson sampling: draw theta_k from each candidate's posterior and
 *   pick the largest breach(theta_k) = max(theta_k - hi, lo - theta_k).
 *
 * Posteriors of the mean pair score: `normal` (default) has mean (0.5 + sum x) / (n + 1) (one pseudo-pair
 * at 0.5) and variance var_k / (n + 1), var_k = (1/16 + sum (x - xbar)^2) / (n + 1); `beta` is
 * Beta(1 + sum x, 1 + n - sum x), which is conservative for pair scores.
 *
 * Pending picks: `next` and `nextBatch` record each pick as pending until `observe` of that arm
 * consumes it. Pending picks count toward the floor and toward t and n_k in the UCB index (the UCB sd
 * shrinks as s_k sqrt((n_k + 1) / (n_k + pending_k + 1))). Thompson draws use only the observed data;
 * the matchmaker never invents observations. So `nextBatch(n)` is batched Thompson sampling: each pick
 * draws fresh posterior samples, and the pending picks of the batch spread the floor and the screen.
 * The same seed and the same calls give the same picks.
 *
 * Planner calls: `cancel(id, count)` releases pending picks that will not be played (for example picks
 * that `nextRoundJobs` skipped, or games that crashed). `retire(id)` marks an arm that has no unplayed
 * pair left: it never gets another pick, its pending picks are dropped, and it counts as done. A late
 * `observe` of a retired arm still updates its confidence sequence and state.
 *
 * `next` returns null and `nextBatch` returns fewer picks (an empty list at the start) only when every
 * arm is decided or retired.
 */
export class AdaptiveMatchmaker {
  readonly ids: readonly string[];
  readonly band: Band;
  readonly floor: number;
  readonly alpha: number;
  readonly policy: 'adaptive' | 'uniform' | 'uniform-elim';
  readonly posterior: 'normal' | 'beta';
  private readonly index = new Map<string, number>();
  private readonly cs: ConfidenceSequence[];
  private readonly n: Int32Array;
  private readonly pend: Int32Array;
  private readonly sum: Float64Array;
  private readonly sumSq: Float64Array;
  private readonly st: Uint8Array;
  private readonly cand: Uint8Array;
  private readonly rng: () => number;
  private spare = NaN;
  private readonly gone: Uint8Array;
  /** Arms that are undecided and not retired. */
  private open: number;
  private observed = 0;
  private pendingTotal = 0;
  private cursor = 0;

  constructor(o: MatchmakerOptions) {
    const K = o.ids.length;
    if (!K) throw new Error('AdaptiveMatchmaker: no arm ids');
    o.ids.forEach((id, i) => {
      if (typeof id !== 'string' || !id) throw new Error(`AdaptiveMatchmaker: arm id ${i} is empty`);
      if (this.index.has(id)) throw new Error(`AdaptiveMatchmaker: arm id ${id} is not unique`);
      this.index.set(id, i);
    });
    const band = o.band ?? DEFAULT_BAND;
    if (!(band.lo >= 0 && band.lo < band.hi && band.hi <= 1)) throw new Error(`AdaptiveMatchmaker: band [${band.lo}, ${band.hi}] is not inside [0, 1]`);
    const floor = o.floor ?? 10, alpha = o.alpha ?? 0.05;
    if (!(Number.isSafeInteger(floor) && floor >= 0)) throw new Error(`AdaptiveMatchmaker: floor ${floor} is not a whole number >= 0`);
    if (!(alpha > 0 && alpha < 1)) throw new Error(`AdaptiveMatchmaker: alpha ${alpha} is not in (0, 1)`);
    if (!Number.isFinite(o.seed)) throw new Error('AdaptiveMatchmaker: seed is not a number');
    const policy = o.policy ?? 'adaptive', posterior = o.posterior ?? 'normal';
    if (!['adaptive', 'uniform', 'uniform-elim'].includes(policy)) throw new Error(`AdaptiveMatchmaker: unknown policy ${policy}`);
    if (!['normal', 'beta'].includes(posterior)) throw new Error(`AdaptiveMatchmaker: unknown posterior ${posterior}`);
    this.ids = [...o.ids];
    this.band = { lo: band.lo, hi: band.hi };
    this.floor = floor; this.alpha = alpha; this.policy = policy; this.posterior = posterior;
    this.cs = this.ids.map(() => new ConfidenceSequence(alpha / K));
    this.n = new Int32Array(K); this.pend = new Int32Array(K);
    this.sum = new Float64Array(K); this.sumSq = new Float64Array(K);
    this.st = new Uint8Array(K); this.cand = new Uint8Array(K); this.gone = new Uint8Array(K);
    this.rng = mulberry32(o.seed);
    this.open = K;
  }

  /** The arm for the next pair (recorded as pending), or null when every arm is decided or retired. */
  next(): string | null {
    const k = this.pick();
    if (k < 0) return null;
    this.pend[k]++; this.pendingTotal++;
    return this.ids[k];
  }

  /** Up to `count` picks (repeats allowed); fewer only when every arm is decided or retired. */
  nextBatch(count: number): string[] {
    if (!(Number.isSafeInteger(count) && count >= 0)) throw new Error(`nextBatch: ${count} is not a whole number >= 0`);
    const out: string[] = [];
    for (let i = 0; i < count; i++) {
      const id = this.next();
      if (id === null) break;
      out.push(id);
    }
    return out;
  }

  /**
   * Releases up to `count` pending picks of arm `id` that will not be played. Returns the number
   * released (at most the pending count of the arm).
   */
  cancel(id: string, count = 1): number {
    const k = this.at(id);
    if (!(Number.isSafeInteger(count) && count >= 0)) throw new Error(`cancel: ${count} is not a whole number >= 0`);
    const r = Math.min(count, this.pend[k]);
    this.pend[k] -= r; this.pendingTotal -= r;
    return r;
  }

  /** Arm `id` has no unplayed pair left: no more picks, its pending picks are dropped, it counts as done. */
  retire(id: string): void {
    const k = this.at(id);
    if (this.gone[k]) return;
    this.gone[k] = 1;
    this.pendingTotal -= this.pend[k]; this.pend[k] = 0;
    if (this.st[k] === UNDECIDED) this.open--;
  }

  /** One finished pair of arm `id`; consumes one pending pick of that arm if there is one. */
  observe(id: string, pairScore: number): void {
    const k = this.at(id);
    if (!(pairScore >= 0 && pairScore <= 1 && Number.isInteger(pairScore * 4))) {
      throw new Error(`observe: pair score ${pairScore} is not a multiple of 0.25 in [0, 1]`);
    }
    if (this.pend[k] > 0) { this.pend[k]--; this.pendingTotal--; }
    this.n[k]++; this.observed++;
    this.sum[k] += pairScore; this.sumSq[k] += pairScore * pairScore;
    const c = this.cs[k];
    c.push(pairScore);
    if (this.st[k] !== UNDECIDED) return;
    const { lo, hi } = this.band;
    const s = c.lo > hi ? HIGH : c.hi < lo ? LOW : c.lo >= lo && c.hi <= hi ? CLEARED : UNDECIDED;
    if (s !== UNDECIDED) { this.st[k] = s; if (!this.gone[k]) this.open--; }
  }

  /** The state of arm `id` alone (no object is made). */
  stateOf(id: string): ArmState { return STATES[this.st[this.at(id)]]; }

  state(id: string): ArmView {
    const k = this.at(id), c = this.cs[k];
    return { state: STATES[this.st[k]], retired: this.gone[k] === 1, pairs: this.n[k], mean: c.mean, lo: c.lo, hi: c.hi };
  }

  /** `open`: the arms that are undecided and not retired (the arms that can still get picks). */
  summary(): { pairs: number; pending: number; open: number; byState: Record<ArmState, number>; arms: (ArmView & { id: string })[] } {
    const byState: Record<ArmState, number> = { undecided: 0, 'flagged-high': 0, 'flagged-low': 0, cleared: 0 };
    const arms = this.ids.map(id => {
      const v = this.state(id);
      byState[v.state]++;
      return { id, ...v };
    });
    return { pairs: this.observed, pending: this.pendingTotal, open: this.open, byState, arms };
  }

  private at(id: string): number {
    const k = this.index.get(id);
    if (k === undefined) throw new Error(`AdaptiveMatchmaker: unknown arm id ${id}`);
    return k;
  }

  private pick(): number {
    if (this.open === 0) return -1;
    const K = this.ids.length, st = this.st, gone = this.gone;
    if (this.policy === 'uniform') {
      let k = this.cursor;
      while (gone[k]) k = (k + 1) % K;
      this.cursor = (k + 1) % K;
      return k;
    }
    if (this.policy === 'uniform-elim') {
      let k = this.cursor;
      while (st[k] !== UNDECIDED || gone[k]) k = (k + 1) % K;
      this.cursor = (k + 1) % K;
      return k;
    }
    const n = this.n, pend = this.pend;
    if (this.floor > 0) {
      let best = -1, bestN = Infinity;
      for (let k = 0; k < K; k++) {
        const c = n[k] + pend[k];
        if (!gone[k] && c < bestN) { best = k; bestN = c; }
      }
      if (bestN < this.floor) return best;
    }
    const { lo, hi } = this.band, beta = this.posterior === 'beta';
    const t = this.observed + this.pendingTotal;
    const ct = Math.sqrt(2 * Math.log(Math.max(t, 2)));
    const cand = this.cand;
    let count = 0;
    for (let k = 0; k < K; k++) {
      cand[k] = 0;
      if (st[k] !== UNDECIDED || gone[k]) continue;
      const nk = n[k], m = this.postMean(k, beta);
      const s = this.postSd(k, beta, m) * Math.sqrt((nk + 1) / (nk + pend[k] + 1));
      if (Math.max(m + ct * s - hi, lo - (m - ct * s)) > 0) { cand[k] = 1; count++; }
    }
    let best = -1, bestB = -Infinity;
    for (let k = 0; k < K; k++) {
      if (st[k] !== UNDECIDED || gone[k] || (count > 0 && !cand[k])) continue;
      const th = beta ? this.betaDraw(1 + this.sum[k], 1 + n[k] - this.sum[k]) : this.normalDraw(k);
      const b = Math.max(th - hi, lo - th);
      if (b > bestB) { best = k; bestB = b; }
    }
    return best;
  }

  private postMean(k: number, beta: boolean): number {
    return beta ? (1 + this.sum[k]) / (2 + this.n[k]) : (0.5 + this.sum[k]) / (this.n[k] + 1);
  }

  private postSd(k: number, beta: boolean, m: number): number {
    const nk = this.n[k];
    if (beta) return Math.sqrt((m * (1 - m)) / (nk + 3));
    const dev = nk ? Math.max(0, this.sumSq[k] - (this.sum[k] * this.sum[k]) / nk) : 0;
    return Math.sqrt((PRIOR_VAR + dev) / (nk + 1) / (nk + 1));
  }

  private normalDraw(k: number): number {
    const m = this.postMean(k, false);
    return m + this.postSd(k, false, m) * this.gauss();
  }

  /** Standard normal draw (Marsaglia polar method; the second value of each pair is kept). */
  private gauss(): number {
    if (!Number.isNaN(this.spare)) { const z = this.spare; this.spare = NaN; return z; }
    let u: number, v: number, s: number;
    do { u = 2 * this.rng() - 1; v = 2 * this.rng() - 1; s = u * u + v * v; } while (s >= 1 || s === 0);
    const f = Math.sqrt((-2 * Math.log(s)) / s);
    this.spare = v * f;
    return u * f;
  }

  /** Gamma(a, 1) draw for a >= 1 (Marsaglia and Tsang). */
  private gammaDraw(a: number): number {
    const d = a - 1 / 3, c = 1 / Math.sqrt(9 * d);
    for (;;) {
      let x: number, v: number;
      do { x = this.gauss(); v = 1 + c * x; } while (v <= 0);
      v = v * v * v;
      const u = this.rng();
      if (u < 1 - 0.0331 * x * x * x * x || Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
    }
  }

  private betaDraw(a: number, b: number): number {
    const x = this.gammaDraw(a), y = this.gammaDraw(b);
    return x / (x + y);
  }
}

/** The one mode of `rows`; throws when they mix modes (gameId and pairId are unique only within a mode). */
function oneMode(what: string, rows: readonly { mode: string }[], mode?: string): string | undefined {
  for (const r of rows) {
    if (mode === undefined) mode = r.mode;
    else if (r.mode !== mode) throw new Error(`${what}: the input mixes modes ${mode} and ${r.mode}; give one mode at a time`);
  }
  return mode;
}

const gameKey = (r: { mode: string; arm: string; gameId: number }): string => `${r.mode}\u0000${r.arm}\u0000${r.gameId}`;

/**
 * Pair scores of the complete colour-swapped pairs of each arm, in ascending `pair` order. A pair is
 * complete when its `pairId` has exactly two rows (after one row per `gameId`), one with the subject
 * as White and one as Black. Mirror-style pairs (both rows `subjectWhite`) and incomplete pairs are skipped.
 * Rule: all records come from one mode, because `gameId` and `pairId` are unique only within a mode's
 * schedule and the result is keyed by arm id. Records of more than one mode cause an error.
 */
export function pairScores(recs: readonly LabRecord[]): Map<string, number[]> {
  oneMode('pairScores', recs);
  const byArm = new Map<string, Map<number, { pair: number; rows: LabRecord[] }>>();
  const seen = new Set<string>();
  for (const r of recs) {
    const key = gameKey(r);
    if (seen.has(key)) continue;
    seen.add(key);
    let pairs = byArm.get(r.arm);
    if (!pairs) byArm.set(r.arm, pairs = new Map());
    let g = pairs.get(r.pairId);
    if (!g) pairs.set(r.pairId, g = { pair: r.pair, rows: [] });
    g.rows.push(r);
  }
  const out = new Map<string, number[]>();
  for (const [arm, pairs] of byArm) {
    const done = [...pairs.values()]
      .filter(g => g.rows.length === 2 && g.rows[0].pair === g.rows[1].pair && g.rows[0].subjectWhite !== g.rows[1].subjectWhite)
      .sort((a, b) => a.pair - b.pair);
    if (done.length) out.set(arm, done.map(g => (g.rows[0].subjectScore + g.rows[1].subjectScore) / 2));
  }
  return out;
}

/** One arm of a replay: its matchmaker state, and the pair count at which it left `undecided` (null if it did not). */
export interface ReplayedArm { id: string; state: ArmState; pairs: number; mean: number; lo: number; hi: number; decidedAt: number | null }

/**
 * The matchmaker states of an adaptive run, replayed from its records. One matchmaker with the run's
 * options observes each arm's complete colour-swapped pairs (`pairScores`) in ascending `pair` order. The
 * planner observes them in the same order, because it plays each arm's pairs in schedule order, one whole
 * round after another. A state depends only on the arm's own pairs, not on the picks, so the replay makes
 * no picks. An arm with no complete pair has 0 pairs and a NaN mean.
 * Rule: every record's arm is one of `o.ids`, and all records come from one mode (else an error).
 */
export function replayStates(recs: readonly LabRecord[], o: MatchmakerOptions): ReplayedArm[] {
  const mm = new AdaptiveMatchmaker(o), decidedAt = new Map<string, number>();
  for (const [id, xs] of pairScores(recs)) {
    if (!mm.ids.includes(id)) throw new Error(`replayStates: arm ${id} is not one of the run's played arms`);
    xs.forEach((x, i) => {
      mm.observe(id, x);
      if (!decidedAt.has(id) && mm.stateOf(id) !== 'undecided') decidedAt.set(id, i + 1);
    });
  }
  return mm.ids.map(id => {
    const { state, pairs, mean, lo, hi } = mm.state(id);
    return { id, state, pairs, mean, lo, hi, decidedAt: decidedAt.get(id) ?? null };
  });
}

/**
 * The jobs for one round of picks. Each pick (an arm id; repeats allowed) takes that arm's next pair
 * in the full schedule `jobs` (ascending `pair`) that is not yet complete and not taken by an earlier
 * pick, and adds its games that have no record and are not in flight (matched by mode, arm and
 * `gameId`). An arm with no such pair left is skipped: the caller should `cancel` that pick and, when
 * the arm has no unplayed pair at all, `retire` the arm. The jobs come back in schedule order.
 *
 * Rule: `jobs`, `recs` and `inFlight` come from one mode (else an error). This function knows only the
 * recorded games and `inFlight`. Before the next call, either wait until every job of the round is
 * recorded, or give the jobs that are issued but not yet recorded as `inFlight`; else the same games
 * are issued again.
 */
export function nextRoundJobs(jobs: readonly LabJob[], recs: readonly LabRecord[], picks: readonly string[], inFlight: readonly LabJob[] = []): LabJob[] {
  oneMode('nextRoundJobs', inFlight, oneMode('nextRoundJobs', recs, oneMode('nextRoundJobs', jobs)));
  const busy = new Set<string>();
  for (const r of recs) busy.add(gameKey(r));
  for (const j of inFlight) busy.add(gameKey(j));
  const byArm = new Map<string, LabJob[][]>();
  const groups = new Map<string, LabJob[]>();
  for (const j of jobs) {
    const key = `${j.arm}\u0000${j.pairId}`;
    let g = groups.get(key);
    if (!g) {
      groups.set(key, g = []);
      let list = byArm.get(j.arm);
      if (!list) byArm.set(j.arm, list = []);
      list.push(g);
    }
    g.push(j);
  }
  const open = new Map<string, { list: LabJob[][]; at: number }>();
  for (const [arm, list] of byArm) {
    list.sort((a, b) => a[0].pair - b[0].pair || a[0].pairId - b[0].pairId);
    open.set(arm, { list, at: 0 });
  }
  const take = new Set<number>();
  for (const id of picks) {
    const o = open.get(id);
    if (!o) continue;
    while (o.at < o.list.length && o.list[o.at].every(j => busy.has(gameKey(j)))) o.at++;
    if (o.at >= o.list.length) continue;
    for (const j of o.list[o.at]) if (!busy.has(gameKey(j))) take.add(j.gameId);
    o.at++;
  }
  return jobs.filter(j => take.has(j.gameId));
}
