/**
 * Training data and the parity fixture for net v2, in the `kdn2/1` format
 * (docs/specs/nnue-v2/format.md, docs/specs/nnue-v2/spec.md). A Python trainer reads the files with no
 * shared code, so the format file docs/specs/nnue-v2/format.md is the contract.
 *
 *   fixture  synthetic positions with the TypeScript net output, for the parity check
 *              tsx tools/nnue-v2-export.ts fixture --out DIR/parity-10k --count 10000 --seed 20261204
 *   data     self-play positions with the search as the teacher
 *              tsx tools/nnue-v2-export.ts data --out DIR/smoke --games 12 --seed 1 --preset pieces,powers-cards,lab
 *              [--full-nodes 50000 --fast-nodes 8000 --full-share 0.25 --max-plies 200 --game-base 0]
 *              [--teacher-net shipped-v2|FILE.b64 --deal product --card-takes on|off]
 *
 * Neither `src/sim/gen.ts` nor `src/sim/powers-net.ts` is imported: both load `src/sim/spec.ts`, which
 * reads the results volume at import time. The game loop is small and kept here.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { G, WHITE, inCheck, isAttacked, type Color, type Move, type Position } from '../src/rules/engine';
import { DEFAULT_RULES, KINGS, POWERS_BALANCED, RULES, ruleDiff, setRules, type CardName, type KingChoice, type KingName, type Rules } from '../src/rules/rules';
import { POOL, randomBackRank, shuffle, toLan } from '../src/rules/setup';
import { positionKey } from '../src/rules/position-key';
import { Game } from '../src/game';
import { VALUES, activeNetB64, captureEvalState, evaluateBoard, evaluatorName, netLinearBoard, netVersion, setDesignValue, setEvalParams, setEvaluator, shippedEvalParams } from '../src/ai/eval';
import { leafPowers, quiesceScore, resetSearchState, search, setPowerHold } from '../src/ai/search';
import { NET_POWERS, QA, QB, RESIDUAL_MAX, SCALE } from '../src/ai/nnue/net';
import { N2_WEIGHTS, NET2_CARDS, ROLES, isNet2, loadNet2, loadedNet2B64, net2CtxOf, net2Kind, net2View, nnue2Eval, nnue2Refresh, packNet2, typeSignature, type Net2Ctx } from '../src/ai/nnue/net-v2';
import { gameConfig, type GameMode } from '../src/rules/game-config';
import { FAIR_BAND_CARDS } from '../src/content/cards';
import type { DesignSpec } from '../src/rules/design';
import { mulberry32 } from '../src/sim/rng';

export const FORMAT = 'kdn2/1';
export const RECORD_BYTES = 144;

// The layout of docs/specs/nnue-v2/format.md, written out: the reference reader must not borrow the net's offsets.
const H = 32, Q_A = 16384, NC = 21;
const OFF_SIG = 8, OFF_ROWS = 24, V1_ROWS = 1560, NEW_ROWS = 92;
const OFF_BIAS = OFF_ROWS + V1_ROWS * H, OFF_OUTW = OFF_BIAS + H, OFF_OUTB = OFF_OUTW + 2 * H, OFF_NEW = OFF_OUTB + 1;
const BLOB_INTS = OFF_NEW + NEW_ROWS * H;
const ROW_OGRE = 1408, ROW_POWER = 1536, ROW_CARD = 1560, ROW_CHARGE = 1602, ROW_ROLE = 1608, ROW_FLAG = 1644;
const HEADER = [0x4b32, 2, 32, 21, 3, 6, 3, 8];

/** Byte offsets of a record. */
export const R = {
  turn: 64, flags: 65, score: 66, powerW: 68, powerB: 69, hold: 70, view: 72, chargesW: 73, chargesB: 74,
  cardsW: 75, cardsB: 96, attW: 117, attB: 125, depth: 133, linear: 134, out: 136, game: 140,
} as const;
export const FLAG = { val: 4, full: 8, known: 16 } as const;

export interface View2 { name?: string; roles: number[]; typed: boolean[]; signatures: number[]; flags: number; rules: Partial<Rules> }
export interface Meta2 {
  format: string; recordBytes: number; count: number;
  hidden: number; qa: number; qb: number; scale: number; residualMax: number;
  cards: string[]; powers: string[]; roles: string[];
  /** The type signatures that `typed` of each view was read against: what a blob trained on this set stores. */
  homeSignatures: number[];
  views: View2[];
  blob?: string; outputsSha256?: string;
  [extra: string]: unknown;
}

const sha256 = (b: Uint8Array | string): string => createHash('sha256').update(b).digest('hex');

function baseMeta(count: number, views: View2[], homeSignatures: number[]): Meta2 {
  return {
    format: FORMAT, recordBytes: RECORD_BYTES, count, hidden: H, qa: QA, qb: QB, scale: SCALE, residualMax: RESIDUAL_MAX,
    cards: [...NET2_CARDS], powers: [...NET_POWERS], roles: [...ROLES], homeSignatures, views,
  };
}

/** The int32 outputs as little-endian bytes, whatever the host order. */
export function outputsBytes(outputs: Int32Array): Uint8Array {
  const b = new Uint8Array(outputs.length * 4), dv = new DataView(b.buffer);
  outputs.forEach((v, i) => dv.setInt32(i * 4, v, true));
  return b;
}

export function blobInts(b64: string): Int16Array {
  const bin = Buffer.from(b64, 'base64'), dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  const w = new Int16Array(bin.length >> 1);
  for (let i = 0; i < w.length; i++) w[i] = dv.getInt16(2 * i, true);
  return w;
}

/**
 * Run `fn` and put back the live rules, the loaded v2 net and the evaluation. `play` also resets the
 * power holds that self-play sets: search.ts has no getter for them, so the default comes back.
 */
function guarded<T>(fn: () => T, play = false): T {
  const rules = { ...RULES }, b64 = loadedNet2B64(), kind = net2Kind(), evalState = captureEvalState();
  try { return fn(); } finally {
    setRules(rules);
    setEvalParams(evalState);
    if (play) setPowerHold();
    // net-v2.ts has no unload: a module with no v2 net before keeps the last blob loaded here.
    if (b64 !== null && b64 !== loadedNet2B64()) loadNet2(b64, kind);
  }
}

/** The live type signatures under the default rules for types 7..15, 0 for the rest: what a trained blob stores. */
function defaultSignatures(): number[] {
  const saved = { ...RULES };
  try {
    setRules();
    return Array.from({ length: 16 }, (_, t) => (t >= 7 ? typeSignature(t) : 0));
  } finally { setRules(saved); }
}

// ---------------------------------------------------------------------------------------------
// The independent reader: docs/specs/nnue-v2/format.md only, plain loops, BigInt for the output.

const rowOffset = (r: number): number => (r < V1_ROWS ? OFF_ROWS + r * H : OFF_NEW + (r - V1_ROWS) * H);

/** Both views `[white, black]` of a record before the clamp, the bias included. */
export function referenceViews(rec: Uint8Array, meta: Meta2, w: Int16Array): [number[], number[]] {
  if (w.length !== BLOB_INTS) throw new Error(`reference: blob has ${w.length} integers, expected ${BLOB_INTS}`);
  for (let i = 0; i < HEADER.length; i++) if (w[i] !== HEADER[i]) throw new Error(`reference: header integer ${i} is ${w[i]}`);
  const view = meta.views[rec[R.view]];
  if (!view) throw new Error(`reference: no view ${rec[R.view]}`);
  const out: [number[], number[]] = [[], []];
  for (let v = 0; v < 2; v++) {
    const acc = out[v];
    for (let i = 0; i < H; i++) acc.push(w[OFF_BIAS + i]);
    const add = (row: number, n: number): void => {
      const o = rowOffset(row);
      for (let i = 0; i < H; i++) acc[i] += n * w[o + i];
    };
    for (let s = 0; s < 64; s++) {
      const t = rec[s] & 15; // the higher bits never count, on an empty square either
      if (t === 0) continue;
      const c = (rec[s] >> 4) & 1, rel = c === v ? 0 : 1, relSq = v === 0 ? s : s ^ 56;
      if (view.typed[t]) {
        if (t <= 11) add(((rel * 11 + t - 1) << 6) | relSq, 1);
        else if (t === 12) add(ROW_OGRE + ((rel * 64) | relSq), 1);
      }
      const rank = relSq >> 3, file = relSq & 7;
      const advance = rel === 0 ? rank : 7 - rank;
      const centre = 3 - (Math.max(Math.abs(2 * file - 7), Math.abs(2 * rank - 7)) >> 1);
      for (let r = 0; r < 6; r++) {
        if (!(view.roles[t] & (1 << r))) continue;
        const base = ROW_ROLE + (rel * 6 + r) * 3;
        add(base, 1);
        add(base + 1, advance);
        add(base + 2, centre);
      }
    }
    for (let c = 0; c < 2; c++) {
      const rel = c === v ? 0 : 1;
      const p = rec[R.powerW + c] - 1;
      if (p > 11) throw new Error(`reference: power byte ${p + 1}`);
      if (p >= 0) add(ROW_POWER + rel * 12 + p, 1);
      const cards = c === 0 ? R.cardsW : R.cardsB;
      for (let k = 0; k < NC; k++) if (rec[cards + k]) add(ROW_CARD + rel * NC + k, rec[cards + k]);
      const q = rec[R.chargesW + c];
      for (let b = 0; b < Math.min(q, 3); b++) add(ROW_CHARGE + rel * 3 + b, 1);
    }
    for (let f = 0; f < 8; f++) if (view.flags & (1 << f)) add(ROW_FLAG + f, 1);
  }
  return out;
}

/** The output of a record for the side to move, from docs/specs/nnue-v2/format.md alone. */
export function referenceOutput(rec: Uint8Array, meta: Meta2, w: Int16Array): number {
  const views = referenceViews(rec, meta, w), m = rec[R.turn] & 1;
  const mine = views[m], theirs = views[1 - m];
  const clamp = (x: number): bigint => BigInt(x < 0 ? 0 : x > Q_A ? Q_A : x);
  let sum = BigInt(w[OFF_OUTB]) * BigInt(Q_A);
  for (let i = 0; i < H; i++) sum += clamp(mine[i]) * BigInt(w[OFF_OUTW + i]) + clamp(theirs[i]) * BigInt(w[OFF_OUTW + H + i]);
  // `>>` floors toward minus infinity on BigInt; `/` would truncate toward zero.
  return Number((sum * 25n + 2097152n) >> 22n);
}

// ---------------------------------------------------------------------------------------------
// The parity fixture: synthetic positions, no move generator, no game.

interface FixtureView { name: string; rules: Partial<Rules> }

const king = (k: KingName, power: KingChoice['power']): KingChoice => ({ king: k, power });
const HANDS: [CardName[], CardName[]] = [['Freeze', 'Haste', 'Strike', 'Mimic'], ['IceWall', 'Flight', 'Burn', 'Curse']];

/**
 * The design of the fixture's design view, written out here: a Workshop preset may change, and the
 * fixture digests must not move with it. Leaper, shooter and slider roles; its rule gives no blocker role.
 */
const FIXTURE_DESIGN: DesignSpec = {
  squares: [{ x: 1, y: 2, mark: 'both' }, { x: -1, y: 2, mark: 'both' }, { x: 0, y: 2, mark: 'shoot' }],
  lines: ['n'],
  rules: [{ when: { on: 'always' }, does: { a: 'cannotBeTaken', by: 'pawns' } }],
  like: null,
};

/** The rule views of the fixture. Each is a diff for `setRules`. */
export function fixtureViews(): FixtureView[] {
  return [
    { name: 'default', rules: {} },
    { name: 'cards', rules: { hands: HANDS } },
    // Spelled out, not POWERS_BALANCED: a later balance change there must not move the fixture.
    { name: 'powers', rules: { kings: [king('Frost', 'Freeze'), king('Flame', 'Strike')] } },
    // A hand goes only with an always-on king power (`setRules`).
    { name: 'powers+cards', rules: { kings: [king('Spirit', 'HolyLight'), king('Shadow', 'Darkness')], hands: HANDS } },
    { name: 'classicChess', rules: { classicChess: true } },
    { name: 'secondPlayerDoubleFirstTurn', rules: { secondPlayerDoubleFirstTurn: true } },
    { name: 'guardReserve', rules: { guardReserve: 'rank1' } },
    { name: 'beastChains-off', rules: { beastChains: false } },
    { name: 'ogreNoCapture', rules: { ogreNoCapture: true } },
    { name: 'paladinReturn', rules: { paladinReturn: true } },
    { name: 'guardCaptures-any', rules: { guardCaptures: 'any', guardImmune: false } },
    // No rule puts the lab pieces in play (an army does); their own rule readings change their rows.
    { name: 'lab-readings', rules: { ogreMode: 'repel', catapultCapture: 'land', reaverStep: 'any' } },
    { name: 'design', rules: { design: FIXTURE_DESIGN } },
    { name: 'marks', rules: { markFree: true, markTurns: 2 } },
    { name: 'capitalSanctuary', rules: { capitalSanctuary: true } },
  ];
}

/** A dense random blob: every row weight non-zero, signatures of the default rules. */
function fixtureBlob(seed: number, sigs: number[]): Int16Array {
  const rng = mulberry32(seed ^ 0x2b2b2b2b), w = new Int16Array(N2_WEIGHTS);
  if (w.length !== BLOB_INTS) throw new Error(`fixture: net v2 has ${w.length} integers, docs/specs/nnue-v2/format.md says ${BLOB_INTS}`);
  w.set(HEADER, 0);
  w.set(sigs, OFF_SIG);
  const nz = (lo: number, hi: number): number => (rng() < 0.5 ? -1 : 1) * (lo + Math.floor(rng() * (hi - lo + 1)));
  for (let r = 0; r < V1_ROWS + NEW_ROWS; r++) {
    // The advance and centre bases multiply by up to 7 and 3: smaller, so the role rows do not saturate.
    const basis = r >= ROW_ROLE && r < ROW_FLAG ? (r - ROW_ROLE) % 3 : 0;
    for (let i = 0; i < H; i++) w[rowOffset(r) + i] = basis ? nz(20, 300) : nz(200, 2500);
  }
  for (let i = 0; i < H; i++) w[OFF_BIAS + i] = nz(1, 9000);
  // Theirs is minus mine, as in a real evaluation: the output then swings both ways with the side to move.
  for (let i = 0; i < H; i++) { w[OFF_OUTW + i] = nz(2000, 12000); w[OFF_OUTW + H + i] = -w[OFF_OUTW + i]; }
  w[OFF_OUTB] = nz(1, 2000);
  return w;
}

const i16 = (b: Uint8Array, o: number, v: number): void => { b[o] = v & 0xff; b[o + 1] = (v >> 8) & 0xff; };
function u32(b: Uint8Array, o: number, v: number): void { for (let k = 0; k < 4; k++) b[o + k] = (v >>> (8 * k)) & 0xff; }

/** A random record with every field filled; the output bytes stay 0 here. */
function randomRecord(rng: () => number, i: number, view: number): Uint8Array {
  const rec = new Uint8Array(RECORD_BYTES);
  const n = 2 + Math.floor(rng() * 63);
  const squares = shuffle([...Array(64).keys()], rng);
  const high = (): number => (1 + Math.floor(rng() * 7)) << 5;
  for (let j = 0; j < 64; j++) {
    const s = squares[j];
    if (j < n) rec[s] = (1 + Math.floor(rng() * 15)) | (rng() < 0.5 ? 16 : 0) | (rng() < 0.2 ? high() : 0);
    else if (rng() < 0.05) rec[s] = high();
  }
  rec[R.turn] = rng() < 0.5 ? 0 : 1;
  rec[R.flags] = Math.floor(rng() * 3) | (i % 10 === 0 ? FLAG.val : 0) | (rng() < 0.25 ? FLAG.full : 0);
  i16(rec, R.score, Math.floor(rng() * 4001) - 2000);
  rec[R.powerW] = Math.floor(rng() * 13);
  rec[R.powerB] = Math.floor(rng() * 13);
  i16(rec, R.hold, Math.floor(rng() * 1001) - 500);
  rec[R.view] = view;
  rec[R.chargesW] = Math.floor(rng() * 9);
  rec[R.chargesB] = Math.floor(rng() * 9);
  for (const off of [R.cardsW, R.cardsB]) {
    // At most 8 cards in a hand; some hands start with 2 or 3 copies of one card.
    const hand = Math.floor(rng() * 9);
    let k = 0;
    if (hand >= 2 && rng() < 0.15) {
      const copies = Math.min(hand, 2 + Math.floor(rng() * 2));
      rec[off + Math.floor(rng() * NC)] += copies;
      k = copies;
    }
    for (; k < hand; k++) rec[off + Math.floor(rng() * NC)]++;
  }
  for (let k = 0; k < 16; k++) rec[R.attW + k] = Math.floor(rng() * 256);
  rec[R.depth] = Math.floor(rng() * 30);
  i16(rec, R.linear, Math.floor(rng() * 6001) - 3000);
  u32(rec, R.game, i);
  return rec;
}

/** The net context that a record states. */
export function ctxOfRecord(rec: Uint8Array): Net2Ctx {
  return {
    cards: [rec.slice(R.cardsW, R.cardsW + NC), rec.slice(R.cardsB, R.cardsB + NC)],
    charges: [rec[R.chargesW], rec[R.chargesB]],
    power: [rec[R.powerW] - 1, rec[R.powerB] - 1],
  };
}

/** Under the live rules with the blob loaded: the view the meta file stores. */
function liveView(name: string): View2 {
  const v = net2View();
  return { name, roles: v.roles, typed: v.typed, signatures: v.signatures, flags: v.flags, rules: ruleDiff({ ...RULES }) };
}

export interface Fixture { bin: Uint8Array; meta: Meta2; outputs: Int32Array; hidden: { low: number; high: number; inside: number } }

/** The parity fixture: deterministic from the seed, synthetic boards, the real net path for each output. */
export function buildFixture(opts: { count: number; seed: number }): Fixture {
  const { count, seed } = opts;
  if (!Number.isSafeInteger(count) || count < 1) throw new Error(`fixture: bad count ${count}`);
  return guarded(() => {
    const sigs = defaultSignatures();
    const w = fixtureBlob(seed, sigs), b64 = packNet2(w);
    loadNet2(b64, 'residual');
    const defs = fixtureViews();
    if (defs.length > 256) throw new Error('fixture: a view index is one byte');
    const rng = mulberry32(seed);
    const bin = new Uint8Array(count * RECORD_BYTES);
    for (let i = 0; i < count; i++) bin.set(randomRecord(rng, i, i % defs.length), i * RECORD_BYTES);
    const outputs = new Int32Array(count), views: View2[] = [], acc = new Int32Array(2 * H);
    const hidden = { low: 0, high: 0, inside: 0 };
    defs.forEach((d, v) => {
      setRules(d.rules);
      views.push(liveView(d.name));
      for (let i = v; i < count; i += defs.length) {
        const rec = bin.subarray(i * RECORD_BYTES, (i + 1) * RECORD_BYTES);
        const board = rec.slice(0, 64), turn = rec[R.turn] as Color, ctx = ctxOfRecord(rec);
        const out = nnue2Eval(board, turn, ctx);
        outputs[i] = out;
        new DataView(rec.buffer, rec.byteOffset + R.out, 4).setInt32(0, out, true);
        nnue2Refresh(board, acc, ctx);
        for (const x of acc) { if (x < 0) hidden.low++; else if (x > QA) hidden.high++; else hidden.inside++; }
      }
    });
    let min = Infinity, max = -Infinity;
    for (const o of outputs) { min = Math.min(min, o); max = Math.max(max, o); }
    if (!hidden.low || !hidden.high || !hidden.inside) throw new Error(`fixture: hidden values do not reach both clamp edges and the inside (${JSON.stringify(hidden)})`);
    if (min > -2000 || max < 2000) throw new Error(`fixture: outputs span only ${min}..${max}, not ±2000`);
    const meta: Meta2 = { ...baseMeta(count, views, sigs), blob: b64, outputsSha256: sha256(outputsBytes(outputs)), seed };
    return { bin, meta, outputs, hidden };
  });
}

/** The three digests of a fixture: outputs, the `.bin` bytes, the base64 text of the blob (`blobTextSha256`, not the decoded bytes). */
export function fixtureDigests(f: Pick<Fixture, 'bin' | 'meta' | 'outputs'>): { outputsSha256: string; fixtureSha256: string; blobTextSha256: string } {
  return { outputsSha256: sha256(outputsBytes(f.outputs)), fixtureSha256: sha256(f.bin), blobTextSha256: sha256(f.meta.blob ?? '') };
}

// ---------------------------------------------------------------------------------------------
// Training data: self-play with the search as the teacher.

export const PRESET_NAMES = ['pieces', 'powers', 'cards', 'powers-cards', 'lab'] as const;
export type Preset = (typeof PRESET_NAMES)[number];
/** The random-army pool with the lab pieces: the ogre, catapult, reaver and templar. */
export const LAB_POOL = 'QOCVTLRBBNNAGMS';
const POWER_KINGS: KingChoice[] = (Object.entries(KINGS) as [KingName, readonly KingChoice['power'][]][]).flatMap(([k, ps]) => ps.map(power => ({ king: k, power })));
/** Powers that are always on under POWERS_BALANCED (March at 0 uses), so they may go with a hand. */
const ALWAYS_ON: KingChoice[] = [king('Spirit', 'HolyLight'), king('Spirit', 'Mercy'), king('Shadow', 'DeathTouch'), king('Shadow', 'Darkness'), king('Mud', 'March')];

/** One game's rules and army pool for a preset. */
export function presetGame(p: Preset, rng: () => number): { rules: Partial<Rules>; pool: string } {
  const pick = <X>(xs: readonly X[]): X => xs[Math.floor(rng() * xs.length)];
  const hands = (): [CardName[], CardName[]] => [shuffle([...NET2_CARDS], rng).slice(0, 4), shuffle([...NET2_CARDS], rng).slice(0, 4)];
  switch (p) {
    case 'pieces': return { rules: {}, pool: POOL };
    case 'powers': {
      // As `drawKings(rng, 0, false)` of powers-net.ts: each side one power or none, never both none.
      const opts = [...POWER_KINGS, null];
      let k: [KingChoice | null, KingChoice | null];
      do k = [pick(opts), pick(opts)]; while (!k[0] && !k[1]);
      return { rules: { ...POWERS_BALANCED, kings: k }, pool: POOL };
    }
    case 'cards': return { rules: { ...POWERS_BALANCED, hands: hands() }, pool: POOL };
    case 'powers-cards': return { rules: { ...POWERS_BALANCED, kings: [pick(ALWAYS_ON), pick(ALWAYS_ON)], hands: hands() }, pool: POOL };
    case 'lab': return { rules: {}, pool: LAB_POOL };
  }
}

const PLAY = gameConfig('play');
/** The product mode of each preset with a hand or a King. */
const PRODUCT_MODE: Partial<Record<Preset, GameMode>> = { cards: 'cards', 'powers-cards': 'both', powers: 'powers' };

/**
 * One game of the Play page for a preset with a hand or a King; null for the other presets. It copies
 * `randomKing`, `rulesFor` and `createDraft` of src/interface/play/new-game.ts, which does not load in Node.
 * Both Kings are random (the Play page lets the player choose one). One shared hand from the default card pool.
 */
export function productGame(p: Preset, rng: () => number): { mode: GameMode; rules: Partial<Rules>; back: string } | null {
  const mode = PRODUCT_MODE[p];
  if (!mode) return null;
  const randomKing = (): KingChoice => {
    const legal = PLAY.kingChoices(PLAY.hasCards(mode) ? 'both' : 'powers'), kings = [...new Set(legal.map(c => c.king))];
    const k = kings[Math.floor(rng() * kings.length)], powers = legal.filter(c => c.king === k);
    return powers[Math.floor(rng() * powers.length)];
  };
  const kings: [KingChoice | null, KingChoice | null] = PLAY.hasPowers(mode) ? [randomKing(), randomKing()] : [null, null];
  const hand = PLAY.hasCards(mode) ? PLAY.dealHand(FAIR_BAND_CARDS, { kings }, rng) : [];
  const rules = PLAY.rules(mode, kings, [hand, hand]);
  return { mode, rules, back: PLAY.drawArmy(rng) };
}

/** Stop when a live rule key differs from the product rules of the game. */
function checkProductRules(g: { mode: GameMode; rules: Partial<Rules> }, gameNo: number): void {
  const want: Record<string, unknown> = { ...DEFAULT_RULES, ...PLAY.rules(g.mode, g.rules.kings!, g.rules.hands!) };
  const live = RULES as unknown as Record<string, unknown>;
  for (const k of new Set([...Object.keys(want), ...Object.keys(live)])) {
    if (JSON.stringify(live[k]) !== JSON.stringify(want[k])) throw new Error(`data: game ${gameNo}: live rule ${k} is not the product rule`);
  }
}

/**
 * The v2 blob of `--teacher-net`: `shipped-v2` or the text of a `.b64` file. `shipped-v2` reads the
 * weights file as text: no source file may import it (src/ai/browser-net.test.ts).
 */
export function teacherB64(name: string): string {
  if (name !== 'shipped-v2') return readFileSync(name, 'utf8').trim();
  const b64 = /NET2_B64: string = '([A-Za-z0-9+/=]+)'/.exec(readFileSync(new URL('../src/ai/nnue/weights-v2.ts', import.meta.url), 'utf8'))?.[1];
  if (!b64 || !isNet2(b64)) throw new Error('data: --teacher-net shipped-v2: src/ai/nnue/weights-v2.ts holds no v2 blob');
  return b64;
}

/** What the teacher search ran with in each game: the evaluator, the net version and the sha256 of the active blob. */
export interface TeacherMeta { net: string; evaluator: string; netVersion: number; sha256: string }

/**
 * The search budgets and the share of full-budget moves (playout-cap randomisation). `gameBase` (default
 * 0) is added to each game number, so two runs with different bases can merge with no equal game numbers.
 */
export interface DataOpts {
  games: number; seed: number; presets: Preset[]; fullNodes: number; fastNodes: number; fullShare: number; maxPlies: number; openingPlies: number; gameBase?: number;
  /** `--teacher-net`: the name of the v2 teacher blob. Absent: the residual search with the net that Node loads (v1). */
  teacherNet?: string;
  /** `--deal product`: the presets with a hand or a King play the product rules and deal. */
  deal?: 'product';
  /** `--card-takes`: passed to each teacher search. Absent: the search default. */
  cardTakes?: boolean;
}

/**
 * Game number `n` plays preset `presets[n % presets.length]`. It is a validation game when its block of
 * `presets.length` games is one block in ten: a whole block, so the validation games hold every preset
 * equally, whatever the number of presets.
 */
export function gamePlan(n: number, presets: readonly Preset[]): { preset: Preset; val: boolean } {
  return { preset: presets[n % presets.length], val: Math.floor(n / presets.length) % 10 === 0 };
}

// Kept equal to `CP_CAP` and `QUIET_CP` of src/sim/gen.ts and src/sim/powers-net.ts (private there).
const CP_CAP = 2000, QUIET_CP = 50;
const clamp16 = (x: number): number => Math.max(-32000, Math.min(32000, Math.round(x)));

/**
 * What the search leaf adds to the board evaluation, side to move's view: the unspent powers and
 * cards plus the waiting guards. The quiet test and the record both use it.
 */
function holdOf(pos: Position): number {
  const me = pos.turn, them = (me ^ 1) as Color;
  return leafPowers(pos).term + ((pos.waiting?.[me] ?? 0) - (pos.waiting?.[them] ?? 0)) * VALUES[G];
}

/**
 * The record of a real position under the live rules: board, linear evaluation, hold term (the
 * unspent powers and cards plus the waiting-guard term, as the search leaf adds them), the net
 * context, attack boards. The flags carry `full` and the validation bit `val` (the caller's, from
 * `gamePlan`); the result is set later.
 */
export function positionRecord(pos: Position, f: { score: number; depth: number; full: boolean; val: boolean; view: number; game: number }): Uint8Array {
  const rec = new Uint8Array(RECORD_BYTES), me = pos.turn;
  rec.set(pos.board.subarray(0, 64), 0);
  rec[R.turn] = me;
  rec[R.flags] = (f.val ? FLAG.val : 0) | (f.full ? FLAG.full : 0);
  i16(rec, R.score, clamp16(f.score));
  i16(rec, R.hold, clamp16(holdOf(pos)));
  const ctx = net2CtxOf(pos);
  rec[R.powerW] = ctx.power[0] + 1;
  rec[R.powerB] = ctx.power[1] + 1;
  rec[R.view] = f.view;
  rec[R.chargesW] = ctx.charges[0];
  rec[R.chargesB] = ctx.charges[1];
  rec.set(ctx.cards[0], R.cardsW);
  rec.set(ctx.cards[1], R.cardsB);
  for (let s = 0; s < 64; s++) {
    if (isAttacked(pos.board, s, WHITE)) rec[R.attW + (s >> 3)] |= 1 << (s & 7);
    if (isAttacked(pos.board, s, 1)) rec[R.attB + (s >> 3)] |= 1 << (s & 7);
  }
  rec[R.depth] = Math.min(255, f.depth);
  i16(rec, R.linear, clamp16(netLinearBoard(pos.board, me)));
  u32(rec, R.game, f.game);
  return rec;
}

/**
 * The view table of a data set. `typed` reads a blob whose signatures are those of the default rules
 * (what a trained blob stores), so a rule that changes a piece turns its type row off. A view is keyed
 * by roles, typed, signatures and flags; `rules` is the first game's diff without the per-game kings,
 * hands and piles (the records carry those as power rows and card counts).
 */
class ViewTable {
  views: View2[] = [];
  private keys = new Map<string, number>();
  indexOfLive(): number {
    const v = net2View();
    const key = JSON.stringify([v.roles, v.typed, v.signatures, v.flags]);
    let i = this.keys.get(key);
    if (i === undefined) {
      i = this.views.length;
      if (i > 255) throw new Error('data: more than 256 rule views; a view index is one byte');
      const { kings: _k, hands: _h, piles: _p, ...rest } = ruleDiff({ ...RULES }) as Partial<Rules>;
      this.views.push({ roles: v.roles, typed: v.typed, signatures: v.signatures, flags: v.flags, rules: rest });
      this.keys.set(key, i);
    }
    return i;
  }
}

/** A blob that holds only the header and the default signatures: it fixes `typed` for the data views. */
function signatureBlob(): string {
  const w = new Int16Array(N2_WEIGHTS);
  w.set(HEADER, 0);
  w.set(defaultSignatures(), OFF_SIG);
  return packNet2(w);
}

export interface DataStats {
  games: number; records: number; full: number; fast: number; searched: number;
  skipped: { opening: number; depth0: number; decided: number; inCheck: number; midTurn: number; noisy: number };
  results: Record<string, number>;
}

function resolveMove(pos: Position, legal: readonly Move[], m: Move | null): Move | null {
  if (!m) return null;
  const lan = toLan(pos, m);
  return legal.find(x => toLan(pos, x) === lan) ?? null;
}

/** Play one game and return its records, result filled in. Rules and evaluation are left set; the caller restores them. */
function dataGame(o: DataOpts, gameNo: number, table: ViewTable, st: DataStats, teacher?: { b64: string; meta?: TeacherMeta }): Uint8Array[] {
  const { preset, val } = gamePlan(gameNo, o.presets);
  const rng = mulberry32((o.seed * 1_000_003 + gameNo * 7919) >>> 0);
  const product = o.deal === 'product' ? productGame(preset, rng) : null;
  const setup = product ?? presetGame(preset, rng);
  setRules(setup.rules);
  if (product) checkProductRules(product, gameNo);
  // As `playGame` of src/sim/game.ts: the shipped evaluation, the residual net as the teacher.
  setEvalParams({ ...shippedEvalParams(), evaluator: 'residual', ...(teacher ? { net: { b64: teacher.b64, kind: 'residual' as const } } : {}) });
  if (teacher) {
    const active = activeNetB64();
    teacher.meta = { net: o.teacherNet ?? '', evaluator: evaluatorName(), netVersion: netVersion(), sha256: active === null ? '' : sha256(active) };
    if (teacher.meta.evaluator !== 'residual' || teacher.meta.sha256 !== sha256(teacher.b64)) throw new Error(`data: game ${gameNo}: the teacher is not the residual search with the --teacher-net blob`);
  }
  setDesignValue(RULES.design);
  setPowerHold();
  resetSearchState();
  const game = new Game('back' in setup ? setup.back : randomBackRank(rng, setup.pool), RULES);
  const history: number[] = [];
  const searched: { pos: Position; score: number; depth: number; full: boolean }[] = [];
  let plies = 0;
  while (game.status === 'playing' && plies < o.maxPlies) {
    const pos = game.pos, legal = game.legal;
    history.push(positionKey(pos));
    let move: Move | null;
    if (plies < o.openingPlies) {
      const own = legal.some(m => m.power || m.pass) ? legal.filter(m => !m.power && !m.pass) : legal;
      move = own[Math.floor(rng() * own.length)] ?? null;
      st.skipped.opening++;
    } else {
      const full = rng() < o.fullShare;
      const r = search(pos, { nodeBudget: full ? o.fullNodes : o.fastNodes, history, ...(o.cardTakes === undefined ? {} : { cardTakes: o.cardTakes }) });
      move = resolveMove(pos, legal, r.move) ?? legal[0] ?? null;
      searched.push({ pos, score: r.score, depth: r.depth, full });
    }
    if (!move) break;
    game.play(move);
    plies++;
  }
  // The winner: the side that is not to move after a mate; none for a draw; unknown at the ply cap.
  const status = game.status;
  const winner: Color | -1 | null = status === 'checkmate' ? ((game.pos.turn ^ 1) as Color) : status === 'playing' ? null : -1;
  st.results[status === 'playing' ? 'plyCap' : status] = (st.results[status === 'playing' ? 'plyCap' : status] ?? 0) + 1;
  // Sample as genGame does: the same rules, the linear quiet test.
  setEvaluator('linear');
  const view = table.indexOfLive();
  const out: Uint8Array[] = [];
  for (const s of searched) {
    st.searched++;
    const pos = s.pos;
    if (s.depth < 1) st.skipped.depth0++;
    else if (Math.abs(s.score) > CP_CAP) st.skipped.decided++;
    else if (inCheck(pos)) st.skipped.inCheck++;
    else if (pos.haste !== undefined || pos.free) st.skipped.midTurn++;
    else if (Math.abs(evaluateBoard(pos.board, pos.turn) + holdOf(pos) - quiesceScore(pos)) > QUIET_CP) st.skipped.noisy++;
    else {
      const rec = positionRecord(pos, { score: s.score, depth: s.depth, full: s.full, val, view, game: gameNo });
      if (winner === null) rec[R.flags] |= 1; // unknown: a draw in bits 0-1, bit 4 clear
      else rec[R.flags] |= FLAG.known | (winner === -1 ? 1 : winner === pos.turn ? 2 : 0);
      if (s.full) st.full++; else st.fast++;
      out.push(rec);
    }
  }
  return out;
}

/**
 * Self-play data: game numbers `gameBase .. gameBase + games - 1`, each planned by `gamePlan`. The meta
 * holds no clock, so the same options give the same bytes in both files.
 */
export function buildData(o: DataOpts, onGame?: (gameNo: number, records: number) => void, teacherNetB64?: string): { bin: Uint8Array; meta: Meta2; stats: DataStats } {
  const st: DataStats = { games: 0, records: 0, full: 0, fast: 0, searched: 0, skipped: { opening: 0, depth0: 0, decided: 0, inCheck: 0, midTurn: 0, noisy: 0 }, results: {} };
  if ((o.teacherNet === undefined) !== (teacherNetB64 === undefined)) throw new Error('data: teacherNet and its blob go together');
  return guarded(() => {
    const home = defaultSignatures();
    const teacher = teacherNetB64 === undefined ? undefined : { b64: teacherNetB64, meta: undefined as TeacherMeta | undefined };
    if (teacher) {
      if (!isNet2(teacher.b64)) throw new Error('data: the --teacher-net blob is not a net v2 blob');
      // The view table reads `typed` against the loaded v2 blob: the teacher must store the default signatures.
      if (blobInts(teacher.b64).slice(OFF_SIG, OFF_SIG + 16).join() !== home.join()) throw new Error('data: the --teacher-net blob does not store the default type signatures');
    }
    loadNet2(signatureBlob(), 'residual');
    const table = new ViewTable(), recs: Uint8Array[] = [];
    for (let g = 0; g < o.games; g++) {
      const n = (o.gameBase ?? 0) + g, got = dataGame(o, n, table, st, teacher);
      recs.push(...got);
      st.games++;
      onGame?.(n, got.length);
    }
    const bin = new Uint8Array(recs.length * RECORD_BYTES);
    recs.forEach((r, i) => bin.set(r, i * RECORD_BYTES));
    st.records = recs.length;
    const meta: Meta2 = { ...baseMeta(recs.length, table.views, home), source: 'data', options: o, stats: st, ...(teacher?.meta ? { teacher: teacher.meta } : {}) };
    return { bin, meta, stats: st };
  }, true);
}

/** Min and max of the numeric fields of a data set, for a report. */
export function fieldRanges(bin: Uint8Array): Record<string, [number, number]> {
  const out: Record<string, [number, number]> = {};
  const put = (k: string, v: number): void => { const r = out[k] ??= [v, v]; r[0] = Math.min(r[0], v); r[1] = Math.max(r[1], v); };
  const dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  for (let o = 0; o < bin.length; o += RECORD_BYTES) {
    put('score', dv.getInt16(o + R.score, true));
    put('hold', dv.getInt16(o + R.hold, true));
    put('linear', dv.getInt16(o + R.linear, true));
    put('chargesW', bin[o + R.chargesW]);
    put('chargesB', bin[o + R.chargesB]);
    let w = 0, b = 0;
    for (let k = 0; k < NC; k++) { w += bin[o + R.cardsW + k]; b += bin[o + R.cardsB + k]; }
    put('cardsW', w);
    put('cardsB', b);
    put('depth', bin[o + R.depth]);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// The command line. Options come from the arguments only.

function arg(argv: readonly string[], name: string): string | undefined {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
}
function num(argv: readonly string[], name: string, d?: number): number {
  const s = arg(argv, name);
  if (s === undefined) { if (d === undefined) throw new Error(`--${name} is required`); return d; }
  const v = Number(s);
  if (!Number.isFinite(v)) throw new Error(`--${name}: not a number: ${s}`);
  return v;
}
/** The text of a `.json` meta file. */
export const metaText = (meta: Meta2): string => JSON.stringify(meta, null, 1) + '\n';

function writeSet(out: string, bin: Uint8Array, meta: Meta2): void {
  mkdirSync(dirname(resolvePath(out)), { recursive: true });
  writeFileSync(`${out}.bin`, bin);
  writeFileSync(`${out}.json`, metaText(meta));
}

function main(argv: readonly string[]): void {
  const cmd = argv[0], out = arg(argv, 'out');
  if ((cmd === 'fixture' || cmd === 'data') && !out) throw new Error('--out NAME is required');
  if (cmd === 'fixture') {
    const t0 = performance.now();
    const f = buildFixture({ count: num(argv, 'count', 10000), seed: num(argv, 'seed', 20261204) });
    writeSet(out!, f.bin, f.meta);
    console.log(JSON.stringify({ out, count: f.meta.count, ...fixtureDigests(f), hidden: f.hidden, binBytes: f.bin.length, seconds: +((performance.now() - t0) / 1000).toFixed(1) }, null, 1));
  } else if (cmd === 'data') {
    const presets = (arg(argv, 'preset') ?? 'pieces').split(',').filter(Boolean) as Preset[];
    for (const p of presets) if (!PRESET_NAMES.includes(p)) throw new Error(`--preset: ${p} is not one of ${PRESET_NAMES.join(', ')}`);
    const o: DataOpts = {
      games: num(argv, 'games'), seed: num(argv, 'seed'), presets,
      fullNodes: num(argv, 'full-nodes', 50000), fastNodes: num(argv, 'fast-nodes', 8000), fullShare: num(argv, 'full-share', 0.25),
      maxPlies: num(argv, 'max-plies', 200), openingPlies: num(argv, 'opening-plies', 4), gameBase: num(argv, 'game-base', 0),
    };
    if (!Number.isSafeInteger(o.gameBase) || o.gameBase! < 0) throw new Error(`--game-base: not a whole number from 0: ${o.gameBase}`);
    // A new flag with no value must stop the run: else a lost teacher name gives v1 data with no error.
    for (const f of ['teacher-net', 'deal', 'card-takes']) if (argv.includes(`--${f}`) && (arg(argv, f) ?? '--').startsWith('--')) throw new Error(`--${f} needs a value`);
    const teacherNet = arg(argv, 'teacher-net'), deal = arg(argv, 'deal'), takes = arg(argv, 'card-takes');
    if (teacherNet !== undefined) o.teacherNet = teacherNet;
    if (deal !== undefined) { if (deal !== 'product') throw new Error(`--deal: ${deal} is not product`); o.deal = deal; }
    if (takes !== undefined) { if (takes !== 'on' && takes !== 'off') throw new Error(`--card-takes: ${takes} is not on or off`); o.cardTakes = takes === 'on'; }
    const t0 = performance.now();
    const d = buildData(o, (g, n) => { const p = gamePlan(g, o.presets); console.log(`game ${g} (${p.preset}${p.val ? ', validation' : ''}): ${n} records`); }, teacherNet === undefined ? undefined : teacherB64(teacherNet));
    writeSet(out!, d.bin, d.meta);
    // The time goes to the console only: the meta file stays byte-deterministic.
    console.log(JSON.stringify({ out, ...d.stats, views: d.meta.views.length, ranges: fieldRanges(d.bin), seconds: +((performance.now() - t0) / 1000).toFixed(1) }, null, 1));
  } else {
    console.log('usage: tsx tools/nnue-v2-export.ts fixture --out NAME [--count 10000 --seed 20261204]\n'
      + '       tsx tools/nnue-v2-export.ts data --out NAME --games N --seed S --preset P[,P...] [--full-nodes A --fast-nodes B --full-share 0.25 --max-plies 200 --game-base 0]\n'
      + '         [--teacher-net shipped-v2|FILE.b64 --deal product --card-takes on|off]');
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolvePath(process.argv[1])) {
  try { main(process.argv.slice(2)); } catch (e) { console.error(e); process.exitCode = 1; }
}
