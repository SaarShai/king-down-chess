// The approved films of the cards and the powers on the board (sheets/card, tools/film-sheets.mjs --rows). A film is one act on one clock: the
// figure that moves, the one who changes places with it or stands under it, and the light, wind or stones round them. Each figure was drawn once, so a
// film plays only when that figure makes the move that was drawn. Everybody else keeps the movement of today. Lengths are dots, times ms at the normal pace.
import { Track, type FilmAct } from './films';
import type { CastSheet } from './clips';

/** What moves, for the choice of a film. `dx`, `dy`: squares to the right and up the screen. `over`: who stands on the squares between, and `at` what part of the way the first one is. */
export interface CardMove { id: string; index: number; by: string; other?: string; dx: number; dy: number; takes: number; over: readonly (string | undefined)[]; at?: number }
/** Which figure shows which clip: the one that moves (`a`, when nothing else is said), the one on the other square, the one between them. */
export interface CardChoice { name: string; me?: string; other?: string; under?: string }

/** The film of a card or a power. Undefined: this figure was not drawn, or not for this way. */
export function cardFilm({ id, index, by, other, dx, dy, takes, over, at = 0 }: CardMove): CardChoice | undefined {
  if (takes) return;
  // The Knight goes high behind, the Bishop low in front, whoever of them was sent.
  if (id === 'SkyLift' && (by === 'knight' && other === 'bishop' || by === 'bishop' && other === 'knight')) return { name: 'lift', me: by === 'knight' ? 'a' : 'bishop', other: by === 'knight' ? 'bishop' : 'a' };
  if (id === 'MercyHop' && by === 'king-spirit') return { name: 'mercy', under: over[0] === 'pawn' ? 'under' : undefined };
  // He runs along the row as a shadow. The tail of the shadow was drawn for a way to the side only.
  if (id === 'DarkSink' && by === 'king-shadow' && !dy && Math.abs(dx) > 1) return { name: 'darkness' };
  if (id === 'Haste' && by === 'queen') return !index && !dy && Math.abs(dx) === 1 ? { name: 'haste-1' } : index && !dx && dy === 2 ? { name: 'haste-2' } : undefined;
  // Her leap goes over any distance and in any direction (the painters' own rule), when she is high enough where the other one stands. The Pawn ducks when
  // she is above him: in the middle of two squares.
  if (id === 'Vault' && by === 'queen' && at > .3 && at < .7) return { name: 'hop-queen', under: over.length === 1 && over[0] === 'pawn' ? 'under' : undefined };
}
/** The films that a match can need: `powers` has the powers of its kings and the cards in its hands. */
export function cardNames(powers: ReadonlySet<string>, figures: ReadonlySet<string>): string[] {
  const needs: readonly (readonly [film: string, power: string, ...figures: string[]])[] = [
    ['hop-queen', 'Vault', 'queen'], ['lift', 'SkyLift', 'knight', 'bishop'], ['mercy', 'Mercy', 'king-spirit'], ['darkness', 'Darkness', 'king-shadow'], ['haste-1', 'Haste', 'queen'], ['haste-2', 'Haste', 'queen'], ['quake', 'EarthQuake']];
  return needs.filter(([, power, ...who]) => powers.has(power) && who.every(f => figures.has(f))).map(([film]) => `card/${film}`);
}

/** How far it goes on the screen: to the right, and up. */
export interface CardWay { x: number; up: number }
/** In the air she is before everybody; who goes past in front is before her too. */
export const rankOf = (clip: string): number => clip === 'a' ? 3.5 : 3.6;
/** A picture beside the figures: where it lies in the order of drawing (0: on the stone, under everybody; 1: just before whoever stands there), from when
 * to when, on whose foot: `from`, `to`, `over`, `king`, or the clip of a figure. */
type Show = readonly [cell: number, order: number, at: number, end: number, on: string, x: number, y: number];

/** Who is thrown in the film of the Earthquake. The Pawn falls back and looks at the break, the Bishop goes with his face away from it. */
export const THROWN: Readonly<Record<string, -1 | 1>> = { pawn: -1, bishop: 1 };

export class CardFilm {
  private readonly tracks = new Map<string, Track>(); private readonly list: readonly Show[];
  /** Now he stands on the square: the move is over, and what comes after it is his own. */ readonly there: number;
  /** Until here something of it shows. */ readonly end: number;
  /** `side`: 1 as it was drawn, -1 to the left. `lead`: the figure that moves. */
  constructor(readonly sheet: CastSheet, readonly side: number, lead = 'a') {
    for (const clip of Object.keys(sheet.clips)) this.tracks.set(clip, new Track(sheet, clip, true));
    this.list = (sheet.marks as { film?: { show?: readonly Show[] } }).film?.show ?? [];
    this.there = this.stands(lead); this.end = Math.max(...[...this.tracks.values()].map(t => t.end), ...this.list.map(s => s[3]));
  }
  /** From here on this figure stands on its square. */
  stands(clip: string): number { const { marks, end } = this.tracks.get(clip)!; return marks.there ?? marks.lands ?? end; }
  /** So long this figure has drawings of its own. */
  until(clip: string): number { return this.tracks.get(clip)!.end; }
  /** A figure at a moment, from its own first foot. `rank`: where it is drawn while it is in the air. */
  act(clip: string, t: number, way: CardWay, rank: number): FilmAct {
    // The shade of a figure at rest was measured one dot higher than the game lays it: it counts from there.
    const track = this.tracks.get(clip)!, { side } = this, { leaves = Infinity, lands = Infinity, floor } = track.marks, rest = floor?.[0][0] === 0 ? floor[0] : [0, 0, 0], flies = t >= leaves && t < lands, { cell, x, y, floorX, floorY, wide } = track.place(Math.max(0, Math.min(t, track.end - .02)), way.x * side, way.up, 76), line = this.straight(clip, cell, t, way);
    return { cell, x: Math.round(line ? x + (line.x - x) * line.steep : x) * side, y: Math.round(y), floorX: Math.round(line ? floorX - rest[1] + (line.floor - floorX + rest[1]) * line.steep : floorX - rest[1]) * side, floorY: Math.round(floorY - rest[2]), wide, face: side, gone: 0, rank: flies ? rank : 3 };
  }
  /** How far the middle of a drawing lies beside its foot. */
  private middle(cell: number): number { const [, , w, , pivot] = this.sheet.cells[cell]; return w / 2 - pivot; }
  /** The leap of the Queen was drawn to the side: she leans far out before she leaves the stone and lands behind her foot. On a way straight up or down the board that is a swing to the side and back. There the middle of every drawing keeps to her line, but for the few dots of an ordinary sway, and her shade with it. */
  private straight(clip: string, cell: number, t: number, way: CardWay): { x: number; floor: number; steep: number } | undefined {
    const steep = 1 - Math.min(1, Math.abs(way.x) / 76), { leaves, lands } = this.tracks.get(clip)!.marks; if (!steep || leaves === undefined || lands === undefined || !this.sheet.clips[clip].frames.some(f => Math.abs(this.middle(f[0])) > 10)) return undefined;
    const line = way.x * this.side * Math.max(0, Math.min(1, (t - leaves) / (lands - leaves))), middle = this.middle(cell), sway = Math.max(-4, Math.min(4, middle)); return { x: line + sway - middle, floor: line + sway, steep };
  }
  /** What lies beside the figures now. */
  *shows(t: number): Iterable<{ cell: number; order: number; on: string; x: number; y: number; left: boolean }> {
    for (const [cell, order, at, end, on, x, y] of this.list) if (t >= at - 1e-6 && t < end - 1e-6) yield { cell, order, on, x: x * this.side, y, left: this.side < 0 };
  }
}
