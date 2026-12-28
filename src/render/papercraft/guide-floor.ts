import { drawRoute, type RouteInk } from '../lands/route';
import { LIFT, type Dot } from '../lands/signs';

/** One run of a mark, in CSS pixels from the lower left of the canvas. */
export interface FloorRow { x: number; y: number; w: number; h: number; ink: RouteInk | 'wash' }

type Point = { x: number; y: number };
/** Stop two dots before the edge the route enters, including the raised back of a held stone.
 * Use the projected sides, since a file near the edge of the board leans towards the centre. */
export function floorArrow(rows: FloorRow[], a: Point, b: Point, corners: Point[], held: boolean, origin: Point, dot: number) {
  const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
  if (!dot || !length) return;
  const quad = corners.map(p => ({ x: p.x, y: p.y - (held && p.y < b.y ? LIFT * dot : 0) }));
  let stop = 1;
  quad.forEach((p, i) => {
    const q = quad[(i + 1) % 4], x = q.x - p.x, y = q.y - p.y;
    const cross = dx * y - dy * x;
    if (!cross) return;
    const t = ((p.x - a.x) * y - (p.y - a.y) * x) / cross;
    const side = ((p.x - a.x) * dy - (p.y - a.y) * dx) / cross;
    if (side >= 0 && side <= 1 && t >= 0) stop = Math.min(stop, t);
  });
  stop -= 2 * dot / length;
  if (stop <= 0) return;
  const at = (t: number): Dot => [Math.floor((a.x - origin.x + t * dx) / dot), Math.floor((a.y - origin.y + t * dy) / dot)];
  drawRoute(at(0), at(stop), (x, y, w, h, ink) => rows.push({ x: x * dot, y: -(y + h) * dot, w: w * dot, h: h * dot, ink }));
}
/** The boards that draw the arrow of a move and the frame where it ends themselves, on the floor (PixelRoute.ts). As a part of the page they lie over the faces of the figures.
 * `view`: the size of the canvas at rest. No row: they are gone. */
export const guideFloor = new WeakMap<Element, (rows: readonly FloorRow[], view: { width: number; height: number }) => void>();
