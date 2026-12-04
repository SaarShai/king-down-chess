/**
 * A Texel-style micro-calibrator: a small logistic regression that refines the Day-0 values of a
 * few letters from a small self-play sample (docs/specs/rule-registry/spec.md).
 *
 * The full tuner (src/sim/tune.ts) fits about 400 parameters over 100,000 recorded positions in
 * worker threads. This file fits the material values of two or three letters over a few hundred
 * positions in one thread, so a page or a worker can run it: it imports nothing node-only.
 *
 * Model: P(White wins) = sigmoid(K x ln 10 / 400 x (sum of value x diff + rest)). `rest` is the rest
 * of the linear evaluation, a fixed offset per position. The loss is the mean cross-entropy plus an
 * L2 pull to the prior. With few parameters a damped Newton step is cheap and exact, so the fit
 * converges in a fixed handful of steps with no learning-rate schedule.
 */
import { K, LETTERS, P, WHITE, colorOf, inCheck, legalMoves, makeMove, status, typeOf, type Move, type Position } from '../rules/engine';
import { RULES, type Rules } from '../rules/rules';
import { POOL, randomBackRank, startPosition, toLan, waitGuards } from '../rules/setup';
import { positionKey } from '../rules/position-key';
import { RuleContext } from '../rules/rule-context';
import { VALUES, evaluate } from './eval';
import { quiesceScore, resetSearchState, search } from './search';
import { FIT_LETTERS, dayZeroValues } from './auto-priors';
import { mulberry32 } from '../sim/rng';

/**
 * The sigmoid scale of the shipped Texel fit (`sim/tune/fit.json`, "k": 0.814). A copy, not an
 * import: the file is a tuner output that the page must not read. `fit-full.json` holds 0.667.
 */
export const TUNED_K = 0.814;
/** The tuner's quiet test: the static evaluation and the quiescence score agree this closely. */
export const QUIET_CP = 50;
/** Self-play games per call; this machine is small, and a page must not freeze. */
export const MAX_GAMES = 20;

const LN10_400 = Math.LN10 / 400;

/** One labelled position. */
export interface Sample {
  /** White count minus Black count, by engine piece type (index 1..15). */
  diff: Int8Array;
  /** The linear evaluation from White's view minus its material part, in centipawns. */
  rest: number;
  /** White's result. */
  result: 0 | 0.5 | 1;
}

export interface CalibrateOptions {
  /** Centipawns by letter: the Day-0 or shipped values. Every letter that a sample holds must have one; P reads 100. */
  prior: Readonly<Record<string, number>>;
  /** The letters to refine, for example "OT". Every other letter stays at its prior; P and K refuse. */
  fit: string;
  /**
   * The strength of the L2 pull to the prior, in units of the mean cross-entropy per pawn squared:
   * the penalty is lambda x sum(((v - prior) / 100) ^ 2). Default 0.01, picked from one smoke run of 6 games: 0.001 let a few dozen positions move a value by two pawns.
   */
  lambda?: number;
  /** The sigmoid scale. Default `TUNED_K`. */
  k?: number;
  /** Newton steps. Default 20; the fit is exact well before. */
  epochs?: number;
  /** The share of each Newton step taken (damping), in (0, 1]. Default 1. */
  rate?: number;
}

export interface Moved { prior: number; value: number; delta: number }

export interface CalibrateResult {
  /** The prior with the fitted letters replaced; rounded centipawns. P stays 100. */
  values: Record<string, number>;
  /** The loss at the prior and at the end (cross-entropy plus the pull). */
  loss0: number;
  loss1: number;
  n: number;
  /** Newton steps taken. */
  steps: number;
  moved: Record<string, Moved>;
}

const TYPE_OF_LETTER: Readonly<Record<string, number>> = Object.freeze(
  Object.fromEntries([...LETTERS].map((l, t) => [l, t]).filter(([l]) => l !== ' ')),
);

/** The prior with the pawn at 100, rounded. */
function anchored(prior: Readonly<Record<string, number>>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [l, v] of Object.entries(prior)) out[l] = Math.round(v);
  out.P = 100;
  return out;
}

/** Solves `a x = b` in place by Gaussian elimination with partial pivoting; null when singular. */
function solve(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    if (Math.abs(a[p][c]) < 1e-12) return null;
    [a[c], a[p]] = [a[p], a[c]]; [b[c], b[p]] = [b[p], b[c]];
    for (let r = c + 1; r < n; r++) {
      const f = a[r][c] / a[c][c];
      for (let j = c; j < n; j++) a[r][j] -= f * a[c][j];
      b[r] -= f * b[c];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r];
    for (let j = r + 1; j < n; j++) s -= a[r][j] * x[j];
    x[r] = s / a[r][r];
  }
  return x;
}

/**
 * Refines the values of `options.fit` from labelled positions. Deterministic: full batch, a fixed
 * step cap, a halving line search. The parameters are in pawns, so the pull and the Hessian have
 * one scale. With no samples, or a pull that dwarfs the data, the values equal the prior.
 */
export function calibrate(samples: readonly Sample[], options: CalibrateOptions): CalibrateResult {
  const prior = anchored(options.prior);
  const letters = [...new Set(options.fit.toUpperCase().replace(/\s|,/g, ''))];
  for (const l of letters) {
    if (l === 'P' || l === 'K') throw new Error(`calibrate: "${l}" is not fitted (the pawn anchors the scale; the king has no material term)`);
    if (!(l in TYPE_OF_LETTER)) throw new Error(`calibrate: "${l}" is not an engine letter`);
    if (!(l in prior)) throw new Error(`calibrate: the prior has no value for "${l}"`);
  }
  const lambda = options.lambda ?? 0.01, k = options.k ?? TUNED_K;
  const epochs = options.epochs ?? 20, rate = options.rate ?? 1;
  if (!(lambda >= 0) || !(k > 0) || !(rate > 0 && rate <= 1) || !(epochs >= 0)) throw new Error('calibrate: lambda >= 0, k > 0, 0 < rate <= 1 and epochs >= 0');
  const n = samples.length, m = letters.length, ft = letters.map(l => TYPE_OF_LETTER[l]);
  const fitted = new Set(ft);

  // The fixed part of each logit, in centipawns, and the fitted diffs.
  const base = new Float64Array(n), d: Int8Array[] = [], r = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const s = samples[i];
    let x = s.rest;
    for (let t = 1; t < 16; t++) {
      if (!s.diff[t] || fitted.has(t) || t === K) continue;
      const v = prior[LETTERS[t]];
      if (v === undefined) throw new Error(`calibrate: a sample holds "${LETTERS[t]}" and the prior has no value for it`);
      x += v * s.diff[t];
    }
    base[i] = x;
    d.push(Int8Array.from(ft, t => s.diff[t]));
    r[i] = s.result;
  }

  const u0 = letters.map(l => prior[l] / 100);
  const c = k * LN10_400 * 100; // logit per pawn
  const logit = (u: readonly number[], i: number): number => {
    let x = base[i] * k * LN10_400;
    for (let j = 0; j < m; j++) x += c * u[j] * d[i][j];
    return x;
  };
  const lossAt = (u: readonly number[]): number => {
    let ce = 0;
    for (let i = 0; i < n; i++) {
      const z = logit(u, i);
      // log(1 + e^z) without overflow; the cross-entropy is softplus(z) - r z.
      ce += (z > 0 ? z + Math.log1p(Math.exp(-z)) : Math.log1p(Math.exp(z))) - r[i] * z;
    }
    let pull = 0;
    for (let j = 0; j < m; j++) pull += (u[j] - u0[j]) ** 2;
    return (n ? ce / n : 0) + lambda * pull;
  };

  let u = [...u0], loss = lossAt(u), steps = 0;
  const loss0 = loss;
  if (n && m) for (; steps < epochs; steps++) {
    const g = new Array<number>(m).fill(0), h = Array.from({ length: m }, () => new Array<number>(m).fill(0));
    for (let i = 0; i < n; i++) {
      const p = 1 / (1 + Math.exp(-logit(u, i))), w = p * (1 - p) * c * c, e = (p - r[i]) * c;
      for (let j = 0; j < m; j++) {
        const dj = d[i][j];
        if (!dj) continue;
        g[j] += e * dj;
        for (let l = 0; l < m; l++) h[j][l] += w * dj * d[i][l];
      }
    }
    // A tiny ridge keeps the system solvable when lambda is 0 and a letter never changes count.
    for (let j = 0; j < m; j++) {
      g[j] = g[j] / n + 2 * lambda * (u[j] - u0[j]);
      for (let l = 0; l < m; l++) h[j][l] = h[j][l] / n + (j === l ? 2 * lambda + 1e-9 : 0);
    }
    const dir = solve(h, g.map(x => -x));
    if (!dir) break;
    let t = rate, next = u, nextLoss = loss;
    for (let half = 0; half < 30; half++, t /= 2) {
      next = u.map((x, j) => x + t * dir[j]);
      nextLoss = lossAt(next);
      if (nextLoss <= loss) break;
    }
    if (!(nextLoss <= loss)) break;
    const moved = Math.max(...dir.map(x => Math.abs(t * x)));
    u = next; loss = nextLoss;
    if (moved < 1e-7) { steps++; break; }
  }

  const values = { ...prior }, moved: Record<string, Moved> = {};
  letters.forEach((l, j) => {
    const value = Math.round(u[j] * 100);
    values[l] = value;
    moved[l] = { prior: prior[l], value, delta: value - prior[l] };
  });
  return { values, loss0, loss1: loss, n, steps, moved };
}

/* ---- self-play sample ---- */

export interface SelfPlayOptions {
  /** Games; at most `MAX_GAMES`. Default 8. */
  games?: number;
  /** Fixed search depth for both sides. Default 2. */
  depth?: number;
  seed?: number;
  /** Rules over the defaults; each game runs inside a RuleContext, so the ambient rules come back. */
  rules?: Partial<Rules>;
  /** One back rank for both sides (put T in it for a lab or custom piece). Wins over `pool`. */
  backRank?: string;
  /** The letters each game draws a back rank from (seeded). Default `POOL`. */
  pool?: string;
  /** Values the games play on, by letter (for example the Day-0 values); absent letters keep the live ones. */
  values?: Readonly<Record<string, number>>;
  /** A game reaching this many plies counts as a draw (a cut). Default 300, as the simulator. */
  maxPlies?: number;
  /** Positions kept per game, spread evenly over its quiet positions. Default 12. */
  perGame?: number;
  /** Seeded random plies at the start, so games differ. Default 4. */
  openingPlies?: number;
}

export interface SelfPlayReport {
  games: number;
  plies: number;
  /** Positions looked at, positions in check, positions not quiet, positions kept. */
  seen: number;
  inCheck: number;
  noisy: number;
  kept: number;
  /** Games by White's result. */
  results: { white: number; draw: number; black: number };
  /** Draws by the ply cap: a cut game with a material gap teaches that material is worth less. */
  cut: number;
}

/** White count minus Black count by type; the king and the waiting guards are left out, as the evaluation leaves them. */
function diffOf(board: Uint8Array): Int8Array {
  const diff = new Int8Array(16);
  for (let s = 0; s < 64; s++) {
    const pc = board[s];
    if (!pc) continue;
    const t = typeOf(pc);
    if (t !== K) diff[t] += colorOf(pc) === WHITE ? 1 : -1;
  }
  return diff;
}

/** The linear evaluation from White's view minus its material at the live values. */
function restOf(pos: Position, diff: Int8Array): number {
  const e = evaluate(pos), white = pos.turn === WHITE ? e : -e;
  let material = 0;
  for (let t = 1; t < 16; t++) if (diff[t]) material += VALUES[t] * diff[t];
  return white - material;
}

interface Candidate { diff: Int8Array; rest: number }

/** One game under the live rules and evaluation; its quiet positions and White's result. */
function playOne(rng: () => number, o: Required<Omit<SelfPlayOptions, 'rules' | 'backRank' | 'values' | 'games' | 'seed'>> & { backRank?: string }, st: SelfPlayReport): { kept: Candidate[]; result: 0 | 0.5 | 1 } {
  const army = o.backRank ?? randomBackRank(rng, o.pool, RULES);
  let pos = waitGuards(startPosition(army));
  const seen = new Map<number, number>(), history: number[] = [], quiet: Candidate[] = [];
  let result: 0 | 0.5 | 1 = 0.5;
  resetSearchState();
  for (let ply = 0; ; ply++) {
    const key = positionKey(pos);
    const times = (seen.get(key) ?? 0) + 1;
    seen.set(key, times);
    const legal = legalMoves(pos);
    const state = status(pos, () => legal);
    if (state === 'checkmate') { result = pos.turn === WHITE ? 0 : 1; break; }
    if (state !== 'playing' || (RULES.threefold && times >= 3)) break;
    if (ply >= o.maxPlies) { st.cut++; break; }
    history.push(key);
    let move: Move | undefined;
    if (ply < o.openingPlies) {
      // The pieces' own moves, never a king power or a pass, as `playGame` opens.
      const own = legal.some(x => x.power || x.pass) ? legal.filter(x => !x.power && !x.pass) : legal;
      move = own[Math.floor(rng() * own.length)];
    } else {
      st.seen++;
      if (inCheck(pos)) st.inCheck++;
      else if (Math.abs(evaluate(pos) - quiesceScore(pos)) > QUIET_CP) st.noisy++;
      else { const diff = diffOf(pos.board); quiet.push({ diff, rest: restOf(pos, diff) }); }
      const found = search(pos, { maxDepth: o.depth, history }).move;
      // The search builds its own Move objects; match one back to this list by notation.
      const lan = found ? toLan(pos, found) : null;
      move = (lan && legal.find(x => toLan(pos, x) === lan)) || legal[0];
    }
    if (!move) break;
    pos = makeMove(pos, move);
    st.plies++;
  }
  const want = Math.min(o.perGame, quiet.length), kept: Candidate[] = [];
  for (let i = 0; i < want; i++) kept.push(quiet[Math.floor((i * quiet.length) / want)]);
  return { kept, result };
}

/**
 * Plays a few seeded games with the linear evaluation at a fixed depth and keeps quiet positions,
 * as the tuner samples. Each game runs inside a RuleContext: the rules, the evaluator and every
 * evaluation parameter come back afterwards, also on a throw.
 */
export function sampleSelfPlay(options: SelfPlayOptions = {}): { samples: Sample[]; report: SelfPlayReport } {
  const games = options.games ?? 8;
  if (!Number.isInteger(games) || games < 0 || games > MAX_GAMES) throw new Error(`sampleSelfPlay: games must be an integer from 0 to ${MAX_GAMES} (got ${games})`);
  const depth = options.depth ?? 2;
  if (!Number.isInteger(depth) || depth < 1 || depth > 6) throw new Error(`sampleSelfPlay: depth must be an integer from 1 to 6 (got ${depth})`);
  const o = {
    depth, pool: options.pool ?? POOL, maxPlies: options.maxPlies ?? 300, perGame: options.perGame ?? 12,
    openingPlies: options.openingPlies ?? 4, ...(options.backRank ? { backRank: options.backRank } : {}),
  };
  const context = new RuleContext(options.rules, { label: 'auto-priors-calibrate', evaluator: 'linear', ...(options.values ? { values: options.values } : {}) });
  const report: SelfPlayReport = { games, plies: 0, seen: 0, inCheck: 0, noisy: 0, kept: 0, results: { white: 0, draw: 0, black: 0 }, cut: 0 };
  const samples: Sample[] = [];
  const rng = mulberry32(options.seed ?? 1);
  context.run(() => {
    try {
      for (let g = 0; g < games; g++) {
        const { kept, result } = playOne(rng, o, report);
        report.results[result === 1 ? 'white' : result === 0 ? 'black' : 'draw']++;
        for (const c of kept) samples.push({ ...c, result });
      }
    } finally { resetSearchState(); } // no table entry of this evaluation outlives it
  });
  report.kept = samples.length;
  return { samples, report };
}

/* ---- the whole pass ---- */

export interface RefineOptions extends Omit<SelfPlayOptions, 'values'>, Partial<Omit<CalibrateOptions, 'prior' | 'fit'>> {
  /**
   * The letters to refine. Default: the letters whose count differs in some sample, less P, K and
   * the Texel-fitted letters (`FIT_LETTERS`): a few dozen positions must not overrule 100,000.
   */
  fit?: string;
}

export interface RefineResult extends CalibrateResult {
  before: Record<string, number>;
  after: Record<string, number>;
  report: SelfPlayReport;
  seconds: number;
}

/** Day-0 values as the prior, a self-play sample played on them, and the calibration. */
export function refinePriors(options: RefineOptions = {}): RefineResult {
  const t0 = performance.now();
  // One rules object for the prior and the games: absent rules mean the live ones, for both.
  const rules = options.rules ?? { ...RULES };
  const before = dayZeroValues(rules);
  const { samples, report } = sampleSelfPlay({ ...options, rules, values: before });
  const fixed = new Set<string>(FIT_LETTERS);
  const fit = options.fit ?? [...new Set(samples.flatMap(s => [...s.diff].flatMap((x, t) => (x && t !== P && t !== K && !fixed.has(LETTERS[t]) ? [LETTERS[t]] : []))))].sort().join('');
  const out = calibrate(samples, { prior: before, fit, lambda: options.lambda, k: options.k, epochs: options.epochs, rate: options.rate });
  return { ...out, before: anchored(before), after: out.values, report, seconds: (performance.now() - t0) / 1000 };
}
