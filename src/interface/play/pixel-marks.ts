import type { Point } from './board-cursor';

/** The block grid of the pixel board: the side of a block, one of its corners and the thickness of a line in blocks. */
export type Grid = Point & { grain: number; line: number };

/** Strokes in whole blocks of the board, as SVG path data. A disc is a stroke of no length. Each stroke
 * is convex, so every row of blocks is one run. `wide` is the full width in whole blocks. */
export function blocks(strokes: readonly (readonly [Point, Point])[], wide: number, { grain, x, y }: Omit<Grid, 'line'>): string {
  // The brush: the first and last block of each of its rows.
  const shift = Math.floor(wide / 2), middle = (wide - 1) / 2, brush = Array.from({ length: wide }, (_, i) => {
    const half = Math.sqrt(wide * wide / 4 - (i - middle) ** 2);
    return [Math.ceil(middle - half) - shift, Math.floor(middle + half) - shift] as const;
  });
  let d = '';
  for (const [a, b] of strokes) {
    const column = (p: Point) => Math.floor((p.x - x) / grain), line = (p: Point) => Math.floor((p.y - y) / grain);
    const x0 = column(a), y0 = line(a), dx = column(b) - x0, dy = line(b) - y0;
    const steps = Math.max(Math.abs(dx), Math.abs(dy)), rows = new Map<number, [number, number]>();
    for (let i = 0; i <= steps; i++) {
      const t = steps && i / steps, left = x0 + Math.round(dx * t), top = y0 + Math.round(dy * t);
      brush.forEach(([from, to], j) => {
        const row = top + j - shift, run = rows.get(row);
        if (run) { run[0] = Math.min(run[0], left + from); run[1] = Math.max(run[1], left + to); } else rows.set(row, [left + from, left + to]);
      });
    }
    const at = (n: number, from = 0) => +(n * grain + from).toFixed(3);
    for (const [row, [from, to]] of rows) d += `M${at(from, x)} ${at(row, y)}h${at(to - from + 1)}v${at(1)}H${at(from, x)}z`;
  }
  return d;
}
