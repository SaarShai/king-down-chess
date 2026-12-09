/**
 * NNUE net v3 (docs/specs/nnue-v3/format.md): net v2 plus output weights that depend on the hand and
 * the King power of each side.
 *
 * A v3 blob holds a whole v2 blob. Its accumulator rows are the rows of that v2 net, so this module
 * loads the embedded blob through `loadNet2` and keeps only what v3 adds:
 *   - `OC`: 2 relations x 36 context features x 64 output weights;
 *   - `OCB`: 2 relations x 36 context features, added to the output bias.
 * Each side has 36 context features (`net3Features`): its live King power, its card counts and its
 * charge buckets. The output weights of the side to move are `OUT_W` plus the weighted features.
 *
 * The output vectors (`Net3Out`) depend on the context only. The search keeps them in its frames, so a
 * move that changes no context feature costs nothing more than in v2.
 *
 * Integers only: Int16 weights, Int32 sums, one integer output step. No clock, no randomness.
 */
import { type Color, type Position } from '../../rules/engine';
import { HIDDEN, INPUTS, NET_POWERS, N_WEIGHTS, N_WEIGHTS_BOARD, QA, type NetKind } from './net';
import { CHARGE_BUCKETS, N2_HEADER, N2_WEIGHTS, NET2_CARDS, isNet2, loadNet2, loadedNet2B64, net2CtxOf, net2Kind, nnue2Refresh, type Net2Ctx } from './net-v2';

export const NET3_MAGIC = 0x4b33;
export const NET3_VERSION = 3;
/** Context features of one side: 12 powers, 21 cards, 3 charge buckets. */
export const NF = NET_POWERS.length + NET2_CARDS.length + CHARGE_BUCKETS;
export const F_CARD0 = NET_POWERS.length;
export const F_CHARGE0 = F_CARD0 + NET2_CARDS.length;
export const N3_HEADER = 8;
/** The first integer of `OC` and of `OCB` in a blob. */
export const O3_OC = N3_HEADER + N2_WEIGHTS;
export const O3_OCB = O3_OC + 2 * NF * 2 * HIDDEN;
/** Integers in a v3 blob with no second accumulator (H2 = 0). */
export const N3_WEIGHTS = O3_OCB + 2 * NF;
/** The most bytes of the source file that holds a v3 blob. */
export const NET3_SOURCE_MAX = 154_600;
/** One output vector: 64 output weights, then the bias. `Net3Out` holds one for each side to move. */
export const OUT3 = 2 * HIDDEN + 1;

if (NF !== 36 || N3_WEIGHTS !== 57_673) throw new Error(`net v3: NF ${NF} and ${N3_WEIGHTS} integers, expected 36 and 57673`);

const HEADER: readonly number[] = [NET3_MAGIC, NET3_VERSION, HIDDEN, NF, 0, 0, 0, 0];
/** The base64 length of a v3 blob with H2 = 0. */
export const NET3_B64_LENGTH = Math.ceil((N3_WEIGHTS * 2) / 3) * 4;
/** The base64 lengths of a v1 blob: one of them is never read as v3. */
const V1_B64 = [N_WEIGHTS, N_WEIGHTS_BOARD].map(n => Math.ceil((n * 2) / 3) * 4);
/** The v2 output row and bias, inside a v2 blob. */
const V2_OUT_W = N2_HEADER + INPUTS * HIDDEN + HIDDEN;
const V2_OUT_B = V2_OUT_W + 2 * HIDDEN;

/** `OUT_W` and `OUT_B` of the embedded v2 net. */
const BASE = new Int32Array(OUT3);
/** `OC[(rel * NF + f) * 64 + j]`. */
const OC = new Int32Array(2 * NF * 2 * HIDDEN);
/** `OCB[rel * NF + f]`. */
const OCB = new Int32Array(2 * NF);

let KIND: NetKind = 'residual';
let CURRENT_B64: string | null = null;
/** The v2 blob inside the loaded v3 blob: the v2 tables must hold it while v3 is active. */
let EMBEDDED_B64: string | null = null;

// ---------------------------------------------------------------------------------------------
// The blob.

function encode(w: Int16Array): string {
  const bytes = new Uint8Array(w.buffer, w.byteOffset, w.byteLength);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function decode(b64: string): Int16Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length + (bin.length & 1));
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Int16Array(bytes.buffer);
}

/**
 * True when a blob starts with the v3 magic and does not have a v1 length. Such a blob goes to
 * `loadNet3`, which throws on any fault: it never falls back to v1 or v2. Never throws.
 */
export function hasNet3Magic(b64: string): boolean {
  if (typeof b64 !== 'string' || b64.length < 4 || V1_B64.includes(b64.length)) return false;
  try {
    const s = atob(b64.slice(0, 4));
    return (s.charCodeAt(0) | (s.charCodeAt(1) << 8)) === NET3_MAGIC;
  } catch {
    return false;
  }
}

/** Check the integers of a v3 blob. Throws on a wrong length, header, embedded v2 header or -32768. */
function check(w: Int16Array): void {
  if (w.length !== N3_WEIGHTS) throw new Error(`net v3: expected ${N3_WEIGHTS} weights, got ${w.length}`);
  if (w[0] !== NET3_MAGIC) throw new Error(`net v3: magic is ${w[0]}, expected ${NET3_MAGIC}`);
  if (w[1] !== NET3_VERSION) throw new Error(`net v3: version is ${w[1]}, expected ${NET3_VERSION}`);
  // Integer 4 is H2, the second accumulator. The engine does not implement it, so it must be 0.
  const bad = HEADER.findIndex((v, i) => w[i] !== v);
  if (bad >= 0) throw new Error(`net v3: dimension ${bad} is ${w[bad]}, expected ${HEADER[bad]}`);
  const min = w.indexOf(-32768);
  if (min >= 0) throw new Error(`net v3: integer ${min} is -32768; the format uses -32767..32767`);
}

/** A v3 blob from its integers. Throws on a wrong length or header. */
export function packNet3(w: Int16Array): string {
  check(w);
  return encode(w);
}

/** A v3 blob that holds a v2 blob with `OC = 0` and `OCB = 0`: it gives the v2 number on each state. */
export function embedV2(v2b64: string): string {
  if (!isNet2(v2b64)) throw new Error('net v3: embedV2 needs a v2 blob');
  const w = new Int16Array(N3_WEIGHTS);
  w.set(HEADER, 0);
  w.set(decode(v2b64), N3_HEADER);
  return packNet3(w);
}

/**
 * Load a v3 blob: the embedded v2 net into the v2 tables, `OC` and `OCB` here. Throws on a wrong
 * length, magic, version or dimension, H2 above 0, or -32768. Then the v2 loader checks the embedded blob.
 */
export function loadNet3(b64: string, kind: NetKind): void {
  const bytes = atob(b64).length;
  if (bytes !== N3_WEIGHTS * 2) throw new Error(`net v3: blob is ${bytes} bytes, expected ${N3_WEIGHTS * 2}`);
  const w = decode(b64);
  check(w);
  const v2 = encode(w.subarray(N3_HEADER, O3_OC));
  loadNet2(v2, kind);
  BASE.set(w.subarray(N3_HEADER + V2_OUT_W, N3_HEADER + V2_OUT_B + 1));
  OC.set(w.subarray(O3_OC, O3_OCB));
  OCB.set(w.subarray(O3_OCB, N3_WEIGHTS));
  KIND = kind;
  CURRENT_B64 = b64;
  EMBEDDED_B64 = v2;
}

export const net3Loaded = (): boolean => CURRENT_B64 !== null;
export const net3Kind = (): NetKind => KIND;
export const loadedNet3B64 = (): string | null => CURRENT_B64;
/** True when `b64` is loaded as `kind` and the v2 tables still hold its embedded net. */
export const net3Ready = (b64: string, kind: NetKind): boolean =>
  b64 === CURRENT_B64 && kind === KIND && loadedNet2B64() === EMBEDDED_B64 && net2Kind() === kind;

/** The text of a TypeScript file that holds a v3 blob. Throws when it passes `NET3_SOURCE_MAX` bytes. */
export function net3Source(b64: string, kind: NetKind, note: string): string {
  if (note.includes('*/')) throw new Error('net v3: the note may not contain "*/"');
  const text = `/** Net v3 weights (docs/specs/nnue-v3/format.md). ${note} */\nexport const NET3_KIND = '${kind}';\n\nexport const NET3_B64: string = '${b64}';\n`;
  const bytes = new TextEncoder().encode(text).length;
  if (bytes > NET3_SOURCE_MAX) throw new Error(`net v3: the source file is ${bytes} bytes, the cap is ${NET3_SOURCE_MAX}`);
  return text;
}

// ---------------------------------------------------------------------------------------------
// The context features and the output vectors.

/** The 36 context features of `side` in a v2 context: power 0..11, card counts 12..32, charge buckets 33..35. */
export function net3Features(ctx: Net2Ctx, side: Color): number[] {
  const x = new Array<number>(NF).fill(0);
  if (ctx.power[side] >= 0) x[ctx.power[side]] = 1;
  for (let k = 0; k < NET2_CARDS.length; k++) x[F_CARD0 + k] = ctx.cards[side][k];
  for (let k = 0; k < Math.min(ctx.charges[side], CHARGE_BUCKETS); k++) x[F_CHARGE0 + k] = 1;
  return x;
}

/**
 * A v3 output store: `out[turn * OUT3 + j]` is weight `j` (0..63) for side to move `turn`, and
 * `out[turn * OUT3 + 64]` its bias. Weights `j < 32` weigh the view of the side to move.
 */
export type Net3Out = Int32Array;
export const newNet3Out = (): Net3Out => new Int32Array(2 * OUT3);

/** Add `n` times context feature `f` of `side` to both output vectors in `out`. */
export function nnue3Feature(out: Net3Out, side: Color, f: number, n: number): void {
  // The vector of `side` to move reads relation 0; the vector of the other side to move reads relation 1.
  for (let rel = 0; rel < 2; rel++) {
    const o = (side ^ rel) * OUT3, r = (rel * NF + f) * 2 * HIDDEN;
    for (let j = 0; j < 2 * HIDDEN; j++) out[o + j] += n * OC[r + j];
    out[o + 2 * HIDDEN] += n * OCB[rel * NF + f];
  }
}

/** Add `n` times the feature of card index `card` of `side`. */
export const nnue3Card = (out: Net3Out, side: Color, card: number, n: number): void => nnue3Feature(out, side, F_CARD0 + card, n);

/** Move the charge buckets of `side` from `before` charges to `after`: only the buckets that change. */
export function nnue3Charges(out: Net3Out, side: Color, before: number, after: number): void {
  const a = Math.min(before, CHARGE_BUCKETS), b = Math.min(after, CHARGE_BUCKETS);
  for (let k = b; k < a; k++) nnue3Feature(out, side, F_CHARGE0 + k, -1);
  for (let k = a; k < b; k++) nnue3Feature(out, side, F_CHARGE0 + k, 1);
}

/** Add or remove the live power feature `row` (index in `NET_POWERS`) of `side`; `row < 0` does nothing. */
export function nnue3Power(out: Net3Out, side: Color, row: number, sign: 1 | -1): void {
  if (row >= 0) nnue3Feature(out, side, row, sign);
}

/** Build both output vectors of `ctx` from nothing: `OUT_W` and `OUT_B`, then each live feature. */
export function nnue3Out(ctx: Net2Ctx, out: Net3Out): void {
  out.set(BASE, 0);
  out.set(BASE, OUT3);
  for (const side of [0, 1] as const) {
    const x = net3Features(ctx, side);
    for (let f = 0; f < NF; f++) if (x[f]) nnue3Feature(out, side, f, x[f]);
  }
}

const clipped = (v: number): number => Math.min(QA, Math.max(0, v));

/** Centipawns from `turn`'s point of view, from the v2 views in `acc` and the output vectors in `out`. */
export function nnue3EvalAcc(acc: Int32Array, out: Net3Out, turn: Color): number {
  const o = turn * OUT3;
  let sum = out[o + 2 * HIDDEN] * QA;
  for (let side = 0; side < 2; side++) {
    const view = (side ^ turn) * HIDDEN, weights = o + side * HIDDEN;
    for (let i = 0; i < HIDDEN; i += 4) {
      sum += clipped(acc[view + i]) * out[weights + i]
        + clipped(acc[view + i + 1]) * out[weights + i + 1]
        + clipped(acc[view + i + 2]) * out[weights + i + 2]
        + clipped(acc[view + i + 3]) * out[weights + i + 3];
    }
  }
  // As net v2: Math.round(sum * SCALE / (QA * QB)) in exact integer steps, halves round up.
  return Math.floor((sum * 25 + 2097152) / 4194304);
}

const scratchAcc = new Int32Array(2 * HIDDEN), scratchOut = newNet3Out();

/** Centipawns from `turn`'s point of view for `board` and the optional context: a full recompute. */
export function nnue3Eval(board: Uint8Array, turn: Color, ctx?: Net2Ctx): number {
  const c = ctx ?? { cards: [new Uint8Array(NET2_CARDS.length), new Uint8Array(NET2_CARDS.length)], charges: [0, 0], power: [-1, -1] };
  nnue2Refresh(board, scratchAcc, c);
  nnue3Out(c, scratchOut);
  return nnue3EvalAcc(scratchAcc, scratchOut, turn);
}

/** `nnue3Eval` of a position, with its context (`net2CtxOf`). */
export const nnue3EvalPos = (pos: Position): number => nnue3Eval(pos.board, pos.turn, net2CtxOf(pos));
