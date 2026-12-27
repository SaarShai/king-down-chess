import type { Sheet } from './painted';
import type { Dot, Signs, Square } from './signs';
import type { FilmMarks, LookMarks } from './stone';

const rgb = (hex: string) => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16));
export const CORNER = { dark: '#342132', gold: '#ffd974', light: '#fff8d2', red: '#ff7042', inset: 5 } as const;
/** The three strokes of a corner: its dark edge, its colour, its light. Each has a width and a length in dots. */
export const STROKES = [['dark', 6, 14], ['ink', 4, 13], ['light', 1, 9]] as const;

/** The pens of the two drawings below, over a copy of the letters: a dot, a line of dots, and a thin colour over the stone. `cool`: how far the stone has lost its colour. */
function pens(letters: Sheet, squares: Sheet, cool = 0) {
  const { width, height } = letters, data = letters.data.slice();
  const put = (x: number, y: number, ink: readonly number[]) => { if (x < 0 || y < 0 || x >= width || y >= height) return; const i = (y * width + x) * 4; data[i] = ink[0]; data[i + 1] = ink[1]; data[i + 2] = ink[2]; data[i + 3] = 255; };
  const line = ([ax, ay]: Dot, [bx, by]: Dot, ink: readonly number[], wide: number) => { const n = Math.max(1, Math.abs(bx - ax), Math.abs(by - ay)), h = wide >> 1; for (let k = 0; k <= n; k++) { const x = Math.round(ax + (bx - ax) * k / n) - h, y = Math.round(ay + (by - ay) * k / n) - h; for (let v = 0; v < wide; v++) for (let u = 0; u < wide; u++) put(x + u, y + v, ink); } };
  const round = (points: readonly Dot[]) => points.map(([x, y]) => [Math.round(x), Math.round(y)] as const);
  const stone = (i: number, k: number) => { const d = squares.data, own = d[i + k]; if (!cool) return own; const grey = .299 * d[i] + .587 * d[i + 1] + .114 * d[i + 2]; return own + (((grey + (own - grey) * .39) * .835 * .855 + [16, 22, 38][k] * .145) - own) * cool; };
  const tint = (points: readonly Dot[], ink: readonly number[], part: number) => {
    const ys = points.map(p => p[1]); for (let y = Math.min(...ys); y < Math.max(...ys); y++) {
      const cuts: number[] = []; points.forEach(([ax, ay], i) => { const [bx, by] = points[(i + 1) % points.length]; if ((ay > y + .5) !== (by > y + .5)) cuts.push(ax + (bx - ax) * (y + .5 - ay) / (by - ay)); }); if (cuts.length < 2) continue;
      for (let x = Math.ceil(Math.min(...cuts)); x < Math.max(...cuts); x++) { const i = (y * width + x) * 4; if (squares.data[i + 3] > 127) put(x, y, ink.map((v, k) => Math.round(stone(i, k) * (1 - part) + v * part))); }
    }
  };
  return { width, height, data, put, line, round, tint };
}

/** The letters of the frame, with an earlier moment of the match laid on the squares below them (stone.ts `lookInStone`): no last move, no piece in the hand. `at` gives the four corners of a square and the foot of its piece, in dots. */
export function pastInk(letters: Sheet, squares: Sheet, at: (square: number) => Square, past: LookMarks, now: Pick<Signs, 'lines' | 'check'>): Sheet {
  const { width, height, data, put, line, round, tint } = pens(letters, squares, past.cool);
  /** A line of three inks with a head, from a little after `a` to a little before `b`. With `gaps` it is broken. */
  const arrow = (points: readonly Dot[], inks: readonly string[], gaps: boolean) => {
    const last = points.length - 1, b = points[last], a = points[Math.max(0, last - 12)], turn = Math.atan2(b[1] - a[1], b[0] - a[0]);
    [[7, 17, 1], [4, 14, -2], [1, 9, -4]].forEach(([wide, long, ahead], n) => {
      for (let i = 1; i <= last - 4; i++) if (!gaps || i % 18 > 2 && i % 18 < 9) line(points[i - 1], points[i], rgb(inks[n]), wide);
      const tip: Dot = [b[0] + Math.round(ahead * Math.cos(turn)), b[1] + Math.round(ahead * Math.sin(turn))]; tint([tip, ...[-.55, .55].map((side): Dot => [tip[0] - Math.round(long * Math.cos(turn + side)), tip[1] - Math.round(long * Math.sin(turn + side))])], rgb(inks[n]), 1);
    });
  };
  {
    const { from, to, newest, dear, blow } = past, middle = (square: number): Dot => { const { points } = at(square); return [Math.round(points.reduce((sum, p) => sum + p[0], 0) / 4), Math.round(points.reduce((sum, p) => sum + p[1], 0) / 4)]; };
    if (from !== undefined && from !== to) tint(round(at(from).points), rgb(newest ? '#eac588' : '#95bbef'), .37); tint(round(at(to).points), rgb(dear ? '#ff5735' : '#ffc44c'), .52);
    round(at(to).points).forEach(([x, y], i) => { const dx = i === 0 || i === 3 ? 1 : -1, dy = i < 2 ? 1 : -1, a = x + CORNER.inset * dx, b = y + CORNER.inset * dy; for (const [tone, wide, long] of STROKES) { const ink = rgb(tone === 'ink' ? dear ? CORNER.red : CORNER.gold : CORNER[tone]); line([a, b], [a + dx * long, b], ink, wide); line([a, b], [a, b + dy * long], ink, wide); } });
    if (from !== undefined && from !== to && !newest) {
      let [ax, ay] = middle(from), [bx, by] = middle(to); if (ax === bx || Math.abs(ax - bx) < 8 && ay < by) { ax -= 24; bx -= 24; } const long = Math.hypot(bx - ax, by - ay), stop = Math.max(8, Math.round(long) - (Math.abs(bx - ax) < 6 && by > ay ? 17 : 28));
      for (const [r, ink] of [[7, '#100d1c'], [5, '#c4dcf6'], [2, '#424568']] as const) for (let v = -r; v <= r; v++) for (let u = Math.abs(v) - r; u <= r - Math.abs(v); u++) put(ax + u, ay + v, rgb(ink));
      arrow(Array.from({ length: Math.max(2, stop - 6) }, (_, i): Dot => [ax + Math.round((bx - ax) * (i + 7) / long), ay + Math.round((by - ay) * (i + 7) / long)]), ['#171329', '#98b4db', '#ebf9ff'], false);
    }
    if (blow && blow.from !== blow.to) {
      const a = middle(blow.from), b = middle(blow.to), away = 47, dx = b[0] - a[0], dy = b[1] - a[1], long = Math.hypot(dx, dy), c = [(a[0] + b[0]) / 2 + away * Math.abs(dy) / long, (a[1] + b[1]) / 2 - away * Math.abs(dx) / long], n = 130;
      arrow(Array.from({ length: n + 1 }, (_, i): Dot => { const t = (i * .8 + 13) / n; return [Math.round((1 - t) ** 2 * a[0] + 2 * t * (1 - t) * c[0] + t * t * b[0]), Math.round((1 - t) ** 2 * a[1] + 2 * t * (1 - t) * c[1] + t * t * b[1])]; }), ['#2e1021', '#fe6442', '#ffca89'], true);
    }
  }
  for (const { from, to, arc } of now.lines) {
    const [a, b] = [at(from).foot, at(to).foot], dx = b[0] - a[0], dy = b[1] - a[1], up = dy > 0 || !dy && dx > 0 ? -1 : 1, c = [a[0] + dx / 2 + up * .25 * dy, a[1] + dy / 2 - up * .25 * dx], n = arc ? 24 : 1;
    const way = Array.from({ length: n + 1 }, (_, i): Dot => { const t = i / n; return arc ? [Math.round((1 - t) ** 2 * a[0] + 2 * t * (1 - t) * c[0] + t * t * b[0]), Math.round((1 - t) ** 2 * a[1] + 2 * t * (1 - t) * c[1] + t * t * b[1])] : [a[0] + dx * t, a[1] + dy * t]; });
    for (const [ink, wide] of [['#4d192a', 6], [CORNER.red, 3], ['#ffd0a8', 1]] as const) for (let i = 1; i < way.length; i++) line(way[i - 1], way[i], rgb(ink), wide);
  }
  if (now.check !== undefined) {
    const dots = round(at(now.check).points);
    for (const [tone, wide, long] of STROKES) dots.forEach(([x, y], i) => { const dx = i === 0 || i === 3 ? 1 : -1, dy = i < 2 ? 1 : -1, a = x + CORNER.inset * dx, b = y + CORNER.inset * dy, ink = rgb(tone === 'ink' ? CORNER.red : CORNER[tone]); line([a, b], [a + dx * long, b], ink, wide); line([a, b], [a, b + dy * long], ink, wide); });
  }
  return { width, height, data };
}

/** The marks of the clip of a match (interface/play/shelf/film-marks.ts): the squares of the winners in gold, the King who is down in red, and the guards with their corners only. */
export function filmInk(letters: Sheet, squares: Sheet, at: (square: number) => Square, { king, gold, guard }: FilmMarks): Sheet {
  const { width, height, data, line, round, tint } = pens(letters, squares);
  for (const [all, floor, own] of [[gold, '#ffab2e', CORNER.gold], [king === undefined ? [] : [king], '#ea2f20', CORNER.red], [guard, '', CORNER.gold]] as const) for (const square of all) {
    const dots = round(at(square).points); if (floor) tint(dots, rgb(floor), .8);
    for (const [tone, wide, long] of STROKES) dots.forEach(([x, y], i) => { const dx = i === 0 || i === 3 ? 1 : -1, dy = i < 2 ? 1 : -1, a = x + CORNER.inset * dx, b = y + CORNER.inset * dy, ink = rgb(tone === 'ink' ? own : CORNER[tone]); line([a, b], [a + dx * long, b], ink, wide); line([a, b], [a, b + dy * long], ink, wide); });
  }
  return { width, height, data };
}
