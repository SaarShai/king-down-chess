// The Firewall of the look with the sword (`bar=sword`). First the arches of the approved film close over each piece. They fall, and the three low flames of the approved sign grow out of them and stay for as long as the state holds.
// The fire throws light: a drawn pool on the stone, and warm dots on the side of a piece that is open to the flames. Every light has a few flat steps, and changes only with the drawing of its fire.
// The drawings are packed by tools/pack-fire.py. Without the switch nothing here is drawn.
import { swordAsked } from '../lands/bar-asked';
import type { Body, PixelLayers, PixelPowers, Spot } from './PixelPowers';

/** A fire and its place: `ms` since it started, `free` since it ended (or -1). */
export interface Fire { body: Body; ms: number; free: number }
export const fireAsked = () => swordAsked();
/** When the arches are closed, when they fall, and when only the quiet flames are left. */
const UP = [0, 13, 26, 43, 60, 76], CLOSED = 93, DRAWING = 40, DOWN = [1093, 1126, 1155, 1184, 1213, 1241, 1268], LOW = 1293, GROW = [1126, 1330] as const;
export const FIRE_MS = 1400;
/** The quiet flames are so many rows high. */
const ROWS = 20;
const last = (ages: readonly number[], ms: number) => Math.max(0, ages.filter(age => ms >= age).length - 1);
/** A skip lets the arches fall at once: they do not vanish. */
export const falling = (ms: number) => Math.max(ms, DOWN[0]);

/** The arch over one piece. It returns how many rows of the quiet flames stand already, all of them later on. */
export function archOn(layers: PixelLayers, at: Spot, floor: Spot, left: boolean, ms: number): number {
  if (ms < LOW) {
    const back = layers.near(at, -1), turn = Math.floor((ms - CLOSED) / DRAWING);
    back.stamp(ms < CLOSED ? `fire-up-${last(UP, ms)}` : ms < DOWN[0] ? `fire-arch-${turn % 6}` : `fire-down-${last(DOWN, ms)}`, 0, 0, left);
    // Fire runs in over the stone, and a thin line of it stays between the feet of the arch.
    if (ms < 65) layers.floor(floor).stamp(`fire-run-${last([0, 17, 35, 52], ms)}`, 0, 0, left);
    if (ms >= 19 && ms < DOWN[5]) layers.floor(floor).stamp(`fire-line-${ms < 47 ? 0 : ms < 83 ? 1 : ms < 215 ? 2 : ms < 1108 ? 1 : ms < 1201 ? 0 : 3}`, 0, 0, left);
  }
  return ms < GROW[0] ? 0 : Math.min(ROWS, Math.ceil((ms - GROW[0]) / (GROW[1] - GROW[0]) * 5) * 4);
}

/** A fire changes at every second beat, and its neighbour at the beat between: the board never flickers as one. */
export const turnAt = (p: PixelPowers, square: number) => p.turn + ((square & 7) + (square >> 3) & 1) >> 1;
/** Which of its drawings the light on this square shows now. Neighbours never show the same one. */
const turnOf = (p: PixelPowers, square: number) => (square & 7) + (square >> 3) * 2 + turnAt(p, square);
/** The light on the stone, below every flame and every sign that stands on it. */
export function lightStones(p: PixelPowers, layers: PixelLayers, fires: readonly Fire[], place: (body: Body) => Spot): void {
  for (const { body, ms, free } of fires) {
    const high = [1, 2, 2, 1, 0, 0][Math.max(0, Math.floor((ms - CLOSED) / DRAWING)) % 6];
    const key = free >= 0 ? free < 180 ? 'last' : '' : ms < UP[3] ? 'low' : ms < CLOSED ? 'mid' : ms < DOWN[1] ? `high-${high}` : ms < DOWN[3] ? 'mid' : turnOf(p, body.square) % 3;
    if (key !== '') layers.floor(place(body)).shine(`fire-light-${key}`, body.foot.w < 0);
  }
}
/** How high the light climbs on a piece in its fire, and its strongest step. */
function heat(ms: number, free: number, slow: number): readonly [rows: number, power: number] {
  if (free >= 0) return [free < 180 ? 8 : 0, 1];
  if (ms < CLOSED) return ([[2, 1], [9, 2], [20, 2], [38, 3], [55, 3], [62, 4]] as const)[last(UP, ms)];
  return ms < DOWN[1] ? [63, 4] : ms < DOWN[2] ? [49, 3] : ms < DOWN[3] ? [32, 3] : ms < DOWN[4] ? [28, 2] : [slow % 2 ? 31 : 27, 2];
}
const LEFT = 1, RIGHT = 2, ABOVE = 4;
/** The light on the pieces: on both sides of who stands in the fire, on the near side of who stands beside it, and on the head of who stands before it. */
const warmed = new WeakMap<PixelPowers, Set<Body>>();
export function lightBodies(p: PixelPowers, fires: readonly Fire[]): void {
  const lit = new Map<Body, { sides: number; rows: number; power: number }>(), way = p.stage.scene.flipped ? -1 : 1, inside = new Set(fires.map(f => f.body));
  const add = (body: Body | undefined, side: number, rows: number, power: number) => {
    if (!body || body.taken || !body.cardMesh.visible || !body.foot.z || rows <= 0) return;
    const now = lit.get(body); lit.set(body, { sides: (now?.sides ?? 0) | side, rows: Math.max(now?.rows ?? 0, rows), power: Math.max(now?.power ?? 0, power) });
  };
  for (const { body, ms, free } of fires) {
    const { square } = body, [rows, power] = heat(ms, free, turnOf(p, square)), file = square & 7, far = power > 2 ? power - 1 : power;
    add(body, LEFT | RIGHT, rows, power);
    for (const dx of [-1, 1]) if (file + dx >= 0 && file + dx < 8) { const other = p.at(square + dx); if (other && !inside.has(other)) add(other, dx * way > 0 ? LEFT : RIGHT, Math.round(rows * .7), far); }
    const before = square - 8 * way, other = before >= 0 && before < 64 ? p.at(before) : undefined;
    if (other && !inside.has(other)) add(other, ABOVE, 12, far);
  }
  for (const [body, { sides, rows, power }] of lit) body.warm?.(sides, rows, power);
  for (const body of warmed.get(p) ?? []) if (!lit.has(body)) body.warm?.(0, 1, 0);
  warmed.set(p, new Set(lit.keys()));
}
