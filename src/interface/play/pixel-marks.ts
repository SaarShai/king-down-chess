import { guideBounds, paperBlock, stillRect, type Point } from './board-cursor';

/** The block grid of the pixel board: the side of a block, one of its corners and the thickness of a line in blocks. */
export type Grid = Point & { grain: number; line: number };

/** One block of a mark: the whole number of board blocks that is nearest to one pixel of a figure, a 44th of a square.
 * In single board blocks an arrow has no visible steps and looks smooth. 0 on the paper board. */
export const markBlock = (unit: number, block = paperBlock()): number => block && block * Math.max(1, Math.round(unit / 44 / block));

/** Strokes in whole blocks of the board, as SVG path data. */
export function blocks(strokes: readonly (readonly [Point, Point])[], wide: number, grid: Omit<Grid, 'line'>): string {
  return blockRows(strokes, wide, grid).map(({ x, y, w, h }) => `M${x} ${y}h${w}v${h}H${x}z`).join('');
}
/** The same as rectangles, one for each row. A disc is a stroke of no length. Each stroke
 * is convex, so every row of blocks is one run. `wide` is the full width in whole blocks. */
export function blockRows(strokes: readonly (readonly [Point, Point])[], wide: number, { grain, x, y }: Omit<Grid, 'line'>): { x: number; y: number; w: number; h: number }[] {
  // The brush: the first and last block of each of its rows.
  const shift = Math.floor(wide / 2), middle = (wide - 1) / 2, brush = Array.from({ length: wide }, (_, i) => {
    const half = Math.sqrt(wide * wide / 4 - (i - middle) ** 2);
    return [Math.ceil(middle - half) - shift, Math.floor(middle + half) - shift] as const;
  });
  const all: { x: number; y: number; w: number; h: number }[] = [];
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
    for (const [row, [from, to]] of rows) all.push({ x: at(from, x), y: at(row, y), w: at(to - from + 1), h: at(1) });
  }
  return all;
}

/** The inside of a square on the screen, one run for each row of blocks. `points`: its corners in order. */
export function squareRows(points: readonly Point[], { grain, x, y }: Omit<Grid, 'line'>): { x: number; y: number; w: number; h: number }[] {
  const ys = points.map(p => p.y), first = Math.round((Math.min(...ys) - y) / grain), end = Math.round((Math.max(...ys) - y) / grain);
  return Array.from({ length: Math.max(0, end - first) }, (_, i) => {
    const middle = y + (first + i + .5) * grain, cuts = points.flatMap((p, j) => { const q = points[(j + 1) % points.length]; return (p.y > middle) === (q.y > middle) ? [] : [p.x + (q.x - p.x) * (middle - p.y) / (q.y - p.y)]; });
    const left = Math.round((Math.min(...cuts) - x) / grain), right = Math.round((Math.max(...cuts) - x) / grain);
    return { x: x + left * grain, y: y + (first + i) * grain, w: (right - left) * grain, h: grain };
  }).filter(({ w }) => w > 0 && Number.isFinite(w));
}

/** An exercise's curved arrow in blocks of the board: dots, and the whole line for a chosen route. The smooth paths
 * stay in the group for their length and their states; CSS hides them. The paper board gets nothing. */
export function blockArrow(group: SVGGElement, board: HTMLElement, at: (t: number) => Point, head: readonly (readonly [Point, Point])[]) {
  const canvas = board.querySelector('[data-engine=papercraft] canvas'), bounds = canvas && guideBounds.get(canvas), box = stillRect(board), grain = markBlock(box.width / 8);
  if (!grain || !bounds) return;
  const grid = { grain, x: bounds.canvas.left - box.left, y: bounds.canvas.bottom - box.top };
  const points = Array.from({ length: 65 }, (_, i) => at(i / 64)), line = points.slice(1).map((p, i) => [points[i], p] as const);
  const wide = Math.max(1, Math.round(box.width / 8 * .05 / grain)), gap = Math.max(wide * 2.6, wide + 4) * grain, dots: [Point, Point][] = [];
  let run = gap;
  for (const [a, b] of line) if ((run += Math.hypot(b.x - a.x, b.y - a.y)) >= gap) { dots.push([b, b]); run = 0; }
  const add = (strokes: readonly (readonly [Point, Point])[], thick: number, name: string) => {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('class', 'guide-px ' + name); path.setAttribute('d', blocks(strokes, thick, grid)); group.append(path);
  };
  group.dataset.blocks = '';
  add([...dots, ...head], wide + 2, 'guide-edge px-dots'); add([...dots, ...head], wide, 'px-dots');
  add([...line, ...head], wide + 2, 'guide-edge px-line'); add([...line, ...head], wide, 'px-line');
}
