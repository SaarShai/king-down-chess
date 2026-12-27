import type { Arrow, Diagram, Position, Step } from './diagram';
import { write } from '../page/letters';

/** The small boards of the painted Guide, on true dots: no line is ever smoothed. The colours and measures are those of the approved pages (guide-all). */
type Pen = CanvasRenderingContext2D;
type Dot = readonly [x: number, y: number];
export const fill = (pen: Pen, tone: string, x: number, y: number, w: number, h: number) => { pen.fillStyle = tone; pen.fillRect(x, y, w, h); };
export function oval(pen: Pen, tone: string, x: number, y: number, rx: number, ry: number): void {
  pen.fillStyle = tone; for (let j = -ry; j <= ry; j++) { const half = Math.round(rx * Math.sqrt(1 - j * j / ((ry + .5) * (ry + .5)))); pen.fillRect(x - half, y + j, 2 * half + 1, 1); }
}
export function diamond(pen: Pen, tone: string, x: number, y: number, r = 4): void { for (let n = -r; n <= r; n++) fill(pen, tone, x - r + Math.abs(n), y + n, 2 * (r - Math.abs(n)) + 1, 1); }
/** A sign of the way on or back, three dots thick, with its shadow below. */
export function chevron(pen: Pen, x: number, y: number, way: 1 | -1, r: number, tone: string, under = '#0d101e', thick = 3): void { for (const [by, own] of [[2, under], [0, tone]] as const) for (let n = -r; n <= r; n++) fill(pen, own, x + way * (Math.floor(r / 2) - Math.abs(n)) - 1, y + n + by, thick, 2); }
const line = (pen: Pen, tone: string, [x0, y0]: Dot, [x1, y1]: Dot) => { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1); pen.fillStyle = tone; for (let i = 0; i <= n; i++) pen.fillRect(Math.round(x0 + (x1 - x0) * i / n), Math.round(y0 + (y1 - y0) * i / n), 1, 1); };
export function shape(pen: Pen, tone: string, edge: string, dots: readonly Dot[]): void {
  const ys = dots.map(([, y]) => y); pen.fillStyle = tone;
  for (let y = Math.min(...ys); y <= Math.max(...ys); y++) { const cross = dots.flatMap(([x0, y0], i) => { const [x1, y1] = dots[(i + 1) % dots.length]; return y0 !== y1 && y >= Math.min(y0, y1) && y < Math.max(y0, y1) ? [x0 + (x1 - x0) * (y - y0) / (y1 - y0)] : []; }).sort((a, b) => a - b); for (let i = 0; i + 1 < cross.length; i += 2) pen.fillRect(Math.round(cross[i]), y, Math.round(cross[i + 1]) - Math.round(cross[i]) + 1, 1); }
  dots.forEach((dot, i) => line(pen, edge, dot, dots[(i + 1) % dots.length]));
}
/** The sheet of all pieces and kings: cells of 84 x 84, White above and Black below, every foot in the middle of the lower edge. */
const KINDS = ['pawn', 'knight', 'bishop', 'rook', 'queen', 'king-spirit', 'king-shadow', 'king-flame', 'king-frost', 'king-earth', 'king-sky', 'archer', 'beast', 'guard', 'maester', 'ogre', 'paladin'], CELL = 84;
/** How high each of them stands, in dots. */
const HIGH = [50, 66, 65, 64, 66, 66, 66, 66, 66, 66, 66, 63, 58, 60, 52, 61, 64];
export function figure(pen: Pen, sheet: HTMLImageElement, kind: string, x: number, foot: number): void { const black = kind[0] === '-'; pen.drawImage(sheet, KINDS.indexOf(kind.slice(+black)) * CELL, black ? CELL : 0, CELL, CELL, x - CELL / 2, foot - CELL, CELL, CELL); }
const outlines = new Map<string, HTMLCanvasElement>();
/** One dot of light all round, for the figure that is chosen. */
export function lit(pen: Pen, sheet: HTMLImageElement, kind: string, x: number, foot: number): void {
  let made = outlines.get(kind);
  if (!made) { made = document.createElement('canvas'); made.width = made.height = CELL + 2; const own = made.getContext('2d')!; for (const [i, j] of [[0, 0], [0, 1], [0, 2], [1, 0], [1, 2], [2, 0], [2, 1], [2, 2]]) figure(own, sheet, kind, CELL / 2 + i, CELL + j); own.globalCompositeOperation = 'source-in'; fill(own, '#f6ce7c', 0, 0, CELL + 2, CELL + 2); outlines.set(kind, made); }
  pen.drawImage(made, x - CELL / 2 - 1, foot - CELL - 1); figure(pen, sheet, kind, x, foot);
}

export interface Place { /** The middle of the board. */ x: number; y: number; /** One square. */ w: number; h: number; /** On a phone the squares are larger: a figure stands nearer to the middle of its square, and a number has a larger seal. */ phone?: boolean }
/** Where the demo is: before it, on a way (`part` from 0 to 1), or after a step. */
export interface Moment { people: Position; step?: Step; part: number }
const CORNERS = { gold: ['#f9d58a', '#824723', '#e4a12e', '#fff6ab'], red: ['#e5a296', '#74192a', '#e44832', '#ffb985'], ice: ['#94c8de', '#132639', '#298abb', '#b9ffff'] } as const;

export function drawBoard(pen: Pen, sheet: HTMLImageElement, board: Diagram, { x: midX, y: midY, w, h, phone }: Place, moment?: Moment, over = false, dome?: HTMLImageElement): void {
  const left = board.first.charCodeAt(0), top = Number(board.last[1]), cols = board.last.charCodeAt(0) - left + 1, rows = top - Number(board.first[1]) + 1, l = midX - Math.floor(cols * w / 2), t = midY - Math.floor(rows * h / 2), W = cols * w, H = rows * h;
  const middle = (square: string): Dot => [l + w * (square.charCodeAt(0) - left) + Math.floor(w / 2), t + h * (top - Number(square[1])) + Math.floor(h / 2)];
  const inside = (square: string) => { const x = square.charCodeAt(0) - left, y = top - Number(square[1]); return x >= 0 && x < cols && y >= 0 && y < rows; };
  fill(pen, '#836d5a', l - 4, t - 4, W + 9, H + 9); fill(pen, '#efe4cd', l - 3, t - 3, W + 7, H + 7); fill(pen, '#352c3a', l - 1, t - 1, W + 3, H + 3); fill(pen, '#554b55', l + 1, t + 1, W - 1, H - 1);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) fill(pen, (left - 96 + i + top - j) % 2 ? '#f9edd5' : '#b4b9c7', l + i * w + 1, t + j * h + 1, w - 1, h - 1);
  const focus = (square: string, kind: keyof typeof CORNERS) => {
    const [x, y] = middle(square), a = Math.floor(w / 2), b = Math.floor(h / 2), [ground, edge, mid, high] = CORNERS[kind], ice = kind === 'ice', inX = ice ? a - 4 : a - 5, inY = ice ? b - 4 : b - 5, long = ice ? 11 : 14, brush = ice ? [[7, edge], [5, mid], [2, high]] as const : [[6, edge], [4, mid], [1, high]] as const;
    if (ice) fill(pen, ground, x - a + 1, y - b + 1, 2 * a - 1, 2 * b - 1); else { fill(pen, edge, x - a + 2, y - b + 2, 2 * a - 3, 2 * b - 3); fill(pen, ground, x - a + 3, y - b + 3, 2 * a - 5, 2 * b - 5); }
    for (const dx of [-1, 1]) for (const dy of [-1, 1]) { const X = x + inX * dx, Y = y + inY * dy; for (const [n, tone] of brush) { const k = Math.floor(n / 2); fill(pen, tone, dx > 0 ? X - long : X - k, Y - k, long + (dx > 0 ? n - k : k + 1), n); fill(pen, tone, X - k, dy > 0 ? Y - long : Y - k, n, long + (dy > 0 ? n - k : k + 1)); } }
  };
  if (board.from && inside(board.from)) focus(board.from, 'gold'); for (const square of board.take) focus(square, 'red'); for (const square of board.ice) focus(square, 'ice');
  // A square on the way of a straight arrow has the arrow; a dot below it would only look like a knot.
  const under = (square: string) => board.arrows.some(({ from, to, curve }) => { if (curve) return false; const [x, y] = middle(square), [x0, y0] = middle(from), [x1, y1] = middle(to), long = Math.hypot(x1 - x0, y1 - y0), along = ((x - x0) * (x1 - x0) + (y - y0) * (y1 - y0)) / long; return along > 0 && along < long && Math.abs((x - x0) * (y1 - y0) - (y - y0) * (x1 - x0)) / long < 8; });
  if (!moment) for (const square of board.dots) { if (under(square)) continue; const [x, y] = middle(square); oval(pen, '#ffefd7', x, y, 5, 5); oval(pen, '#554957', x, y, 4, 4); }
  const arrows = () => { if (!moment) for (const arrow of board.arrows) { const { start = 29, end = 29 } = arrow, room = phone && w > 100 ? 5 : 0; drawArrow(pen, middle(arrow.from), middle(arrow.to), { ...arrow, start: start && start + room, end: end > 20 ? end + room : end }); } };
  /** The people from the back to the front. One who is on his way stands where the way has brought him. */
  const ways = moment?.step && !moment.step.shot ? moment.step.ways : [], gone = new Set<string>(), walking = ways.map(way => {
    const at = moment!.part * (way.length - 1), n = Math.min(way.length - 2, Math.floor(at)), [x0, y0] = middle(way[n]), [x1, y1] = middle(way[n + 1]), part = at - n; if (way.length > 2 || ways.length < 2) for (let i = 1; i <= n + +(part > .7); i++) gone.add(way[i]); gone.add(way[0]);
    const arc = Math.round(Math.sin(part * Math.PI) * (board.arrows.some(arrow => arrow.curve) ? 22 : 5)); return { kind: moment!.people.get(way[0])!, x: Math.round(x0 + (x1 - x0) * part), y: Math.round(y0 + (y1 - y0) * part), up: arc };
  });
  const crowd = [...moment?.people ?? board.people].flatMap(([square, kind]) => { if (!inside(square) || gone.has(square)) return []; const [x, y] = middle(square); return [{ kind, x, y, up: 0, square: square as string | undefined }]; }).concat(walking.filter(({ kind }) => kind).map(one => ({ ...one, square: undefined }))).sort((a, b) => a.y - b.y);
  const people = () => { for (const { kind, x, y, up, square } of crowd) { const low = (h >> 1) - 5, foot = y + (phone ? Math.min((HIGH[KINDS.indexOf(kind.replace(/^-/, ''))] + 1 >> 1) + (h > 80 ? 2 : 0), low) : low); const ice = dome && !moment?.step?.ways.some(way => way[0] === square) && board.wall.includes(square ?? '') ? dome : undefined;
    if (ice) pen.drawImage(ice, 0, 0, 72, 96, x - 36, foot - 80, 72, 96); else oval(pen, '#726775', x, foot - 2, 20 - (up >> 1), 3); figure(pen, sheet, kind, ice ? x - 3 : x, foot - up); if (ice) pen.drawImage(ice, 72, 0, 72, 96, x - 36, foot - 80, 72, 96); } };
  if (over) { people(); arrows(); } else { arrows(); people(); }
  if (moment?.step?.shot && moment.part < .8) { const [a, b] = moment.step.ways[0], [x0, y0] = middle(a), [x1, y1] = middle(b), part = moment.part / .8, long = Math.hypot(x1 - x0, y1 - y0), bend = (at: number): Dot => { const f = 40 * 4 * at * (1 - at); return [Math.round(x0 + (x1 - x0) * at + (y1 - y0) / long * f), Math.round(y0 + (y1 - y0) * at - (x1 - x0) / long * f)]; }; const [tip, tail] = [bend(part), bend(Math.max(0, part - .12))]; for (const [r, tone] of [[2, '#40232a'], [1, '#ffc04b']] as const) for (let i = 0; i <= 12; i++) fill(pen, tone, Math.round(tail[0] + (tip[0] - tail[0]) * i / 12) - r, Math.round(tail[1] + (tip[1] - tail[1]) * i / 12) - r, 2 * r, 2 * r); }
  if (!moment) board.numbers.forEach((square, i) => { const [cx, cy] = middle(square), last = i === 2; if (phone) { const X = cx + ((w >> 1) - 17) * (last ? -1 : 1), Y = cy - (h >> 1) + 17; oval(pen, '#ffdeb0', X, Y, 12, 12); oval(pen, '#461c2b', X, Y, 11, 11); write(pen, String(i + 1), { size: 20, x: X, y: Y, tone: '#ffea9b', edge: false }); return; } const x = cx + (last ? -(Math.floor(w / 2) - 11) : Math.floor(w / 2) - 12), y = cy - Math.floor(h / 2) + 12; oval(pen, '#ffdeb0', x, y, 9, 9); oval(pen, '#461c2b', x, y, 8, 8); write(pen, String(i + 1), { size: 18, x, y, tone: '#ffea9b', edge: false }); });
}
function drawArrow(pen: Pen, [x, y]: Dot, [X, Y]: Dot, { curve = 0, start = 29, end = 29, red, dash, stop }: Arrow): void {
  const long = Math.hypot(X - x, Y - y), u = (X - x) / long, v = (Y - y) / long, edge = red ? '#501b24' : '#40232a', tone = red ? '#ff543d' : '#ffc04b', way: Dot[] = [];
  for (let i = 0; i <= 400; i++) { const at = i / 400, f = curve * 4 * at * (1 - at), dot: Dot = [x + u * at * long + v * f, y + v * at * long - u * f]; if (Math.hypot(dot[0] - x, dot[1] - y) >= start && Math.hypot(dot[0] - X, dot[1] - Y) >= end) way.push(dot); }
  if (way.length < 8) return;
  const tip = way[way.length - 1], before = way[way.length - 7], turn = Math.hypot(tip[0] - before[0], tip[1] - before[1]), a = (tip[0] - before[0]) / turn, b = (tip[1] - before[1]) / turn, body = way.filter(dot => Math.hypot(dot[0] - tip[0], dot[1] - tip[1]) >= 9), shown = dash ? body.filter((_, i) => { const at = i * 7 / body.length, n = Math.floor(at); return n === 6 || at - n < .52; }) : body;
  // Straight lines are six dots thick, and a slanting one is a dot thinner, as a pen of the same width draws it.
  const slant = Math.min(Math.abs(u), Math.abs(v)) > .1 || !!curve, brush = (tone: string, [w0, h0, w1, h1]: readonly number[]) => { for (const [dot0, dot1] of shown) { const at = Math.round(dot0), to = Math.round(dot1); fill(pen, tone, at - (w0 >> 1), to - (h0 >> 1), w0, h0); fill(pen, tone, at - (w1 >> 1), to - (h1 >> 1), w1, h1); } };
  brush(edge, slant ? [3, 5, 5, 3] : [4, 6, 6, 4]); brush(tone, slant ? [1, 3, 3, 1] : [3, 3, 3, 3]);
  const head = (f: number, g: number): Dot => [Math.round(tip[0] - a * f - b * g), Math.round(tip[1] - b * f + a * g)]; shape(pen, tone, edge, [head(-2, 0), head(13, -8), head(11, 0), head(13, 8)]);
  // The way is closed: a cross stands before the point.
  if (stop) { const [x0, y0] = tip.map(Math.round), X0 = x0 + 14; for (const [n, own] of [[10, '#4c1527'], [6, '#ec3326']] as const) for (const way of [-1, 1]) for (let i = -10; i <= 10; i++) fill(pen, own, X0 + i - (n >> 1), y0 + way * i - (n >> 2), n, n >> 1); for (const way of [-1, 1]) for (let i = -9; i <= -4; i++) fill(pen, '#ffad64', X0 + i, y0 + way * i - 2, 1, 1); }
}
