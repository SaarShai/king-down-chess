/**
 * Day-0 priors (docs/specs/rule-registry/spec.md): a material value and a 64-square table for any
 * piece the engine can play, read off its reach graph, so a new or changed piece starts from a
 * number that the engine's own move generator implies instead of a copied value and a zero table.
 *
 * The graph comes from the engine, never from the piece's description: `genPiece` lists the moves of
 * a White piece of the type on each square, on the empty board and on seeded sample boards. Thus a
 * hook that the Workshop words cannot state (a shove, a lob, a step after a capture) still counts.
 * The probe runs in a canonical rule set (the defaults plus the piece's own rule keys), so the graph
 * is a pure function of the piece and those key values, whatever the caller's other rules are.
 */
import { B, BLACK, C, K, N, O, P, Q, R, T, V, WHITE, canCapture, genPiece, nameOf, piece, type Move, type PieceType } from '../rules/engine';
import { DEFAULT_RULES, RULES, type Rules } from '../rules/rules';
import { PIECES, customPieces, pieceOfType, rulesWithPiece, type PieceDescriptor } from '../rules/registry';
import { SHIPPED_VALUES } from './piece-values';
import { ruleSignature, withRules } from '../rules/rule-context';
import { mulberry32 } from '../sim/rng';

/* ---- the probe ---- */

/** Sample boards per square. 28 keeps the first probe of a type near 10 ms. */
export const SAMPLES = 28;
const SEED = 0x5eed_da70;
/**
 * The chance that a square of each rank (White's view, rank 1 first) holds a White piece. Dense on
 * the two home ranks, thin ahead, like an army a few moves into a game; Black is the mirror. About
 * 9.9 pieces a side, so about 31 percent of the board is full.
 */
const FRIEND_BY_RANK = [0.5, 0.5, 0.1, 0.05, 0.03, 0.02, 0.02, 0.02];
/** Pawns, else knights; no kings (a king would add check rules the probe does not want). */
const PAWN_SHARE = 0.6;

/** Per square (a1 = 0, White's view): the counts of distinct targets. NaN where the type cannot stand. */
export interface SquareCounts {
  quiet: Float64Array;
  /** A capture by moving onto or past the victim. */
  take: Float64Array;
  /** A capture in place (`to === from`): a shot or a lob. */
  shot: Float64Array;
  /** A capture that removes the mover too (`selfRemove`). */
  self: Float64Array;
  /** Swaps with a friend and shoves of a neighbour. */
  shift: Float64Array;
}
export interface Reach {
  type: PieceType;
  /** The empty board; captures with one enemy pawn on each other square in turn. */
  empty: SquareCounts;
  /** The means over the sample boards. */
  sample: SquareCounts;
  /** The squares a piece of the type may stand on (a pawn: not on rank 1 or 8). */
  valid: Uint8Array;
  /** The mean share of the other squares that quiet moves on the empty board never reach. */
  unreach: number;
  /** The share of the attackers P N B R Q that cannot capture the piece (`canCapture`). */
  immune: number;
}

const counts = (): SquareCounts => ({ quiet: new Float64Array(64), take: new Float64Array(64), shot: new Float64Array(64), self: new Float64Array(64), shift: new Float64Array(64) });

let boards: Uint8Array[][] | undefined;
/**
 * The sample boards of each square, without the piece itself. Seeded by square only, not by type:
 * every type meets the same boards, so a difference between two types is never sample noise.
 */
function sampleBoards(): Uint8Array[][] {
  if (boards) return boards;
  boards = [];
  for (let s = 0; s < 64; s++) {
    const list: Uint8Array[] = [];
    const rng = mulberry32((SEED ^ Math.imul(s + 1, 0x9e3779b1)) >>> 0);
    for (let k = 0; k < SAMPLES; k++) {
      const b = new Uint8Array(64);
      for (let q = 0; q < 64; q++) {
        if (q === s) continue;
        const r = q >> 3, u = rng(), pawnOk = r > 0 && r < 7, pawn = rng() < PAWN_SHARE && pawnOk;
        if (u < FRIEND_BY_RANK[r]) b[q] = piece(pawn ? P : N, WHITE);
        else if (u < FRIEND_BY_RANK[r] + FRIEND_BY_RANK[7 - r]) b[q] = piece(pawn ? P : N, BLACK);
      }
      list.push(b);
    }
    boards.push(list);
  }
  return boards;
}

const out: Move[] = [];
const seenTo = new Uint8Array(64), seenVictim = new Uint8Array(64);

/** Adds the distinct targets of the moves in `out` to `c` at `s`, times `w`. */
function tally(c: SquareCounts, s: number, w: number, only = -1): void {
  seenTo.fill(0); seenVictim.fill(0);
  let quiet = 0, take = 0, shot = 0, self = 0, shift = 0;
  for (const m of out) {
    if (m.swap || m.shove) { shift++; continue; }
    if (!m.captures.length) { if (!seenTo[m.to]) { seenTo[m.to] = 1; quiet++; } continue; }
    // One victim may come in several moves (a beast chain, a reaver step): count the first victim once.
    const v = m.captures[0];
    if (seenVictim[v] || (only >= 0 && v !== only)) continue;
    seenVictim[v] = 1;
    if (m.selfRemove) self++; else if (m.to === m.from) shot++; else take++;
  }
  if (only < 0) c.quiet[s] += w * quiet;
  c.take[s] += w * take; c.shot[s] += w * shot; c.self[s] += w * self; c.shift[s] += w * shift;
}

/** The probe itself, under the rules in force. */
function probe(t: PieceType): Reach {
  const empty = counts(), sample = counts(), valid = new Uint8Array(64), edges: number[][] = [];
  const me = piece(t, WHITE), foe = piece(P, BLACK), sb = sampleBoards(), board = new Uint8Array(64);
  for (let s = 0; s < 64; s++) {
    edges.push([]);
    if (t === P && (s < 8 || s >= 56)) { for (const c of [empty, sample]) for (const a of Object.values(c)) a[s] = NaN; continue; }
    valid[s] = 1;
    board.fill(0); board[s] = me;
    out.length = 0; genPiece(board, s, 'all', out);
    tally(empty, s, 1);
    for (const m of out) if (!m.captures.length && !m.swap && !m.shove) edges[s].push(m.to);
    for (let q = 0; q < 64; q++) {
      if (q === s || q < 8 || q >= 56) continue; // an enemy pawn stands on ranks 2 to 7
      board[q] = foe;
      out.length = 0; genPiece(board, s, 'all', out);
      tally(empty, s, 1, q);
      board[q] = 0;
    }
    for (const b of sb[s]) {
      const keep = b[s];
      b[s] = me;
      out.length = 0; genPiece(b, s, 'all', out);
      b[s] = keep;
      tally(sample, s, 1 / SAMPLES);
    }
  }
  // Quiet reach on the empty board, by any number of moves.
  let unreach = 0, n = 0;
  const seen = new Uint8Array(64), queue: number[] = [];
  for (let s = 0; s < 64; s++) {
    if (!valid[s]) continue;
    seen.fill(0); seen[s] = 1; queue.length = 0; queue.push(s);
    let reached = 0;
    for (let i = 0; i < queue.length; i++) for (const to of edges[queue[i]]) if (!seen[to]) { seen[to] = 1; reached++; queue.push(to); }
    unreach += (63 - reached) / 63; n++;
  }
  const attackers: PieceType[] = [P, N, B, R, Q];
  const immune = attackers.filter(a => !canCapture(piece(a, BLACK), t)).length / attackers.length;
  return { type: t, empty, sample, valid, unreach: unreach / n, immune };
}

/* ---- canonical rules and the memo ---- */

const descriptorOf = (t: PieceType): PieceDescriptor => {
  const d = pieceOfType(t);
  if (!d) throw new Error(`auto-priors: no piece of type ${t}`);
  return d;
};

/** The design's geometry and rules: what moves the piece, not its name or share code. */
const designShape = (d: Rules['design']): unknown => d && { squares: d.squares, lines: d.lines, rules: d.rules };

/** The rule keys of the type and their live values; the design as its shape (slot T). */
function keyValues(t: PieceType): { keys: readonly (keyof Rules)[]; over: Partial<Rules>; sig: string } {
  const keys = descriptorOf(t).ruleKeys, over: Partial<Rules> = {};
  for (const k of keys) (over as Record<string, unknown>)[k] = RULES[k];
  const sig = `${t}|${ruleSignature({ ...over, design: designShape(RULES.design ?? null) } as Rules, keys)}`;
  return { keys, over, sig };
}

/** A lab that tries many designs in one process must not grow the memos without a bound. */
const MEMO_MAX = 256;
const reachMemo = new Map<string, Reach>();
/**
 * The reach graph of a type under the live values of its own rule keys (and the live design, for
 * slot T). Memoised by those values; the probe runs once for each.
 */
export function reachOf(t: PieceType): Reach {
  if (t === K) throw new Error('auto-priors: the king has no material value');
  const { over, sig } = keyValues(t);
  let r = reachMemo.get(sig);
  if (!r) {
    r = withRules(over, () => probe(t));
    if (reachMemo.size >= MEMO_MAX) reachMemo.clear();
    reachMemo.set(sig, r);
  }
  return r;
}

/* ---- features and the value ---- */

const mean = (a: Float64Array, valid: Uint8Array): number => {
  let s = 0, n = 0;
  for (let i = 0; i < 64; i++) if (valid[i]) { s += a[i]; n++; }
  return s / n;
};

/** Means over the squares (and the samples) of the probe's counts. */
export interface PriorFeatures {
  quiet0: number; take0: number; shot0: number;
  quiet: number; take: number; shot: number; self: number; shift: number;
  unreach: number; immune: number;
}

export function featuresOf(r: Reach): PriorFeatures {
  const { empty: e, sample: s, valid: v } = r;
  return {
    quiet0: mean(e.quiet, v), take0: mean(e.take, v), shot0: mean(e.shot, v),
    quiet: mean(s.quiet, v), take: mean(s.take, v), shot: mean(s.shot, v), self: mean(s.self, v), shift: mean(s.shift, v),
    unreach: r.unreach, immune: r.immune,
  };
}


/**
 * The value model's features, in weight order after the intercept. `captures`: the distinct enemies
 * the piece can take on a sample board, by moving or in place; a capture that removes the mover too
 * is a trade, not a gain, so it is left out. `quiet0`: its quiet moves on the empty board.
 */
export const PRIOR_FEATURES = ['captures', 'quiet0'] as const;
const featureRow = (f: PriorFeatures): number[] => [1, f.take + f.shot, f.quiet0];

/**
 * Frozen weights, in pawns: intercept, captures, quiet0. They are `fitPriorWeights()` under the
 * default rules (auto-priors.test.ts holds the two equal). This is the smallest feature set that
 * keeps knight < bishop < rook < queen in every leave-one-out refit, with a mean leave-one-out error
 * of about 0.9 pawns; a set with more terms (self-removing captures, the unreachable share, the
 * immunity share) fits better in sample and worse out of it, because each such term has one piece.
 * The guard needs no hook term: it never captures, and that alone gives it its low value.
 */
export const PRIOR_WEIGHTS: readonly number[] = Object.freeze([0.353948, 3.785364, 0.018963]);
/** The ridge pull on each non-intercept weight; small, so the fit is a least-squares fit. */
const RIDGE = 1e-3;
/** The pieces with a fitted value (Texel or odds match) that the weights are fitted to. */
export const FIT_LETTERS = ['N', 'B', 'R', 'Q', 'A', 'L', 'G', 'M', 'S'] as const;

/** Solves `a x = b` in place by Gaussian elimination with partial pivots. */
function solve(a: number[][], b: number[]): number[] {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(a[r][i]) > Math.abs(a[p][i])) p = r;
    [a[i], a[p]] = [a[p], a[i]]; [b[i], b[p]] = [b[p], b[i]];
    for (let r = i + 1; r < n; r++) {
      const f = a[r][i] / a[i][i];
      for (let c = i; c < n; c++) a[r][c] -= f * a[i][c];
      b[r] -= f * b[i];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let v = b[i];
    for (let c = i + 1; c < n; c++) v -= a[i][c] * x[c];
    x[i] = v / a[i][i];
  }
  return x;
}

/**
 * Ridge least squares with an unpenalised intercept (column 0) and non-negative mobility weights:
 * a weight that comes out negative leaves the active set and the fit runs again, so no order of the
 * pieces can come from a negative reach weight.
 */
function ridge(rows: number[][], y: number[]): number[] {
  const active = rows[0].map((_, j) => j);
  for (;;) {
    const n = active.length, a = active.map(() => new Array<number>(n).fill(0)), b = new Array<number>(n).fill(0);
    rows.forEach((row, i) => active.forEach((j, p) => {
      b[p] += row[j] * y[i];
      active.forEach((k, q) => { a[p][q] += row[j] * row[k]; });
    }));
    active.forEach((j, p) => { if (j) a[p][p] += RIDGE; });
    const x = solve(a, b);
    const worst = x.reduce((w, v, p) => (active[p] && v < 0 && (w < 0 || v < x[w]) ? p : w), -1);
    if (worst < 0) return rows[0].map((_, j) => (active.includes(j) ? x[active.indexOf(j)] : 0));
    active.splice(worst, 1);
  }
}

export interface PriorFit {
  /** Intercept, then one weight per `PRIOR_FEATURES` entry, in pawns. */
  weights: number[];
  /** Centipawns by letter: the target, the in-sample fit and the leave-one-out prediction. */
  target: Record<string, number>;
  fitted: Record<string, number>;
  loo: Record<string, number>;
  /** The weights of the refit without each letter. */
  looWeights: Record<string, number[]>;
}

const dot = (w: readonly number[], x: readonly number[]): number => w.reduce((s, v, i) => s + v * x[i], 0);
const LETTER_TYPE: Readonly<Record<string, PieceType>> = Object.fromEntries(PIECES.map(p => [p.letter, p.type!]));

/** Fits the weights to the fitted pieces under the default rules, with a leave-one-out check. */
export function fitPriorWeights(): PriorFit {
  const rows = withRules({}, () => FIT_LETTERS.map(l => featureRow(featuresOf(reachOf(LETTER_TYPE[l])))));
  const y = FIT_LETTERS.map(l => SHIPPED_VALUES[LETTER_TYPE[l]] / 100);
  const weights = ridge(rows, y), out: PriorFit = { weights, target: {}, fitted: {}, loo: {}, looWeights: {} };
  FIT_LETTERS.forEach((l, i) => {
    const w = ridge(rows.filter((_, j) => j !== i), y.filter((_, j) => j !== i));
    out.target[l] = y[i] * 100;
    out.fitted[l] = dot(weights, rows[i]) * 100;
    out.loo[l] = dot(w, rows[i]) * 100;
    out.looWeights[l] = w;
  });
  return out;
}

/* ---- the table ---- */

/** A capture counts this many quiet moves in the table's mobility score (fitted with `TABLE_SCALE`). */
const TABLE_CAPTURE = 5;
/**
 * Centipawns per unit of centred mobility score. The least-squares scale of the knight, bishop,
 * rook and queen Day-0 tables onto their fitted tables (both centred) is 1.38 at TABLE_CAPTURE 5;
 * the correlations are then N 0.68, B 0.77, R 0.21, Q 0.58. A smaller capture weight fits the knight
 * better and turns the rook negative (its fitted table rewards the seventh rank, which only
 * captures explain), so 5 keeps all four positive.
 */
const TABLE_SCALE = 1.38;
/** The bound of a Day-0 table entry, about the range of the fitted tables. */
export const TABLE_CLAMP = 40;

function tableOf(r: Reach): Int16Array {
  const m = new Float64Array(64), { sample: c, valid } = r;
  let sum = 0, n = 0;
  for (let s = 0; s < 64; s++) if (valid[s]) { m[s] = c.quiet[s] + TABLE_CAPTURE * (c.take[s] + c.shot[s]); sum += m[s]; n++; }
  const mu = sum / n, t = new Int16Array(64);
  for (let s = 0; s < 64; s++) {
    const k = s ^ 7; // the left-right mirror square
    const a = valid[s] ? m[s] - mu : 0, b = valid[k] ? m[k] - mu : 0;
    // The mirror mean comes before the rounding, so the table is exactly symmetric.
    t[s] = Math.round(Math.max(-TABLE_CLAMP, Math.min(TABLE_CLAMP, (TABLE_SCALE * (a + b)) / 2)));
  }
  return t;
}

/** Rows are rank 8 first, so a table reads like a board; flipped into a1 = 0. */
const byRows = (rows: number[]): Int16Array => {
  const t = new Int16Array(64);
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) t[(7 - r) * 8 + f] = rows[r * 8 + f];
  return t;
};
/**
 * The Day-0 tables of the auto types under the default rules, written out, so a timed search on a
 * shipped board never pays for a probe (a cold probe costs about 17 ms, much of a 40 ms move).
 * auto-priors.test.ts holds each equal to `probedPst`; a changed probe must write them again
 * (`node_modules/.bin/tsx tools/auto-priors.ts --tables`).
 */
const BAKED: Readonly<Partial<Record<PieceType, Int16Array>>> = {
  [O]: byRows([
     -1,  7,  7,  9,  9,  7,  7, -1,
      2, 14, 13, 13, 13, 13, 14,  2,
      0, 10,  8,  6,  6,  8, 10,  0,
     -5,  0,  0,  0,  0,  0,  0, -5,
     -6,  0, -1,  0,  0, -1,  0, -6,
     -7, -3, -4, -4, -4, -4, -3, -7,
     -8, -4, -5, -5, -5, -5, -4, -8,
    -10, -9, -9, -8, -8, -9, -9, -10,
  ]),
  [C]: byRows([
     -2, -1,  2,  2,  2,  2, -1, -2,
      0,  1,  1,  4,  4,  1,  1,  0,
      0,  1,  2,  2,  2,  2,  1,  0,
      2,  2,  3,  3,  3,  3,  2,  2,
      2,  3,  2,  3,  3,  2,  3,  2,
      1,  1,  1,  2,  2,  1,  1,  1,
     -3, -2, -2, -3, -3, -2, -2, -3,
     -6, -7, -6, -6, -6, -6, -7, -6,
  ]),
  [V]: byRows([
     -4, -2,  3,  1,  1,  3, -2, -4,
     -2, -1,  5,  6,  6,  5, -1, -2,
      1,  6, 13, 13, 13, 13,  6,  1,
     -2,  5,  7,  7,  7,  7,  5, -2,
     -4, -2,  1,  2,  2,  1, -2, -4,
     -5, -3, -1, -1, -1, -1, -3, -5,
     -7, -5, -3, -3, -3, -3, -5, -7,
     -8, -6, -5, -6, -6, -5, -6, -8,
  ]),
};

/** The table of a type from a fresh probe under the live rules, never the written-out one. */
export const probedPst = (t: PieceType): Int16Array => tableOf(reachOf(t));

const pstMemo = new Map<string, Int16Array>();
/**
 * The Day-0 table of a type under the live values of its rule keys: Int16Array(64), a1 = 0, White's
 * view. The same signature gives the same object, which is what `autoTableOf` in eval.ts keeps.
 */
export function autoPst(t: PieceType): Int16Array {
  const { keys, sig } = keyValues(t);
  let tab = pstMemo.get(sig);
  if (!tab) {
    const baked = BAKED[t];
    tab = baked && sig === `${t}|${ruleSignature(DEFAULT_RULES, keys)}` ? baked : probedPst(t);
    if (pstMemo.size >= MEMO_MAX) pstMemo.clear();
    pstMemo.set(sig, tab);
  }
  return tab;
}

/** Forgets every probed graph and table, so the next call probes again (a test of the probe; a long lab run). */
export function clearAutoPriorMemo(): void { reachMemo.clear(); pstMemo.clear(); }

/* ---- the public priors ---- */

export interface AutoPrior {
  id: string;
  letter: string;
  name: string;
  /** Centipawns; the pawn is 100 by definition. */
  value: number;
  pst: Int16Array;
  features: PriorFeatures;
}

/** The Day-0 value of a type under the live rules, in centipawns. */
function valueOf(t: PieceType, f: PriorFeatures): number {
  return t === P ? 100 : Math.round(100 * Math.max(0, dot(PRIOR_WEIGHTS, featureRow(f))));
}

/** The prior of an engine type under the live rules (slot T: the live design, else the templar). */
export function autoPriorOfType(t: PieceType): AutoPrior {
  const d = descriptorOf(t), features = featuresOf(reachOf(t));
  const named = t === T && RULES.design ? { id: 'design', name: nameOf(T) } : { id: d.id, name: d.name };
  return { ...named, letter: d.letter, value: valueOf(t, features), pst: autoPst(t), features };
}

/**
 * The prior of a registry piece. A built-in piece reads `rules` (default: the live rules); a custom
 * piece plays in slot T under `rules` with its design. The caller's rules come back afterwards.
 */
export function autoPriorOf(piece: PieceDescriptor, rules?: Partial<Rules>): AutoPrior {
  const base = rules ?? { ...RULES };
  if (piece.type !== null) { const t = piece.type; return withRules(base, () => autoPriorOfType(t)); }
  const p = withRules(rulesWithPiece(piece, base), () => autoPriorOfType(T));
  return { ...p, id: piece.id, letter: piece.letter, name: piece.name };
}

/** The priors of every piece but the king, then of every registered custom piece. */
export function autoPriorTable(rules?: Partial<Rules>): AutoPrior[] {
  return [...PIECES.filter(p => p.type !== K), ...customPieces()].map(p => autoPriorOf(p, rules));
}

/**
 * Day-0 values by engine letter, in centipawns, shaped for `setPieceValues` and `EvalParams.values`.
 * The default letters are every engine letter but K; T reads the design of `rules`, if any.
 */
export function dayZeroValues(rules?: Partial<Rules>, letters?: readonly string[]): Record<string, number> {
  const want = letters ?? PIECES.filter(p => p.type !== K).map(p => p.letter);
  const out: Record<string, number> = {};
  withRules(rules ?? { ...RULES }, () => {
    for (const l of want) {
      const t = LETTER_TYPE[l];
      if (!t || t === K) throw new Error(`dayZeroValues: "${l}" is not an engine letter with a value`);
      out[l] = valueOf(t, featuresOf(reachOf(t)));
    }
  });
  return out;
}
