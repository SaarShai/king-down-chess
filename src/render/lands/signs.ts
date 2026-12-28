import { drawRoute } from './route';

/** The signs that lie in the stone of a square, drawn dot by dot as in the stills that the owner called Right (26 December).
 * How a sign speaks: the stone moves (it comes up in your hand, it sinks after a move, it slides when you can push it), it is cut in red (capture, danger), or it breaks (check).
 * They lie below the figures, so nothing is painted over a piece. One hand draws them on every board: on the stones of a painting, or as thin colour over the drawn, the printed and the Symbols board. */
export type Dot = readonly [x: number, y: number];
export type Rgb = readonly [number, number, number];
/** A square on the picture: its four corners from the upper left, clockwise, and the foot of its piece. */
export interface Square { points: readonly Dot[]; foot: Dot }
/** `stone`: the clean squares below the signs. Without it the signs are thin colour, for a board that the page draws itself. */
export interface Ground { width: number; height: number; data: Uint8Array | Uint8ClampedArray; stone?: { data: Uint8Array | Uint8ClampedArray } }
/** `to`: the square to which the stone slides, the square of the piece that is a danger, or the one that goes with a golden stone. */
export interface Cue { square: number; kind: 'capture' | 'push' | 'both' | 'freeze' | 'danger' | 'picked' | 'step' | 'wall' | 'choose' | 'gold' | 'reach' | 'looked' | 'target'; to?: number }
export interface Signs {
  /** The squares of the last move, without the ones that were only hit. */
  last: readonly number[];
  /** Who walked where in that move: boots lead from the first square to the second. */
  walks?: readonly { from: number; to: number; /** Each stop of a chain of captures. */ by?: readonly number[] }[];
  /** The squares that were hit from a distance. */
  hits?: readonly number[];
  check?: number;
  lines: readonly { from: number; to: number; arc: boolean }[];
  /** Checkmate: the pieces that guard the ways out of the king. */
  guards?: readonly number[];
  /** The same in a check that is no checkmate: only puzzleSigns draws it. */
  watch?: readonly number[];
  chosen?: number;
  /** A quiet move points to its step marker, then its open ring during the move. */
  aim?: { from: number; to: number; landing?: boolean };
  cues?: readonly Cue[];
  /** A press that cannot be, on a board without the drawings that stand before a piece. */
  refused?: number;
  /** Symbols: these tokens stand behind an Ice Wall. The figures have the dome. */
  walls?: readonly number[];
  /** The squares with a piece: no print lies under one. */
  busy?: readonly number[];
}
/** How many dots a picked stone and its piece stand higher. */
export const LIFT = 8;

const rgb = (hex: string): Rgb => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16)) as unknown as Rgb;
const metal = (edge: string, shade: string, own: string, light: string) => ({ edge: rgb(edge), shade: rgb(shade), own: rgb(own), light: rgb(light) });
const SILVER = metal('#241937', '#64598b', '#b6abed', '#fff9ff');
const AQUA = metal('#0c2035', '#087a81', '#30e3c6', '#c5fff1');
const BRASS = metal('#291527', '#a65924', '#ffc34c', '#fff5b0');
// The facets of the warning ruby, one dot per cell.
const RUBY = [
  '...00...',
  '..0120..',
  '.012310.',
  '01243310',
  '02433350',
  '04333350',
  '01333350',
  '01333550',
  '01535510',
  '01555510',
  '.015510.',
  '..0110..',
  '...00...',
];
const SMALL_RUBY = ['..00..', '.0120.', '012430', '043350', '013350', '013550', '015510', '.0110.', '..00..'];
const GARNET = ['#340c21', '#86102e', '#fff0c3', '#f32c38', '#ff8664', '#bb1032'].map(rgb);
const mul = (c: Rgb, k: number, add = 0) => c.map(v => Math.max(0, Math.min(255, Math.trunc(v * k + add)))) as unknown as Rgb;
/** Half goes to the even number, as in the stills. */
const even = (v: number) => { const r = Math.round(v); return Math.abs(v % 1) === .5 && r % 2 ? r - 1 : r; };
const up = (v: number) => v >= 0 ? Math.floor(v + .5) : -Math.floor(-v + .5), down = (v: number) => v >= 0 ? Math.ceil(v - .5) : -Math.ceil(-v - .5);
const BLACK: Rgb = [0, 0, 0], WHITE: Rgb = [255, 255, 255];

/** A part of the picture as yes or no. */
class Mask {
  private readonly bits: Uint8Array;
  constructor(readonly x: number, readonly y: number, readonly w: number, readonly h: number) { this.bits = new Uint8Array(w * h); }
  add(x: number, y: number) { x -= this.x; y -= this.y; if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.bits[y * this.w + x] = 1; }
  has(x: number, y: number) { x -= this.x; y -= this.y; return x >= 0 && y >= 0 && x < this.w && y < this.h && this.bits[y * this.w + x] === 1; }
  /** Beside a dot of the mask, but not in it. */
  rim(x: number, y: number) { return !this.has(x, y) && (this.has(x + 1, y) || this.has(x - 1, y) || this.has(x, y + 1) || this.has(x, y - 1)); }
  each(run: (x: number, y: number) => void, wide = 0) { for (let y = this.y - wide; y < this.y + this.h + wide; y++) for (let x = this.x - wide; x < this.x + this.w + wide; x++) run(x, y); }
}
/** One carved boot. The toes point up. The missing corner is the arch.
 * Rotate on the board grid once per direction. The light stays at the top right. */
const SOLE = [
  '..###..',
  '.#####.',
  '#######',
  '#######',
  '#######',
  '.######',
  '..#####',
  '...###.',
  '.......',
  '.......',
  '..####.',
  '..####.',
  '..####.',
  '...##..',
];
const TRACK = metal('#261e33', '#7a6070', '#f4e4cc', '#fff6dc');
type PrintDot = readonly [x: number, y: number, ink: Rgb];
const boots = new Map<string, PrintDot[]>();
function bootOf(turn: number, left: boolean, size: number): PrintDot[] {
  const name = `${turn} ${left} ${size}`, had = boots.get(name); if (had) return had;
  const c = Math.cos(turn), s = Math.sin(turn), k = left ? -1 : 1, r = Math.ceil(size * 8);
  const mask = new Mask(-r, -r, 2 * r + 1, 2 * r + 1), dots: PrintDot[] = [];
  mask.each((x, y) => {
    const v = (y + .5) / .88, u = x + .5;
    const col = Math.floor((u * c - v * s) * k / size + 3.5), row = Math.floor((u * s + v * c) / size + 7);
    if (SOLE[row]?.[col] === '#') mask.add(x, y);
  });
  mask.each((x, y) => {
    // A print is recessed. Its top lip catches shade and the lower lip catches light.
    if (mask.has(x, y)) dots.push([x, y, !mask.has(x, y - 1) ? TRACK.shade : !mask.has(x + 1, y) || !mask.has(x, y + 1) ? TRACK.light : TRACK.own]);
    else if (mask.rim(x, y)) dots.push([x, y, TRACK.edge]);
  }, 1);
  // Whole and half scales recur on resize. Keep arbitrary fractional zooms bounded.
  if (boots.size >= 144) boots.clear();
  boots.set(name, dots);
  return dots;
}
function fill(points: readonly Dot[], run: (x: number, y: number) => void) {
  const ys = points.map(p => p[1]), top = Math.ceil(Math.min(...ys)), end = Math.floor(Math.max(...ys));
  for (let y = top; y <= end; y++) {
    const at = Math.min(Math.max(y, Math.min(...ys) + 1e-4), Math.max(...ys) - 1e-4), cuts: number[] = [];
    points.forEach(([ax, ay], i) => { const [bx, by] = points[(i + 1) % points.length]; if (ay > at !== by > at) cuts.push(ax + (bx - ax) * (at - ay) / (by - ay)); });
    cuts.sort((a, b) => a - b);
    for (let i = 0; i + 1 < cuts.length; i += 2) for (let x = Math.round(cuts[i]); x <= Math.round(cuts[i + 1]); x++) run(x, y);
  }
}
const inside = (points: readonly Dot[], x: number, y: number) => { let on = false; points.forEach(([ax, ay], i) => { const [bx, by] = points[(i + 1) % points.length]; if (ay > y !== by > y && x < (bx - ax) * (y - ay) / (by - ay) + ax) on = !on; }); return on; };
const box = (points: readonly Dot[], wide = 0) => { const xs = points.map(p => p[0]), ys = points.map(p => p[1]), x = Math.floor(Math.min(...xs)) - wide, y = Math.floor(Math.min(...ys)) - wide; return new Mask(x, y, Math.ceil(Math.max(...xs)) + wide + 1 - x, Math.ceil(Math.max(...ys)) + wide + 1 - y); };
const maskOf = (points: readonly Dot[]) => { const m = box(points); fill(points, (x, y) => m.add(x, y)); return m; };

/** The cracks of a broken stone, from its middle to its edge. */
const CRACKS: readonly (readonly Dot[])[] = [[[-14.4, -1.8], [-24.2, -3.7], [-34.7, -.5], [-47, -2], [-62.3, -14.7]], [[-12.2, -6.4], [-16.7, -14.5], [-25.9, -18.5], [-37.4, -22.9], [-49.9, -33.4]], [[-3.9, -11.3], [-7.6, -18.8], [-4.1, -27.7], [-7.2, -37.4], [-12.9, -51.2]], [[7.6, -10], [15.4, -15.4], [14.9, -25.2], [24.5, -32.2], [32.7, -45.1]], [[13.3, -4.7], [21.4, -9.8], [32.6, -9.5], [44.5, -12.2], [55.4, -27.3]], [[14.4, 1.6], [24.6, 1.6], [32.9, 8.9], [46.2, 6.9], [64.6, 5.2]], [[11.3, 7.4], [15.4, 15.4], [26.8, 17.8], [37.9, 22.4], [50.3, 33]], [[3.5, 11.4], [2.7, 19.7], [5.9, 27.5], [13, 36.3], [23.8, 48.6]], [[-8.7, 9.4], [-11.4, 17.5], [-18.2, 23.8], [-16.6, 35.4], [-22.5, 49]], [[-13.3, 4.7], [-21.6, 9.5], [-30.5, 13.3], [-39.8, 20.2], [-55.8, 26.8]]] as const;
const HOT = ['#e8392c', '#a3101f', '#cf2020', '#f0563a', '#b01522', '#dc2c22', '#9a0d1b', '#e44427', '#bb1820', '#d32a22'].map(rgb);
/** The height and the lean of each tooth of frost. */
const RIME = [63, 0, 86, -14, 66, -29, 80, -7, 61, -16, 99, 7, 109, 22, 92, -19, 102, -5, 61, 27, 107, -11, 85, -14, 98, 28, 90, 7, 72, -14, 79, 4, 97, -27, 88, 28, 71, -5, 62, 18, 68, 10, 72, 27, 104, 3, 92, 20, 69, -19, 62, 0, 83, -18, 105, 28, 110, 22, 83, -12, 85, -23, 64, -11, 86, -21, 109, -26, 74, 16, 68, -20, 72, -24, 88, -1, 93, 27, 90, 5, 97, -12, 77, 13, 78, -7, 79, 2, 76, 27, 87, -1, 67, 7, 84, 19, 70, -21, 61, 30, 102, 23, 71, -26, 108, 20, 97, 3, 93, 16, 87, 12, 70, 4, 95, -20, 74, -28, 102, -16];
/** The cracks round a bolt. */
const SPLIT = [[[8, 2], [16, 4], [25, 4]], [[5, 5], [12, 9], [15, 15]], [[-4, 6], [-6, 12], [-9, 18]], [[-9, 0], [-17, 1], [-25, 5]], [[-8, -3], [-13, -8], [-21, -11]], [[0, -6], [-3, -12], [-4, -19]], [[7, -4], [10, -10], [20, -12]]] as const;
const CUT = { line: '#2c0610', deep: '#7c0c20', mid: '#c4152f', lit: '#ef3f45', hot: '#ff8a78', lip: '#ffe3d2' }, CUT_DARK = { ...CUT, mid: '#dc2a36', lit: '#ff5f55', deep: '#b01228' };
class Hand {
  /** The size of a square: 1 for one of 72 dots. */
  readonly u: number;
  constructor(readonly ground: Ground, readonly at: (square: number) => Square) {
    const wide = (sq: number) => { const { points: p } = at(sq); return Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]); }, u = (wide(27) + wide(35)) / 144;
    this.u = Math.abs(u - 1) < .06 ? 1 : u;
  }
  private thin(v: number) { return Math.max(1, Math.round(v * this.u)); }
  // ---- dots
  private under(x: number, y: number): Rgb | undefined { const { stone, width } = this.ground, i = (y * width + x) * 4; return stone && stone.data[i + 3] > 127 ? [stone.data[i], stone.data[i + 1], stone.data[i + 2]] : undefined; }
  mix(x: number, y: number, ink: Rgb, k = 1) {
    const { width, height, data, stone } = this.ground; if (x < 0 || y < 0 || x >= width || y >= height) return;
    const i = (y * width + x) * 4, was = data[i + 3] / 255;
    if (stone) {
      const from = was > .5 ? data : stone.data; if (k < 1 && was < .5 && stone.data[i + 3] < 128) return;
      for (let n = 0; n < 3; n++) data[i + n] = Math.round(from[i + n] * (1 - k) + ink[n] * k); data[i + 3] = 255; return;
    }
    const now = k + was * (1 - k); if (!now) return;
    for (let n = 0; n < 3; n++) data[i + n] = Math.round((ink[n] * k + data[i + n] * was * (1 - k)) / now); data[i + 3] = Math.round(now * 255);
  }
  /** The colour of the stone, darker or lighter by `k`. Over a board that the page draws, black or white glass does the same. */
  private tone(x: number, y: number, base: Rgb | undefined, k: number) { if (base) this.mix(x, y, mul(base, k)); else if (k < 1) this.mix(x, y, BLACK, 1 - k); else this.mix(x, y, WHITE, Math.min(1, (k - 1) * 1.6)); }
  // ---- shapes
  poly(points: readonly Dot[], ink: Rgb, k = 1) { fill(points, (x, y) => this.mix(x, y, ink, k)); }
  line([ax, ay]: Dot, [bx, by]: Dot, run: (x: number, y: number) => void, wide = 1) {
    ax = even(ax); ay = even(ay); bx = even(bx); by = even(by);
    if (wide < 2) { const n = Math.max(1, Math.abs(bx - ax), Math.abs(by - ay)); for (let i = 0; i <= n; i++) run(even(ax + (bx - ax) * i / n), even(ay + (by - ay) * i / n)); return; }
    const dx = bx - ax, dy = by - ay, long = Math.hypot(dx, dy); if (!long) return;
    const thin = (wide - 1) / 2, a = down(thin) / long, b = up(thin) / long, x0 = down(a * dy), x1 = down(b * dy), y0 = up(a * dx), y1 = up(b * dx);
    fill([[ax - x0, ay + y1], [bx - x0, by + y1], [bx + x1, by - y0], [ax + x1, ay - y0]], run);
  }
  private ink(a: Dot, b: Dot, hex: string, wide = 1) { const c = rgb(hex); this.line(a, b, (x, y) => this.mix(x, y, c), wide); }
  private oval(x: number, y: number, rx: number, ry: number, hex: string, hole = 0) {
    const c = rgb(hex), a = rx + .5, b = ry + .5;
    for (let v = -Math.ceil(b); v <= b; v++) for (let w = -Math.ceil(a); w <= a; w++) if ((w / a) ** 2 + (v / b) ** 2 <= 1 && (!hole || (w / (a - hole)) ** 2 + (v / (b - hole * .6)) ** 2 > 1)) this.mix(x + w, y + v, c);
  }
  // ---- one square
  quad(sq: number) { return this.at(sq).points.map(([x, y]) => [even(x), even(y)] as Dot); }
  private inner(sq: number, m: number): Dot[] { const [a, b, c, d] = this.quad(sq); return [[a[0] + m, a[1] + m], [b[0] - m - 1, b[1] + m], [c[0] - m - 1, c[1] - m - 1], [d[0] + m, d[1] - m - 1]]; }
  foot(sq: number): Dot { const [x, y] = this.at(sq).foot; return [even(x), even(y)]; }
  /** The left and the right end of each row of the stone. */
  private rows(sq: number, inset = 2) { const [a, b, c, d] = this.inner(sq, inset), n = Math.max(1, d[1] - a[1]); return { top: a[1], ends: Array.from({ length: n + 1 }, (_, j) => [even(a[0] + (d[0] - a[0]) * j / n), even(b[0] + (c[0] - b[0]) * j / n)] as const) }; }
  /** The mean colour near the front edge of the stone. */
  private mean(sq: number): Rgb | undefined {
    if (!this.ground.stone) return;
    const [, , c, d] = this.quad(sq), sum = [0, 0, 0]; let n = 0; for (let y = d[1] - 26; y < d[1] - 6; y++) for (let x = d[0] + 8; x < c[0] - 8; x++) { const dot = this.under(x, y); if (dot) { n++; dot.forEach((v, k) => { sum[k] += v; }); } }
    return n ? sum.map(v => v / n) as unknown as Rgb : undefined;
  }
  private middle(sq: number): Rgb | undefined {
    if (!this.ground.stone) return;
    const [a, , c, d] = this.inner(sq, 2), all: Rgb[] = []; for (let y = a[1] + 4; y < d[1] - 4; y += 2) for (let x = d[0] + 6; x < c[0] - 6; x += 2) { const dot = this.under(x, y); if (dot) all.push(dot); }
    return all.length ? [0, 1, 2].map(n => all.map(dot => dot[n]).sort((p, q) => p - q)[all.length >> 1]) as unknown as Rgb : undefined;
  }
  // ---- the signs
  /** The stone has sunk: a dark wall above and at the sides, and light on its lower edge. */
  moved(sq: number) {
    const i = this.inner(sq, 1), [a, b, c, d] = i, step = this.thin(4), wall = this.thin(7), base = this.mean(sq), m = maskOf(i), low = maskOf([[a[0], a[1] + step], [b[0], b[1] + step], c, d]);
    if (this.ground.stone) low.each((x, y) => { if (low.has(x, y)) { const own = this.under(x, y - step); if (own) this.mix(x, y, own); } });
    m.each((x, y) => { if (m.has(x, y)) this.mix(x, y, rgb('#120d22'), .3); });
    const face = (points: Dot[], k: number) => fill(points, (x, y) => this.tone(x, y, base, k)), side = this.thin(4), near = this.thin(3), far = this.thin(2);
    face([a, b, [b[0] - far, b[1] + wall], [a[0] + side, a[1] + wall]], .22); face([a, [a[0] + side, a[1] + wall], [d[0] + near, d[1]], d], .36); face([b, [b[0] - far, b[1] + wall], [c[0] - far, c[1]], c], .36);
    this.line([a[0] + side, a[1] + wall], [b[0] - far, b[1] + wall], (x, y) => this.tone(x, y, base, .5));
    this.line([d[0] + near, d[1] - 1], [c[0] - far, c[1] - 1], (x, y) => this.tone(x, y, base, 1.38)); this.line(d, c, (x, y) => this.tone(x, y, base, .22));
  }
  /** Boots from the first square to the last one: at most five, and never one under a piece. */
  prints(from: number, to: number, busy: readonly number[]) {
    const { u } = this, a = this.foot(from), b = this.foot(to), y0 = a[1] - 11 * u, y1 = b[1] - 11 * u, dx = b[0] - a[0], dy = (y1 - y0) / .86, n = Math.hypot(dx, dy); if (n < 1) return;
    const ux = dx / n, uy = dy / n, px = -uy, py = ux, turn = Math.round((Math.atan2(-uy, ux) * 180 / Math.PI - 90) / 15) * 15 * Math.PI / 180;
    const stands = busy.map(sq => this.foot(sq)), free = (x: number, y: number) => !stands.some(([fx, fy]) => Math.abs(x - fx) < 21 * u && y > fy - 56 * u && y < fy + 8 * u);
    const put = (x: number, y: number, left: boolean, on: number, m: number) => { if (!inside(this.inner(on, m), x, y) || !free(x, y)) return; this.boot(Math.round(x), Math.round(y), turn, left); };
    const landing = this.inner(to, 7);
    let best: readonly [cost: number, x: number, y: number] | undefined;
    for (let off = -32; off < 33; off++) for (let t = -30; t < 31; t++) {
      const x = b[0] - ux * t * u + px * off * u, y = y1 + (-uy * t + py * off) * .86 * u, cost = Math.abs(off) + Math.abs(t - 16) * .8 + (t < 0 ? 6 : 0);
      if ((!best || cost < best[0]) && inside(landing, x, y) && free(x, y)) best = [cost, x, y];
    }
    let side = 0; if (best) { put(best[1], best[2], false, to, 7); side = 1; }
    const way: (readonly [x: number, y: number, on: number])[] = [9, -6].map(t => [a[0] + ux * t * u, y0 + uy * t * .86 * u, from] as const), files = (to & 7) - (from & 7), ranks = (to >> 3) - (from >> 3), far = Math.max(Math.abs(files), Math.abs(ranks));
    if (!files || !ranks || Math.abs(files) === Math.abs(ranks)) for (let j = 1; j < far; j++) { const sq = from + (Math.sign(files) + 8 * Math.sign(ranks)) * j, [x, foot] = this.foot(sq), y = foot - 11 * u; for (const t of far > 2 ? [0] : [8, -8]) way.push([x + ux * t * u, y + uy * t * .86 * u, sq]); }
    way.sort((p, q) => (q[0] - p[0]) * ux + (q[1] - p[1]) * uy / .86);
    for (const [x, y, on] of (way.length > 4 ? [way[0], ...way.slice(-3)] : way)) { const k = side++ % 2 ? 4.6 : -4.6; put(x + px * k * u, y + py * k * .86 * u, k > 0, on, 6); }
  }
  private boot(cx: number, cy: number, turn: number, left: boolean) {
    for (const [x, y, colour] of bootOf(turn, left, Math.max(.8, this.u))) this.mix(cx + x, cy + y, colour);
  }
  /** Cut out of the stone and filled with red. The light comes from the upper left, and the grain of the stone stays. */
  private carve(m: Mask, sq: number) {
    const tone = ([r, g, b]: Rgb) => (30 * r + 59 * g + 11 * b) / 100, base = this.middle(sq), mid = base ? tone(base) : 128, cut = Object.fromEntries(Object.entries(mid < 92 ? CUT_DARK : CUT).map(([k, v]) => [k, rgb(v)]));
    m.each((x, y) => {
      if (m.has(x, y)) {
        const own = this.under(x, y), grain = own ? tone(own) - mid : 0, over = m.has(x, y - 1), two = over && m.has(x, y - 2);
        this.mix(x, y, !m.has(x, y + 1) && over ? cut.hot : !m.has(x - 1, y) || !over ? cut.line : !two ? cut.deep : grain < -12 ? cut.deep : grain > 9 ? cut.lit : cut.mid);
      } else if (m.rim(x, y)) this.mix(x, y, m.has(x, y - 1) || m.has(x - 1, y) ? cut.lip : cut.line);
    }, 1);
  }
  /** You can capture it: four red corners. */
  capture(sq: number) {
    const { top, ends } = this.rows(sq), n = ends.length, w = 20 * this.u, h = Math.round(18 * this.u), m = box(this.quad(sq));
    for (let k = 0; k < 4; k++) for (let j = 0; j < h; j++) {
      const row = k < 2 ? j : n - 1 - j; let long = w * Math.max(0, 1 - (j / h) ** .9) ** (1 / .9);
      for (const [t, deep, way] of [[.42, 2.6, 1], [.72, 1.6, -1]]) long += Math.max(0, deep * (1 - Math.abs(j - h * (k % 2 ? t : 1 - t)) / 2.2)) * way;
      for (let i = 0; i < Math.max(0, even(long)); i++) m.add(k === 0 || k === 3 ? ends[row][0] + i : ends[row][1] - i, top + row);
    }
    this.carve(m, sq);
  }
  /** Fittings follow the sides of the stone. A card target has a diamond cut into each elbow. */
  corners(sq: number, target: boolean) {
    const metal = target ? AQUA : SILVER;
    this.poly(this.inner(sq, 3), target ? metal.own : rgb('#b4a3ff'), target ? .16 : .21);
    const { top, ends } = this.rows(sq, 4), m = box(this.quad(sq));
    const arm = this.thin(target ? 18 : 16), width = Math.max(3, this.thin(4)) + Number(target);
    ends.forEach(([left, right], row) => {
      const y = Math.min(row, ends.length - 1 - row);
      if (y >= arm) return;
      for (let x = 0; x < arm; x++) {
        const depth = Math.min(x, y), along = Math.max(x, y);
        if (x + y < 3 || (x + y > 2 * width + 2 && (depth >= width || along + depth * 2 >= arm))) continue;
        if (target && Math.abs(x - (width - 1)) + Math.abs(y - (width - 1)) <= 1) continue;
        m.add(left + x, top + row);
        m.add(right - x, top + row);
      }
    });
    this.bevel(m, metal);
  }
  private bevel(m: Mask, metal: typeof BRASS) {
    m.each((x, y) => {
      if (m.has(x, y)) {
        const lit = !m.has(x - 1, y) || !m.has(x, y - 1);
        const dark = !m.has(x + 1, y) || !m.has(x, y + 1);
        this.mix(x, y, lit ? metal.light : dark ? metal.shade : metal.own);
      } else if (m.rim(x, y)) this.mix(x, y, metal.edge);
    });
  }
  /** Show the attacker's side on the threatened stone. The longer axis wins for a knight.
   * On a file, flank the piece so the head or the shadow cannot hide the warning. */
  danger(sq: number, from: number) {
    const a = this.foot(sq), b = this.foot(from);
    const files = Math.abs((from & 7) - (sq & 7)), ranks = Math.abs((from >> 3) - (sq >> 3));
    const dx = files && files >= ranks ? Math.sign(b[0] - a[0]) : 0;
    const dy = ranks >= files ? Math.sign(b[1] - a[1]) || 1 : 0;
    // On the small sheet a round token fills the middle of each side. Use the corners.
    const small = !this.ground.stone && this.u < .85, gem = small ? SMALL_RUBY : RUBY;
    const { top, ends } = this.rows(sq, small ? 4 : 5), last = ends.length - 1;
    const back = small ? .12 : .18, front = small ? .88 : .74;
    const rows = dy < 0 ? [back] : dy > 0 ? [front] : small ? [back, front] : [.5];
    for (const side of dx ? [dx] : [-1, 1]) for (const along of rows) {
      const row = Math.round(last * along);
      const [left, right] = ends[row], x = side < 0 ? left : right - gem[0].length + 1;
      const y = top + row - (gem.length >> 1);
      gem.forEach((line, j) => {
        for (let i = 0; i < line.length; i++) if (line[i] !== '.') this.mix(x + i, y + j, GARNET[+line[i]]);
      });
    }
  }
  /** Freeze can take this piece: frost comes in from the edges of the stone. */
  freeze(sq: number) {
    const i = this.inner(sq, 2), teeth = box(this.quad(sq)), shade = box(this.quad(sq)), stone = maskOf(this.inner(sq, 1)); let n = 0;
    i.forEach((p, s) => {
      const q = i[(s + 1) % 4], long = Math.hypot(q[0] - p[0], q[1] - p[1]), k = Math.round(long / (6.4 * this.u)), e = [(q[0] - p[0]) / long, (q[1] - p[1]) / long];
      for (let j = 0; j < k; j++) {
        const t = (j + .5) / k * long, edge = Math.min(t, long - t) / (long / 2), high = (10.5 - 6 * edge) * RIME[n % RIME.length] / 100 * this.u, lean = RIME[(n + 1) % RIME.length] / 10 * this.u, w = 3.4 * this.u; n += 2;
        const P = (u: number, v: number): Dot => [p[0] + e[0] * (t + u) - e[1] * v, p[1] + e[1] * (t + u) + e[0] * v * .92], add = (m: Mask, points: Dot[]) => fill(points.map(([x, y]) => [Math.trunc(x), Math.trunc(y)]), (x, y) => { if (stone.has(x, y)) m.add(x, y); });
        add(teeth, [P(-w, -1), P(w, -1), P(lean, high)]); add(shade, [P(w * .2, -1), P(w, -1), P(lean, high)]);
      }
    });
    teeth.each((x, y) => {
      if (teeth.has(x, y)) this.mix(x, y, rgb(shade.has(x, y) ? '#8fd8ef' : '#f7feff')); else if (!stone.has(x, y)) return;
      else if (teeth.rim(x, y)) this.mix(x, y, rgb('#1c4a72')); else if (teeth.has(x, y - 2)) this.mix(x, y, BLACK, .38);
    }, 2);
  }
  get rise(): number { return this.thin(LIFT); }
  /** The piece of your first row that you hold before the match: its stone stays down and lies in warm light, and the stone of the same piece opposite has half of it (films/ln20-board). */
  gold(sq: number, force: number) {
    const q = this.quad(sq), [cx, cy] = this.foot(sq), xs = q.map(p => p[0]), ys = q.map(p => p[1]), wide = Math.max(...xs) - Math.min(...xs), tall = Math.max(...ys) - Math.min(...ys), m = maskOf(this.inner(sq, 3)), clip = (v: number, high: number) => Math.max(0, Math.min(high, v));
    m.each((x, y) => {
      if (!m.has(x, y)) return;
      const far = Math.hypot((x - cx) / (wide * .52), (y - cy + 6 * this.u) / (tall * .88)), light = Math.round(clip(1.36 - far ** 1.35, 1.3) * force * 9) / 9, k = clip(light * .75, .88), own = this.under(x, y);
      if (!own) { this.mix(x, y, [255, 197, 63], k * .8); return; }
      const grain = own[0] * .28 + own[1] * .59 + own[2] * .13; this.mix(x, y, own.map((v, n) => clip((v + v * ([1.13, .9, .72][n] - 1) * clip(light, 1)) * (1 - .65 * k) + ([255, 197, 63][n] * .88 + grain * .19) * k, 255)) as unknown as Rgb);
    });
  }
  /** The stone comes up with a gold edge: this piece is in your hand. It stands LIFT dots higher. */
  picked(sq: number) {
    const [, , c, d] = this.quad(sq), rise = this.thin(LIFT), own = maskOf(this.inner(sq, 2)), base = this.middle(sq), i = this.inner(sq, 2).map(([x, y]) => [x, y - rise] as Dot), [p, q, r, s] = i, gold = rgb('#fff0b0');
    this.poly([[d[0], d[1] - rise], [c[0], c[1] - rise], c, d], rgb('#0b0a14'), this.ground.stone ? 1 : .8);
    own.each((x, y) => { if (!own.has(x, y)) return; const stone = this.under(x, y); if (stone) this.mix(x, y - rise, stone); this.mix(x, y - rise, gold, .2); });
    fill([s, r, [r[0], r[1] + rise], [s[0], s[1] + rise]], (x, y) => this.tone(x, y, base, .52));
    const edge = (y: number, k: number) => this.line([s[0], s[1] + y], [r[0], r[1] + y], (x, v) => this.tone(x, v, base, k)); edge(rise, .26); edge(rise - 1, .38); edge(2, .7);
    for (const x of [13, 31, 46]) this.line([s[0] + x * this.u, s[1] + 3], [s[0] + x * this.u - 1, s[1] + rise - 2], (v, y) => this.tone(v, y, base, .34));
    this.path([[p[0] - 1, p[1] - 1], [q[0] + 1, q[1] - 1], [r[0] + 1, r[1]], [r[0] + 1, r[1] + rise]], '#1a1016'); this.path([[p[0] - 1, p[1] - 1], [s[0] - 1, s[1]], [s[0] - 1, s[1] + rise]], '#1a1016');
    for (const [k, ink] of [[0, '#ffd24d'], [1, '#fff6cf']] as const) this.path([[p[0] + k, p[1] + k], [q[0] - k, q[1] + k], [r[0] - k, r[1] - k], [s[0] + k, s[1] - k], [p[0] + k, p[1] + k]], ink);
    this.ink([s[0], s[1] + 1], [r[0], r[1] + 1], '#c07a1e');
  }
  private path(points: Dot[], hex: string) { for (let i = 1; i < points.length; i++) this.ink(points[i - 1], points[i], hex); }
  /** How far a stone slides that can be pushed from `sq` to `to`. */
  slide(sq: number, to: number): Dot { const a = this.foot(sq), b = this.foot(to); return [Math.sign(b[0] - a[0]) * ((to & 7) === (sq & 7) ? 0 : 1) * this.thin(6), Math.sign(b[1] - a[1]) * ((to >> 3) === (sq >> 3) ? 0 : 1) * this.thin(5)]; }
  /** The stone slides out of its place, and two arrows lie on the free square. `red`: you can also capture. */
  push(sq: number, to: number, red: boolean) {
    const [sx, sy] = this.slide(sq, to), q = this.quad(sq), i = this.inner(sq, 2), own = maskOf(i), base = this.middle(sq), { width, height, stone } = this.ground;
    const top = new Hand({ width, height, data: new Uint8Array(width * height * 4), stone }, this.at); if (red) top.capture(sq);
    const moved = i.map(([x, y]) => [x + sx, y + sy] as Dot), there = maskOf(moved);
    fill(q, (x, y) => { if (stone || !there.has(x, y)) this.tone(x, y, base, .2); }); fill(moved.map(([x, y]) => [x + 2, y + 3]), (x, y) => { if (stone || !there.has(x, y)) this.mix(x, y, rgb('#0a0810'), .55); });
    own.each((x, y) => { if (!own.has(x, y)) return; const n = (y * width + x) * 4, { data } = top.ground, dot = data[n + 3] > 127 ? [data[n], data[n + 1], data[n + 2]] as Rgb : this.under(x, y); if (dot) this.mix(x + sx, y + sy, dot); });
    const [a, b, c, d] = moved, edge = (p: Dot, r: Dot, k: number) => this.line(p, r, (x, y) => this.tone(x, y, base, k)); edge(d, a, 1.2); edge(a, b, 1.2); edge(b, c, .4); edge(c, d, .4); edge([d[0], d[1] + 1], [c[0], c[1] + 1], .3);
    const mean = (points: readonly Dot[]) => [points.reduce((n, p) => n + p[0], 0) / 4, points.reduce((n, p) => n + p[1], 0) / 4] as Dot, from = mean(q), next = mean(this.quad(to)), dx = next[0] - from[0], dy = (next[1] - from[1]) / .88, n = Math.hypot(dx, dy), e = dx / n, s = dy / n, { u } = this;
    for (const t of (to & 7) === (sq & 7) || (to >> 3) === (sq >> 3) ? [-17, -1] : [-22, -6]) {
      const P = (v: number, w: number): Dot => [next[0] + (v * e - w * s) * u, next[1] + (v * s + w * e) * .88 * u], shape = [P(t + 8.5, 0), P(t, 10.5), P(t - 6.6, 10.5), P(t + 1.9, 0), P(t - 6.6, -10.5), P(t, -10.5)], m = box(shape);
      m.each((x, y) => { let on = 0; for (const v of [.125, .375, .625, .875]) for (const w of [.125, .375, .625, .875]) if (inside(shape, x + w, y + v)) on++; if (on > 7) m.add(x, y); });
      m.each((x, y) => { if (m.has(x, y)) this.mix(x, y, rgb(!m.has(x, y - 1) ? '#8d879f' : !m.has(x, y - 2) ? '#cfc8cf' : '#f3eee0')); else if (m.rim(x, y) || m.rim(x, y + 1)) this.mix(x, y, rgb('#1b1730')); }, 2);
    }
  }
  /** The king in check: his stone breaks. A third of it keeps its own colour between the cracks. */
  check(sq: number) {
    const q = this.inner(sq, 1), m = maskOf(q), X = q.reduce((n, p) => n + p[0], 0) / 4, Y = this.foot(sq)[1] - 9 * this.u, R = CRACKS.map(way => way.map(([x, y]) => [X + x * this.u, Y + y * this.u] as Dot)), n = R.length, whole = (p: Dot) => [even(p[0]), even(p[1])] as Dot;
    const lay = (x: number, y: number, ink: Rgb, k = 1) => { if (m.has(x, y)) this.mix(x, y, ink, k); }, shard = (points: Dot[], ink: Rgb, k: number) => fill(points.map(whole), (x, y) => lay(x, y, ink, k)), wide = (p: Dot, r: Dot, hex: string, w = 1) => { const ink = rgb(hex); this.line(p, r, (x, y) => lay(x, y, ink), w > 1 ? this.thin(w) : 1); };
    m.each((x, y) => lay(x, y, rgb('#5a0a18'), .2));
    R.forEach((p, i) => { const r = R[(i + 1) % n]; shard([[X, Y], p[0], p[1], r[1], r[0]], HOT[i], .9); if (i % 5 !== 1 && i % 5 !== 3) shard([p[1], p[2], r[2], r[1]], HOT[(i * 3 + 2) % n], .82); if (i % 5 === 0 || i % 5 === 2) shard([p[2], p[3], p[4], r[4], r[3], r[2]], HOT[(i * 3 + 5) % n], .72); });
    R.forEach((p, i) => { const r = R[(i + 1) % n]; [4, 3, 3, 2].forEach((w, k) => wide(p[k], p[k + 1], '#26030c', w)); if (i % 4 !== 1) wide(p[1], r[1], '#26030c', 2); if (i === 0 || i === 3 || i === 6) wide(p[2], r[2], '#26030c', 2); wide(p[0], p[1], '#ffcf8a'); wide(p[1], p[2], '#ff7440'); });
    q.forEach((p, i) => this.ink(p, q[(i + 1) % 4], '#4d0713', 2));
  }
  /** From the piece that gives check to the king: one hard line. It bends where the attack goes over the heads. */
  threat(from: number, to: number, arc: boolean) {
    const { u } = this, a = this.foot(from), b = this.foot(to), ax = a[0], ay = a[1] - 3 * u, bx = b[0], by = b[1] - 7 * u, dx = bx - ax, dy = by - ay, n = Math.hypot(dx, dy) || 1, c = dx / n, s = dy / n, p: Dot = [ax + c * 20 * u, ay + s * 12 * u], e: Dot = [bx - c * 17 * u, by - s * 17 * u];
    const side = dy > 0 || !dy && dx > 0 ? -1 : 1, k: Dot = [ax + dx / 2 + side * .25 * dy, ay + dy / 2 - side * .25 * dx], way = arc ? Array.from({ length: 25 }, (_, i): Dot => { const t = i / 24; return [(1 - t) ** 2 * p[0] + 2 * t * (1 - t) * k[0] + t * t * e[0], (1 - t) ** 2 * p[1] + 2 * t * (1 - t) * k[1] + t * t * e[1]]; }) : [p, e];
    for (const [wide, ink] of [[6, '#3a0510'], [4, '#d01a2a'], [1, '#ffc4a0']] as const) for (let i = 1; i < way.length; i++) this.ink(way[i - 1], way[i], ink, wide > 1 ? Math.max(2, this.thin(wide)) : 1);
  }
  /** The piece that gives check stands on the hot root of the line. */
  source(sq: number, up = 0) { const [x, low] = this.foot(sq), y = low - this.thin(up || 1) * Number(up > 0), { u } = this; for (const [k, ink] of [[2, '#3a0510'], [0, '#a80f22'], [-4, '#e23a2e'], [-10, '#ff7a4e']] as const) this.oval(x, Math.round(y - 3 * u), Math.round((27 + k) * u), Math.round((11 + k * .6) * u), ink); }
  /** Checkmate: this piece guards a way out of the king. The same red, but only a ring and no line. */
  guard(sq: number) { const [x, y] = this.foot(sq), { u } = this, at = Math.round(y - 3 * u); for (const [k, ink, hole] of [[2, '#3a0510', 7], [0, '#a80f22', 4], [-1, '#ff5a40', 2]] as const) this.oval(x, at, Math.round((28 + k) * u), Math.round((12 + k * .6) * u), ink, Math.max(1, hole * u)); }
  /** Ice Wall round a token: eight blocks of ice that touch, so nothing comes in. */
  wall(sq: number) {
    const [a, b, c, d] = this.quad(sq), x = Math.round((a[0] + b[0] + c[0] + d[0]) / 4), y = Math.round((a[1] + b[1] + c[1] + d[1]) / 4), r = (c[0] - d[0]) * .475, wide = Math.max(4, this.thin(10)), [edge, ice, light] = ['#0b2b45', '#5cc3ee', '#e6fbff'].map(rgb), n = Math.ceil(r);
    for (let v = -n; v <= n; v++) for (let w = -n; w <= n; w++) {
      const far = Math.hypot(w, v); if (far > r || far < r - wide) continue;
      const turn = (Math.atan2(v, w) / Math.PI * 4 + 8.5) % 1, joint = Math.min(turn, 1 - turn) * far * Math.PI / 4;
      this.mix(x + w, y + v, far > r - 1.2 || far < r - wide + 1.2 || joint < .7 ? edge : far > r - wide / 2 ? light : ice);
    }
  }
  /** The cut follows the pitch of the stone. Light catches the back bevel. */
  private facet(cx: number, cy: number, w: number, h: number, ink: typeof BRASS, open = false) {
    for (let y = -h; y <= h; y++) {
      const half = Math.round(w * (1 - Math.abs(y) / h));
      for (let x = -half; x <= half; x++) {
        const inset = half - Math.abs(x);
        if (open && inset > 6) continue;
        let face = ink.own;
        if (inset < 2 || open && inset >= 5) face = ink.edge;
        else if (y < 0 && (x <= 0 || inset < 4)) face = ink.light;
        else if (y >= 0 && (x > 0 || inset < 4)) face = ink.shade;
        this.mix(cx + x, cy + y, face);
      }
    }
  }
  private centre(sq: number): Dot {
    const [a, b, c, d] = this.quad(sq);
    return [even((a[0] + b[0] + c[0] + d[0]) / 4), even((a[1] + d[1]) / 2)];
  }
  /** The landing ring has an open centre for the moving figure. */
  private landing(sq: number) {
    const [x, y] = this.centre(sq), w = this.thin(24), h = this.thin(21), cut = this.thin(13);
    const ring = box(this.quad(sq));
    for (let j = -h; j <= h; j++) for (let i = -w; i <= w; i++) {
      const a = w - Math.abs(i), b = h - Math.abs(j), depth = Math.min(a, b, a + b - cut);
      if (depth >= 0 && depth < 3) ring.add(x + i, y + j);
    }
    this.bevel(ring, BRASS);
  }
  /** Keep the point and the dashes clear of every legal step on this file or diagonal. */
  aim({ from, to, landing }: NonNullable<Signs['aim']>, cues: readonly Cue[]) {
    const [x, y] = this.centre(to), [a, b] = this.centre(from);
    const dx = a - x, dy = b - y, length = Math.hypot(dx, dy);
    if (!length) return;
    if (landing) this.landing(to);
    const gaps = cues.filter(c => c.kind === 'step' && c.square !== to).map(c => this.centre(c.square));
    const margin = this.thin(11) + 3;
    const at = (t: number): Dot => [even(x + t * dx / length), even(y + t * dy / length)];
    drawRoute(at(landing ? length : length - this.thin(23)), at(landing ? this.thin(24) + 4 : margin), (u, v, wide, high, ink) => {
      for (let j = v; j < v + high; j++) for (let i = u; i < u + wide; i++) this.mix(i, j, BRASS[ink]);
    }, { gaps, margin });
  }
  step(sq: number) { this.facet(...this.centre(sq), this.thin(11), this.thin(8), BRASS); }
  /** A rival's reach is hollow. On an occupied stone leave the middle for the piece. */
  reach(sq: number, occupied: boolean) {
    this.poly(this.inner(sq, 3), rgb('#b4a3ff'), .18);
    const [x, y] = this.centre(sq);
    if (!occupied) this.facet(x, y, this.thin(11), this.thin(8), SILVER, true);
    else {
      const { top, ends } = this.rows(sq, 3), row = Math.round((ends.length - 1) * .83), w = this.thin(6);
      for (const dir of [0, 1]) this.facet(ends[row][dir] + (dir ? -w : w), top + row, w, this.thin(5), SILVER);
    }
  }
  /** This cannot be: a red cross from corner to corner, so that it shows round a token too. */
  refuse(sq: number) { const [a, b, c, d] = this.inner(sq, this.thin(7)); for (const [wide, ink] of [[8, '#2a0610'], [5, '#e0342e'], [1, '#ffb9a0']] as const) for (const [p, q] of [[a, c], [b, d]]) this.ink(p, q, ink, wide > 1 ? Math.max(3, this.thin(wide)) : 1); }
  /** Hit from a distance: nobody walked, so there are no prints. A bolt stands in the split stone. */
  shot(sq: number) {
    this.moved(sq); const { u } = this, [x, foot] = this.foot(sq), y = Math.round(foot - 8 * u), base = this.middle(sq), P = ([a, b]: Dot): Dot => [x + Math.round(a * u), y + Math.round(b * u)];
    for (const way of SPLIT) { const points = [[x, y] as Dot, ...way.map(P)]; for (const [end, wide] of [[3, 3], [4, 1]]) for (let i = 1; i < end; i++) this.ink(points[i - 1], points[i], '#120c1c', wide); this.line([points[1][0], points[1][1] + 2], [points[2][0], points[2][1] + 2], (a, b) => this.tone(a, b, base, 1.5)); }
    this.oval(x, y, this.thin(6), this.thin(4), '#0c0814');
    const e = P([13, -33]); for (const [wide, ink] of [[6, '#1a1016'], [4, '#c07a1e'], [2, '#ffd257']] as const) this.ink([x, y], e, ink, Math.max(2, this.thin(wide))); this.ink(P([2, -8]), [e[0] - 1, e[1]], '#fff6cf');
    for (const k of [0, 1]) for (const s of [-1, 1]) for (const [dx, dy, ink] of [[8, 5, '#1a1016'], [6, 3, s < 0 ? '#c9d4e2' : '#8494ab']] as const) this.poly([[-1 - k * 2, 2 + k * 6], [s * dx - k * 2, -(dx === 8 ? 3 : 1) + k * 6], [s * (dx - 2 + (dx === 6 ? 1 : 0)) - k * 2, dy + k * 6]].map(([a, b]) => [e[0] + Math.round(a * u), e[1] + Math.round(b * u)] as Dot), rgb(ink));
  }
}

export const anySign = (s: Signs) => !!(s.last.length || s.hits?.length || s.check !== undefined || s.lines.length || s.guards?.length || s.chosen !== undefined || s.refused !== undefined || s.walls?.length || s.cues?.length || s.aim?.landing);
/** Draws all signs of a board, the floors first and the red line last. */
export function drawSigns(ground: Ground, signs: Signs, at: (square: number) => Square): void {
  const hand = new Hand(ground, at), { last, walks = [], hits = [], check, lines, guards = [], chosen, cues = [], busy = [], aim } = signs;
  for (const sq of last) if (!hits.includes(sq)) hand.moved(sq);
  for (const sq of hits) hand.shot(sq);
  if (check !== undefined) hand.check(check);
  for (const { square, kind } of cues) {
    if (kind === 'reach') hand.reach(square, busy.includes(square));
    if (kind === 'looked' || kind === 'target') hand.corners(square, kind === 'target');
  }
  for (const { square, kind, to } of cues) { if (kind === 'freeze') hand.freeze(square); if (kind === 'danger' && square !== chosen) hand.danger(square, to ?? square); if (kind === 'capture') hand.capture(square); }
  for (const { from, to } of walks) if (from !== to) hand.prints(from, to, busy);
  if (aim && (aim.landing || cues.some(c => c.kind === 'step' && c.square === aim.to))) hand.aim(aim, cues);
  for (const sq of signs.walls ?? []) hand.wall(sq);
  if (chosen !== undefined) hand.picked(chosen);
  for (const { square, kind, to } of cues) if (kind === 'gold') { hand.gold(square, 1); if (to !== undefined) hand.gold(to, .5); }
  // A piece in your hand can be in danger as well: the warning then stands on the raised stone.
  const lifted = (sq: number): Square => { const { points, foot } = at(sq), rise = hand.rise; return sq === chosen ? { points: points.map(([x, y]) => [x, y - rise] as Dot), foot: [foot[0], foot[1] - rise] } : at(sq); };
  for (const { square, kind, to } of cues) if (kind === 'danger' && square === chosen) new Hand(ground, lifted).danger(square, to ?? square);
  for (const { square, kind, to } of cues) if (kind === 'push' || kind === 'both') { if (to === undefined) hand.capture(square); else hand.push(square, to, kind === 'both'); }
  for (const { from, to, arc } of lines) hand.threat(from, to, arc);
  for (const sq of guards) hand.guard(sq);
  for (const { from } of lines) hand.source(from, from === chosen ? LIFT : 0);
  for (const { square, kind } of cues) if (kind === 'step') hand.step(square);
  if (signs.refused !== undefined) hand.refuse(signs.refused);
}
