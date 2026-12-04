/**
 * Paired-colour pentanomial GSPRT: a literal port of the Stockfish Fishtest normalized-Elo SPRT.
 *
 * Sources: Fishtest `server/fishtest/stats/LLRcalc.py` (regularize, results_to_pdf, stats, secular,
 * MLE_t_value, LLRjumps, LLR, LLR_normalized) and `stat_util.py` (SPRT, update_SPRT with the dynamic
 * overshoot correction); the normalized Elo note https://www.cantate.be/Fishtest/normalized_elo_practical.pdf
 * section 4.1 (the pentanomial t-value and the factor sqrt(2)).
 *
 * Units: the bounds `[elo0, elo1]` are normalized Elo (nElo). They are not logistic Elo and not pawns.
 * nElo = t * 800 / ln 10, with t = (mu - 1/2) / sigma per game; for a colour-swapped pair the per-pair
 * t-value is t * sqrt(2). The pentanomial cells are the subject's pair points 0, 0.5, 1, 1.5, 2
 * (LL, LD, DD/WL, WD, WW); the score values are i/4 with reference 1/2.
 *
 * Verdicts: H1_PASS means the LLR crossed the upper bound (accept H1: the subject is at least elo1 nElo
 * stronger than the reference; Fishtest "accepted"). H0_FAIL means the LLR crossed the lower bound
 * (accept H0: the subject is at most elo0 nElo stronger; Fishtest "rejected"). INCONCLUSIVE means no
 * crossing yet, or the MLE failed on the latest counts (`SprtState.error` then says why; the next update
 * tries again).
 *
 * Deviations from the reference: the root finder is our own bracketed bisection (not scipy brentq);
 * it throws when the bracket does not straddle the root, as brentq does. The reference asserts become
 * thrown Errors. `llrNormalized` throws on all-zero counts, negative or non-finite counts and on lengths
 * other than 3 or 5. `SprtTracker` keeps its first verdict (Fishtest recomputes the state on each call).
 * The nElo estimate and interval are additions (Fishtest reports them elsewhere); see `neloEstimate`.
 */
import type { LabRecord } from './types';

/** LL, LD, DD/WL, WD, WW: the count of pairs in which the subject scores 0, 0.5, 1, 1.5, 2 points. */
export type Pentanomial = [number, number, number, number, number];
export const NELO_DIVIDED_BY_NT = 800 / Math.LN10;

/** Normalized Elo bounds, elo0 < elo1; alpha and beta in (0, 0.5). */
export interface SprtConfig { elo0: number; elo1: number; alpha: number; beta: number }
export type SprtVerdict = 'H1_PASS' | 'H0_FAIL' | 'INCONCLUSIVE';

type Pdf = [number, number][];

/** Replace each zero count by 1e-3 (the reference `regularize`). */
export function regularize(counts: readonly number[]): number[] {
  return counts.map(c => (c === 0 ? 1e-3 : c));
}

/** The regularized total and the pdf of values i/(count-1). */
export function resultsToPdf(counts: readonly number[]): { n: number; pdf: Pdf } {
  const r = regularize(counts);
  let n = 0;
  for (const x of r) n += x;
  const k = r.length;
  return { n, pdf: r.map((x, i) => [i / (k - 1), x / n]) };
}

/** Mean and variance of a pdf; throws where the reference asserts. */
function stats(pdf: readonly (readonly [number, number])[]): [number, number] {
  const eps = 1e-3;
  let n = 0, s = 0, v = 0;
  for (const [, p] of pdf) {
    if (!(p >= -eps && p <= 1 + eps)) throw new Error(`pdf probability ${p} out of range`);
    n += p;
  }
  if (!(Math.abs(n - 1) < eps)) throw new Error(`pdf sums to ${n}, not 1`);
  for (const [a, p] of pdf) s += p * a;
  for (const [a, p] of pdf) v += p * (a - s) ** 2;
  return [s, v];
}

/**
 * Root of the secular equation sum p_i a_i / (1 + x a_i) = 0. f decreases strictly on
 * (-1/max a, -1/min a); bisection on [lower + 1e-9, upper - 1e-9] runs until the midpoint equals an end.
 */
function secular(pdf: Pdf): number {
  const eps = 1e-9;
  let v = Infinity, w = -Infinity;
  for (const [a] of pdf) { if (a < v) v = a; if (a > w) w = a; }
  if (v * w >= 0) throw new Error('secular equation requires support straddling zero');
  const f = (x: number): number => { let s = 0; for (const [a, p] of pdf) s += p * a / (1 + x * a); return s; };
  let lo = -1 / w + eps, hi = -1 / v - eps;
  const flo = f(lo), fhi = f(hi);
  if (!(flo > 0 && fhi < 0)) throw new Error('secular root is not bracketed');
  for (let i = 0; i < 400; i++) {
    const mid = (lo + hi) / 2;
    if (mid === lo || mid === hi) break;
    const fm = f(mid);
    if (fm === 0) return mid;
    if (fm > 0) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/** The maximum-likelihood pdf on the support of `pdfhat` with t-value (mu - ref)/sigma = s. */
export function mleTValue(pdfhat: readonly [number, number][], ref: number, s: number): [number, number][] {
  const n = pdfhat.length;
  let mle: Pdf = pdfhat.map(([a]) => [a, 1 / n]);
  for (let it = 0; it < 10; it++) {
    const prev = mle;
    const [mu, v] = stats(mle);
    const sigma = v ** 0.5;
    const pdf1: Pdf = pdfhat.map(([a, p]) => [a - ref - s * sigma * (1 + ((mu - a) / sigma) ** 2) / 2, p]);
    const x = secular(pdf1);
    mle = pdfhat.map(([a, p], i) => [a, p / (1 + x * pdf1[i][0])]);
    let d = 0;
    for (let i = 0; i < n; i++) d = Math.max(d, Math.abs(prev[i][1] - mle[i][1]));
    if (d < 1e-9) break;
  }
  const [mu, v] = stats(mle);
  if (!(Math.abs(s - (mu - ref) / v ** 0.5) < 1e-5)) throw new Error(`MLE t-value did not converge for s = ${s}`);
  return mle;
}

/** N times the mean LLR jump: the reference `LLR_normalized`. 3 counts [L, D, W] or 5 pentanomial. */
export function llrNormalized(elo0: number, elo1: number, counts: readonly number[]): number {
  if (counts.length !== 3 && counts.length !== 5) throw new Error(`llrNormalized needs 3 or 5 counts, got ${counts.length}`);
  if (counts.some(c => !Number.isFinite(c) || c < 0)) throw new Error('llrNormalized needs finite counts >= 0');
  if (counts.every(c => c === 0)) throw new Error('llrNormalized needs at least one result');
  const k = counts.length === 5 ? 2 ** 0.5 : 1;
  const t0 = elo0 / NELO_DIVIDED_BY_NT * k, t1 = elo1 / NELO_DIVIDED_BY_NT * k;
  const { n, pdf } = resultsToPdf(counts);
  const p0 = mleTValue(pdf, 0.5, t0), p1 = mleTValue(pdf, 0.5, t1);
  const jumps: Pdf = pdf.map(([, p], i) => [Math.log(p1[i][1]) - Math.log(p0[i][1]), p]);
  return n * stats(jumps)[0];
}

/** Wald bounds: lower = ln(beta/(1-alpha)), upper = ln((1-beta)/alpha). */
export function sprtBounds(alpha: number, beta: number): { lower: number; upper: number } {
  return { lower: Math.log(beta / (1 - alpha)), upper: Math.log((1 - beta) / alpha) };
}

/**
 * Largest |bound| in nElo for the pentanomial test, exclusive: (2/3) * NELO_DIVIDED_BY_NT = 231.62. At
 * per-pair t >= 2 sqrt(2)/3 the first MLE step (uniform start: mu 1/2, sigma sqrt(1/8)) makes every
 * shifted support value of the secular equation negative, so `llrNormalized` throws on every count
 * vector. Seeded scan (2000 vectors per bound: 1000 random cells 0..59 with 15% zeros, 1000 streams of
 * 1..60 pairs; families [0, B], [-B, 0], [-B, B]): sporadic 'MLE t-value did not converge' throws from
 * B = 115 (1-2) to B = 231.6 (14-35, mostly with an empty cell); 2000 of 2000 secular throws from
 * B = 231.7 on. An exhaustive scan of every count vector with 1 to 20 pairs (53,129 vectors) finds the
 * first sporadic throws lower: none up to B = 80, 2 at [0, 90], 14 at [0, 100], 21 at [0, 110]. Keep
 * practical bounds at or below about 80 nElo. `SprtTracker` skips an update that throws and tries again
 * at the next update.
 */
const MAX_NELO = 2 / 3 * NELO_DIVIDED_BY_NT;

export function validateSprt(cfg: SprtConfig): SprtConfig {
  const { elo0, elo1, alpha, beta } = cfg;
  if (!Number.isFinite(elo0) || !Number.isFinite(elo1)) throw new Error(`SPRT bounds must be finite nElo, got [${elo0}, ${elo1}]`);
  if (!(elo0 < elo1)) throw new Error(`SPRT needs elo0 < elo1, got [${elo0}, ${elo1}]`);
  if (!(Math.max(Math.abs(elo0), Math.abs(elo1)) < MAX_NELO)) throw new Error(`SPRT bounds must be inside (-${MAX_NELO.toFixed(2)}, ${MAX_NELO.toFixed(2)}) nElo (the MLE fails above), got [${elo0}, ${elo1}]`);
  if (!(alpha > 0 && alpha < 0.5)) throw new Error(`SPRT alpha must be in (0, 0.5), got ${alpha}`);
  if (!(beta > 0 && beta < 0.5)) throw new Error(`SPRT beta must be in (0, 0.5), got ${beta}`);
  return cfg;
}

export interface SprtState {
  pairs: number; counts: Pentanomial; llr: number; lower: number; upper: number; o0: number; o1: number;
  verdict: SprtVerdict; nElo: number; nEloLo: number; nEloHi: number;
  /** Set only by `SprtTracker` when `llrNormalized` throws on these counts: llr is NaN, verdict INCONCLUSIVE. Not final. */
  error?: string;
}

/**
 * nElo point estimate and 95% interval from the raw (not regularized) pentanomial. t = (mu - 1/2)/sigma
 * over pair scores i/4, nElo = t * NELO_DIVIDED_BY_NT / sqrt(2). The interval is the delta method on
 * the sample moments (E x, E x^2): Var t = g' C g / N. All three are NaN with no pair; with zero
 * variance (every pair in one cell) nElo is +-Infinity or NaN (mu = 1/2) and the interval is NaN.
 */
function neloEstimate(counts: Pentanomial): { nElo: number; nEloLo: number; nEloHi: number } {
  const n = counts.reduce((a, b) => a + b, 0);
  if (n <= 0) return { nElo: NaN, nEloLo: NaN, nEloHi: NaN };
  let m1 = 0, m2 = 0, m3 = 0, m4 = 0;
  counts.forEach((c, i) => { const x = i / 4, p = c / n; m1 += p * x; m2 += p * x * x; m3 += p * x ** 3; m4 += p * x ** 4; });
  const v = m2 - m1 * m1, k = NELO_DIVIDED_BY_NT / Math.SQRT2;
  if (!(v > 1e-15)) return { nElo: m1 === 0.5 ? NaN : (m1 > 0.5 ? Infinity : -Infinity), nEloLo: NaN, nEloHi: NaN };
  const sd = Math.sqrt(v), d = m1 - 0.5, t = d / sd;
  const g1 = 1 / sd + d * m1 / (sd * v), g2 = -d / (2 * sd * v);
  const c11 = v, c12 = m3 - m1 * m2, c22 = m4 - m2 * m2;
  const se = Math.sqrt(Math.max(0, (g1 * g1 * c11 + 2 * g1 * g2 * c12 + g2 * g2 * c22) / n));
  return { nElo: t * k, nEloLo: (t - 1.959963984540054 * se) * k, nEloHi: (t + 1.959963984540054 * se) * k };
}

function stateOf(counts: Pentanomial, cfg: SprtConfig, o0: number, o1: number, given?: number): SprtState {
  const c = [...counts] as Pentanomial;
  const pairs = c.reduce((a, b) => a + b, 0);
  const { lower, upper } = sprtBounds(cfg.alpha, cfg.beta);
  const llr = given ?? (pairs > 0 ? llrNormalized(cfg.elo0, cfg.elo1, c) : 0);
  const verdict: SprtVerdict = llr < lower + o0 ? 'H0_FAIL' : llr > upper - o1 ? 'H1_PASS' : 'INCONCLUSIVE';
  return { pairs, counts: c, llr, lower, upper, o0, o1, verdict, ...neloEstimate(c) };
}

function checkCounts(counts: Pentanomial): void {
  if (counts.length !== 5 || counts.some(x => !Number.isInteger(x) || x < 0)) throw new Error(`pentanomial needs 5 integer counts >= 0, got [${counts.join(', ')}]`);
}

/** Stateless verdict with plain Wald bounds (o0 = o1 = 0). The caller enforces any pair budget. */
export function sprtVerdict(counts: Pentanomial, cfg: SprtConfig): SprtState {
  validateSprt(cfg); checkCounts(counts);
  return stateOf(counts, cfg, 0, 0);
}

export interface Overshoot { lastUpdate: number; skippedUpdates: number; ref0: number; m0: number; sq0: number; ref1: number; m1: number; sq1: number }

/**
 * The stateful `update_SPRT` port with the dynamic overshoot correction. `update` takes the cumulative
 * counts. A count total that is not a multiple of `batchSize` (illegal update) or that is below the last
 * one (lost samples) drops the overshoot record for good; a jump of more than one batch resets ref0 and
 * ref1 and counts the skipped updates. Once a verdict is reached the tracker keeps that state: later
 * updates return it unchanged (the test stopped there). When `llrNormalized` throws (a rare MLE failure,
 * see `MAX_NELO`) the state of that update is INCONCLUSIVE with llr NaN and `error` set. The overshoot
 * record does not change, so the next update tries again and the reference's skipped-update rule resets
 * ref0 and ref1.
 */
export class SprtTracker {
  readonly cfg: SprtConfig;
  readonly batchSize: number;
  illegalUpdate: number | null = null;
  lostSamples: number | null = null;
  private o: Overshoot | null = { lastUpdate: 0, skippedUpdates: 0, ref0: 0, m0: 0, sq0: 0, ref1: 0, m1: 0, sq1: 0 };
  private last: SprtState | null = null;

  constructor(cfg: SprtConfig, batchSize = 1) {
    this.cfg = validateSprt(cfg);
    if (!Number.isInteger(batchSize) || batchSize < 1) throw new Error(`SPRT batch size must be a positive integer, got ${batchSize}`);
    this.batchSize = batchSize;
  }

  /** A copy of the overshoot record, or null after an invalidation. */
  get overshoot(): Overshoot | null { return this.o ? { ...this.o } : null; }
  get state(): SprtState | null { return this.last; }

  update(counts: Pentanomial): SprtState {
    checkCounts(counts);
    if (this.last && this.last.verdict !== 'INCONCLUSIVE') return this.last;
    const num = counts.reduce((a, b) => a + b, 0);
    let llr = 0;
    try { if (num > 0) llr = llrNormalized(this.cfg.elo0, this.cfg.elo1, counts); }
    catch (e) {
      const st = stateOf(counts, this.cfg, this.last?.o0 ?? 0, this.last?.o1 ?? 0, NaN);
      return (this.last = { ...st, verdict: 'INCONCLUSIVE', error: e instanceof Error ? e.message : String(e) });
    }
    if (num % this.batchSize !== 0) { this.illegalUpdate = num; this.o = null; }
    const o = this.o;
    if (o) {
      if (num < o.lastUpdate) { this.lostSamples = o.lastUpdate - num; this.o = null; }
      else {
        if (num === o.lastUpdate) { /* same data */ }
        else if (num === o.lastUpdate + this.batchSize) {
          if (llr < o.ref0) { const d = llr - o.ref0; o.m0 += d; o.sq0 += d * d; o.ref0 = llr; }
          if (llr > o.ref1) { const d = llr - o.ref1; o.m1 += d; o.sq1 += d * d; o.ref1 = llr; }
        } else { o.ref0 = llr; o.ref1 = llr; o.skippedUpdates += (num - o.lastUpdate) - 1; }
        o.lastUpdate = num;
      }
    }
    let o0 = 0, o1 = 0;
    if (this.o) {
      o0 = this.o.m0 !== 0 ? -this.o.sq0 / this.o.m0 / 2 : 0;
      o1 = this.o.m1 !== 0 ? this.o.sq1 / this.o.m1 / 2 : 0;
    }
    this.last = stateOf(counts, this.cfg, o0, o1, llr);
    return this.last;
  }
}

/** Pentanomial counts of pair points in {0, 0.5, 1, 1.5, 2}; throws on any other value. */
export function pentanomialOf(pairPoints: Iterable<number>): Pentanomial {
  const c: Pentanomial = [0, 0, 0, 0, 0];
  for (const p of pairPoints) {
    const i = p * 2;
    if (!Number.isInteger(i) || i < 0 || i > 4) throw new Error(`pair points must be 0, 0.5, 1, 1.5 or 2, got ${p}`);
    c[i]++;
  }
  return c;
}

/**
 * Per arm, the complete colour-swapped pairs: rows grouped by mode + arm + pairId, a pair is exactly two
 * rows, one with `subjectWhite` true and one false. Mirror-style groups (every row `subjectWhite` true)
 * and incomplete pairs (one row) are skipped; an arm without a complete pair is left out. Any other group
 * (more than two rows, or two rows with the same colour) is a merge error and throws. `points` lists pair
 * points in ascending `pair` order (then mode, then `pairId`), the schedule order.
 */
export function armPentanomials(recs: readonly LabRecord[]): Map<string, { counts: Pentanomial; points: number[] }> {
  const groups = new Map<string, Map<string, { mode: string; pairId: number; rows: LabRecord[] }>>();
  for (const r of recs) {
    let g = groups.get(r.arm);
    if (!g) groups.set(r.arm, (g = new Map()));
    const key = `${r.mode}\u0000${r.pairId}`, e = g.get(key);
    if (e) e.rows.push(r); else g.set(key, { mode: r.mode, pairId: r.pairId, rows: [r] });
  }
  const out = new Map<string, { counts: Pentanomial; points: number[] }>();
  for (const arm of [...groups.keys()].sort()) {
    const pairs: { pair: number; mode: string; pairId: number; pts: number }[] = [];
    for (const { mode, pairId, rows } of groups.get(arm)!.values()) {
      if (rows.length === 1 || rows.every(r => r.subjectWhite)) continue;
      if (rows.length !== 2 || rows[0].subjectWhite === rows[1].subjectWhite)
        throw new Error(`armPentanomials: arm ${arm} pairId ${pairId} (mode ${mode}) has ${rows.length} rows that are not one colour-swapped pair; merged runs or duplicate rows?`);
      pairs.push({ pair: Math.min(rows[0].pair, rows[1].pair), mode, pairId, pts: rows[0].subjectScore + rows[1].subjectScore });
    }
    if (!pairs.length) continue;
    pairs.sort((a, b) => a.pair - b.pair || (a.mode < b.mode ? -1 : a.mode > b.mode ? 1 : 0) || a.pairId - b.pairId);
    const points = pairs.map(p => p.pts);
    out.set(arm, { counts: pentanomialOf(points), points });
  }
  return out;
}

/**
 * Two one-sided tests of a band of +-half nElo. `over` tests [0, +half] on the counts; `under` tests
 * [0, +half] on the reversed counts (the reference seen as the subject). OVERPOWERED: `over` passes H1.
 * UNDERPOWERED: `under` passes H1. BALANCED only when both reach H0_FAIL: neither side is shown to be
 * half nElo stronger, each one-sided test at alpha and beta. Anything else is INCONCLUSIVE.
 */
export function bandSprt(counts: Pentanomial, half: number, alpha: number, beta: number): { over: SprtState; under: SprtState; verdict: 'BALANCED' | 'OVERPOWERED' | 'UNDERPOWERED' | 'INCONCLUSIVE' } {
  const cfg: SprtConfig = { elo0: 0, elo1: half, alpha, beta };
  const over = sprtVerdict(counts, cfg);
  const under = sprtVerdict([...counts].reverse() as Pentanomial, cfg);
  const verdict = over.verdict === 'H1_PASS' && under.verdict !== 'H1_PASS' ? 'OVERPOWERED'
    : under.verdict === 'H1_PASS' && over.verdict !== 'H1_PASS' ? 'UNDERPOWERED'
    : over.verdict === 'H0_FAIL' && under.verdict === 'H0_FAIL' ? 'BALANCED' : 'INCONCLUSIVE';
  return { over, under, verdict };
}
