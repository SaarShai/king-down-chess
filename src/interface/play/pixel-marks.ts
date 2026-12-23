import type { Point } from './board-cursor';

/** The block grid of the pixel board: the side of a block and one of its corners. */
export type Grid = Point & { grain: number };

/** Strokes in whole blocks of the board, as SVG path data. A disc is a stroke of no length. Each stroke
 * is convex, so every row of blocks is one run. `wide` is the full width in blocks. */
export function blocks(strokes: readonly (readonly [Point, Point])[], wide: number, { grain, x, y }: Grid): string {
  const r = wide / 2, spans = Array.from({ length: 2 * Math.ceil(r) + 1 }, (_, i) => {
    const y = i - Math.ceil(r);
    return Math.abs(y) > r ? -1 : Math.floor(Math.sqrt(r * r - y * y));
  });
  let d = '';
  for (const [a, b] of strokes) {
    const column = (p: Point) => Math.floor((p.x - x) / grain), line = (p: Point) => Math.floor((p.y - y) / grain);
    const x0 = column(a), y0 = line(a), dx = column(b) - x0, dy = line(b) - y0;
    const steps = Math.max(Math.abs(dx), Math.abs(dy)), rows = new Map<number, [number, number]>();
    for (let i = 0; i <= steps; i++) {
      const t = steps && i / steps, left = x0 + Math.round(dx * t), top = y0 + Math.round(dy * t);
      spans.forEach((half, j) => {
        if (half < 0) return;
        const row = top + j - Math.ceil(r), run = rows.get(row);
        if (run) { run[0] = Math.min(run[0], left - half); run[1] = Math.max(run[1], left + half); } else rows.set(row, [left - half, left + half]);
      });
    }
    const at = (n: number, from = 0) => +(n * grain + from).toFixed(3);
    for (const [row, [from, to]] of rows) d += `M${at(from, x)} ${at(row, y)}h${at(to - from + 1)}v${at(1)}H${at(from, x)}z`;
  }
  return d;
}
