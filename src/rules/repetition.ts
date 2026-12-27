/**
 * Exact repetition identity: a 128-bit board key (two SplitMix64 words per feature), the state flags, the
 * card-unlock delay (`Rules.fromMove`), the exact resource row and, at a process boundary, the board ranks.
 * Game repetition and the search compare this, not the 52-bit `positionKey` fingerprint.
 */
import { promotionMask, BLACK, HAND_MAX, canSpend, cardAt, drawsOnLost, handOf, heldCount, moveNumber, powerOf, powerUses, returnable, tracksLast, type Color, type Position } from './engine';
import { ALL_CARDS, RULES, type CardName } from './rules';
import { beastRunIndex, epForKey } from './position-key';

// Two successive SplitMix64 outputs per feature. BigInt runs only at module load.
let seed = 0x243f6a8885a308d3n;
function next64(): bigint {
  seed = BigInt.asUintN(64, seed + 0x9e3779b97f4a7c15n);
  let z = BigInt.asUintN(64, (seed ^ (seed >> 30n)) * 0xbf58476d1ce4e5b9n);
  z = BigInt.asUintN(64, (z ^ (z >> 27n)) * 0x94d049bb133111ebn);
  return z ^ (z >> 31n);
}
export const boardWords = new Uint32Array(64 * 64 * 4 + 4);
export const turnOffset = boardWords.length - 4;
for (let i = 64 * 4; i < boardWords.length; i += 2) {
  const z = next64();
  boardWords[i] = Number(z & 0xffffffffn);
  boardWords[i + 1] = Number(z >> 32n);
}
export function toggleWords(out: Uint32Array, at: number, feature: number): void {
  out[at] ^= boardWords[feature];
  out[at + 1] ^= boardWords[feature + 1];
  out[at + 2] ^= boardWords[feature + 2];
  out[at + 3] ^= boardWords[feature + 3];
}
export function boardKey128(board: Uint8Array, turn: Color, out: Uint32Array): void {
  out.fill(0, 0, 4);
  for (let s = 0; s < 64; s++) if (board[s]) toggleWords(out, 0, (board[s] * 64 + s) * 4);
  if (turn === BLACK) toggleWords(out, 0, turnOffset);
}

export const stateFlags = (castle: number, ep: number, haste: number, free: boolean, rage: number, opening: number, turn: Color, run?: Position['beastRun']): number =>
  (castle | ((ep + 1) << 4) | ((haste + 1) << 11) | (Number(free) << 18) | (rage << 19) | (opening << 21) | (turn << 23)) +
  (run ? beastRunIndex(run) * 2 ** 24 : 0);

const MARK_BASE = 8;
export const STOCK_BASE = 12;
const PROMOTION_BASE = STOCK_BASE + 32;
// Append two 32-bit masks per side. Old wire keys omit trailing zeroes.
const RING_BASE = PROMOTION_BASE + 2;
export const ACCESS_SIZE = RING_BASE + 4;
/** Two rows of resource access (`sideAccess`, `markAccess`) are equal. */
export function sameAccess(a: Float64Array, b: Float64Array): boolean {
  if (a === b) return true;
  for (let i = 0; i < ACCESS_SIZE; i++) if (a[i] !== b[i]) return false;
  return true;
}
const cardNumber = (name?: CardName): number => name ? ALL_CARDS.indexOf(name) + 1 : 0;
export function markAccess(row: Float64Array, side: number, square: number, left: number, ward: boolean, all: boolean, ring?: readonly number[]): void {
  const base = RING_BASE + side * 2;
  row[base] = row[base + 1] = 0;
  if (ring) for (const sq of ring) row[base + (sq >> 5)] += 2 ** (sq & 31);
  row[MARK_BASE + side * 2] = square < 0 ? 0 : square + 1 + 64 * Number(ward) + 128 * Number(all);
  row[MARK_BASE + side * 2 + 1] = square < 0 ? 0 : left;
}
export function sideAccess(row: Float64Array, side: Color, used: number, drawn: number, waiting: number,
  last: CardName | undefined, lost: ArrayLike<number> | undefined): void {
  row[side] = handOf(side).length || powerUses(side) > 0 ? used : 0;
  row[PROMOTION_BASE + side] = promotionMask(side);
  row[2 + side] = drawn;
  row[4 + side] = waiting;
  row[6 + side] = tracksLast() ? cardNumber(last) : 0;
  const keep = lost && drawsOnLost(side);
  for (let t = 0; t < 16; t++) {
    const i = side * 16 + t;
    row[STOCK_BASE + i] = keep && t && returnable(t) ? lost[i] ?? 0 : 0;
  }
}
const growth = (name?: CardName): boolean => name === 'Growth' || name === 'GrowthB';

/** Only draws can expose another slot. Each recursive edge spends one of at most sixteen slots. */
function latestGate(u0: number, u1: number, d0: number, d1: number, last0: CardName | undefined,
  last1: CardName | undefined, ceiling: number): number {
  let max = 0;
  for (let side = 0; side < 2; side++) {
    const c = side as Color, used = c ? u1 : u0, drawn = c ? d1 : d0, last = c ? last0 : last1;
    if (!handOf(c).length) {
      const power = powerOf(c);
      if (power && canSpend(c, used)) max = Math.max(max, RULES.fromMove[power] ?? 0);
      continue;
    }
    const n = heldCount(c, drawn), canDraw = drawn < RULES.piles[c].length && n < HAND_MAX;
    let ownGrowth: CardName | undefined;
    for (let k = 0; k < n; k++) {
      if (used & (1 << k)) continue;
      const card = cardAt(c, k);
      max = Math.max(max, RULES.fromMove[card] ?? 0);
      if (card === 'Mirror' && last) max = Math.max(max, RULES.fromMove[last] ?? 0);
      if (growth(card)) ownGrowth = card;
    }
    if (max === ceiling) return max;
    if (!canDraw) continue;
    for (let k = 0; k < n; k++) {
      if (used & (1 << k)) continue;
      const card = cardAt(c, k);
      const drawAs = card === 'Mirror' ? last : card === 'MirrorB' ? ownGrowth : card;
      if (!growth(drawAs)) continue;
      // Identical copies spend the first available slot.
      let first = true;
      for (let j = 0; j < k; j++) if (!(used & (1 << j)) && cardAt(c, j) === card) first = false;
      if (!first) continue;
      const spent = used | (1 << k);
      max = Math.max(max, c ? latestGate(u0, spent, d0, d1 + 1, last0, drawAs, ceiling)
        : latestGate(spent, u1, d0 + 1, d1, drawAs, last1, ceiling));
      if (max === ceiling) return max;
    }
  }
  return max;
}
export function unlockMove(row: Float64Array): number {
  let ceiling = 0;
  for (const card in RULES.fromMove) ceiling = Math.max(ceiling, RULES.fromMove[card as CardName] ?? 0);
  return ceiling && latestGate(row[0], row[1], row[2], row[3], ALL_CARDS[row[6] - 1], ALL_CARDS[row[7] - 1], ceiling);
}

// At a process boundary retain eight lossless 48-bit ranks. The search checks touched squares
// against them only after all four words and the complete resource state match.
export function wireKey(words: Uint32Array, at: number, flags: number, delay: number, access: Float64Array, board: Uint8Array): string {
  const ranks = new Float64Array(8);
  for (let s = 0; s < 64; s++) ranks[s >> 3] += board[s] * 2 ** ((s & 7) * 6);
  let end = access.length;
  while (end && access[end - 1] === 0) end--;
  return 'k1/' + [words[at], words[at + 1], words[at + 2], words[at + 3], flags, delay, ...access.subarray(0, end)].join(',') + '/' + ranks.join(',');
}

export function readWire(text: string) {
  if (!text.startsWith('k1/')) throw new Error('Unknown repetition key version');
  const parts = text.split('/');
  const parse = (part: string) => part.split(',').map(n => /^(0|[1-9][0-9]*)$/.test(n) ? Number(n) : NaN);
  if (parts.length !== 3) throw new Error('Invalid repetition certificate');
  const fields = parse(parts[1]), ranks = parse(parts[2]);
  if (ranks.length !== 8 || ranks.some(r => !Number.isSafeInteger(r) || r < 0 || r >= 2 ** 48)) throw new Error('Invalid board ranks');
  const board = new Uint8Array(64);
  for (let s = 0; s < 64; s++) board[s] = Math.floor(ranks[s >> 3] / 2 ** ((s & 7) * 6)) % 64;
  if (fields.length < 6 || fields.length > 6 + ACCESS_SIZE ||
    fields.some((v, i) => !Number.isSafeInteger(v) || v < 0 || (i < 4 && v > 0xffffffff))) throw new Error('Invalid repetition key');
  const access = new Float64Array(ACCESS_SIZE);
  access.set(fields.slice(6));
  return { board, rootDifferences: 0, words: Uint32Array.from(fields.slice(0, 4)), flags: fields[4], delay: fields[5], access };
}

/** Portable repetition identity within a fixed ruleset. Formatting is confined to public boundaries. */
export function repetitionIdentity(pos: Position): string {
  const words = new Uint32Array(4), row = new Float64Array(ACCESS_SIZE);
  boardKey128(pos.board, pos.turn, words);
  for (let side = 0; side < 2; side++) {
    const c = side as Color, mark = pos.marks?.[c];
    sideAccess(row, c, pos.used?.[c] ?? 0, pos.drawn?.[c] ?? 0, pos.waiting?.[c] ?? 0, pos.last?.[c], pos.lost);
    markAccess(row, c, mark?.sq ?? -1, mark?.left ?? 1, !!mark?.ward, !!mark?.all, mark?.ring);
  }
  const move = moveNumber(pos);
  // `secondPlayerDoubleFirstTurn`: 1 at full move 1, 2 once Black has made the first of its two opening moves (`Position.doubled`).
  const phase = RULES.secondPlayerDoubleFirstTurn && move === 1 ? (pos.doubled ? 2 : 1) : 0;
  return wireKey(words, 0, stateFlags(pos.castle ?? 0, epForKey(pos), pos.haste ?? -1, !!pos.free, pos.rage ?? 0, phase, pos.turn, pos.beastRun),
    Math.max(0, unlockMove(row) - move), row, pos.board);
}
