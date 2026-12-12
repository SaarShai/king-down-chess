/**
 * NNUE net v2 (docs/specs/nnue-v2/spec.md): the v1 net plus card, charge, role and rule inputs.
 *
 * v1 (`./net`) stays as it is. This module has its own tables and loads only a blob with the v2 header.
 * A blob holds the v1 payload unchanged, so `embedV1` gives a net that returns the v1 number on each
 * state that v1 can read. The new rows follow the v1 rows:
 *   - cards: 2 relations x 21 released cards, the count of unplayed copies that a side holds;
 *   - charges: 2 relations x 3 buckets, a thermometer of the unplayed cards or the uses left;
 *   - roles: 2 relations x 6 roles x 3 bases (1, advance, centre), so each piece type plays through
 *     the roles that the live rules give it, the lab pieces included;
 *   - rule flags: 8 rows that add to both views.
 *
 * A piece adds one effective row (`EFF`) to each view. The effective rows are built when a blob loads
 * and when the live rules change (`net2Sync`). A move then costs one row add or subtract for each
 * changed square in each view, as in v1.
 *
 * Integers only: Int16 weights, Int32 sums, one integer output step. No clock, no randomness.
 */
import { WHITE, beastLimit, cardAt, handOf, heldCount, powerOf, powerUses, type Color, type Position } from '../../rules/engine';
import { DEFAULT_RULES, RULES, type CardName } from '../../rules/rules';
import { BOARD_INPUTS, HIDDEN, INPUTS, NET_POWERS, N_WEIGHTS, N_WEIGHTS_BOARD, OGRE_INPUTS, QA, QB, SCALE, type NetKind } from './net';

export const NET2_MAGIC = 0x4b32;
export const NET2_VERSION = 2;
/** The released cards that have a row, in row order. Append-only: a blob depends on the order. */
export const NET2_CARDS: readonly CardName[] = Object.freeze([
  'Freeze', 'IceWall', 'Strike', 'Haste', 'Flight', 'Sacrifice', 'March', 'Leap', 'Salvation', 'MirrorB', 'Firewall',
  'EarthQuake', 'Burn', 'FireStarter', 'Control', 'Rally', 'MorphP', 'Mimic', 'Vault', 'Curse', 'SkyLift',
] as CardName[]);
export const CHARGE_BUCKETS = 3;
/** Bit i of a role mask is `ROLES[i]`. */
export const ROLES = ['leaper', 'slider', 'shooter', 'shover', 'chain', 'blocker'] as const;
export const ROLE_BASIS = 3;
export const RULE_FLAGS = 8;
/** 8 header integers and 16 type signatures. */
export const N2_HEADER = 24;
export const CARD_ROW0 = INPUTS;
export const CHARGE_ROW0 = CARD_ROW0 + 2 * NET2_CARDS.length;
export const ROLE_ROW0 = CHARGE_ROW0 + 2 * CHARGE_BUCKETS;
export const RULE_ROW0 = ROLE_ROW0 + 2 * ROLES.length * ROLE_BASIS;
export const INPUTS2 = RULE_ROW0 + RULE_FLAGS;
export const N2_NEW_ROWS = INPUTS2 - INPUTS;
export const N2_WEIGHTS = N2_HEADER + N_WEIGHTS + N2_NEW_ROWS * HIDDEN;
/** The most bytes of the source file that holds a v2 blob (spec decision 3). */
export const NET2_SOURCE_MAX = 142_000;

const LEAPER = 1, SLIDER = 2, SHOOTER = 4, SHOVER = 8, CHAIN = 16, BLOCKER = 32;
const HEADER: readonly number[] = [NET2_MAGIC, NET2_VERSION, HIDDEN, NET2_CARDS.length, CHARGE_BUCKETS, ROLES.length, ROLE_BASIS, RULE_FLAGS];
const B64_LENGTH = Math.ceil((N2_WEIGHTS * 2) / 3) * 4;
const NC = NET2_CARDS.length;

// The output step below is v1's `Math.round(sum * SCALE / (QA * QB))`: SCALE / (QA * QB) = 25 / 2^22.
if (SCALE * 4194304 !== 25 * QA * QB) throw new Error('net v2: SCALE / (QA * QB) is not 25 / 2^22');

/**
 * All feature rows, feature-major: `W[f * HIDDEN + i]`. Rows 0 .. INPUTS-1 are the v1 rows. `W` and
 * `EFF` are empty until the first `loadNet2` (or the first rebuild of `EFF`). The browser loads a v3
 * blob through `../browser-net`; `loadNet3` loads the v2 net inside it through `loadNet2`. The match
 * server and the plugin runtime import this module through `../eval` and never load one, so they do
 * not pay for the big tables. Two Node tools load one: the browser surface of the Bot study (through
 * `../browser-net`) and tools/nnue-v2-export.ts (a teacher blob, with `loadNet2`).
 */
let W = new Int16Array(0);
const BIAS = new Int16Array(HIDDEN);
/** `[mine (HIDDEN), theirs (HIDDEN)]`. */
const OUT_W = new Int16Array(2 * HIDDEN);
let OUT_B = 0;
/** The stored type signatures, one for each piece type 0..15. */
const SIG = new Int16Array(16);
/** The effective rows: `EFF[(((relation * 16 + type) * 64) + relSq) * HIDDEN + i]`. */
let EFF = new Int32Array(0);

/** Allocate `W` and `EFF` on first use. */
function allocTables(): void {
  if (W.length === 0) W = new Int16Array(INPUTS2 * HIDDEN);
  if (EFF.length === 0) EFF = new Int32Array(2 * 16 * 64 * HIDDEN);
}

let KIND: NetKind = 'residual';
let CURRENT_B64: string | null = null;
/** The blob changed since the last rebuild of `EFF`. */
let blobDirty = true;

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

/** The first header integer that differs from the v2 header, or -1. */
const badHeader = (w: Int16Array): number => HEADER.findIndex((v, i) => w[i] !== v);

/** A v2 blob from its integers. Throws on a wrong length or header. */
export function packNet2(w: Int16Array): string {
  if (w.length !== N2_WEIGHTS) throw new Error(`net v2: expected ${N2_WEIGHTS} weights, got ${w.length}`);
  const bad = badHeader(w);
  if (bad >= 0) throw new Error(`net v2: header integer ${bad} is ${w[bad]}, expected ${HEADER[bad]}`);
  return encode(w);
}

/** True for a string of the v2 blob length whose first integers are the magic and the version. Never throws. */
export function isNet2(b64: string): boolean {
  if (typeof b64 !== 'string' || b64.length !== B64_LENGTH) return false;
  try {
    // 4 characters give 3 bytes: the magic and the low byte of the version.
    const s = atob(b64.slice(0, 4));
    return (s.charCodeAt(0) | (s.charCodeAt(1) << 8)) === NET2_MAGIC && s.charCodeAt(2) === NET2_VERSION;
  } catch {
    return false;
  }
}

/** A v2 blob that holds a v1 blob: all signatures 0 and all new rows 0, so it gives the v1 number. */
export function embedV1(v1b64: string): string {
  const bytes = atob(v1b64).length;
  if (bytes !== N_WEIGHTS * 2 && bytes !== N_WEIGHTS_BOARD * 2) {
    throw new Error(`net v2: a v1 blob is ${N_WEIGHTS * 2} or ${N_WEIGHTS_BOARD * 2} bytes, got ${bytes}`);
  }
  const v1 = decode(v1b64), w = new Int16Array(N2_WEIGHTS);
  w.set(HEADER, 0);
  // A board-only blob has no Ogre or power rows: they stay 0, and its bias and output follow its last row.
  const rows = bytes === N_WEIGHTS * 2 ? INPUTS : BOARD_INPUTS;
  w.set(v1.subarray(0, rows * HIDDEN), N2_HEADER);
  w.set(v1.subarray(rows * HIDDEN), N2_HEADER + INPUTS * HIDDEN);
  return packNet2(w);
}

/** Load a v2 blob into the live tables. Throws on a wrong length, magic, version or dimension. */
export function loadNet2(b64: string, kind: NetKind): void {
  const bytes = atob(b64).length;
  if (bytes !== N2_WEIGHTS * 2) throw new Error(`net v2: blob is ${bytes} bytes, expected ${N2_WEIGHTS * 2}`);
  const w = decode(b64);
  if (w[0] !== NET2_MAGIC) throw new Error(`net v2: magic is ${w[0]}, expected ${NET2_MAGIC}`);
  if (w[1] !== NET2_VERSION) throw new Error(`net v2: version is ${w[1]}, expected ${NET2_VERSION}`);
  const bad = badHeader(w);
  if (bad >= 0) throw new Error(`net v2: dimension ${bad} is ${w[bad]}, expected ${HEADER[bad]}`);
  // Types 0..6 have no rules, so their live signature is always 0: a stored non-zero value would turn their row off for good.
  for (let t = 0; t < 7; t++) if (w[8 + t] !== 0) throw new Error(`net v2: the signature of type ${t} is ${w[8 + t]}, expected 0`);
  allocTables();
  let o = 8;
  SIG.set(w.subarray(o, o += 16));
  W.set(w.subarray(o, o += INPUTS * HIDDEN));
  BIAS.set(w.subarray(o, o += HIDDEN));
  OUT_W.set(w.subarray(o, o += 2 * HIDDEN));
  OUT_B = w[o++];
  W.set(w.subarray(o, o += N2_NEW_ROWS * HIDDEN), INPUTS * HIDDEN);
  KIND = kind;
  CURRENT_B64 = b64;
  blobDirty = true;
}

export const net2Loaded = (): boolean => CURRENT_B64 !== null;
export const net2Kind = (): NetKind => KIND;
export const loadedNet2B64 = (): string | null => CURRENT_B64;

/** The text of a TypeScript file that holds a v2 blob. Throws when it passes `NET2_SOURCE_MAX` bytes. */
export function net2Source(b64: string, kind: NetKind, note: string): string {
  if (note.includes('*/')) throw new Error('net v2: the note may not contain "*/"');
  const text = `/** Net v2 weights (docs/specs/nnue-v2/spec.md). ${note} */\nexport const NET2_KIND = '${kind}';\n\nexport const NET2_B64: string = '${b64}';\n`;
  const bytes = new TextEncoder().encode(text).length;
  if (bytes > NET2_SOURCE_MAX) throw new Error(`net v2: the source file is ${bytes} bytes, the cap is ${NET2_SOURCE_MAX}`);
  return text;
}

// ---------------------------------------------------------------------------------------------
// The rule view: roles, signatures and flags come from the live rules.

const R = RULES as unknown as Record<string, unknown>;
const D = DEFAULT_RULES as unknown as Record<string, unknown>;
/** The rule-name prefix of each piece type that has piece rules (7..15). */
const PREFIX = ['', '', '', '', '', '', '', 'archer', 'paladin', 'guard', 'maester', 'beast', 'ogre', 'catapult', 'reaver', 'templar'];
const RULE_KEYS = [...new Set([...Object.keys(DEFAULT_RULES), ...Object.keys(RULES)])].sort();
/** The sorted rule names of each type's prefix. Built once, at load. */
const KEYS: readonly (readonly string[])[] = PREFIX.map(p => (p ? RULE_KEYS.filter(k => k.startsWith(p)) : []));
/** The scalar rules that a view reads: each prefix key, and the flag rules. */
const WATCH: readonly string[] = [...new Set([...KEYS.flat(), 'classicChess', 'secondPlayerDoubleFirstTurn', 'markFree', 'markTurns', 'capitalSanctuary', 'capitalNoCapture'])];

/** The role mask of piece type `t` (1..15) under the live rules. */
export function rolesOf(t: number): number {
  switch (t) {
    case 2: case 10: case 14: return LEAPER;
    case 3: case 4: case 5: return SLIDER;
    case 7: return SHOOTER;
    case 8: return SLIDER | (RULES.paladinReturn ? SHOOTER : 0);
    case 9: return (RULES.guardCaptures !== 'none' ? LEAPER : 0) | (RULES.guardCaptures === 'any' && !RULES.guardImmune ? 0 : BLOCKER);
    case 11: return LEAPER | (beastLimit() > 1 ? CHAIN : 0);
    case 12: return SHOVER | (RULES.ogreNoCapture ? BLOCKER : LEAPER);
    case 13: return SLIDER | SHOOTER;
    case 15: return designRoles();
    default: return 0; // the pawn and the king
  }
}

/** The roles of the slot T: the Templar, or the Workshop design that plays there. A When does not matter. */
function designRoles(): number {
  const d = RULES.design;
  if (!d) return LEAPER | SLIDER;
  const squares = [...d.squares, ...(d.like?.squares ?? [])];
  let m = 0;
  if (squares.some(s => s.mark === 'both' || s.mark === 'take')) m |= LEAPER;
  if (squares.some(s => s.mark === 'shoot' || s.mark === 'moveShoot')) m |= SHOOTER;
  if (d.lines.length || d.like?.lines.length) m |= SLIDER;
  for (const { does } of d.rules) {
    if (does.a === 'push') m |= SHOVER;
    if (does.a === 'chain' && (!does.beast || beastLimit() > 1)) m |= CHAIN;
    if ((does.a === 'cannotBeTaken' && does.by === 'allButKing') || (does.a === 'cannotTake' && does.what === 'any')) m |= BLOCKER;
  }
  return m;
}

const ENC = new TextEncoder();
/** FNV-1a 32-bit over the UTF-8 bytes of `s`, from state `h`. */
function fnv(h: number, s: string): number {
  const b = ENC.encode(s);
  for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i], 0x01000193) >>> 0;
  return h;
}

/**
 * The live signature of piece type `t`: 0 for types 0..6. For 7..15, FNV-1a 32-bit over the UTF-8 of
 * `key=JSON.stringify(value)\n` for each rule whose name starts with the piece's name and whose live
 * value differs from `DEFAULT_RULES` (the two JSON texts differ), in sorted order. A rule at its default
 * value adds nothing, so a new rule added at its default does not move a signature, and under the
 * default rules types 7..14 share one constant. For type 15 then `design=<code>\n` always (the
 * design's share code, the JSON of its squares, lines and rules when it has no code, '' without a
 * design), so type 15 has its own constant. The fold to 15 bits is `(h ^ h >>> 15 ^ h >>> 30) & 0x7fff`,
 * and 0 becomes 1.
 */
export function typeSignature(t: number): number {
  if (t < 7 || t > 15) return 0;
  let h = 0x811c9dc5;
  for (const k of KEYS[t]) {
    const v = JSON.stringify(R[k]);
    if (v !== JSON.stringify(D[k])) h = fnv(h, `${k}=${v}\n`);
  }
  if (t === 15) {
    const d = RULES.design;
    h = fnv(h, `design=${d ? d.code ?? JSON.stringify({ squares: d.squares, lines: d.lines, rules: d.rules }) : ''}\n`);
  }
  const f = (h ^ (h >>> 15) ^ (h >>> 30)) & 0x7fff;
  return f === 0 ? 1 : f;
}

/** The rule-flag mask under the live rules; bit 7 needs the type-row bits of this view. */
function flagsOf(typed: ArrayLike<number>): number {
  let f = 0;
  if (RULES.hands[0].length > 0 || RULES.hands[1].length > 0) f |= 1;
  if (RULES.kings[0] !== null || RULES.kings[1] !== null) f |= 2;
  if (RULES.classicChess) f |= 4;
  if (RULES.secondPlayerDoubleFirstTurn) f |= 8;
  if (RULES.markFree || RULES.markTurns > 1) f |= 16;
  if (RULES.guardReserve !== 'off') f |= 32;
  if (RULES.capitalSanctuary || RULES.capitalNoCapture) f |= 64;
  let off = RULES.design !== null;
  for (let t = 1; t <= 12; t++) if (!typed[t]) off = true;
  if (off) f |= 128;
  return f;
}

/** The cached view that `EFF` was built from. */
const viewRoles = new Uint8Array(16), viewTyped = new Uint8Array(16);
let viewFlags = -1;
/** The values of the rules the view read, to tell cheaply that nothing changed. */
const UNSET = {};
const snap: unknown[] = WATCH.map(() => UNSET);
let snapDesign: unknown = UNSET, snapHands = -1, snapKings = -1;

/**
 * Bring the effective rows up to the live rules. True when it rebuilt them (the view or the blob
 * changed). Cheap when nothing changed: a few dozen reads and compares.
 */
export function net2Sync(): boolean {
  const hands = RULES.hands[0].length * 256 + RULES.hands[1].length;
  const kings = (RULES.kings[0] !== null ? 1 : 0) | (RULES.kings[1] !== null ? 2 : 0);
  let same = !blobDirty && RULES.design === snapDesign && hands === snapHands && kings === snapKings;
  for (let i = 0; same && i < WATCH.length; i++) same = R[WATCH[i]] === snap[i];
  if (same) return false;
  for (let i = 0; i < WATCH.length; i++) snap[i] = R[WATCH[i]];
  snapDesign = RULES.design;
  snapHands = hands;
  snapKings = kings;
  // The slow path: a rule changed, so compute the view again and compare it.
  let changed = blobDirty;
  for (let t = 1; t < 16; t++) {
    const roles = rolesOf(t), typed = t <= 12 && (SIG[t] === 0 || SIG[t] === typeSignature(t)) ? 1 : 0;
    if (roles !== viewRoles[t] || typed !== viewTyped[t]) changed = true;
    viewRoles[t] = roles;
    viewTyped[t] = typed;
  }
  const flags = flagsOf(viewTyped);
  if (flags !== viewFlags) changed = true;
  viewFlags = flags;
  if (changed) buildEff();
  blobDirty = false;
  return changed;
}

/** The rule-flag mask under the live rules and the loaded blob (bit 7 reads the stored signatures). */
export function ruleFlags(): number {
  net2Sync();
  return viewFlags;
}

/** A copy of the live view, for tests and the data exporter. `signatures` are the live ones. */
export function net2View(): { roles: number[]; typed: boolean[]; flags: number; signatures: number[] } {
  net2Sync();
  return {
    roles: Array.from(viewRoles),
    typed: Array.from(viewTyped, v => v === 1),
    flags: viewFlags,
    signatures: Array.from({ length: 16 }, (_, t) => typeSignature(t)),
  };
}

/** The centre ring of a square: 0 on the edge, 3 on d4, e4, d5 and e5. */
export function centreOf(s: number): number {
  const f = s & 7, r = s >> 3;
  return 3 - (Math.max(Math.abs(2 * f - 7), Math.abs(2 * r - 7)) >> 1);
}

function buildEff(): void {
  allocTables();
  EFF.fill(0);
  for (let rel = 0; rel < 2; rel++) for (let t = 1; t < 16; t++) {
    const roles = viewRoles[t];
    for (let s = 0; s < 64; s++) {
      const e = (((rel * 16 + t) * 64) + s) * HIDDEN;
      if (viewTyped[t]) {
        const o = (t <= 11 ? ((rel * 11 + t - 1) << 6) | s : BOARD_INPUTS + ((rel * 64) | s)) * HIDDEN;
        for (let i = 0; i < HIDDEN; i++) EFF[e + i] += W[o + i];
      }
      const advance = rel === 0 ? s >> 3 : 7 - (s >> 3), centre = centreOf(s);
      for (let r = 0; r < ROLES.length; r++) {
        if (!(roles & (1 << r))) continue;
        const o = (ROLE_ROW0 + (rel * ROLES.length + r) * ROLE_BASIS) * HIDDEN;
        for (let i = 0; i < HIDDEN; i++) EFF[e + i] += W[o + i] + advance * W[o + HIDDEN + i] + centre * W[o + 2 * HIDDEN + i];
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------
// The accumulator: `acc[0, HIDDEN)` is White's view, `acc[HIDDEN, 2 * HIDDEN)` Black's, the bias included.

/** Add (`sign` 1) or remove (-1) piece byte `p` (not 0) on square `s` in both views. Bits above the colour are ignored. */
export function nnue2Toggle(acc: Int32Array, p: number, s: number, sign: 1 | -1): void {
  const weights = EFF, w = ((p & 31) * 64 + s) * HIDDEN;
  const b = (((p & 31) ^ 16) * 64 + (s ^ 56)) * HIDDEN;
  if (sign > 0) {
    for (let i = 0; i < HIDDEN; i += 4) {
      acc[i] += weights[w + i]; acc[HIDDEN + i] += weights[b + i];
      acc[i + 1] += weights[w + i + 1]; acc[HIDDEN + i + 1] += weights[b + i + 1];
      acc[i + 2] += weights[w + i + 2]; acc[HIDDEN + i + 2] += weights[b + i + 2];
      acc[i + 3] += weights[w + i + 3]; acc[HIDDEN + i + 3] += weights[b + i + 3];
    }
  } else {
    for (let i = 0; i < HIDDEN; i += 4) {
      acc[i] -= weights[w + i]; acc[HIDDEN + i] -= weights[b + i];
      acc[i + 1] -= weights[w + i + 1]; acc[HIDDEN + i + 1] -= weights[b + i + 1];
      acc[i + 2] -= weights[w + i + 2]; acc[HIDDEN + i + 2] -= weights[b + i + 2];
      acc[i + 3] -= weights[w + i + 3]; acc[HIDDEN + i + 3] -= weights[b + i + 3];
    }
  }
}

/** Copy the parent and move one unchanged piece between empty squares in a single pass over each view. */
export function nnue2Move(parent: Int32Array, child: Int32Array, p: number, from: number, to: number): void {
  const weights = EFF, white = (p & 31) * 64, black = ((p & 31) ^ 16) * 64;
  const wf = (white + from) * HIDDEN, wt = (white + to) * HIDDEN;
  const bf = (black + (from ^ 56)) * HIDDEN, bt = (black + (to ^ 56)) * HIDDEN;
  for (let i = 0; i < HIDDEN; i++) {
    child[i] = parent[i] - weights[wf + i] + weights[wt + i];
    child[HIDDEN + i] = parent[HIDDEN + i] - weights[bf + i] + weights[bt + i];
  }
}

/** Add row `rw` to White's view and row `rb` to Black's, `n` times. */
function addRows(acc: Int32Array, rw: number, rb: number, n: number): void {
  const w = rw * HIDDEN, b = rb * HIDDEN;
  for (let i = 0; i < HIDDEN; i++) { acc[i] += n * W[w + i]; acc[HIDDEN + i] += n * W[b + i]; }
}

/** Add `n` times (n may be negative) the row of card index `card` for side `side`, which holds it. */
export function nnue2Card(acc: Int32Array, side: Color, card: number, n: number): void {
  addRows(acc, CARD_ROW0 + side * NC + card, CARD_ROW0 + (side ^ 1) * NC + card, n);
}

/** Add or remove the charge buckets `k < min(charges, 3)` of side `side`. */
export function nnue2Charges(acc: Int32Array, side: Color, charges: number, sign: 1 | -1): void {
  const n = Math.min(charges, CHARGE_BUCKETS);
  for (let k = 0; k < n; k++) addRows(acc, CHARGE_ROW0 + side * CHARGE_BUCKETS + k, CHARGE_ROW0 + (side ^ 1) * CHARGE_BUCKETS + k, sign);
}

/** Add or remove side `side`'s live power row (its v1 row, the index in `NET_POWERS`); `row < 0` does nothing. */
export function nnue2Power(acc: Int32Array, side: Color, row: number, sign: 1 | -1): void {
  if (row < 0) return;
  const p0 = BOARD_INPUTS + OGRE_INPUTS;
  addRows(acc, p0 + side * NET_POWERS.length + row, p0 + (side ^ 1) * NET_POWERS.length + row, sign);
}

/** Per side `[white, black]`: the card counts by `NET2_CARDS` index, the charges, and the live power row (-1 none). */
export interface Net2Ctx { cards: [Uint8Array, Uint8Array]; charges: [number, number]; power: [number, number] }

/** Add or remove every card, charge and power row of `ctx`. */
export function nnue2CtxRows(acc: Int32Array, ctx: Net2Ctx, sign: 1 | -1): void {
  for (const side of [0, 1] as const) {
    const cards = ctx.cards[side];
    for (let k = 0; k < NC; k++) if (cards[k]) nnue2Card(acc, side, k, sign * cards[k]);
    nnue2Charges(acc, side, ctx.charges[side], sign);
    nnue2Power(acc, side, ctx.power[side], sign);
  }
}

/** Build both views of `board` from nothing: the bias, the rule-flag rows, every piece and the `ctx` rows. */
export function nnue2Refresh(board: Uint8Array, acc: Int32Array, ctx?: Net2Ctx): void {
  net2Sync();
  for (let i = 0; i < HIDDEN; i++) { acc[i] = BIAS[i]; acc[HIDDEN + i] = BIAS[i]; }
  for (let f = 0; f < RULE_FLAGS; f++) if (viewFlags & (1 << f)) addRows(acc, RULE_ROW0 + f, RULE_ROW0 + f, 1);
  for (let s = 0; s < 64; s++) if (board[s]) nnue2Toggle(acc, board[s], s, 1);
  if (ctx) nnue2CtxRows(acc, ctx, 1);
}

/** Centipawns from `turn`'s point of view, from the views in `acc`. */
export function nnue2EvalAcc(acc: Int32Array, turn: Color): number {
  const mine = turn === WHITE ? 0 : HIDDEN, theirs = HIDDEN - mine;
  let sum = OUT_B * QA; // the bias is stored at QB scale; the sum lives at QA * QB
  for (let i = 0; i < HIDDEN; i++) {
    const a = acc[mine + i] < 0 ? 0 : acc[mine + i] > QA ? QA : acc[mine + i];
    const b = acc[theirs + i] < 0 ? 0 : acc[theirs + i] > QA ? QA : acc[theirs + i];
    sum += a * OUT_W[i] + b * OUT_W[HIDDEN + i];
  }
  // v1's Math.round(sum * SCALE / (QA * QB)) in exact integer steps: SCALE / (QA * QB) = 25 / 2^22, halves round up.
  return Math.floor((sum * 25 + 2097152) / 4194304);
}

const scratch = new Int32Array(2 * HIDDEN);

/** Centipawns from `turn`'s point of view for `board` and the optional context. */
export function nnue2Eval(board: Uint8Array, turn: Color, ctx?: Net2Ctx): number {
  nnue2Refresh(board, scratch, ctx);
  return nnue2EvalAcc(scratch, turn);
}

/** The card, charge and power context of a position under the live rules. */
export function net2CtxOf(pos: Pick<Position, 'used' | 'drawn'>): Net2Ctx {
  const ctx: Net2Ctx = { cards: [new Uint8Array(NC), new Uint8Array(NC)], charges: [0, 0], power: [-1, -1] };
  for (const c of [0, 1] as const) {
    const used = pos.used?.[c] ?? 0, power = powerOf(c), uses = powerUses(c);
    if (handOf(c).length > 0) {
      const held = heldCount(c, pos.drawn?.[c] ?? 0);
      for (let k = 0; k < held; k++) {
        if (used & (1 << k)) continue;
        const i = NET2_CARDS.indexOf(cardAt(c, k));
        if (i >= 0) ctx.cards[c][i]++;
        ctx.charges[c]++;
      }
      if (power && uses <= 0) ctx.power[c] = NET_POWERS.indexOf(power);
    } else {
      if (power && (uses <= 0 || used < uses)) ctx.power[c] = NET_POWERS.indexOf(power);
      ctx.charges[c] = uses > 0 ? Math.max(0, uses - used) : 0;
    }
  }
  return ctx;
}

/** `nnue2Eval` of a position, with its context. */
export const nnue2EvalPos = (pos: Position): number => nnue2Eval(pos.board, pos.turn, net2CtxOf(pos));
