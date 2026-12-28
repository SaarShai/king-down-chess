// What the ground does in the approved film of the Earthquake: the square breaks along its own veins, a block and five slabs come up, and the eight squares
// round it jump. It is a map and no picture: for each dot either "the dot of the board so many rows below" or one of ten tones (the painters' recipe,
// packs-2/pieces-cards/tools/quake.py). So the stone of every board breaks, on every square. No picture, no board and no clock in here.

import type { CastSheet } from './clips';

/** The ten tones, from number 1 on. A higher number than LIFT: the dot of the board (number - LIFT) rows below. */
export const GAP = 1, CRACK = 2, SHADED = 3, LIT = 4, WALLS = { deep: [5, 6, 7], pale: [8, 9, 10] } as const, LIFT = 100, TONES = 10;
/** One drawing for each 33 ms: how far the cracks reach before the break, how high the block stands, how high the inner edges of the slabs, and how high the
 * squares round it: at the edge next to the middle, and at the far edge. */
/** [crack, core, tipped, near, far] */
const STEPS: readonly (readonly number[])[] = [
  [0], [.2], [.55, 0, 0, 1, 0], [1], [0, 6, 5, 5, 0], [0, 15, 10, 9, 1], [0, 22, 14, 8, 3], [0, 26, 16, 5, 4], [0, 27, 16, 2, 4], [0, 26, 16, 0, 2], [0, 24, 15, 1, 0], [0, 22, 14], [0, 20, 13], [0, 18, 12], [0, 16, 11], [0, 14, 10],
  [0, 13, 9], [0, 13, 8], [0, 11, 7], [0, 9, 6], [0, 7, 5], [0, 5, 4], [0, 4, 3], [0, 2, 2], [1], [.9], [.8], [.65], [.5], [.35], [.2]];
const STEP = 1000 / 30;
/** The ground lies still again. */
export const QUAKE_OVER = STEPS.length * STEP;
/** The middle of the break as a share of the square, and the width of the square that was drawn. */
const MIDDLE = [.514, .492] as const, DRAWN = 72;
/** What a dot of the broken square belongs to: its slab (1 to 5), a crack, the first and the second shard. */
const SLAB = 7, VEIN = 8, SHARDS = [16, 32] as const;

/** The broken square as it was drawn (the picture `parts` of the sheet), row for row from above. */
export interface Parts { wide: number; tall: number; bits: Uint8Array }
/** The picture `parts` of the sheet: the blue of a colour is the number of the dot. */
export function partsOf({ sheet, numbers, width }: { sheet: CastSheet; numbers: Uint8Array; width: number }): Parts {
  const [left, top, wide, tall] = sheet.cells[(sheet.marks as unknown as { film: { pictures: { parts: number } } }).film.pictures.parts], what = sheet.colours.white.map((colour, n) => n ? parseInt(colour.slice(5, 7), 16) : 0);
  return { wide, tall, bits: Uint8Array.from({ length: wide * tall }, (_, i) => what[numbers[(top + Math.floor(i / wide)) * width + left + i % wide]]) };
}
/** Where a dot of the window lies on the board: squares from the left and from above, with the share inside the square, written into `at`. False: beside the board. */
export type Place = (x: number, y: number, at: [column: number, row: number]) => boolean;
/** The square on which somebody lands gives by one dot, for two drawings from `at` on. */
export interface Sink { column: number; row: number; at: number }

interface Piece { dots: Int32Array; source?: Uint8Array; high(step: readonly number[]): (p: number) => number; walls: readonly number[]; thick: number }
/** Halves go to the even number, as in the recipe. */
const even = (v: number) => { const low = Math.floor(v), rest = v - low; return rest < .5 ? low : rest > .5 ? low + 1 : low % 2 ? low + 1 : low; };

export class QuakeGround {
  /** The map of now, row for row from below, as a texture lies. */
  readonly codes: Uint8Array<ArrayBuffer>;
  private readonly map: Uint8Array; private readonly round: { piece: Piece; after: boolean }[] = []; private readonly slabs: { back: Piece[]; front: Piece[]; shards: Piece[] } = { back: [], front: [], shards: [] };
  private middle = new Int32Array(); private readonly veins: { p: number; far: number }[] = []; private readonly sinks: { piece: Piece; at: number }[] = [];
  private now = -1; private readonly work: Iterator<void>; private cut = false;
  /** `column`, `row`: the square that breaks. `deep`: it is a dark one. `free`: nobody stands on it; under a figure the stone only cracks. */
  constructor(readonly wide: number, readonly tall: number, place: Place, parts: Parts, column: number, row: number, deep: boolean, private readonly free: boolean, sinks: readonly Sink[] = []) {
    this.codes = new Uint8Array(wide * tall); this.map = new Uint8Array(wide * tall); this.work = this.cutting(place, parts, column, row, deep, sinks);
  }
  /** Cuts the stone for so many ms: a slow phone does it in slices while the card still flies. True: it is ready. */
  prepare(ms = Infinity): boolean { const end = performance.now() + ms; while (!this.cut) { this.cut = !!this.work.next().done; if (performance.now() > end) break; } return this.cut; }
  private *cutting(place: Place, parts: Parts, column: number, row: number, deep: boolean, sinks: readonly Sink[]): Generator<void, void> {
    const { wide, tall, free } = this;
    const tiles: (number[] | undefined)[] = [], bits = new Uint8Array(wide * tall), at: [number, number] = [0, 0], key = (c: number, r: number) => (r - row + 2) * 5 + c - column + 2;
    // Column for column, so each piece already has its dots in the order in which it is lifted.
    for (let x = 0; x < wide; x++) { if (x % 8 === 7) yield; for (let y = 0; y < tall; y++) {
      if (!place(x, y, at)) continue; const c = Math.floor(at[0]), r = Math.floor(at[1]); if (Math.abs(c - column) > 2 || Math.abs(r - row) > 2) continue;
      const p = y * wide + x; (tiles[key(c, r)] ??= []).push(p);
      if (c === column && r === row) bits[p] = parts.bits[Math.min(parts.tall - 1, Math.floor((at[1] - r) * parts.tall)) * parts.wide + Math.min(parts.wide - 1, Math.floor((at[0] - c) * parts.wide))];
    } }
    yield; const own = tiles[key(column, row)] ?? []; this.middle = Int32Array.from(own);
    let left = Infinity, right = 0, top = Infinity, foot = 0; for (const p of own) { const x = p % wide, y = (p - x) / wide; left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); foot = Math.max(foot, y); }
    const mx = left + MIDDLE[0] * (right - left), my = top + MIDDLE[1] * (foot - top), tone = (dark: boolean) => dark ? WALLS.deep : WALLS.pale;
    /** 1 at the edge next to the middle, 0 at the far edge, flat like a slab. */
    const plane = (dots: readonly number[], dx: number, dy: number) => {
      const long = Math.hypot(dx, dy) || 1, way = (p: number) => ((p % wide) * dx + Math.floor(p / wide) * dy) / long; let from = Infinity, to = -Infinity;
      for (const p of dots) { const v = way(p); from = Math.min(from, v); to = Math.max(to, v); } return (p: number) => 1 - (way(p) - from) / (to - from || 1);
    };
    for (let dr = -1; dr < 2; dr++) for (let dc = -1; dc < 2; dc++) {
      yield; const dots = tiles[key(column + dc, row + dr)]; if (!dots || !dr && !dc) continue; const near = plane(dots, dc, dr);
      this.round.push({ after: dr > 0 || !dr && dc > 0, piece: { dots: Int32Array.from(dots), walls: tone(deep === !((dr + dc) % 2)), thick: 9, high: ([, , , a = 0, b = 0]) => p => a + (b - a) * (1 - near(p)) } });
    }
    for (const { column: c, row: r, at: when } of sinks) { const dots = Math.abs(c - column) < 3 && Math.abs(r - row) < 3 && tiles[key(c, r)]; if (dots) this.sinks.push({ at: when, piece: { dots: Int32Array.from(dots), walls: tone(deep === !((c - column + r - row) % 2)), thick: 9, high: () => () => -1 } }); }
    for (const p of own) if (bits[p] & VEIN) this.veins.push({ p, far: Math.hypot(p % wide - mx, (Math.floor(p / wide) - my) * 1.12) * DRAWN / (right - left) });
    if (!free) return; yield;
    const size = wide * tall, here = new Uint8Array(size), set = new Uint8Array(size), inner = new Uint8Array(size); for (const p of own) here[p] = 1; const rim = (p: number) => { for (let dy = -1; dy < 2; dy++) for (let dx = -1; dx < 2; dx++) if (!here[p + dy * wide + dx]) return true; return false; };
    /** A broken piece: one dot smaller, light on its back and its left edge, dark on its right edge. */
    const edged = (is: (bit: number) => boolean) => {
      const all = own.filter(p => is(bits[p])); for (const p of all) set[p] = 1;
      const dots = all.filter(p => set[p - 1] && set[p + 1] && set[p - wide] && set[p + wide] || rim(p)); for (const p of dots) inner[p] = 1;
      const source = Uint8Array.from(dots, p => !inner[p - wide] || !inner[p - 1] ? LIT : !inner[p + 1] ? SHADED : 0); for (const p of all) set[p] = inner[p] = 0; return { all, dots: Int32Array.from(dots), source };
    };
    for (let n = 1; n < 6; n++) {
      yield; const { all, dots, source } = edged(bit => (bit & SLAB) === n); if (!all.length) continue;
      const x = all.reduce((sum, p) => sum + p % wide, 0) / all.length - mx, y = all.reduce((sum, p) => sum + Math.floor(p / wide), 0) / all.length - my, near = plane(all, x, y), side = y < 0 ? this.slabs.back : this.slabs.front, more = side.length % 2 * (y < 0 ? 2 : -2);
      side.push({ dots, source, walls: tone(deep), thick: 9, high: ([, , tipped = 0]) => p => near(p) * (tipped + more) });
    }
    for (const [bit, part] of [[SHARDS[1], .55], [SHARDS[0], 1]]) { yield; const { dots, source } = edged(b => (b & bit) > 0); this.slabs.shards.push({ dots, source, walls: tone(deep), thick: 26, high: ([, core = 0]) => () => core * part }); }
  }

  /** The drawing of this moment. False: it is the one of before. */
  at(ms: number): boolean {
    this.prepare(); const i = Math.min(STEPS.length, Math.max(0, Math.floor(ms / STEP + 1e-3))); if (i === this.now) return false; this.now = i; const { map, codes, wide, tall } = this; map.fill(0);
    const step = STEPS[i]; if (step) {
      const [crack, core = 0, tipped = 0, near = 0, far = 0] = step, broken = this.free && (core > 0 || tipped > 0), jump = near !== 0 || far !== 0, sunk = this.sinks.filter(s => i === s.at || i === s.at + 1);
      if (jump) for (const { piece } of this.round) this.fill(piece.dots); for (const { piece } of sunk) this.fill(piece.dots); if (broken) this.fill(this.middle);
      const lift = (piece: Piece) => this.lift(piece, piece.high(step));
      if (jump) for (const { piece, after } of this.round) if (!after) lift(piece);
      if (broken) { this.slabs.back.forEach(lift); if (core) this.slabs.shards.forEach(lift); this.slabs.front.forEach(lift); }
      else { const reach = 8 + 36 * (this.free || !core ? crack : 1); if (crack || core) for (const { p, far: d } of this.veins) if (d < reach) map[p] = CRACK; }
      if (jump) for (const { piece, after } of this.round) if (after) lift(piece); for (const { piece } of sunk) lift(piece);
    }
    for (let y = 0; y < tall; y++) codes.set(map.subarray(y * wide, (y + 1) * wide), (tall - 1 - y) * wide); return true;
  }
  /** What lies open under the raised stone. */
  private fill(dots: Int32Array) { for (const p of dots) this.map[p] = GAP; }
  /** The dots of a piece rise. A slope that is stretched repeats its own dots. Under the front edge one sees the stone in three calm tones. */
  private lift({ dots, source, walls, thick }: Piece, high: (p: number) => number) {
    const { map, wide, tall } = this, put = (y: number, p: number, from: number, n?: number) => { const x = p % wide; if (y >= 0 && y < tall) map[y * wide + x] = n || (from === y ? 0 : LIFT + from - y); };
    for (let first = 0; first < dots.length;) {
      let end = first; while (end + 1 < dots.length && dots[end + 1] === dots[end] + wide) end++;
      const front = dots[end], y = Math.floor(front / wide), k = even(high(front)); for (let j = 1; j <= Math.min(k, thick); j++) put(y - k + j, front, 0, walls[j <= 1 ? 0 : j === thick ? 2 : 1]);
      let last = NaN; for (let i = first; i <= end; i++) { const p = dots[i], from = Math.floor(p / wide), to = from - even(high(p)); for (let gap = last + 1; gap < to; gap++) put(gap, p, from, source?.[i]); put(to, p, from, source?.[i]); last = to; }
      first = end + 1;
    }
  }
}

type Tone = readonly [red: number, green: number, blue: number];
/** The dark and the light squares of the board of the film, on the average, and its ten tones. */
const SKY = { deep: [107, 126, 149] as Tone, pale: [206, 210, 195] as Tone }, INKS: readonly (readonly [of: 'deep' | 'pale', tone: Tone])[] = [
  ['deep', [27, 34, 66]], ['deep', [52, 66, 108]], ['deep', [86, 106, 146]], ['deep', [186, 210, 226]], ['deep', [104, 128, 164]], ['deep', [74, 94, 134]], ['deep', [44, 58, 96]], ['pale', [186, 190, 176]], ['pale', [140, 146, 142]], ['pale', [84, 92, 108]]];
/** The ten tones for a board: each keeps its distance from the stone of its own square. `dark`: a dark square breaks, as in the film. The edges of a light one are of the light stone. */
export const quakeInks = (deep: Tone, pale: Tone, dark = true): Tone[] => {
  const inks = INKS.map(([of, tone]) => tone.map((v, i) => Math.min(255, Math.round(v * (of === 'deep' ? deep : pale)[i] / SKY[of][i]))) as unknown as Tone);
  if (!dark) { inks[SHADED - 1] = inks[WALLS.pale[1] - 1]; inks[LIT - 1] = pale.map(v => Math.min(255, Math.round(v * 1.14))) as unknown as Tone; } return inks;
};
/** The stones that fly are of the board too: the five colours of their drawings, for this board. The dust keeps its own. */
export const quakeStones = (deep: Tone, pale: Tone, dark = true): Readonly<Record<string, string>> => Object.fromEntries(([[27, 34, 66], [44, 58, 96], [124, 148, 180], [150, 172, 200], [186, 210, 226]] as Tone[]).map((tone, n) => {
  const hex = (of: Tone) => '#' + of.map(v => Math.min(255, Math.round(v)).toString(16).padStart(2, '0')).join(''); return [hex(tone), hex(tone.map((v, i) => v * (dark || n < 2 ? deep : pale)[i] / SKY.deep[i] * (dark || n < 2 ? 1 : .86)) as unknown as Tone)];
}));
/** The dark and the light squares of a painted board, on the average: every 151st dot, one half of them for each. */
export function squareTones({ data }: { data: Uint8Array }): { deep: Tone; pale: Tone } {
  const dots: Tone[] = []; for (let p = 0; p + 3 < data.length; p += 604) if (data[p + 3] > 127) dots.push([data[p], data[p + 1], data[p + 2]]);
  const light = ([r, g, b]: Tone) => .299 * r + .587 * g + .114 * b; dots.sort((a, b) => light(a) - light(b)); const mean = (part: readonly Tone[]) => [0, 1, 2].map(i => part.reduce((sum, dot) => sum + dot[i], 0) / (part.length || 1)) as unknown as Tone;
  return { deep: mean(dots.slice(0, dots.length >> 1)), pale: mean(dots.slice(dots.length >> 1)) };
}
