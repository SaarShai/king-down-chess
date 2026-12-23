import type { Point } from './board-cursor';

/** Strokes in whole art pixels, as SVG path data. A disc is a stroke of no length. Each stroke is
 * convex, so every row of blocks is one run. `wide` is the full width and `grain` the side of a block. */
export function blocks(strokes: readonly (readonly [Point, Point])[], wide: number, grain: number): string {
  const r = wide / grain / 2, spans = Array.from({ length: 2 * Math.ceil(r) + 1 }, (_, i) => {
    const y = i - Math.ceil(r);
    return Math.abs(y) > r ? -1 : Math.floor(Math.sqrt(r * r - y * y));
  });
  let d = '';
  for (const [a, b] of strokes) {
    const x0 = Math.round(a.x / grain), y0 = Math.round(a.y / grain), dx = Math.round(b.x / grain) - x0, dy = Math.round(b.y / grain) - y0;
    const steps = Math.max(Math.abs(dx), Math.abs(dy)), rows = new Map<number, [number, number]>();
    for (let i = 0; i <= steps; i++) {
      const t = steps && i / steps, x = x0 + Math.round(dx * t), y = y0 + Math.round(dy * t);
      spans.forEach((half, j) => {
        if (half < 0) return;
        const row = y + j - Math.ceil(r), run = rows.get(row);
        if (run) { run[0] = Math.min(run[0], x - half); run[1] = Math.max(run[1], x + half); } else rows.set(row, [x - half, x + half]);
      });
    }
    const at = (n: number) => +(n * grain).toFixed(3);
    for (const [y, [from, to]] of rows) d += `M${at(from)} ${at(y)}h${at(to - from + 1)}v${at(1)}H${at(from)}z`;
  }
  return d;
}
