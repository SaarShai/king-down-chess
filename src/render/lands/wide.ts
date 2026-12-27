import type { MatchFit } from './fit';
import type { LandName } from './pick';

/** The studio laptop plates are 1440 by 900 dots. Their grid is the lower
 * 718 by 937 board at (361, -34). Keep that grid for the camera, marks,
 * lettering and live pieces. Only the scenery needs the full window. */
export const LAPTOP = { width: 1440, height: 900, left: 361, top: -34, lift: 12 } as const;
export interface Panorama { edge: HTMLImageElement; mantle: HTMLImageElement }

/** Position of each moving portrait in the studio laptop plate. Its left
 * shoulder extends past the edge of the window picture. */
const SEATS: Record<LandName, readonly [number, number]> = {
  earth: [355, -4], flame: [344, -9], frost: [346, -3],
  shadow: [353, -3], sky: [309, -4], spirit: [357, -1],
};
export function wideSeat(name: LandName): readonly [number, number] {
  const [x, y] = SEATS[name];
  // Leave the rank number clear of the fingers on the corner post.
  return [x - LAPTOP.left, y - LAPTOP.top - LAPTOP.lift];
}

export function wideFit(width: number, height: number, dpr: number): MatchFit | undefined {
  const full = height / 937, whole = Math.floor(full * dpr + .001) / dpr;
  const dot = whole >= .97 * full ? whole : full;
  if (694.306 * dot < 501) return;
  const snap = (n: number) => Math.round(n * dpr) / dpr;
  const x = snap((width - 718 * dot) / 2), y = snap((height - 937 * dot) / 2);
  return { cols: 718, rows: 937, x, y, dot, top: y + 105.22 * dot, board: 694.306 * dot,
    lower: { x, y, dot }, horizon: 175, wide: true };
}

/** Extra dots on each side of the camera. Include both insets on a screen
 * with a safe area. Use the same dot count on both sides to keep the axis. */
export function margins(fit: MatchFit, box: DOMRect) {
  const { x, y, dot } = fit;
  return { across: Math.ceil((x + Math.abs(box.x) + 1) / dot), above: Math.ceil((y + Math.abs(box.y) + 1) / dot) };
}

interface Change {
  frame: HTMLCanvasElement;
  next: HTMLImageElement;
  when: Float32Array;
  progress: number;
}

/** Keep the two outer landscapes at their painted width. A wider window
 * opens the distant view behind the board, leaving the towers and moon
 * at their original scale. A narrow one only crops the outer edges.
 * During a win the changing part of the rim comes from the board camera. */
export function drawWide(g: CanvasRenderingContext2D, view: CanvasImageSource, edge: HTMLImageElement, change?: Change): void {
  const { width, height } = g.canvas;
  const dx = (width - 718) / 2, dy = (height - 937) / 2;
  g.imageSmoothingEnabled = false;
  const extra = Math.max(0, width - LAPTOP.width), side = LAPTOP.left;
  const start = (width - LAPTOP.width - extra) / 2;
  for (const [from, to, size, grow] of [[0, start, side, 0], [side, start + side, 718, extra], [side + 718, start + side + 718 + extra, side, 0]]) {
    g.drawImage(view, from, 0, size, LAPTOP.height, to, 0, size + grow, height);
  }
  if (!change) {
    g.drawImage(edge, dx - side, dy - LAPTOP.top);
    return;
  }
  // The studio chains and branches reach past the 718-dot frame. Let each
  // row change with the adjoining pixel of the board's moving edge.
  g.drawImage(change.frame, dx, dy);
  for (const [x, column] of [[0, 0], [side + 718, 717]]) {
    const rim = (row: number) => change.when[(row - LAPTOP.top) * 718 + column] < change.progress ? change.next : edge;
    for (let y = 0; y < LAPTOP.height;) {
      const source = rim(y), from = y++;
      while (y < LAPTOP.height && rim(y) === source) y++;
      g.drawImage(source, x, from, side, y - from, dx - side + x, dy - LAPTOP.top + from, side, y - from);
    }
  }
}
