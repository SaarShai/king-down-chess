import { fast, onTouch, still } from '../../motion/play';

/** THE LEAF OF THE BOOK, as Saar saw it on 26 December ("beautiful!!!!!"): a sheet of paper that leaves its page at the lower corner, bends over the spine and lies down on the other side.
 * It takes two drawings of the whole page, before and after, and moves their own dots: no dot is mixed with another. Both are WIDE x TALL, four bytes for each dot. */
export const WIDE = 718, TALL = 937, TICKS = 39, TICK = 1000 / 60;
/** On a phone the book of Learn has the same dots, so its leaf turns in the same drawing: this is where the drawing lies on the page of the phone. */
export const PHONE_BOOK = [-66, 122] as const;
type Node = readonly [out: number, y: number];
/** The open book: for each side its upper and its lower edge, as points (dots from the spine, row). */
export interface Book { spine: number; /** The rows of the book: outside them the new page stands from the first moment. */ rows: readonly [top: number, bottom: number]; left: readonly [readonly Node[], readonly Node[]]; right: readonly [readonly Node[], readonly Node[]] }

export const LEARN: Book = {
  spine: 358, rows: [241, 557],
  left: [[[0, 274], [10, 266], [23, 259], [40, 255], [62, 252], [82, 253], [107, 257], [139, 261], [168, 262], [196, 260]], [[0, 546], [12, 536], [29, 527], [51, 521], [78, 520], [99, 522], [139, 527], [175, 529], [205, 530], [236, 526]]],
  right: [[[0, 274], [10, 266], [23, 259], [41, 255], [65, 252], [86, 254], [116, 258], [145, 261], [175, 262], [197, 260]], [[0, 546], [12, 536], [29, 527], [51, 522], [72, 520], [101, 522], [139, 526], [174, 529], [204, 528], [235, 523]]],
};
function curve(nodes: readonly Node[], x: number): number {
  let i = nodes.findIndex((_, j) => j < nodes.length - 1 && nodes[j + 1][0] >= x); if (i < 0) i = nodes.length - 2;
  const a = nodes[i], b = nodes[i + 1], p = nodes[Math.max(i - 1, 0)], q = nodes[Math.min(i + 2, nodes.length - 1)], h = b[0] - a[0], t = (x - a[0]) / h;
  return a[1] + (b[1] - a[1]) * t * t * (3 - 2 * t) + h * t * (1 - t) * ((1 - t) * (b[1] - p[1]) / (b[0] - p[0]) - t * (q[1] - a[1]) / (q[0] - a[0]));
}
const ACROSS = 121, DOWN = 69;
interface Mesh { frontX: Float64Array; frontY: Float64Array; backX: Float64Array; backY: Float64Array }
const meshes = new WeakMap<Book, Mesh>();
/** Where each point of the sheet is printed: on the right page for its front, on the left page for its back. */
function meshOf(book: Book): Mesh {
  const known = meshes.get(book); if (known) return known;
  const printed = ([top, low]: Book['left'], side: 1 | -1) => {
    const X = new Float64Array(ACROSS * DOWN), Y = new Float64Array(ACROSS * DOWN), a = top.at(-1)![0], b = low.at(-1)![0];
    for (let j = 0; j < DOWN; j++) for (let i = 0; i < ACROSS; i++) { const u = i / (ACROSS - 1), v = j / (DOWN - 1), n = j * ACROSS + i; X[n] = book.spine + v + side * u * (a + v * (b - a)); Y[n] = (1 - v) * curve(top, a * u) + v * curve(low, b * u); }
    return [X, Y] as const;
  };
  const [frontX, frontY] = printed(book.right, 1), [backX, backY] = printed(book.left, -1), made = { frontX, frontY, backX, backY }; meshes.set(book, made); return made;
}
/** Where the sheet is at tick i, and the light on its two faces. */
function sheetAt(i: number, book: Book, { frontY, backY }: Mesh) {
  let t = (i - 3) / 36; if (t < .18) t -= .72 * t * (1 - t / .18) ** 2; else if (t > .82) t += .89 * (1 - t) * (1 - (1 - t) / .18) ** 2;
  const size = ACROSS * DOWN, x = new Float64Array(size), y = new Float64Array(size), z = new Float64Array(size), front = new Float64Array(size), back = new Float64Array(size);
  const [ra, rb] = [book.right[0].at(-1)![0], book.right[1].at(-1)![0]], [la, lb] = [book.left[0].at(-1)![0], book.left[1].at(-1)![0]];
  for (let j = 0; j < DOWN; j++) {
    const v = j / (DOWN - 1), turned = Math.min(1, Math.max(0, t + .105 * (v - .5) * Math.sin(t * Math.PI))), p = .33 * turned + .67 * turned ** 2 * (3 - 2 * turned), phase = Math.sin(Math.PI * p), w = (ra + (rb - ra) * v) * (1 - p) + (la + (lb - la) * v) * p;
    let far = 0, high = 0, cos = 0, sin = 0;
    for (let k = 0; k < ACROSS; k++) {
      const u = k / (ACROSS - 1), n = j * ACROSS + k, angle = Math.PI * (p + .18 * phase * (1 - 2 * u) + .16 * Math.sin(2 * Math.PI * p) * u ** 4), c = Math.cos(angle), s = Math.sin(angle);
      if (k) { far += (cos + c) / (2 * (ACROSS - 1)); high += (sin + s) / (2 * (ACROSS - 1)); } cos = c; sin = s;
      x[n] = book.spine + v + w * far; z[n] = w * high; y[n] = frontY[n] * (1 - p) + backY[n] * p - z[n] * .6 + phase * 10 * u * (1 - u);
      front[n] = 1 - .35 * s ** 2; back[n] = 1 + .16 * s - .16 * s ** 2;
    }
  }
  return { x, y, z, front, back };
}
interface Layer { z: Float64Array; fromX: Float64Array; fromY: Float64Array; light: Float64Array; side: Int8Array; /** The part of the page that the sheet can touch. */ box: { l: number; t: number; r: number; b: number } }
const layer = (): Layer => { const size = WIDE * TALL, dots = () => new Float64Array(size); return { z: dots(), fromX: dots(), fromY: dots(), light: dots(), side: new Int8Array(size), box: { l: 0, t: 0, r: 0, b: 0 } }; };
let layers: readonly [shade: Layer, sheet: Layer] | undefined;
/** Which dot of which face is seen at every place, with its light. Without `mesh` only the height counts: the shadow. */
function seen(out: Layer, x: Float64Array, y: Float64Array, z: Float64Array, front: Float64Array, back: Float64Array, mesh?: Mesh): Layer {
  let l = WIDE, t = TALL, r = 0, b = 0; for (let n = 0; n < x.length; n++) { l = Math.min(l, x[n]); r = Math.max(r, x[n]); t = Math.min(t, y[n]); b = Math.max(b, y[n]); }
  const box = out.box = { l: Math.max(1, Math.floor(l) - 1), t: Math.max(1, Math.floor(t) - 1), r: Math.min(WIDE - 2, Math.ceil(r) + 1), b: Math.min(TALL - 2, Math.ceil(b) + 1) };
  // One dot more all round is clean: the light on the edge looks at its neighbours.
  for (let j = box.t - 1; j <= box.b + 1; j++) { const row = j * WIDE; out.z.fill(-1, row + box.l - 1, row + box.r + 2); out.side.fill(0, row + box.l - 1, row + box.r + 2); }
  const face = (a: number, b: number, c: number) => {
    const ax = x[a], ay = y[a], x1 = x[b] - ax, x2 = x[c] - ax, y1 = y[b] - ay, y2 = y[c] - ay, area = x1 * y2 - x2 * y1; if (Math.abs(area) < 1e-8) return;
    const l = Math.max(0, Math.ceil(Math.min(ax, x[b], x[c]))), r = Math.min(WIDE - 1, Math.floor(Math.max(ax, x[b], x[c]))), top = Math.max(0, Math.ceil(Math.min(ay, y[b], y[c]))), low = Math.min(TALL - 1, Math.floor(Math.max(ay, y[b], y[c])));
    for (let j = top; j <= low; j++) for (let i = l; i <= r; i++) {
      const u = ((i - ax) * y2 - (j - ay) * x2) / area, v = (x1 * (j - ay) - y1 * (i - ax)) / area, w = 1 - u - v; if (u < -1e-8 || v < -1e-8 || w < -1e-8) continue;
      const at = j * WIDE + i, high = z[a] * w + z[b] * u + z[c] * v; if (high < out.z[at]) continue;
      out.z[at] = high; if (!mesh) continue;
      const X = area > 0 ? mesh.frontX : mesh.backX, Y = area > 0 ? mesh.frontY : mesh.backY, light = area > 0 ? front : back;
      out.fromX[at] = X[a] * w + X[b] * u + X[c] * v; out.fromY[at] = Y[a] * w + Y[b] * u + Y[c] * v; out.light[at] = light[a] * w + light[b] * u + light[c] * v; out.side[at] = area > 0 ? 1 : -1;
    }
  };
  for (let j = 0; j < DOWN - 1; j++) for (let i = 0; i < ACROSS - 1; i++) { const p = j * ACROSS + i; face(p, p + 1, p + ACROSS); face(p + 1, p + ACROSS + 1, p + ACROSS); }
  return out;
}
/** A half goes to the even number, as in the drawings of the film. */
const even = (n: number) => { const low = Math.floor(n); return n - low === .5 ? low + (low & 1) : Math.round(n); };
type Dots = Uint8ClampedArray<ArrayBuffer>;
const RIM = [[249, 223, 178], [118, 76, 44], [255, 247, 222]] as const;
/** The page at tick i of TICKS, while its leaf goes from `before` to `after`. */
export function leafAt(i: number, before: Dots, after: Dots, book: Book = LEARN): Dots {
  if (i <= 0) return before; if (i >= TICKS) return after;
  const out = new Uint8ClampedArray(after), [top, bottom] = book.rows, lifted = i > 3;
  // Below the sheet: the old page on the left, and the new one on the right as soon as the corner is up.
  for (let y = top; y < bottom; y++) { const row = y * WIDE; out.set(before.subarray(row * 4, (row + (lifted ? book.spine + 1 : WIDE)) * 4), row * 4); }
  if (!lifted) return out;
  const mesh = meshOf(book), { x, y, z, front, back } = sheetAt(i, book, mesh), [dark, paper] = layers ??= [layer(), layer()];
  const over = ({ box: { l, t, r, b } }: Layer, draw: (n: number) => void) => { for (let j = t; j <= b; j++) for (let n = j * WIDE + l; n <= j * WIDE + r; n++) draw(n); };
  // The light comes from the high window, so the shadow falls to the left and down.
  const shade = seen(dark, x.map((at, n) => at - .43 * z[n]), y.map((at, n) => at + .8 * z[n]), z, front, back);
  over(shade, n => { const high = shade.z[n]; if (high <= 0) return; const k = Math.floor(Math.min(1, high / 28) * 10) / 10, at = n * 4; out[at] = even(out[at] * (1 - k * .33)); out[at + 1] = even(out[at + 1] * (1 - k * .37)); out[at + 2] = even(out[at + 2] * (1 - k * .4)); });
  const sheet = seen(paper, x, y, z, front, back, mesh), on = sheet.side;
  over(sheet, n => { if (!on[n]) return; const from = (even(sheet.fromY[n]) * WIDE + even(sheet.fromX[n])) * 4, ink = on[n] > 0 ? before : after, light = even(sheet.light[n] * 18) / 18; for (let c = 0; c < 3; c++) out[n * 4 + c] = Math.floor(Math.min(255, ink[from + c] * light)); });
  // A line of light on the upper and outer edges of the paper, and a dark one below.
  const edge = (n: number, tone: readonly number[]) => { for (let c = 0; c < 3; c++) out[n * 4 + c] = tone[c]; };
  over(sheet, n => { const high = sheet.z[n]; if (!on[n] || high <= 4) return; if (!on[n - WIDE]) edge(n, RIM[2]); else if (!on[n + WIDE]) edge(n, RIM[1]); else if (high > 5 && (!on[n - 1] || !on[n + 1])) edge(n, RIM[0]); });
  return out;
}
/** Turns one leaf on the canvas of a page: forward from `before` to `after`, or `back` the same way home. The new page counts from the first moment; a touch or `signal` ends the way. */
export function turnLeaf(pen: CanvasRenderingContext2D, before: ImageData, after: ImageData, { back = false, book = LEARN, signal, at: [x, y] = [0, 0] }: { back?: boolean; book?: Book; signal?: AbortSignal; /** Where the two drawings lie on the canvas. */ at?: readonly [x: number, y: number] } = {}): Promise<void> {
  const last = () => pen.putImageData(after, x, y); if (still()) { last(); return Promise.resolve(); }
  return new Promise(resolve => {
    let start: number | undefined, over = false; const end = () => { if (over) return; over = true; forget(); last(); resolve(); }, forget = onTouch(end), long = TICKS * TICK * (fast() ? .5 : 1); signal?.addEventListener('abort', end);
    pen.putImageData(before, x, y);
    const step = (now: number) => {
      if (over) return; start ??= now; const i = Math.min(TICKS, Math.floor((now - start) / long * TICKS + .01)); if (i >= TICKS) { end(); return; }
      pen.putImageData(new ImageData(back ? leafAt(TICKS - i, after.data as Dots, before.data as Dots, book) : leafAt(i, before.data as Dots, after.data as Dots, book), WIDE, TALL), x, y); requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}
