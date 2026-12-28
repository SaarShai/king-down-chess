// How a king wins or loses, as an approved film of his own (sheets/end, tools/film-sheets.mjs --rows). It stands in a file beside his sheet: both together
// are over the limit of one sheet. A king without one, and a match in which it did not come, keep the ending of today.
import { Track, type FilmMarks } from './films';
import type { CastPose, CastSheet } from './clips';

export type EndingKind = 'win' | 'lose';
/** The files of one king. A match asks for the ones of its own two kings, after everything else. */
export const endingNames = (king: string): readonly string[] => /^king-/.test(king) ? [`end/${king}-win`, `end/${king}-lose`] : [];

/** Something beside him has a shade of its own: its middle and its line on the ground from his foot, and how wide it is. */
export type Shade = readonly [x: number, y: number, wide: number];
interface EndingMarks extends FilmMarks { moments?: Readonly<Record<string, unknown>>; more?: readonly (readonly [at: number, ...shades: Shade[]])[] }

export class Ending {
  private readonly track: Track;
  /** ms. */ readonly end: number;
  /** The moment when a beaten king is on the ground. */ readonly down: number;
  constructor(sheet: CastSheet) {
    this.track = new Track(sheet, 'a'); this.end = this.track.end;
    const { down } = (this.track.marks as EndingMarks).moments ?? {}; this.down = typeof down === 'number' ? down : this.end;
  }
  /** His drawing at a moment. Before the first and after the last one he keeps it. */
  pose(ms: number): CastPose & { under: number } {
    const spot = this.track.place(Math.max(0, Math.min(ms, this.end - .02)), 76, 0, 76);
    return { cell: spot.cell, x: spot.x, y: spot.y, near: 0, on: 0, white: false, gone: 0, wide: spot.wide, under: spot.floorX - spot.x };
  }
  /** The shades of the things beside him: a crown that fell. */
  shades(ms: number): readonly Shade[] {
    let now: readonly Shade[] = []; for (const [at, ...shades] of (this.track.marks as EndingMarks).more ?? []) if (at <= ms + 1e-6) now = shades; else break;
    return now;
  }
}

/** Such a shade as the painters drew it: half its height in each column, from the edge to the middle, for a width of 7 to 15 dots. Its middle lies one dot over its line. */
const OVALS = [[2, 3, 4, 4], [2, 3, 3, 4, 4], [1, 2, 3, 4, 4, 4], [1, 2, 3, 3, 4, 4, 4], [1, 2, 3, 3, 4, 4, 4, 4]] as const;
export const oval = (wide: number): readonly number[] => { const half = OVALS[Math.max(0, Math.min(4, (wide >> 1) - 3))]; return [...half, ...half.slice(0, -1).reverse()]; };
