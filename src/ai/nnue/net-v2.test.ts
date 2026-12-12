/**
 * What holds net v2 (docs/specs/nnue-v2/spec.md) to its layout, to v1, and to itself.
 *
 * The identity net (`embedV1` of the shipped v1 blob) must give the v1 number on each state that v1 can
 * read. A dense random net, with a non-zero weight in each row, checks the new rows: the kept
 * accumulator against a fresh one through random games, the colour mirror, and a BigInt reference
 * that reads the blob with its own index arithmetic.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { A, C, G, K, M, N, O, P, Q, R, S, SPENT, T, V, WHITE, colorOf, genPiece, legalMoves, makeMove, piece, status, typeOf, type Color, type Move, type PieceType, type Position } from '../../rules/engine';
import { KINGS, POWERS_BALANCED, setRules, type CardName, type KingChoice, type KingName, type Rules } from '../../rules/rules';
import { shuffle, startPosition } from '../../rules/setup';
import { DEFAULT_OPTIONS, draw } from '../../match/setup';
import { PRESETS, specOf } from '../../workshop/model';
import { mulberry32 } from '../../sim/rng';
import { leafPowers } from '../search';
import { captureEvalState, evaluatorName, netVersion, setEvalParams } from '../eval';
import { HIDDEN, N_WEIGHTS, N_WEIGHTS_BOARD, QA, nnueEval } from './net';
import { NET_B64 } from './weights';
import {
  N2_WEIGHTS, NET2_CARDS, NET2_SOURCE_MAX, centreOf, embedV1, isNet2, loadNet2, net2CtxOf, net2Source, net2Sync, net2View,
  nnue2CtxRows, nnue2Eval, nnue2EvalAcc, nnue2EvalPos, nnue2Refresh, nnue2Toggle, packNet2, rolesOf, ruleFlags, typeSignature, type Net2Ctx,
} from './net-v2';

afterEach(() => { setRules(); setEvalParams(); });

const H = HIDDEN;
// The layout, from the spec, written out here on purpose: these tests do not borrow the module's offsets.
const V1_ROWS = 1560, OFF_ROWS = 24, OFF_BIAS = OFF_ROWS + V1_ROWS * H, OFF_OUTW = OFF_BIAS + H, OFF_OUTB = OFF_OUTW + 2 * H, OFF_NEW = OFF_OUTB + 1;
const CARD0 = 1560, CHARGE0 = 1602, ROLE0 = 1608, RULE0 = 1644, POWER0 = 1408 + 128;
/** Where feature row `f` starts in the blob's integers. */
const rowAt = (f: number): number => (f < V1_ROWS ? OFF_ROWS + f * H : OFF_NEW + (f - V1_ROWS) * H);
/** The default role masks by type; bits leaper 1, slider 2, shooter 4, shover 8, chain 16, blocker 32. */
const DEFAULT_ROLES = [0, 0, 1, 2, 2, 2, 0, 4, 2, 32, 1, 17, 9, 6, 1, 3];

const TYPES12: PieceType[] = [P, N, 3, R, Q, A, 8, G, M, S, O];
const TYPES15: PieceType[] = [...TYPES12, C, V, T];
const LAB = [O, C, V, T];

function blank(): Int16Array {
  const w = new Int16Array(N2_WEIGHTS);
  w.set([0x4b32, 2, 32, 21, 3, 6, 3, 8]);
  return w;
}

function enc(w: Int16Array): string {
  const bytes = new Uint8Array(w.buffer, w.byteOffset, w.byteLength);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function dec(b64: string): Int16Array {
  const bin = atob(b64), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Int16Array(bytes.buffer);
}

/** A dense random net: every weight of every row non-zero, signatures 0. */
function denseNet(seed: number): Int16Array {
  const rng = mulberry32(seed), w = blank();
  const nz = (lo: number, hi: number): number => (rng() < 0.5 ? -1 : 1) * (lo + Math.floor(rng() * (hi - lo + 1)));
  for (let f = 0; f < V1_ROWS + 92; f++) {
    // The advance and centre bases multiply by up to 7 and 3: smaller, so a lab piece does not saturate.
    const basis = f >= ROLE0 && f < RULE0 ? (f - ROLE0) % 3 : 0;
    for (let i = 0; i < H; i++) w[rowAt(f) + i] = basis ? nz(20, 300) : nz(200, 2500);
  }
  for (let i = 0; i < H; i++) w[OFF_BIAS + i] = nz(1, 9000);
  for (let i = 0; i < 2 * H; i++) w[OFF_OUTW + i] = nz(1, 3000);
  w[OFF_OUTB] = nz(1, 2000);
  return w;
}

const DENSE = denseNet(20261204);
const DENSE_B64 = packNet2(DENSE);
const IDENTITY = embedV1(NET_B64);

function randomBoard(rng: () => number, types: PieceType[], spent = 0): { board: Uint8Array; turn: Color } {
  const board = new Uint8Array(64);
  const free = shuffle([...Array(64).keys()], rng);
  let i = 0;
  board[free[i++]] = piece(K, WHITE);
  board[free[i++]] = piece(K, 1);
  const n = 2 + Math.floor(rng() * 26);
  for (let j = 0; j < n; j++) {
    const t = types[Math.floor(rng() * types.length)];
    board[free[i++]] = piece(t, rng() < 0.5 ? WHITE : 1) | ((t === G && rng() < 0.3) || rng() < spent ? SPENT : 0);
  }
  return { board, turn: (rng() < 0.5 ? 0 : 1) as Color };
}

const noCtx = (pw = -1, pb = -1): Net2Ctx => ({ cards: [new Uint8Array(21), new Uint8Array(21)], charges: [0, 0], power: [pw, pb] });

function randomCtx(rng: () => number, pw = Math.floor(rng() * 13) - 1, pb = Math.floor(rng() * 13) - 1): Net2Ctx {
  const ctx = noCtx(pw, pb);
  for (const c of [0, 1]) {
    for (let k = 0; k < 21; k++) if (rng() < 0.2) ctx.cards[c][k] = 1 + Math.floor(rng() * 2);
    ctx.charges[c] = Math.floor(rng() * 5);
  }
  return ctx;
}

const sameCtx = (a: Net2Ctx, b: Net2Ctx): boolean =>
  a.charges[0] === b.charges[0] && a.charges[1] === b.charges[1] && a.power[0] === b.power[0] && a.power[1] === b.power[1]
  && a.cards.every((x, c) => x.every((v, k) => v === b.cards[c][k]));

const POWER_KINGS: KingChoice[] = (Object.entries(KINGS) as [KingName, readonly KingChoice['power'][]][]).flatMap(([king, ps]) => ps.map(power => ({ king, power })));
const spec = (key: string) => specOf(PRESETS.find(p => p.key === key)!);
const acc0 = (): Int32Array => new Int32Array(2 * H);
/** The v1 number. Its `Math.round` gives -0 for a small negative sum; v2 gives 0, the same integer. */
const v1 = (board: Uint8Array, turn: Color, pw: number, pb: number): number => nnueEval(board, turn, pw, pb) + 0;

describe('net v2', () => {
  it('fits the byte budget', () => {
    expect(N2_WEIGHTS).toBe(52985);
    expect(DENSE_B64.length).toBe(141296);
    expect(NET2_SOURCE_MAX).toBe(142_000);
    const note = 'n'.repeat(300), text = net2Source(DENSE_B64, 'residual', note);
    expect(text).toContain(note);
    expect(text.startsWith('/**')).toBe(true);
    expect(text.endsWith(`export const NET2_B64: string = '${DENSE_B64}';\n`)).toBe(true);
    const bytes = new TextEncoder().encode(text).length;
    expect(bytes).toBeLessThanOrEqual(142_000);
    const over = 'n'.repeat(300 + 142_000 - bytes + 1);
    expect(() => net2Source(DENSE_B64, 'residual', over)).toThrow(/cap/);
    expect(() => net2Source(DENSE_B64, 'residual', 'a */ b')).toThrow();
  });

  it('gives the v1 number, bit for bit, with the identity net', () => {
    loadNet2(IDENTITY, 'residual');
    const rng = mulberry32(2);
    for (let i = 0; i < 3000; i++) {
      const { board, turn } = randomBoard(rng, TYPES12);
      const pw = Math.floor(rng() * 13) - 1, pb = Math.floor(rng() * 13) - 1;
      const ctx = i % 2 ? randomCtx(rng, pw, pb) : noCtx(pw, pb);
      expect([i, nnue2Eval(board, turn, ctx)]).toEqual([i, v1(board, turn, pw, pb)]);
    }
    // Positions under live rules: the v1 power rows come from the search's own `leafPowers`.
    const modes: [string, (i: number) => Partial<Rules>, number][] = [
      ['pieces', () => ({}), 1],
      ['powers', i => ({ ...POWERS_BALANCED, kings: [POWER_KINGS[i % 12], POWER_KINGS[(i * 7 + 5) % 12]] }), 4],
      ['cards', i => {
        const h = shuffle([...NET2_CARDS], mulberry32(i));
        return { ...POWERS_BALANCED, kings: i % 3 ? [{ king: 'Spirit', power: 'HolyLight' }, { king: 'Mud', power: 'March' }] : [null, null], hands: [h.slice(0, 4), h.slice(4, 8)] };
      }, 16],
    ];
    for (const [name, rules, used] of modes) {
      for (let i = 0; i < 300; i++) {
        setRules(rules(i));
        const { board, turn } = randomBoard(rng, TYPES12);
        const pos: Position = { board, turn, halfmove: 0, ply: 0, used: [Math.floor(rng() * used), Math.floor(rng() * used)] };
        const [pw, pb] = leafPowers(pos).rows;
        expect([name, i, nnue2EvalPos(pos)]).toEqual([name, i, v1(board, turn, pw, pb)]);
      }
    }
    // v1's tables do not move when a v2 net loads.
    setRules();
    const boards = Array.from({ length: 50 }, () => randomBoard(rng, TYPES12));
    const before = boards.map(({ board, turn }) => nnueEval(board, turn, 3, 7));
    loadNet2(DENSE_B64, 'residual');
    expect(boards.map(({ board, turn }) => nnueEval(board, turn, 3, 7))).toEqual(before);
  }, 120_000);

  it('reads every piece type without a crash, and the role rows speak for the lab pieces', () => {
    const rulesets: Partial<Rules>[] = [{}, { design: spec('queen') }, { classicChess: true }];
    for (const [net, b64] of [['identity', IDENTITY], ['dense', DENSE_B64]] as const) {
      loadNet2(b64, 'residual');
      for (const rules of rulesets) {
        setRules(rules);
        const rng = mulberry32(3);
        for (let i = 0; i < 300; i++) {
          const { board, turn } = randomBoard(rng, TYPES15, 0.2);
          const v = nnue2Eval(board, turn, randomCtx(rng));
          expect([net, i, Number.isInteger(v)]).toEqual([net, i, true]);
        }
      }
    }
    setRules();
    const base = new Uint8Array(64);
    base[4] = piece(K, WHITE); base[60] = piece(K, 1); base[8] = piece(P, WHITE); base[57] = piece(N, 1);
    for (const t of [C, V, T] as PieceType[]) for (const c of [0, 1] as const) {
      const board = new Uint8Array(base);
      board[27] = piece(t, c);
      loadNet2(DENSE_B64, 'residual');
      expect([t, c, nnue2Eval(board, WHITE) !== nnue2Eval(base, WHITE)]).toEqual([t, c, true]);
      loadNet2(IDENTITY, 'residual');
      expect([t, c, nnue2Eval(board, WHITE)]).toEqual([t, c, nnue2Eval(base, WHITE)]);
    }
  }, 120_000);

  it('keeps an incremental accumulator equal to a fresh one through 5,000 random plies', () => {
    loadNet2(DENSE_B64, 'residual');
    const LAB_RANKS = ['RCBQKVNO', 'OTBQKBCV', 'RNVQKTCR', 'CVTQKONR'];
    const acc = acc0(), fresh = acc0();
    let plies = 0, powerMoves = 0, labPlies = 0, rowless = 0, games = 0;
    for (let g = 0; g < 600 && (plies < 5000 || powerMoves < 400 || rowless < 400); g++) {
      const rng = mulberry32(0x2b2026 + g), mode = g % 4;
      const k = g >> 2, kings: Rules['kings'] = [POWER_KINGS[k % 12], POWER_KINGS[(k * 5 + 3) % 12]];
      let army = draw(DEFAULT_OPTIONS, rng).army;
      if (mode === 0) setRules();
      else if (mode === 1) setRules({ ...POWERS_BALANCED, kings });
      else if (mode === 2) { const h = shuffle([...NET2_CARDS], rng); setRules({ hands: [h.slice(0, 4), h.slice(4, 8)] }); }
      else { setRules(g % 8 === 3 ? { ...POWERS_BALANCED, kings } : {}); army = LAB_RANKS[(g >> 2) % 4]; }
      let pos = startPosition(army), ctx = net2CtxOf(pos);
      nnue2Refresh(pos.board, acc, ctx);
      games++;
      for (let ply = 0; ply < 80; ply++) {
        const moves = legalMoves(pos);
        if (status(pos, () => moves) !== 'playing') break;
        const pm = moves.filter(m => m.power);
        const m: Move = pm.length && rng() < 0.7 ? pm[Math.floor(rng() * pm.length)] : moves[Math.floor(rng() * moves.length)];
        const next = makeMove(pos, m);
        for (let s = 0; s < 64; s++) {
          const a = pos.board[s], b = next.board[s];
          if (a === b) continue;
          if (a) nnue2Toggle(acc, a, s, -1);
          if (b) nnue2Toggle(acc, b, s, 1);
        }
        const nctx = net2CtxOf(next);
        if (!sameCtx(ctx, nctx)) { nnue2CtxRows(acc, ctx, -1); nnue2CtxRows(acc, nctx, 1); }
        ctx = nctx;
        pos = next;
        nnue2Refresh(pos.board, fresh, net2CtxOf(pos));
        if (!acc.every((v, i) => v === fresh[i])) expect([g, ply, Array.from(acc)]).toEqual([g, ply, Array.from(fresh)]);
        const e = nnue2EvalAcc(acc, pos.turn), want = nnue2EvalPos(pos);
        if (e !== want) expect([g, ply, e]).toEqual([g, ply, want]);
        plies++;
        if (m.power) powerMoves++;
        if (pos.board.some(p => LAB.includes(typeOf(p)))) labPlies++;
        if (pos.board.some(p => typeOf(p) >= C)) rowless++; // a Catapult, a Reaver or a Templar: no type row
      }
    }
    process.stdout.write(`[nnue2] incremental: ${games} games, ${plies} plies, ${powerMoves} power or card moves, ${labPlies} plies with a lab piece, ${rowless} with a Catapult, Reaver or Templar\n`);
    expect(plies).toBeGreaterThanOrEqual(5000);
    expect(powerMoves).toBeGreaterThanOrEqual(300);
    expect(labPlies).toBeGreaterThanOrEqual(300);
    expect(rowless).toBeGreaterThanOrEqual(300);
  }, 300_000);

  it('is colour-symmetric: mirror the board, swap the colours, the context and the turn', () => {
    loadNet2(DENSE_B64, 'residual');
    const rng = mulberry32(5);
    for (let i = 0; i < 500; i++) {
      const { board, turn } = randomBoard(rng, TYPES15, 0.1);
      const ctx = randomCtx(rng);
      const flipped = new Uint8Array(64);
      for (let s = 0; s < 64; s++) {
        const p = board[s];
        if (p) flipped[s ^ 56] = piece(typeOf(p), (colorOf(p) ^ 1) as Color) | (p & SPENT);
      }
      const swapped: Net2Ctx = { cards: [ctx.cards[1], ctx.cards[0]], charges: [ctx.charges[1], ctx.charges[0]], power: [ctx.power[1], ctx.power[0]] };
      expect([i, nnue2Eval(flipped, (turn ^ 1) as Color, swapped)]).toEqual([i, nnue2Eval(board, turn, ctx)]);
    }
  });

  it('rounds halves up and clamps at 0 and QA, as an independent BigInt reference does', () => {
    const kings = new Uint8Array(64);
    kings[4] = piece(K, WHITE); kings[60] = piece(K, 1);
    let w = blank();
    w[OFF_OUTB] = 128;
    loadNet2(packNet2(w), 'residual');
    expect(nnue2Eval(kings, WHITE)).toBe(13);
    w[OFF_OUTB] = -128;
    loadNet2(packNet2(w), 'residual');
    expect(nnue2Eval(kings, WHITE)).toBe(-12);
    // Unit 0 above QA, unit 1 below 0: 2^26 * 25 / 2^22 = 400 exactly.
    w = blank();
    w[OFF_BIAS] = 20000; w[OFF_BIAS + 1] = -5000; w[OFF_OUTW] = 4096; w[OFF_OUTW + 1] = 4096;
    loadNet2(packNet2(w), 'residual');
    expect(nnue2Eval(kings, WHITE)).toBe(400);

    // The reference: a BigInt sum over the raw blob, with the default rules (no flag on, all signatures 0).
    loadNet2(DENSE_B64, 'residual');
    const row = (f: number, i: number): bigint => BigInt(DENSE[rowAt(f) + i]);
    let low = 0, high = 0;
    const ref = (board: Uint8Array, turn: Color, ctx: Net2Ctx): number => {
      const views: bigint[][] = [];
      for (const v of [0, 1]) {
        const a = Array.from({ length: H }, (_, i) => BigInt(DENSE[OFF_BIAS + i]));
        for (let s = 0; s < 64; s++) {
          const p = board[s];
          if (!p) continue;
          const t = p & 15, rel = ((p >> 4) & 1) ^ v, rs = v ? s ^ 56 : s, file = rs % 8, rank = Math.floor(rs / 8);
          const adv = BigInt(rel === 0 ? rank : 7 - rank), cen = BigInt(Math.min(file, 7 - file, rank, 7 - rank));
          const typeRow = t <= 11 ? (rel * 11 + t - 1) * 64 + rs : t === 12 ? 1408 + rel * 64 + rs : -1;
          for (let i = 0; i < H; i++) {
            if (typeRow >= 0) a[i] += row(typeRow, i);
            for (let r = 0; r < 6; r++) if (DEFAULT_ROLES[t] & (1 << r)) {
              const f = ROLE0 + (rel * 6 + r) * 3;
              a[i] += row(f, i) + adv * row(f + 1, i) + cen * row(f + 2, i);
            }
          }
        }
        for (const side of [0, 1]) {
          const rel = side ^ v;
          for (let i = 0; i < H; i++) {
            for (let k = 0; k < 21; k++) a[i] += BigInt(ctx.cards[side][k]) * row(CARD0 + rel * 21 + k, i);
            for (let k = 0; k < Math.min(ctx.charges[side], 3); k++) a[i] += row(CHARGE0 + rel * 3 + k, i);
            if (ctx.power[side] >= 0) a[i] += row(POWER0 + rel * 12 + ctx.power[side], i);
          }
        }
        views.push(a);
      }
      const qa = BigInt(QA);
      const clamp = (x: bigint): bigint => { if (x < 0n) { low++; return 0n; } if (x > qa) { high++; return qa; } return x; };
      let sum = BigInt(DENSE[OFF_OUTB]) * qa;
      for (let i = 0; i < H; i++) sum += clamp(views[turn][i]) * BigInt(DENSE[OFF_OUTW + i]) + clamp(views[turn ^ 1][i]) * BigInt(DENSE[OFF_OUTW + H + i]);
      const n = sum * 25n + 2097152n, d = 4194304n;
      let q = n / d;
      if (n % d < 0n) q -= 1n; // BigInt division truncates; floor it
      return Number(q);
    };
    const rng = mulberry32(6);
    for (let i = 0; i < 200; i++) {
      const { board, turn } = randomBoard(rng, TYPES15, 0.1);
      const ctx = randomCtx(rng);
      expect([i, nnue2Eval(board, turn, ctx)]).toEqual([i, ref(board, turn, ctx)]);
    }
    expect(low).toBeGreaterThan(0);
    expect(high).toBeGreaterThan(0);
  }, 120_000);

  it('gives each piece type the roles the live rules give it, and the engine agrees', () => {
    expect(centreOf(0)).toBe(0);
    expect(centreOf(9)).toBe(1);
    expect(centreOf(18)).toBe(2);
    expect([27, 28, 35, 36].map(centreOf)).toEqual([3, 3, 3, 3]);
    expect(Array.from({ length: 16 }, (_, t) => (t ? rolesOf(t) : 0))).toEqual(DEFAULT_ROLES);
    expect(net2View().roles).toEqual(DEFAULT_ROLES);
    const cases: [Partial<Rules>, number, number][] = [
      [{ paladinReturn: true }, 8, 2 | 4],
      [{ guardCaptures: 'pawns' }, 9, 1 | 32],
      [{ guardCaptures: 'any' }, 9, 1 | 32],
      [{ guardCaptures: 'any', guardImmune: false }, 9, 1],
      [{ beastChains: false }, 11, 1],
      [{ beastChainMax: 1 }, 11, 1],
      [{ beastChainMax: 0 }, 11, DEFAULT_ROLES[11]],
      [{ ogreNoCapture: true }, 12, 8 | 32],
      [{ design: spec('queen') }, 15, 2],
      [{ design: spec('knight') }, 15, 1],
      [{ design: spec('guard') }, 15, 32],
      [{ design: { ...spec('queen'), rules: [{ when: { on: 'always' }, does: { a: 'cannotBeTaken', by: 'pawns' } }] } }, 15, 2],
    ];
    for (const [rules, t, want] of cases) {
      setRules(rules);
      expect([rules, rolesOf(t)]).toEqual([rules, want]);
      expect([rules, net2View().roles[t]]).toEqual([rules, want]);
    }
    setRules();
    // Small engine probes on an otherwise empty board (kings on h1 and h8).
    const moves = (setup: [number, number][]): Move[] => {
      const board = new Uint8Array(64);
      board[7] = piece(K, WHITE); board[63] = piece(K, 1);
      for (const [s, p] of setup) board[s] = p;
      const out: Move[] = [];
      genPiece(board, 27, 'all', out);
      return out;
    };
    const rook = moves([[27, piece(R, WHITE)]]);
    expect(rook.some(m => m.to === 43)).toBe(true); // d6, two squares up the file
    const blocked = moves([[27, piece(R, WHITE)], [35, piece(P, WHITE)]]);
    expect(blocked.some(m => m.to === 43 || m.to === 51)).toBe(false);
    expect(moves([[27, piece(A, WHITE)], [43, piece(N, 1)]]).some(m => m.to === 27 && m.captures.includes(43))).toBe(true);
    expect(moves([[27, piece(C, WHITE)], [43, piece(P, 1)], [59, piece(N, 1)]]).some(m => m.to === 27 && m.captures.includes(59))).toBe(true);
    expect(moves([[27, piece(S, WHITE)], [35, piece(N, 1)], [43, piece(N, 1)]]).some(m => m.captures.length >= 2)).toBe(true);
    expect(moves([[27, piece(O, WHITE)], [35, piece(N, 1)]]).some(m => m.shove)).toBe(true);
  });

  it('turns a type row off when its signature differs, and sets the rule flags', () => {
    const rulesets: Partial<Rules>[] = [{}, { ogreMode: 'repel' }, { beastChains: false }, { ...POWERS_BALANCED, kings: [POWER_KINGS[0], POWER_KINGS[3]] }, { classicChess: true }];
    loadNet2(IDENTITY, 'residual');
    for (const rules of rulesets) {
      setRules(rules);
      expect(net2View().typed.slice(1, 13)).toEqual(Array(12).fill(true));
    }
    setRules();
    // Pinned under the default rules: 0 for the plain pieces; only rules that differ from the defaults
    // count, so types 7..14 share one constant and a new rule at its default value moves nothing.
    const sig = Array.from({ length: 16 }, (_, t) => typeSignature(t));
    expect(sig).toEqual([0, 0, 0, 0, 0, 0, 0, 8190, 8190, 8190, 8190, 8190, 8190, 8190, 8190, 30451]);
    const moves: [number, Partial<Rules>][] = [
      [7, { archerShots: 'ring2' }], [8, { paladinReturn: true }], [9, { guardStep: 2 }], [10, { maesterStep: 2 }], [11, { beastChains: false }],
      [12, { ogreMode: 'repel' }], [13, { catapultCapture: 'land' }], [14, { reaverStep: 'any' }], [15, { design: spec('queen') }],
    ];
    for (const [t, rules] of moves) {
      setRules(rules);
      const now = Array.from({ length: 16 }, (_, u) => typeSignature(u));
      expect([t, now[t] !== sig[t]]).toEqual([t, true]);
      expect([t, now.filter((v, u) => u !== t && v !== sig[u])]).toEqual([t, []]);
      setRules();
      expect([t, typeSignature(t)]).toEqual([t, sig[t]]);
    }

    // A dense net that names the default Ogre rules.
    setRules();
    const w = new Int16Array(DENSE);
    w[8 + 12] = typeSignature(12);
    loadNet2(packNet2(w), 'residual');
    const withOgre = new Uint8Array(64), without = new Uint8Array(64);
    withOgre[4] = without[4] = piece(K, WHITE); withOgre[60] = without[60] = piece(K, 1); withOgre[8] = without[8] = piece(P, WHITE);
    withOgre[27] = piece(O, 1);
    expect(net2View().typed[12]).toBe(true);
    expect(net2View().flags).toBe(0);
    const evalOgre = nnue2Eval(withOgre, WHITE), a0 = acc0();
    nnue2Refresh(without, a0);
    setRules({ ogreMode: 'repel' });
    expect(net2View().typed[12]).toBe(false);
    expect(net2View().flags).toBe(128);
    expect(nnue2Eval(withOgre, WHITE)).not.toBe(evalOgre);
    const a1 = acc0();
    nnue2Refresh(without, a1);
    for (let i = 0; i < H; i++) {
      const r7 = w[rowAt(RULE0 + 7) + i];
      expect([i, a1[i] - a0[i], a1[H + i] - a0[H + i]]).toEqual([i, r7, r7]);
    }
    setRules();
    expect(net2View().typed[12]).toBe(true);
    expect(nnue2Eval(withOgre, WHITE)).toBe(evalOgre);

    // Flags 0..6, each alone.
    const flags: [number, Partial<Rules>][] = [
      [0, { hands: [['Burn', 'Vault', 'Curse', 'Mimic'], []] }], [1, { kings: [{ king: 'Frost', power: 'Freeze' }, null] }], [1, { kings: [null, { king: 'Spirit', power: 'Mercy' }] }],
      [2, { classicChess: true }], [3, { secondPlayerDoubleFirstTurn: true }], [4, { markFree: true }], [4, { markTurns: 2 }],
      [5, { guardReserve: 'rank1' }], [6, { capitalSanctuary: true }], [6, { capitalNoCapture: true }],
    ];
    for (const [bit, rules] of flags) {
      setRules(rules);
      expect([bit, net2View().flags]).toEqual([bit, 1 << bit]);
      expect([bit, ruleFlags()]).toEqual([bit, 1 << bit]);
      setRules();
      expect([bit, net2View().flags]).toEqual([bit, 0]);
    }

    setRules({ design: spec('queen') });
    expect(ruleFlags()).toBe(128);
    setRules();
    expect(ruleFlags()).toBe(0);

    // The sync is idle when nothing changed and acts on a change that matters.
    setRules();
    net2Sync();
    expect(net2Sync()).toBe(false);
    setRules({ beastChains: false });
    expect(net2Sync()).toBe(true);
    expect(net2Sync()).toBe(false);
    setRules({ beastChains: false, archerChecks: false }); // the archer's signature moves, but no stored signature names it
    expect(net2Sync()).toBe(false);
    setRules();
    expect(net2Sync()).toBe(true);
  });

  it('reads the cards and the charges', () => {
    loadNet2(DENSE_B64, 'residual');
    const board = new Uint8Array(64);
    board[4] = piece(K, WHITE); board[60] = piece(K, 1); board[8] = piece(P, WHITE); board[49] = piece(P, 1);
    const ref = acc0();
    nnue2Refresh(board, ref);
    const base = nnue2Eval(board, WHITE);
    for (let k = 0; k < 21; k++) {
      const one = noCtx(), two = noCtx();
      one.cards[0][k] = 1; two.cards[0][k] = 2;
      expect([k, nnue2Eval(board, WHITE, one) !== base]).toEqual([k, true]);
      const a1 = acc0(), a2 = acc0();
      nnue2Refresh(board, a1, one);
      nnue2Refresh(board, a2, two);
      expect([k, Array.from(a2, (v, i) => v - ref[i])]).toEqual([k, Array.from(a1, (v, i) => 2 * (v - ref[i]))]);
    }
    // A card with no row counts only as a charge.
    setRules({ hands: [['Rage'], []] });
    const rage = net2CtxOf({});
    expect(Array.from(rage.cards[0])).toEqual(Array(21).fill(0));
    expect(rage.charges).toEqual([1, 0]);
    const charge = noCtx();
    charge.charges[0] = 1;
    expect(nnue2Eval(board, WHITE, rage)).toBe(nnue2Eval(board, WHITE, charge));
    expect(nnue2Eval(board, WHITE, rage)).not.toBe(nnue2Eval(board, WHITE, noCtx()));
    // Played bits and a drawn card.
    setRules({ hands: [['Freeze', 'Burn', 'Rage', 'Vault'], ['Curse', 'Mimic', 'SkyLift', 'Rally']], piles: [['Control', 'Rage'], []] });
    const ctx = net2CtxOf({ used: [0b0101, 0b1000], drawn: [1, 0] });
    const counts = (names: CardName[]): number[] => NET2_CARDS.map(c => names.filter(n => n === c).length);
    expect(Array.from(ctx.cards[0])).toEqual(counts(['Burn', 'Vault', 'Control']));
    expect(Array.from(ctx.cards[1])).toEqual(counts(['Curse', 'Mimic', 'SkyLift']));
    expect(ctx.charges).toEqual([3, 3]);
    expect(ctx.power).toEqual([-1, -1]);
    // King powers: a counted power's charges are its uses left; an always-on power has none.
    setRules({ ...POWERS_BALANCED, kings: [{ king: 'Mud', power: 'Leap' }, { king: 'Spirit', power: 'HolyLight' }] });
    const leap = 7, holy = 8;
    expect(net2CtxOf({ used: [1, 0] })).toMatchObject({ charges: [2, 0], power: [leap, holy] });
    expect(net2CtxOf({ used: [3, 0] })).toMatchObject({ charges: [0, 0], power: [-1, holy] });
    // The buckets are a thermometer.
    setRules();
    const diff = (n: number): number[] => {
      const c = noCtx(), a = acc0();
      c.charges[0] = n;
      nnue2Refresh(board, a, c);
      return Array.from(a, (v, i) => v - ref[i]);
    };
    for (let n = 1; n <= 3; n++) {
      const step = diff(n).map((v, i) => v - diff(n - 1)[i]);
      const want = [...Array.from({ length: H }, (_, i) => DENSE[rowAt(CHARGE0 + n - 1) + i]), ...Array.from({ length: H }, (_, i) => DENSE[rowAt(CHARGE0 + 3 + n - 1) + i])];
      expect([n, step]).toEqual([n, want]);
    }
    expect(diff(5)).toEqual(diff(3));
  });

  it('packs, tells and loads the blob', () => {
    expect(dec(DENSE_B64)).toEqual(DENSE);
    expect(() => packNet2(DENSE.subarray(1))).toThrow();
    const bad = new Int16Array(DENSE);
    bad[3] = 20;
    expect(() => packNet2(bad)).toThrow(/header/);
    expect(isNet2(DENSE_B64)).toBe(true);
    expect(isNet2(IDENTITY)).toBe(true);
    expect(isNet2(NET_B64)).toBe(false);
    expect(isNet2('')).toBe(false);
    expect(isNet2('garbage')).toBe(false);
    expect(isNet2('!'.repeat(141296))).toBe(false);
    const magic = new Int16Array(DENSE);
    magic[0] = 0x4b31;
    expect(isNet2(enc(magic))).toBe(false);
    expect(() => loadNet2(NET_B64, 'residual')).toThrow(/bytes/);
    expect(() => loadNet2(enc(magic), 'residual')).toThrow(/magic/);
    const dim = new Int16Array(DENSE);
    dim[2] = 16;
    expect(() => loadNet2(enc(dim), 'residual')).toThrow(/dimension/);
    // Types 0..6 have no rules: a stored signature there must be 0.
    for (const t of [0, 1, 6]) {
      const sig = new Int16Array(DENSE);
      sig[8 + t] = 5;
      expect(() => loadNet2(enc(sig), 'residual')).toThrow(/signature of type/);
    }
    const sig7 = new Int16Array(DENSE);
    sig7[8 + 7] = 5;
    expect(() => loadNet2(enc(sig7), 'residual')).not.toThrow();
    // embedV1: both v1 lengths, nothing else.
    const v1w = dec(NET_B64), id = dec(IDENTITY);
    expect(v1w.length).toBe(N_WEIGHTS);
    expect(Array.from(id.subarray(0, 24))).toEqual([0x4b32, 2, 32, 21, 3, 6, 3, 8, ...Array(16).fill(0)]);
    expect(id.subarray(24, 24 + N_WEIGHTS)).toEqual(v1w);
    expect(id.subarray(OFF_NEW).every(v => v === 0)).toBe(true);
    const rng = mulberry32(10);
    const board = Int16Array.from({ length: N_WEIGHTS_BOARD }, () => Math.round((rng() * 2 - 1) * 3000));
    const fromBoard = dec(embedV1(enc(board)));
    expect(fromBoard.subarray(24, 24 + 1408 * H)).toEqual(board.subarray(0, 1408 * H));
    expect(fromBoard.subarray(24 + 1408 * H, OFF_BIAS).every(v => v === 0)).toBe(true);
    expect(fromBoard.subarray(OFF_BIAS, OFF_NEW)).toEqual(board.subarray(1408 * H));
    expect(() => embedV1(enc(new Int16Array(10)))).toThrow();
    expect(() => embedV1(DENSE_B64)).toThrow();
  });

  it('leaves the active net and the evaluator as they were when the evaluator does not fit the blob', () => {
    setEvalParams();
    const version = netVersion(), name = evaluatorName();
    expect(() => setEvalParams({ ...captureEvalState(), evaluator: 'nnue', net: { b64: DENSE_B64, kind: 'residual' } })).toThrow(/wants a full net/);
    expect([netVersion(), evaluatorName()]).toEqual([version, name]);
  });
});
