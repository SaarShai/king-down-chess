import type { MatchFit } from './fit';
import type { SceneGrid } from './scenery';
import type { LandName } from './pick';

/** The studio laptop plates are 1440 by 900 dots. Their grid is the lower
 * 718 by 937 board at (361, -34). Keep that grid for the camera, marks,
 * lettering and live pieces. Only the scenery needs the full window. */
export const LAPTOP = { width: 1440, height: 900, left: 361, top: -34, lift: 12 } as const;
export interface Panorama { edge: CanvasImageSource; mantle: HTMLImageElement }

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
export function margins(grid: SceneGrid, box: Pick<DOMRect, 'x' | 'y'>, width: number, height: number) {
  const { x, y, cols, rows, dot } = grid;
  const left = box.x + x, top = box.y + y;
  return {
    across: Math.ceil(Math.max(left / dot, (width - left) / dot - cols, 0)),
    above: Math.ceil(Math.max(top / dot, (height - top) / dot - rows, 0)),
  };
}

interface Change {
  frame: HTMLCanvasElement;
  next: CanvasImageSource;
  when: Float32Array;
  progress: number;
}

/** Sample the full panorama once. Keep the horizon level, the clock round
 * and the towers in view when the window is wider than the painting.
 * During a win the changing part of the rim comes from the board camera. */
export function drawWide(g: CanvasRenderingContext2D, view: CanvasImageSource, edge: CanvasImageSource, change?: Change, grid?: SceneGrid): void {
  const { width, height } = g.canvas;
  g.imageSmoothingEnabled = false;
  const scale = Math.max(width / LAPTOP.width, height / LAPTOP.height);
  const span = Math.round(LAPTOP.width * scale), side = LAPTOP.left;
  g.drawImage(view, Math.round((width - span) / 2), 0, span, Math.round(LAPTOP.height * scale));
  // Only the rim follows the board camera.
  const sx = grid ? grid.cols / 718 : 1, sy = grid ? grid.rows / 937 : 1;
  if (grid) { g.save(); g.scale(sx, sy); }
  const dx = (width / sx - 718) / 2, dy = (height / sy - 937) / 2;
  if (!change) {
    g.drawImage(edge, dx - side, dy - LAPTOP.top);
    if (grid) g.restore();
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
  if (grid) g.restore();
}
