// The approved films of the cards and the powers on the stone board. The film says who is where at each moment (pixel/cast/card-films.ts), and PixelMeet
// shows the figures. Here is the scene round them: the board brings the pieces to their squares meanwhile, and the light, wind and stones are drawn.
import { QUAKE_OVER } from '../pixel/cast/quake-ground';
import type { Blocks } from '../pixel/cast/load';
import type { PixelInk } from './PixelInk';
import type { Filmed, PixelPowers, Quake, Spot } from './PixelPowers';
import type { Scene } from './PixelScenes';

const STRAIGHT = { x: 0, z: 0 }, even = (u: number) => u;
const layer = (p: PixelPowers, at: Spot, order: number) => !order ? p.layers.floor(at) : order === 1 ? p.layers.near(at, 2) : p.layers.order(at, order);
/** A colour with eight digits is half clear. */
const lay = (ink: PixelInk, blocks: Blocks, x: number, y: number, left: boolean) => { for (const [bx, by, w, h, colour] of blocks) ink.block(x + (left ? -bx - w : bx), y + by, w, h, colour.slice(0, 7), colour.length > 7 ? parseInt(colour.slice(7), 16) / 255 : 1); };
export const filmed = ({ film, blocks, foot }: Filmed): Scene => ({
  life: Math.max(1, film.end - film.there),
  async fly({ cast, glide, piece, other, pace }) {
    piece.square = cast.to; if (other) other.square = cast.from;
    const go = (who: typeof piece, from: number, to: number) => glide(who, from, to, film.there * pace, 0, 0, STRAIGHT, even);
    await Promise.all([go(piece, cast.from, cast.to), other && go(other, cast.to, cast.from)]);
  },
  draw(c, p) {
    for (const { cell, order, on, x, y, left } of film.shows(c.t)) {
      const at = foot(on, c.t); if (at) lay(layer(p, at, order), blocks(cell), x, y, left);
    }
  },
});
/** The Earthquake: the stone of the board breaks (pixel/cast/quake-ground.ts), and dust and stones come out of it and from under each one who lands. */
export const shaken = (quake: Quake): Scene => ({
  life: Math.max(quake.film.end, QUAKE_OVER),
  draw(c, p) { p.stage.breaks?.(quake.broken, c.t); for (const { cell, order, on, x, y, left } of quake.film.shows(c.t)) for (const at of quake.feet(on)) lay(layer(p, at, order), quake.blocks(cell), x, y, left); },
});
