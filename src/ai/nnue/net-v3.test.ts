/**
 * What holds net v3 (docs/specs/nnue-v3/format.md) to its layout, to net v2, and to the hand record of
 * the trainer selftest. The search tests are in ../search-v3.test.ts and ../apply-parity.test.ts.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { A, C, G, K, M, N, O, P, Q, R, S, T, V, WHITE, piece, type Color, type PieceType } from '../../rules/engine';
import { setRules } from '../../rules/rules';
import { shuffle } from '../../rules/setup';
import { mulberry32 } from '../../sim/rng';
import { evalBoard, activeNetB64, captureEvalState, netVersion, setEvalParams, shippedEvalParams } from '../eval';
import { HIDDEN } from './net';
import { NET_B64 } from './weights';
import { N2_WEIGHTS, embedV1, loadNet2, loadedNet2B64, nnue2Eval, packNet2, type Net2Ctx } from './net-v2';
import {
  N3_WEIGHTS, NET3_B64_LENGTH, NET3_SOURCE_MAX, NF, embedV2, hasNet3Magic, loadNet3, loadedNet3B64, net3Features, net3Source,
  nnue3Eval, packNet3,
} from './net-v3';

afterEach(() => { setRules(); setEvalParams(); });

const H = HIDDEN;
// The layout, from format.md, written out here on purpose: these tests do not borrow the module's offsets.
const V2_OFF = 8, OC0 = 8 + 52985, OCB0 = OC0 + 2 * 36 * 64, END = OCB0 + 72;
const V2_OUTW = 24 + 1560 * H + H, V2_OUTB = V2_OUTW + 2 * H;

function enc(w: Int16Array): string {
  const bytes = new Uint8Array(w.buffer, w.byteOffset, w.byteLength);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function dec(b64: string): Int16Array {
  const bin = atob(b64), bytes = new Uint8Array(bin.length + (bin.length & 1));
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Int16Array(bytes.buffer);
}

/** A dense random v2 net: every row weight non-zero, signatures 0. */
function denseV2(seed: number): string {
  const rng = mulberry32(seed), w = new Int16Array(N2_WEIGHTS);
  const nz = (lo: number, hi: number): number => (rng() < 0.5 ? -1 : 1) * (lo + Math.floor(rng() * (hi - lo + 1)));
  for (let i = 24; i < w.length; i++) w[i] = nz(20, 1500);
  w.set([0x4b32, 2, 32, 21, 3, 6, 3, 8]);
  for (let t = 0; t < 16; t++) w[8 + t] = 0;
  const bias = 24 + 1560 * H;
  for (let i = 0; i < H; i++) w[bias + i] = nz(1, 9000);
  for (let i = 0; i < 2 * H; i++) w[V2_OUTW + i] = nz(1, 3000);
  return packNet2(w);
}

/** The v3 integers of `v2b64` with OC and OCB random in ±`span` (0: the embedded net). */
function v3Ints(v2b64: string, seed: number, span: number): Int16Array {
  const w = dec(embedV2(v2b64)), rng = mulberry32(seed);
  for (let i = OC0; i < END; i++) w[i] = span ? Math.round((rng() * 2 - 1) * span) : 0;
  return w;
}

const DENSE2 = denseV2(20261207);
const EMBED = embedV2(DENSE2);
const RANDOM_OC = packNet3(v3Ints(DENSE2, 7, 1500));

const TYPES15: PieceType[] = [P, N, 3, R, Q, A, 8, G, M, S, O, C, V, T];

function randomBoard(rng: () => number): { board: Uint8Array; turn: Color } {
  const board = new Uint8Array(64), free = shuffle([...Array(64).keys()], rng);
  let i = 0;
  board[free[i++]] = piece(K, WHITE);
  board[free[i++]] = piece(K, 1);
  const n = 2 + Math.floor(rng() * 26);
  for (let j = 0; j < n; j++) board[free[i++]] = piece(TYPES15[Math.floor(rng() * TYPES15.length)], rng() < 0.5 ? WHITE : 1);
  return { board, turn: (rng() < 0.5 ? 0 : 1) as Color };
}

const noCtx = (): Net2Ctx => ({ cards: [new Uint8Array(21), new Uint8Array(21)], charges: [0, 0], power: [-1, -1] });

/** A context of one kind. A hand holds at most 8 cards, as `HAND_MAX`. */
function randomCtx(rng: () => number, kind: 'pieces' | 'powers' | 'cards' | 'combined'): Net2Ctx {
  const ctx = noCtx();
  for (const c of [0, 1]) {
    if (kind === 'powers' || kind === 'combined') ctx.power[c] = Math.floor(rng() * 13) - 1;
    if (kind === 'powers') ctx.charges[c] = Math.floor(rng() * 5);
    if (kind === 'cards' || kind === 'combined') {
      const n = Math.floor(rng() * 9);
      for (let k = 0; k < n; k++) ctx.cards[c][Math.floor(rng() * 21)]++;
      ctx.charges[c] = n;
    }
  }
  return ctx;
}

const KINDS = ['pieces', 'powers', 'cards', 'combined'] as const;

describe('net v3', () => {
  it('has the layout of format.md and fits the weights-file cap', () => {
    expect(NF).toBe(36);
    expect(N3_WEIGHTS).toBe(END);
    expect(N3_WEIGHTS).toBe(57_673);
    expect(EMBED.length).toBe(153_796);
    expect(NET3_B64_LENGTH).toBe(153_796);
    expect(NET3_SOURCE_MAX).toBe(154_600);
    const text = net3Source(EMBED, 'residual', 'n'.repeat(300));
    expect(text.startsWith('/** Net v3 weights (docs/specs/nnue-v3/format.md). nnn')).toBe(true);
    expect(text).toContain("*/\nexport const NET3_KIND = 'residual';\n\nexport const NET3_B64: string = '");
    expect(text.endsWith(`export const NET3_B64: string = '${EMBED}';\n`)).toBe(true);
    const bytes = new TextEncoder().encode(text).length;
    // The trainer's note cap (MAX_NOTE_BYTES): 675 bytes of note fit, 676 do not.
    expect(() => net3Source(EMBED, 'residual', 'n'.repeat(675))).not.toThrow();
    expect(() => net3Source(EMBED, 'residual', 'n'.repeat(676))).toThrow(/cap/);
    expect(bytes).toBeLessThanOrEqual(154_600);
    expect(() => net3Source(EMBED, 'residual', 'a */ b')).toThrow();
  });

  it('packs, embeds, loads and round-trips a blob', () => {
    const w = v3Ints(DENSE2, 3, 900), b64 = packNet3(w);
    expect(hasNet3Magic(b64)).toBe(true);
    loadNet3(b64, 'residual');
    expect(loadedNet3B64()).toBe(b64);
    expect(Array.from(dec(b64))).toEqual(Array.from(w));
    // The embedded v2 blob is loaded into the v2 tables as it is.
    expect(loadedNet2B64()).toBe(DENSE2);
    // embedV2: the v3 header, the whole v2 blob, then OC = OCB = 0.
    const e = dec(EMBED), v2 = dec(DENSE2);
    expect(Array.from(e.subarray(0, 8))).toEqual([0x4b33, 3, 32, 36, 0, 0, 0, 0]);
    expect(Array.from(e.subarray(V2_OFF, OC0))).toEqual(Array.from(v2));
    expect(e.subarray(OC0).every(x => x === 0)).toBe(true);
    expect(e.length).toBe(END);
    // A v1 blob goes in through v2.
    expect(dec(embedV2(embedV1(NET_B64))).length).toBe(END);
    expect(() => embedV2(NET_B64)).toThrow(/v2 blob/);
    expect(hasNet3Magic(DENSE2)).toBe(false);
    expect(hasNet3Magic(NET_B64)).toBe(false);
  });

  it('refuses each bad blob, and setEvalParams never falls back to v1 or v2', () => {
    const good = v3Ints(DENSE2, 5, 900);
    const edit = (f: (w: Int16Array) => void): string => { const w = good.slice(); f(w); return enc(w); };
    const bad: [string, string, RegExp][] = [
      ['short by one integer', enc(good.subarray(0, END - 1)), /bytes/],
      ['long by one integer', enc(Int16Array.from([...good, 0])), /bytes/],
      ['magic', edit(w => { w[0] = 0x4b32; }), /magic/],
      ['version', edit(w => { w[1] = 2; }), /version/],
      ['hidden', edit(w => { w[2] = 31; }), /dimension 2/],
      ['NF', edit(w => { w[3] = 35; }), /dimension 3/],
      ['H2 = 4 at the H2 = 0 length', edit(w => { w[4] = 4; }), /dimension 4/],
      ['H2 = 4 at its own length', enc(Int16Array.from([...good, ...new Int16Array(1536 * 4 + 4 + 72 * 8)].map((x, i) => (i === 4 ? 4 : x)))), /bytes/],
      ['header slot 5', edit(w => { w[5] = 1; }), /dimension 5/],
      ['header slot 7', edit(w => { w[7] = -1; }), /dimension 7/],
      ['embedded v2 magic', edit(w => { w[V2_OFF] = 0x4b33; }), /net v2: magic/],
      ['embedded v2 card count', edit(w => { w[V2_OFF + 3] = 20; }), /net v2: dimension 3/],
      ['embedded signature of type 3', edit(w => { w[V2_OFF + 8 + 3] = 9; }), /signature of type 3/],
      ['-32768 in OC', edit(w => { w[OC0 + 100] = -32768; }), /-32768/],
      ['-32768 in the v2 rows', edit(w => { w[V2_OFF + 24 + 5] = -32768; }), /-32768/],
    ];
    setEvalParams({ ...shippedEvalParams(), evaluator: 'residual', net: { b64: DENSE2, kind: 'residual' } });
    const before = captureEvalState();
    for (const [what, b64, msg] of bad) {
      expect(() => loadNet3(b64, 'residual'), what).toThrow(msg);
      // A blob with the v3 magic goes to the v3 loader; it throws and the active net stays.
      if (hasNet3Magic(b64)) {
        expect(() => setEvalParams({ ...shippedEvalParams(), evaluator: 'residual', net: { b64, kind: 'residual' } }), what).toThrow();
        expect(netVersion(), what).toBe(2);
        expect(activeNetB64(), what).toBe(DENSE2);
      }
    }
    expect(bad.length).toBeGreaterThanOrEqual(8);
    expect(captureEvalState().net).toEqual(before.net);
    // Never a v2 blob read as v3, never a v3 blob read as v2 or v1.
    expect(() => loadNet3(DENSE2, 'residual')).toThrow(/bytes/);
    expect(() => loadNet2(EMBED, 'residual')).toThrow(/bytes/);
    expect(() => packNet3(good.subarray(1))).toThrow();
  });

  it('selects v3 by the header, names the v3 text, and returns to v1', () => {
    setEvalParams({ ...shippedEvalParams(), evaluator: 'residual', net: { b64: RANDOM_OC, kind: 'residual' } });
    expect(netVersion()).toBe(3);
    expect(activeNetB64()).toBe(RANDOM_OC);
    expect(captureEvalState().net).toEqual({ b64: RANDOM_OC, kind: 'residual' });
    // Another v2 net replaces the v2 tables; the v3 arm then loads its embedded net again.
    setEvalParams({ ...shippedEvalParams(), evaluator: 'residual', net: { b64: denseV2(11), kind: 'residual' } });
    expect(netVersion()).toBe(2);
    setEvalParams({ ...shippedEvalParams(), evaluator: 'residual', net: { b64: RANDOM_OC, kind: 'residual' } });
    expect(loadedNet2B64()).toBe(DENSE2);
    // A v2 arm that throws in setEvaluator must not leave its net under the active v3 net.
    const board = new Uint8Array(64);
    board[4] = piece(K, WHITE); board[60] = piece(K, 1); board[27] = piece(Q, WHITE); board[36] = piece(R, 1);
    const v3Leaf = evalBoard(board, WHITE, 2, 5);
    expect(() => setEvalParams({ ...shippedEvalParams(), evaluator: 'residual', net: { b64: denseV2(11), kind: 'full' } })).toThrow();
    expect(netVersion()).toBe(3);
    expect(loadedNet2B64()).toBe(DENSE2);
    expect(evalBoard(board, WHITE, 2, 5)).toBe(v3Leaf);
    setEvalParams();
    expect(netVersion()).toBe(1);
  });

  it('the embedded v2 blob gives the v2 number on 2,400 random states of pieces, powers, cards and combined (static path)', () => {
    const rng = mulberry32(2026_12_07);
    const states = KINDS.flatMap(kind => Array.from({ length: 600 }, () => ({ kind, ...randomBoard(rng), ctx: randomCtx(rng, kind) })));
    loadNet2(DENSE2, 'residual');
    const want = states.map(s => nnue2Eval(s.board, s.turn, s.ctx));
    loadNet3(EMBED, 'residual');
    states.forEach((s, i) => { const got = nnue3Eval(s.board, s.turn, s.ctx); if (got !== want[i]) expect(got, `${s.kind} ${i}`).toBe(want[i]); });
    expect(states.length).toBe(2400);
    expect(new Set(want).size).toBeGreaterThan(1000);
    // The leaf of `evalBoard`: the same value under the v2 arm and the v3 arm, the power rows included.
    const v2 = { ...shippedEvalParams(), evaluator: 'residual' as const, net: { b64: DENSE2, kind: 'residual' as const } };
    const v3 = { ...v2, net: { b64: EMBED, kind: 'residual' as const } };
    const leaves = states.slice(0, 400).map(s => ({ ...s, pw: Math.floor(rng() * 13) - 1, pb: Math.floor(rng() * 13) - 1 }));
    setEvalParams(v2);
    const wantLeaf = leaves.map(s => evalBoard(s.board, s.turn, s.pw, s.pb));
    setEvalParams(v3);
    expect(netVersion()).toBe(3);
    expect(leaves.map(s => evalBoard(s.board, s.turn, s.pw, s.pb))).toEqual(wantLeaf);
  });

  it('a random OC changes no number of a state with no hand and no King, and most numbers with a context', () => {
    const rng = mulberry32(77);
    const bare = Array.from({ length: 1000 }, () => randomBoard(rng));
    const ctxStates = (['powers', 'cards', 'combined'] as const).flatMap(kind => Array.from({ length: 500 }, () => ({ ...randomBoard(rng), ctx: randomCtx(rng, kind) })))
      .filter(s => net3Features(s.ctx, 0).some(x => x !== 0) || net3Features(s.ctx, 1).some(x => x !== 0));
    loadNet2(DENSE2, 'residual');
    const wantBare = bare.map(s => nnue2Eval(s.board, s.turn, noCtx())), wantCtx = ctxStates.map(s => nnue2Eval(s.board, s.turn, s.ctx));
    loadNet3(RANDOM_OC, 'residual');
    expect(bare.map(s => nnue3Eval(s.board, s.turn, noCtx()))).toEqual(wantBare);
    expect(bare.map(s => nnue3Eval(s.board, s.turn))).toEqual(wantBare);
    const moved = ctxStates.filter((s, i) => nnue3Eval(s.board, s.turn, s.ctx) !== wantCtx[i]).length;
    expect(ctxStates.length).toBeGreaterThan(1000);
    expect(moved / ctxStates.length).toBeGreaterThan(0.9);
  });

  it('reads the 36 features of a side as format.md section 3 says', () => {
    const ctx = noCtx();
    ctx.power = [4, -1];
    ctx.cards[0][0] = 2; ctx.cards[0][20] = 1; ctx.cards[1][7] = 3;
    ctx.charges = [5, 2];
    const w = net3Features(ctx, 0), b = net3Features(ctx, 1);
    expect(w.length).toBe(36);
    expect(w.map((x, f) => (x ? `${f}:${x}` : '')).filter(Boolean)).toEqual(['4:1', '12:2', '32:1', '33:1', '34:1', '35:1']);
    expect(b.map((x, f) => (x ? `${f}:${x}` : '')).filter(Boolean)).toEqual(['19:3', '33:1', '34:1']);
  });

  it('gives the integers of the trainer selftest "hand-record": White to move 23, Black to move 1, no card 8 and 8', () => {
    // Kings only, every row 0, so each view is its bias: a[0] = b[0] = 8192, the rest 0. White holds one Freeze (card 0, f = 12).
    const v2 = new Int16Array(N2_WEIGHTS);
    v2.set([0x4b32, 2, 32, 21, 3, 6, 3, 8]);
    v2[24 + 1560 * H] = 8192;
    v2[V2_OUTW] = 100;
    v2[V2_OUTW + 32] = 50;
    v2[V2_OUTB] = 10;
    const w = dec(embedV2(packNet2(v2)));
    w[OC0 + 12 * 64 + 0] = 300; w[OC0 + 12 * 64 + 32] = -20;
    w[OC0 + 48 * 64 + 0] = -200; w[OC0 + 48 * 64 + 32] = 60;
    w[OCB0 + 12] = 7; w[OCB0 + 48] = -3;
    loadNet3(packNet3(w), 'residual');
    const board = new Uint8Array(64);
    board[4] = 6;
    board[60] = 6 | 16;
    const freeze = noCtx();
    freeze.cards[0][0] = 1;
    expect([nnue3Eval(board, 0, freeze), nnue3Eval(board, 1, freeze), nnue3Eval(board, 0, noCtx()), nnue3Eval(board, 1, noCtx())]).toEqual([23, 1, 8, 8]);
  });
});
