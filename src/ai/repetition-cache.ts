import { ACCESS_SIZE } from '../rules/repetition';

export function sameAccess(a: Float64Array, b: Float64Array): boolean {
  if (a === b) return true;
  for (let i = 0; i < ACCESS_SIZE; i++) if (a[i] !== b[i]) return false;
  return true;
}

// A direct-mapped pool gives a small bounded TT tag to an exact resource tuple. Replacing
// a slot can discard a TT hit. Path repetition always retains the original tuples.
const slots = Array.from({ length: 256 }, () => ({ id: 0, row: new Float64Array(ACCESS_SIZE) }));
let serial = 1;
export function newTag(): number {
  if (serial >= Number.MAX_SAFE_INTEGER) throw new RangeError('Search tag space exhausted');
  return ++serial;
}
export function accessTag(row: Float64Array): number {
  let hash = 0;
  for (let i = 0; i < row.length; i++) hash = Math.imul(hash, 31) + row[i] | 0;
  const slot = slots[(hash ^ (hash >>> 16)) & 255];
  if (!slot.id || !sameAccess(row, slot.row)) {
    slot.row.set(row);
    slot.id = newTag();
  }
  return slot.id;
}

const TT_BITS = 17;
export const TT_MASK = (1 << TT_BITS) - 1;
// Board words, resource tag, flags, gate, clock, parent tag, node tag, score, move, depth/bound, board delta certificate.
export const enum Entry { Word0, Word1, Word2, Word3, Resource, Flags, Delay, Clock, Parent, Tag, Score, Move, Meta, Edge, Width }
export const TT_WIDTH = Entry.Width;
export const TT_PAGE_BITS = 9, TT_PAGE_MASK = (1 << TT_PAGE_BITS) - 1;
export const newTablePage = (): Float64Array => new Float64Array((1 << TT_PAGE_BITS) * TT_WIDTH);

export function newSearchTables(plies: number) {
  return {
    pages: [] as Float64Array[],
    // A zero slot is empty. Allocate pages of consecutive rows as the search stores entries.
    slots: new Uint32Array(1 << TT_BITS), count: 0,
    killers: new Int32Array(plies * 2), history: new Int32Array(64 * 64),
  };
}
type Tables = ReturnType<typeof newSearchTables>;
export function prepareTables(target: Tables, seed?: Tables): void {
  for (let row = 0; row < target.count; row++) {
    const page = target.pages[row >> TT_PAGE_BITS], at = (row & TT_PAGE_MASK) * TT_WIDTH;
    target.slots[page[at] & TT_MASK] = 0;
  }
  target.count = seed?.count ?? 0;
  if (seed && seed.count) {
    for (let row = 0; row < seed.count;) {
      const number = row >> TT_PAGE_BITS;
      const page = target.pages[number] ??= newTablePage();
      const length = Math.min(1 << TT_PAGE_BITS, seed.count - row) * TT_WIDTH;
      page.set(seed.pages[number].subarray(0, length));
      for (let at = 0; at < length; at += TT_WIDTH) target.slots[page[at] & TT_MASK] = ++row;
    }
  }
  if (seed) { target.history.set(seed.history); target.killers.set(seed.killers); }
  else { target.history.fill(0); target.killers.fill(0); }
}

// Four journal writes fit in one exact double. Longer moves use a bounded certificate pool.
// Eviction loses a TT hit. Repetition decisions never depend on this pool.
const LONG_SLOTS = 4096, BOARD_SQUARES = 64;
const longData = new Uint16Array(LONG_SLOTS * BOARD_SQUARES);
const longTag = new Float64Array(LONG_SLOTS), longSize = new Uint8Array(LONG_SLOTS);

export function edgeCertificate(board: Uint8Array, squares: Int32Array, previous: Uint8Array, from: number, end: number, stored?: number): number {
  const count = end - from;
  if (count <= 4) {
    let packed = 1;
    for (let i = from; i < end; i++) packed = packed * 4096 + squares[i] * 64 + board[squares[i]];
    return packed;
  }
  if (stored !== undefined && stored >= 0) return 0;
  // Keep just the final changes from the anchor, in square order.
  let seenLow = 0, seenHigh = 0, low = 0, high = 0, size = 0;
  for (let i = from; i < end; i++) {
    const sq = squares[i], bit = 1 << (sq & 31);
    if (sq < 32) {
      if (seenLow & bit) continue;
      seenLow |= bit;
      if (previous[i] !== board[sq]) { low |= bit; size++; }
    } else {
      if (seenHigh & bit) continue;
      seenHigh |= bit;
      if (previous[i] !== board[sq]) { high |= bit; size++; }
    }
  }
  const tag = stored === undefined ? newTag() : -stored, slot = tag % LONG_SLOTS, at = slot * BOARD_SQUARES;
  if (stored !== undefined && (longTag[slot] !== tag || longSize[slot] !== size)) return 0;
  let k = at;
  while (low || high) {
    const bits = low || high, bit = bits & -bits;
    const sq = (low ? 31 : 63) - Math.clz32(bit), value = sq * 64 + board[sq];
    if (stored === undefined) longData[k] = value;
    else if (longData[k] !== value) return 0;
    k++;
    if (low) low ^= bit;
    else high ^= bit;
  }
  longTag[slot] = tag;
  longSize[slot] = size;
  return -tag;
}
