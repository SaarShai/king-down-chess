/**
 * Balance Lab 2.0: the factorized synergy matrix. A pairwise Bradley–Terry model with interactions
 * splits the worth of a combination (two cards, or a king power and a card) into the single worths
 * and the interaction. Each side of a game holds a feature set F: its cards, plus its king power when
 * it has one. Side strength u(F) = sum_{f in F} r_f + sum_{f<g in F} S_fg, and
 * P(White scores) = sigma(u(F_white) - u(F_black) + h), with h the first-move term.
 *
 * The fit is penalized maximum quasi-likelihood on fractional scores (a draw is half a win), by
 * Newton's method. The design row of a game is the white features minus the black features, so an
 * item on both sides cancels. A feature or pair that cancels in every game has no parameter.
 *
 * The module is pure: it imports only types and reads every id from the data.
 */
import type { LabRecord } from './types';

/** One game. `result` is White's score in [0, 1]; `cluster` is the colour-swapped pair it belongs to. */
export interface SynergyGame { white: readonly string[]; black: readonly string[]; result: number; cluster: string }

/**
 * Identification of S (55 pair arms alone cannot split r_i + r_j + S_ij):
 * - 'singletons': no constraint. S_ij is the excess of the pair over the sum of the single worths. It
 *   needs data that measures singles (single-card arms, power-only arms, other hand sizes).
 * - 'row-sum-zero': sum_j S_ij = 0 for each feature i, over the pairs in the data. S_ij is then the
 *   interaction relative to the row and column averages (ANOVA style); r_i holds the average pair
 *   excess of feature i. The constraint applies only to a feature with a parameter of its own. It is
 *   only a choice of labels when the data cannot measure the constrained directions (pair arms alone).
 *   When the data also measures singles, the constraint changes the model: the fit throws an error
 *   (rank of [X; A] below rank of X plus the number of constraint rows).
 */
export interface SynergyOptions {
  identify: 'singletons' | 'row-sum-zero';
  /** Elo per pawn from the same experiment. Required: no global constant applies (report.ts). */
  eloPerPawn: number;
  /** Relative scale error of `eloPerPawn` (0.25 for 25%). Required. */
  scaleError: number;
  /** Pawns. A pair above this is superadditive. Default +1.5. */
  superadditive?: number;
  /** Pawns. A pair below this is an anti-synergy. Default -1.0. */
  anti?: number;
  /** Gaussian precision (logit^-2) on each r and on h, for numerical safety only. Default 1e-4 (SD 100 logit). */
  ridge?: number;
  /** Prior SD (logit) of each S. Default 1 logit (about 174 Elo). It keeps an unmeasured S finite. */
  prior?: number;
}

/** Logit units. `se` is the model (posterior) SE; `robustSe` is the pair-clustered sandwich SE. */
export interface SynergyFit {
  items: { id: string; strength: number; se: number; robustSe: number; games: number }[];
  pairs: { a: string; b: string; s: number; se: number; robustSe: number; games: number; identified: boolean; dataShare: number; designShare: number }[];
  white: number; whiteSe: number; whiteRobustSe: number;
  iterations: number; converged: boolean; identify: SynergyOptions['identify'];
  games: number; clusters: number; constraints: number;
}

export const DEFAULT_RIDGE = 1e-4;
export const DEFAULT_PRIOR = 1;
export const DEFAULT_SUPERADDITIVE = 1.5;
export const DEFAULT_ANTI = -1;
/** An S is identified when its design share and its data share are both at least this value. */
export const MIN_DATA_SHARE = 0.5;
/** The diagonal load of the normalized design information in the design-share test. */
export const DESIGN_EPS = 1e-6;
const Z95 = 1.959963984540054;
const LOGIT_ELO = 400 / Math.LN10;

/** Code-point order: the same on every machine and locale. */
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const SEP = '\u0000';

/** The lab modes whose arms differ only in hands and king powers. */
const SYNERGY_MODES: ReadonlySet<string> = new Set(['cards4', 'pairs55', 'powers-x-cards']);

/**
 * Games from lab records: the features of a side are its hand and its king power (not 'none').
 * Rule: a record must come from the mode cards4, pairs55 or powers-x-cards, and its two sides must use
 * the same evaluator. In hold-cal and eval-parity the arms differ in hold or evaluator, which is not a
 * feature: such a game would add only to the first-move term. A record that breaks the rule throws.
 */
export function gamesFromRecords(recs: readonly LabRecord[]): SynergyGame[] {
  for (const r of recs) {
    if (!SYNERGY_MODES.has(r.mode)) throw new Error(`Synergy games: mode ${String(r.mode)} (arm ${r.arm}) is not cards4, pairs55 or powers-x-cards`);
    if (!r.evaluators || r.evaluators[0] !== r.evaluators[1]) throw new Error(`Synergy games: the sides of ${r.mode} arm ${r.arm} use different evaluators`);
  }
  const side = (r: LabRecord, s: 0 | 1): string[] =>
    [...new Set([...r.hands[s], ...(r.kings[s] && r.kings[s] !== 'none' ? [r.kings[s]] : [])])].sort(cmp);
  return recs.map(r => ({ white: side(r, 0), black: side(r, 1), result: r.result, cluster: `${r.mode}|${r.arm}|${r.pairId}` }));
}

function features(fs: readonly string[]): { f: string[]; p: string[] } {
  const f = [...new Set(fs)].sort(cmp), p: string[] = [];
  for (let i = 0; i < f.length; i++) for (let j = i + 1; j < f.length; j++) p.push(f[i] + SEP + f[j]);
  return { f, p };
}

/** Gauss–Jordan inverse with partial pivoting. It works for the symmetric indefinite KKT matrix. */
function inverse(M: Float64Array, k: number): Float64Array {
  const w = 2 * k, a = new Float64Array(k * w);
  for (let i = 0; i < k; i++) { for (let j = 0; j < k; j++) a[i * w + j] = M[i * k + j]; a[i * w + k + i] = 1; }
  for (let c = 0; c < k; c++) {
    let p = c;
    for (let r = c + 1; r < k; r++) if (Math.abs(a[r * w + c]) > Math.abs(a[p * w + c])) p = r;
    if (p !== c) for (let j = 0; j < w; j++) { const t = a[c * w + j]; a[c * w + j] = a[p * w + j]; a[p * w + j] = t; }
    const d = a[c * w + c];
    if (!d || !Number.isFinite(d)) throw new Error('Synergy fit: singular system');
    for (let j = 0; j < w; j++) a[c * w + j] /= d;
    for (let r = 0; r < k; r++) {
      if (r === c) continue;
      const f = a[r * w + c];
      if (f) for (let j = 0; j < w; j++) a[r * w + j] -= f * a[c * w + j];
    }
  }
  const out = new Float64Array(k * k);
  for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) out[i * k + j] = a[i * w + k + j];
  return out;
}

/** Rank of a symmetric positive semi-definite matrix: pivoted Cholesky, pivots below tol x the largest diagonal count as 0. */
function psdRank(M: Float64Array, k: number, tol = 1e-9): number {
  const a = Float64Array.from(M), done = new Uint8Array(k);
  let top = 0;
  for (let i = 0; i < k; i++) top = Math.max(top, a[i * k + i]);
  if (!(top > 0)) return 0;
  for (let r = 0; r < k; r++) {
    let p = -1;
    for (let i = 0; i < k; i++) if (!done[i] && (p < 0 || a[i * k + i] > a[p * k + p])) p = i;
    if (p < 0 || !(a[p * k + p] > tol * top)) return r;
    done[p] = 1;
    const d = a[p * k + p];
    for (let i = 0; i < k; i++) {
      if (done[i]) continue;
      const f = a[i * k + p] / d;
      if (f) for (let j = 0; j < k; j++) if (!done[j]) a[i * k + j] -= f * a[p * k + j];
    }
  }
  return k;
}

const softplus = (z: number): number => (z > 0 ? z + Math.log1p(Math.exp(-z)) : Math.log1p(Math.exp(z)));

/**
 * Fit the model. Newton's method with step halving. For 'row-sum-zero' each step solves the KKT
 * system [H A'; A 0] exactly, with A the independent constraint rows. Uncertainty: the model
 * covariance C is the top-left block of the KKT inverse (H^-1 when there is no constraint, else
 * H^-1 projected onto the constraint space). The robust covariance is C (sum_c g_c g_c') C over
 * clusters c.
 *
 * Identification needs two shares, each at least 0.5. The design share is 1 - eps (D D)_jj / D_jj with
 * D the (projected) inverse of G + eps I, G = X'X / games the unweighted design information and
 * eps = 1e-6: it is near 1 when the design measures S_ij and near 0 when no game does, whatever the
 * noise or the prior. The data share is 1 - (C Lambda C)_jj / C_jj with Lambda the penalty precision:
 * it is below 0.5 when the prior holds S_ij more than the games do. (The plain test "posterior SD
 * above half the prior SD" fails: the prior shrinks unmeasured directions jointly.)
 */
export function fitSynergy(games: readonly SynergyGame[], o: SynergyOptions): SynergyFit {
  if (!(o.eloPerPawn > 0) || !Number.isFinite(o.eloPerPawn)) throw new Error('Synergy fit: eloPerPawn must be a positive number');
  if (!(o.scaleError >= 0 && o.scaleError < 1)) throw new Error('Synergy fit: scaleError must be in [0, 1)');
  if (o.identify !== 'singletons' && o.identify !== 'row-sum-zero') throw new Error('Synergy fit: unknown identify ' + String(o.identify));
  const ridge = o.ridge ?? DEFAULT_RIDGE, prior = o.prior ?? DEFAULT_PRIOR;
  if (!(ridge > 0) || !(prior > 0)) throw new Error('Synergy fit: ridge and prior must be positive');
  // Net design per game: +1 white, -1 black, 0 when on both sides.
  const nets = games.map(g => {
    if (!(g.result >= 0 && g.result <= 1)) throw new Error('Synergy fit: result outside [0, 1]');
    const w = features(g.white), b = features(g.black), net = new Map<string, number>();
    for (const f of w.f) net.set('f' + f, 1);
    for (const p of w.p) net.set('p' + p, 1);
    for (const f of b.f) net.set('f' + f, (net.get('f' + f) ?? 0) - 1);
    for (const p of b.p) net.set('p' + p, (net.get('p' + p) ?? 0) - 1);
    for (const [key, v] of net) if (!v) net.delete(key);
    return net;
  });
  const live = new Map<string, number>();
  for (const net of nets) for (const key of net.keys()) live.set(key, (live.get(key) ?? 0) + 1);
  const fIds = [...live.keys()].filter(x => x[0] === 'f').map(x => x.slice(1)).sort(cmp);
  const pIds = [...live.keys()].filter(x => x[0] === 'p').map(x => x.slice(1)).sort(cmp);
  const nF = fIds.length, nP = pIds.length, k = nF + nP + 1, hAt = k - 1;
  const index = new Map<string, number>([...fIds.map((x, i) => ['f' + x, i] as const), ...pIds.map((x, i) => ['p' + x, nF + i] as const)]);
  const rows = nets.map(net => {
    const keys = [...net.keys()].sort(cmp);
    return { idx: [...keys.map(x => index.get(x)!), hAt], val: [...keys.map(x => net.get(x)!), 1] };
  });
  const lam = new Float64Array(k);
  for (let i = 0; i < k; i++) lam[i] = i >= nF && i < nF + nP ? 1 / (prior * prior) : ridge;
  // Constraints: one row per feature with a parameter, over the pairs that hold it; dependent rows dropped.
  const A: Float64Array[] = [];
  if (o.identify === 'row-sum-zero') {
    const pairParts = pIds.map(x => x.split(SEP));
    for (const f of fIds) {
      const row = new Float64Array(k);
      pairParts.forEach(([a, b], j) => { if (a === f || b === f) row[nF + j] = 1; });
      const n0 = Math.sqrt(row.reduce((s, x) => s + x * x, 0));
      if (!n0) continue;
      for (const q of A) { let d = 0; for (let i = 0; i < k; i++) d += q[i] * row[i]; for (let i = 0; i < k; i++) row[i] -= d * q[i]; }
      const n1 = Math.sqrt(row.reduce((s, x) => s + x * x, 0));
      if (n1 > 1e-9 * n0) { for (let i = 0; i < k; i++) row[i] /= n1; A.push(row); }
    }
    // The constraints may only fix directions that no game measures: rank [X; A] = rank X + m.
    if (A.length) {
      const G = new Float64Array(k * k), GA = new Float64Array(k * k), sc = 1 / Math.max(1, rows.length);
      for (const { idx, val } of rows) for (let a = 0; a < idx.length; a++) for (let b = 0; b < idx.length; b++) G[idx[a] * k + idx[b]] += sc * val[a] * val[b];
      GA.set(G);
      for (const q of A) for (let i = 0; i < k; i++) if (q[i]) for (let j = 0; j < k; j++) GA[i * k + j] += q[i] * q[j];
      const rX = psdRank(G, k), rXA = psdRank(GA, k);
      if (rXA < rX + A.length) throw new Error(`Synergy fit: row-sum-zero restricts the model here (rank ${rXA} < ${rX} + ${A.length}): the data measures singles; use identify 'singletons'`);
    }
  }
  const m = A.length, kk = k + m;
  const th = new Float64Array(k);
  const objective = (t: Float64Array): number => {
    let s = 0;
    for (let g = 0; g < rows.length; g++) {
      const { idx, val } = rows[g];
      let z = 0;
      for (let q = 0; q < idx.length; q++) z += t[idx[q]] * val[q];
      const y = games[g].result;
      s -= y * softplus(-z) + (1 - y) * softplus(z);
    }
    for (let i = 0; i < k; i++) s -= 0.5 * lam[i] * t[i] * t[i];
    return s;
  };
  // Returns the gradient and the KKT inverse at t. With `design`, the matrix is X'X / games + eps I instead.
  const system = (t: Float64Array, design = false): { g: Float64Array; Kinv: Float64Array } => {
    const g = new Float64Array(k), K = new Float64Array(kk * kk), scale = design ? 1 / Math.max(1, rows.length) : 1;
    for (let i = 0; i < k; i++) { g[i] -= lam[i] * t[i]; K[i * kk + i] += design ? DESIGN_EPS : lam[i]; }
    for (let gi = 0; gi < rows.length; gi++) {
      const { idx, val } = rows[gi];
      let z = 0;
      for (let q = 0; q < idx.length; q++) z += t[idx[q]] * val[q];
      const p = 1 / (1 + Math.exp(-z)), res = games[gi].result - p, v = design ? scale : p * (1 - p);
      for (let a = 0; a < idx.length; a++) {
        g[idx[a]] += res * val[a];
        for (let b = 0; b < idx.length; b++) K[idx[a] * kk + idx[b]] += v * val[a] * val[b];
      }
    }
    A.forEach((row, c) => { for (let i = 0; i < k; i++) { K[(k + c) * kk + i] = row[i]; K[i * kk + k + c] = row[i]; } });
    return { g, Kinv: inverse(K, kk) };
  };
  let iterations = 0, converged = false, obj = objective(th);
  for (; iterations < 200 && !converged;) {
    const { g, Kinv } = system(th);
    const step = new Float64Array(k);
    for (let i = 0; i < k; i++) {
      let s = 0;
      for (let j = 0; j < k; j++) s += Kinv[i * kk + j] * g[j];
      for (let c = 0; c < m; c++) { let r = 0; for (let j = 0; j < k; j++) r += A[c][j] * th[j]; s -= Kinv[i * kk + k + c] * r; }
      step[i] = s;
    }
    let t = 1, next = th, nextObj = obj;
    for (let half = 0; half < 40; half++, t /= 2) {
      const tryT = t, cand = th.map((x, i) => x + tryT * step[i]), candObj = objective(cand);
      if (candObj >= obj - 1e-10 * (1 + Math.abs(obj))) { next = cand; nextObj = candObj; break; }
    }
    // No step improves the objective: stop; it counts as converged only when the Newton step is already tiny.
    if (next === th) { converged = Math.max(0, ...step.map(Math.abs)) < 1e-8; break; }
    const moved = Math.max(0, ...step.map(x => Math.abs(t * x)));
    th.set(next); obj = nextObj; iterations++;
    if (moved < 1e-10) converged = true;
  }
  // Covariances at the optimum.
  const { Kinv } = system(th);
  const C = new Float64Array(k * k);
  for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) C[i * k + j] = Kinv[i * kk + j];
  const clusterIds = new Map<string, number>();
  const scores: Map<number, number>[] = [];
  rows.forEach(({ idx, val }, gi) => {
    let c = clusterIds.get(games[gi].cluster);
    if (c === undefined) { c = scores.length; clusterIds.set(games[gi].cluster, c); scores.push(new Map()); }
    let z = 0;
    for (let q = 0; q < idx.length; q++) z += th[idx[q]] * val[q];
    const res = games[gi].result - 1 / (1 + Math.exp(-z)), s = scores[c];
    for (let q = 0; q < idx.length; q++) s.set(idx[q], (s.get(idx[q]) ?? 0) + res * val[q]);
  });
  // Robust diagonal: (C B C)_jj = sum_c (C_j . s_c)^2.
  const robust = new Float64Array(k), share = new Float64Array(k);
  for (const s of scores) {
    const ent = [...s];
    for (let j = 0; j < k; j++) { let d = 0; for (const [i, x] of ent) d += C[j * k + i] * x; robust[j] += d * d; }
  }
  const D = system(th, true).Kinv, designShare = new Float64Array(k);
  for (let j = 0; j < k; j++) {
    let pr = 0, ld = 0;
    for (let l = 0; l < k; l++) { pr += C[j * k + l] * C[j * k + l] * lam[l]; ld += D[j * kk + l] * D[j * kk + l] * DESIGN_EPS; }
    share[j] = C[j * k + j] > 0 ? 1 - pr / C[j * k + j] : 0;
    designShare[j] = D[j * kk + j] > 0 ? 1 - ld / D[j * kk + j] : 0;
  }
  const sd = (j: number): number => Math.sqrt(Math.max(0, C[j * k + j]));
  return {
    items: fIds.map((id, i) => ({ id, strength: th[i], se: sd(i), robustSe: Math.sqrt(robust[i]), games: live.get('f' + id)! })),
    pairs: pIds.map((id, j) => {
      const [a, b] = id.split(SEP), at = nF + j;
      return { a, b, s: th[at], se: sd(at), robustSe: Math.sqrt(robust[at]), games: live.get('p' + id)!, identified: share[at] >= MIN_DATA_SHARE && designShare[at] >= MIN_DATA_SHARE && Number.isFinite(th[at]), dataShare: share[at], designShare: designShare[at] };
    }),
    white: th[hAt], whiteSe: sd(hAt), whiteRobustSe: Math.sqrt(robust[hAt]),
    iterations, converged, identify: o.identify, games: games.length, clusters: scores.length, constraints: m,
  };
}

export type SynergyStatus = 'broken-superadditive' | 'dead-anti-synergy' | 'suspect-superadditive' | 'suspect-anti-synergy' | 'not-identified' | 'ok';
/** The order of the flagged list and of the status counts. */
export const STATUS_ORDER: readonly SynergyStatus[] = ['broken-superadditive', 'dead-anti-synergy', 'suspect-superadditive', 'suspect-anti-synergy', 'not-identified', 'ok'];

export interface SynergyReport {
  schema: 'king-down/synergy-matrix/1';
  source: string | null;
  method: string;
  calibration: { eloPerPawn: number; scaleError: number; eloPerLogit: number; level: number; z: number; note: string };
  identification: { identify: SynergyOptions['identify']; meaning: string; ridge: number; prior: number; constraints: number; rule: string; identified: number; notIdentified: number };
  thresholds: { superadditive: number; anti: number; rule: string };
  fit: { games: number; clusters: number; iterations: number; converged: boolean; whiteElo: number | null; whiteEloLo: number | null; whiteEloHi: number | null };
  items: { id: string; games: number; logit: number | null; elo: number | null; eloLo: number | null; eloHi: number | null; pawns: number | null; pawnsLo: number | null; pawnsHi: number | null }[];
  pairs: {
    a: string; b: string; games: number; logit: number | null; se: number | null; robustSe: number | null;
    elo: number | null; eloLo: number | null; eloHi: number | null; pawns: number | null; pawnsLo: number | null; pawnsHi: number | null;
    dataShare: number | null; designShare: number | null; identified: boolean; status: SynergyStatus;
  }[];
  counts: Record<SynergyStatus, number>;
  notes: string[];
}

/** Fixed decimals; -0 reads 0; a non-finite value reads null. */
const fix = (x: number, d: number): number | null => {
  if (!Number.isFinite(x)) return null;
  const v = Number(x.toFixed(d));
  return v === 0 ? 0 : v;
};

/** 95% interval in Elo and in pawns. The SE is the wider of the model and robust SE. Pawn bounds take the widest scale. */
function interval(x: number, se: number, robustSe: number, o: SynergyOptions): { elo: number; eloLo: number; eloHi: number; pawns: number; pawnsLo: number; pawnsHi: number } {
  const s = Math.max(se, robustSe), elo = x * LOGIT_ELO, eloLo = (x - Z95 * s) * LOGIT_ELO, eloHi = (x + Z95 * s) * LOGIT_ELO;
  const big = o.eloPerPawn * (1 + o.scaleError), small = o.eloPerPawn * (1 - o.scaleError);
  return { elo, eloLo, eloHi, pawns: elo / o.eloPerPawn, pawnsLo: Math.min(eloLo / small, eloLo / big), pawnsHi: Math.max(eloHi / small, eloHi / big) };
}

/**
 * The status of one pair, from its interval (never from the point alone, except for a suspect).
 * A suspect status has no false-positive control. Measured power (seeded simulation of the noisy test
 * scenario: 6 cards, singleton and pair arms against an empty side, draw rate 0.3, 64 Elo per pawn,
 * 25% scale error, the lab default of 100 pairs per arm, game seeds 1 to 40, every fit converged):
 * - planted +2.5-pawn pair: broken 2, suspect-superadditive 36, ok 2 (of 40);
 * - planted -2.0-pawn pair: dead 5, suspect-anti 32, ok 3 (of 40);
 * - 13 null pairs (|S| <= 0.3 pawn): 11 of 520 read suspect (2.1%, all suspect-anti), in 9 of 40 runs;
 *   none read broken or dead.
 * The noisy test (800 pairs per arm, one seed) reads broken and dead.
 */
export function pairStatus(p: { identified: boolean }, iv: { pawns: number; pawnsLo: number; pawnsHi: number }, o: SynergyOptions): SynergyStatus {
  const sup = o.superadditive ?? DEFAULT_SUPERADDITIVE, anti = o.anti ?? DEFAULT_ANTI;
  if (!p.identified || !Number.isFinite(iv.pawnsLo) || !Number.isFinite(iv.pawnsHi)) return 'not-identified';
  if (iv.pawnsLo > sup) return 'broken-superadditive';
  if (iv.pawnsHi < anti) return 'dead-anti-synergy';
  if (iv.pawns > sup) return 'suspect-superadditive';
  if (iv.pawns < anti) return 'suspect-anti-synergy';
  return 'ok';
}

const MEANING: Record<SynergyOptions['identify'], string> = {
  singletons: 'S is the excess of the pair over the sum of the single worths. It needs data that measures the singles.',
  'row-sum-zero': 'S is the interaction relative to the row and column averages (sum_j S_ij = 0 for each feature with its own parameter). r_i holds the average pair excess. The fit accepts this only when no game measures the constrained directions.',
};

/** A deterministic report: sorted ids, fixed decimals, no timestamps. Names stay as in the data. */
export function synergyReport(fit: SynergyFit, o: SynergyOptions, meta: { source?: string } = {}): SynergyReport {
  const sup = o.superadditive ?? DEFAULT_SUPERADDITIVE, anti = o.anti ?? DEFAULT_ANTI;
  const items = [...fit.items].sort((x, y) => cmp(x.id, y.id)).map(it => {
    const v = interval(it.strength, it.se, it.robustSe, o);
    return { id: it.id, games: it.games, logit: fix(it.strength, 4), elo: fix(v.elo, 1), eloLo: fix(v.eloLo, 1), eloHi: fix(v.eloHi, 1), pawns: fix(v.pawns, 3), pawnsLo: fix(v.pawnsLo, 3), pawnsHi: fix(v.pawnsHi, 3) };
  });
  const pairs = [...fit.pairs].sort((x, y) => cmp(x.a, y.a) || cmp(x.b, y.b)).map(p => {
    const v = interval(p.s, p.se, p.robustSe, o);
    return {
      a: p.a, b: p.b, games: p.games, logit: fix(p.s, 4), se: fix(p.se, 4), robustSe: fix(p.robustSe, 4),
      elo: fix(v.elo, 1), eloLo: fix(v.eloLo, 1), eloHi: fix(v.eloHi, 1), pawns: fix(v.pawns, 3), pawnsLo: fix(v.pawnsLo, 3), pawnsHi: fix(v.pawnsHi, 3),
      dataShare: fix(p.dataShare, 3), designShare: fix(p.designShare, 3), identified: p.identified, status: pairStatus(p, v, o),
    };
  });
  const counts = Object.fromEntries(STATUS_ORDER.map(s => [s, pairs.filter(p => p.status === s).length])) as Record<SynergyStatus, number>;
  const wSe = Math.max(fit.whiteSe, fit.whiteRobustSe);
  return {
    schema: 'king-down/synergy-matrix/1',
    source: meta.source ?? null,
    method: 'Pairwise Bradley-Terry with interactions: P(White scores) = sigma(u(white) - u(black) + h), u(F) = sum r_f + sum S_fg. Penalized quasi-likelihood on fractional scores (a draw is half a win), Newton method. Intervals are 95% with the wider of the model SE and the pair-clustered sandwich SE.',
    calibration: {
      eloPerPawn: o.eloPerPawn, scaleError: o.scaleError, eloPerLogit: fix(LOGIT_ELO, 4)!, level: 0.95, z: fix(Z95, 4)!,
      note: 'Elo = logit x 400 / ln 10; pawns = Elo / eloPerPawn. Pawn bounds divide the Elo bounds by eloPerPawn x (1 +/- scaleError) and take the widest. Beyond about +/-1.5 pawns the pawn scale is only a bound.',
    },
    identification: {
      identify: fit.identify, meaning: MEANING[fit.identify], ridge: o.ridge ?? DEFAULT_RIDGE, prior: o.prior ?? DEFAULT_PRIOR, constraints: fit.constraints,
      rule: `An S is identified when its design share (1 - eps (D D)_jj / D_jj, D the inverse of the normalized design information plus eps = ${DESIGN_EPS}) and its data share (1 - (C Lambda C)_jj / C_jj, the part of its posterior precision from the games) are both at least ${MIN_DATA_SHARE}. A pair that is not identified gets no flag.`,
      identified: pairs.filter(p => p.identified).length, notIdentified: pairs.filter(p => !p.identified).length,
    },
    thresholds: {
      superadditive: sup, anti,
      rule: 'broken-superadditive: the whole pawn interval is above the superadditive threshold. dead-anti-synergy: the whole interval is below the anti threshold. suspect: only the point is past the threshold; a suspect has no false-positive control.',
    },
    fit: {
      games: fit.games, clusters: fit.clusters, iterations: fit.iterations, converged: fit.converged,
      whiteElo: fix(fit.white * LOGIT_ELO, 1), whiteEloLo: fix((fit.white - Z95 * wSe) * LOGIT_ELO, 1), whiteEloHi: fix((fit.white + Z95 * wSe) * LOGIT_ELO, 1),
    },
    items, pairs, counts,
    notes: [
      'Each item and pair name is the id in the data, so a row of the Rules Matrix can match it.',
      'A feature or pair that is on both sides of every game cancels and has no estimate.',
      'A suspect status comes from the point estimate alone and has no false-positive control: a null pair can read suspect by chance, and a real broken pair often reads only suspect at 100 pairs per arm.',
      ...(fit.converged ? [] : ['The fit did not converge. Do not use these numbers for a decision.']),
    ],
  };
}

/** A table cell: a `|` in a name (`Spirit:HolyLight|Firewall`) must not end the cell. Backslashes first, then pipes; a line break becomes a space. */
const cell = (t: string): string => t.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/[\r\n]/g, ' ');
const n = (x: number | null, d: number): string => (x === null ? 'n/a' : x.toFixed(d));
const piv = (lo: number | null, hi: number | null, d: number): string => `${n(lo, d)} to ${n(hi, d)}`;

/** Markdown: the method, the flagged pairs (broken, dead, suspects), then the full table. */
export function renderSynergyMarkdown(report: SynergyReport): string {
  const r = report, name = (p: { a: string; b: string }): string => `${cell(p.a)} + ${cell(p.b)}`;
  const flagged = r.pairs
    .filter(p => p.status !== 'ok' && p.status !== 'not-identified')
    .sort((x, y) => STATUS_ORDER.indexOf(x.status) - STATUS_ORDER.indexOf(y.status) || cmp(x.a, y.a) || cmp(x.b, y.b));
  const out = [
    '## Synergy matrix', '',
    ...(r.source ? [`Source: ${r.source}.`, ''] : []),
    `Method: ${r.method}`, '',
    `Identification: ${r.identification.identify}. ${r.identification.meaning} ${r.identification.rule}`, '',
    `Calibration: ${r.calibration.eloPerPawn} Elo per pawn, scale error ${n(r.calibration.scaleError * 100, 0)}%. ${r.calibration.note}`, '',
    `Thresholds: superadditive above ${r.thresholds.superadditive} pawns, anti-synergy below ${r.thresholds.anti} pawns. ${r.thresholds.rule}`, '',
    `Fit: ${r.fit.games} games in ${r.fit.clusters} pairs, ${r.fit.iterations} Newton steps, ${r.fit.converged ? 'converged' : 'NOT converged'}. First-move term ${n(r.fit.whiteElo, 1)} Elo (${piv(r.fit.whiteEloLo, r.fit.whiteEloHi, 1)}).`, '',
    ...r.notes.map(x => `- ${x}`), '',
    '### Flagged pairs', '',
    ...(flagged.length
      ? ['| Status | Pair | Games | Pawns | Pawns 95% | Elo | Elo 95% |', '|---|---|---:|---:|---|---:|---|',
        ...flagged.map(p => `| ${p.status} | ${name(p)} | ${p.games} | ${n(p.pawns, 2)} | ${piv(p.pawnsLo, p.pawnsHi, 2)} | ${n(p.elo, 0)} | ${piv(p.eloLo, p.eloHi, 0)} |`)]
      : ['No pair is flagged.']), '',
    '### All pairs', '',
    '| Pair | Games | S (logit) | SE | Robust SE | Pawns | Pawns 95% | Data share | Status |', '|---|---:|---:|---:|---:|---:|---|---:|---|',
    ...r.pairs.map(p => `| ${name(p)} | ${p.games} | ${n(p.logit, 3)} | ${n(p.se, 3)} | ${n(p.robustSe, 3)} | ${n(p.pawns, 2)} | ${piv(p.pawnsLo, p.pawnsHi, 2)} | ${n(p.dataShare, 2)} | ${p.status} |`), '',
    '### Single worths', '',
    '| Item | Games | Pawns | Pawns 95% | Elo |', '|---|---:|---:|---|---:|',
    ...r.items.map(i => `| ${cell(i.id)} | ${i.games} | ${n(i.pawns, 2)} | ${piv(i.pawnsLo, i.pawnsHi, 2)} | ${n(i.elo, 0)} |`), '',
  ];
  return out.join('\n');
}
