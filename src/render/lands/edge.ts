import type { LandName } from './pick';

/** What lives on the frame of the board: lava, vines, ice, thorns, clouds, blossom. It is drawn once, by hand rules, on the
 * figures' own pixel grid, and it never touches a square, a letter or a stud. The board shows it below the figures. */
type Point = readonly [x: number, y: number];
/** Four corners on the screen in pixels of the board, y down: far left, far right, near right, near left. */
export type Quad = readonly [Point, Point, Point, Point];
export interface Frame {
  wide: number; tall: number;
  /** The edge of the squares and the outer edge of the frame. */
  inner: Quad; outer: Quad;
  /** The letters and the studs: middle, half width, half height. */
  keep: readonly (readonly [x: number, y: number, w: number, h: number])[];
  /** The four stones with a jewel, in the same way. They stay open to view. */
  gems: readonly (readonly [x: number, y: number, w: number, h: number])[];
}
/** How a pixel lives: it stays, its colour runs along the frame, it glows and fades, it leans in the wind, it only lights the stone, or it leans and
 * may hang over the outer edge of the stone. */
const STILL = 0, FLOW = 1, PULSE = 2, SWAY = 3, LIGHT = 4, HANG = 5;
export const INKS = 12;

interface Style { inks: string; draw(pen: Pen): void }

const random = (seed: number) => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

class Pen {
  /** Ink, phase, life and weight of each pixel. */
  readonly data: Uint8Array<ArrayBuffer>;
  readonly any: () => number;
  /** The four sides, clockwise from the near left corner. */
  readonly sides: { from: Point; to: Point; out: Point; long: number; start: number }[] = [];
  readonly round: number;
  /** One small unit: about one pixel on a laptop, less on a phone. */
  readonly unit: number;
  constructor(readonly frame: Frame, seed: number) {
    this.data = new Uint8Array(frame.wide * frame.tall * 4);
    this.any = random(seed);
    const [a, b, c, d] = frame.outer;
    let start = 0;
    for (const [from, to] of [[d, a], [a, b], [b, c], [c, d]]) {
      const x = to[0] - from[0], y = to[1] - from[1], long = Math.hypot(x, y);
      this.sides.push({ from, to, out: [y / long, -x / long], long, start }); start += long;
    }
    this.round = start;
    this.unit = Math.max(.5, Math.min(1.25, (c[0] - d[0]) / 660));
  }
  from(low: number, high: number) { return low + this.any() * (high - low); }
  /** The place `s` pixels along the frame and `o` pixels outside its edge. */
  at(s: number, o: number): Point {
    s = (s % this.round + this.round) % this.round;
    const side = this.sides[this.sides.filter(v => s >= v.start).length - 1], t = (s - side.start) / side.long;
    return [side.from[0] + (side.to[0] - side.from[0]) * t + side.out[0] * o, side.from[1] + (side.to[1] - side.from[1]) * t + side.out[1] * o];
  }
  /** How far a pixel lies outside the edge, and how far along. */
  where(x: number, y: number): readonly [out: number, along: number] {
    let far = -Infinity, s = 0;
    for (const v of this.sides) {
      const dx = x - v.from[0], dy = y - v.from[1], o = dx * v.out[0] + dy * v.out[1];
      if (o > far) { far = o; s = v.start + Math.min(v.long, Math.max(0, (dx * -v.out[1] + dy * v.out[0]))); }
    }
    return [far, s];
  }
  /** Free: outside the squares by `gap` pixels, and clear of letters and studs. */
  free(x: number, y: number, gap = 2): boolean {
    const { inner, keep, wide, tall } = this.frame;
    if (x < 0 || y < 0 || x >= wide || y >= tall) return false;
    if (y > inner[0][1] - gap && y < inner[3][1] + gap) {
      const t = (y - inner[0][1]) / (inner[3][1] - inner[0][1]);
      if (x > inner[0][0] + (inner[3][0] - inner[0][0]) * t - gap && x < inner[1][0] + (inner[2][0] - inner[1][0]) * t + gap) return false;
    }
    return !keep.some(k => Math.abs(x - k[0]) < k[2] && Math.abs(y - k[1]) < k[3]) && !this.onGem(x, y);
  }
  /** On a jewel, or within `w` and `h` pixels of it. */
  onGem(x: number, y: number, w = 0, h = 0): boolean { return this.frame.gems.some(g => Math.abs(x - g[0]) < g[2] + w && Math.abs(y - g[1]) < g[3] + h); }
  dot(x: number, y: number, ink: number, life = STILL, phase = 0, weight = 255): boolean {
    x = Math.floor(x); y = Math.floor(y);
    if (!this.free(x, y)) return false;
    // Texture rows count from the bottom.
    this.data.set([ink, Math.floor((phase % 256 + 256) % 256), life, weight], ((this.frame.tall - 1 - y) * this.frame.wide + x) * 4);
    return true;
  }
  taken(x: number, y: number): boolean {
    const { wide, tall } = this.frame;
    return x >= 0 && y >= 0 && x < wide && y < tall && this.data[((tall - 1 - Math.floor(y)) * wide + Math.floor(x)) * 4 + 3] > 0;
  }
  /** Each pixel within `reach` of the edge of the frame. */
  band(low: number, high: number, each: (x: number, y: number, out: number, along: number) => void): void {
    const { outer, wide, tall } = this.frame, xs = outer.map(p => p[0]), ys = outer.map(p => p[1]);
    const y0 = Math.max(0, Math.floor(Math.min(...ys) - high)), y1 = Math.min(tall, Math.ceil(Math.max(...ys) + high));
    const x0 = Math.max(0, Math.floor(Math.min(...xs) - high)), x1 = Math.min(wide, Math.ceil(Math.max(...xs) + high));
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const [out, along] = this.where(x + .5, y + .5);
      if (out < low) { // jump over the squares
        const right = this.sides[2], edge = right.from[0] + (right.to[0] - right.from[0]) * (y - right.from[1]) / (right.to[1] - right.from[1]) + low;
        if (x < edge - 2) x = Math.floor(edge - 2);
        continue;
      }
      if (out <= high) each(x, y, out, along);
    }
  }
  /** A soft wave along the frame, -1 to 1, that closes at its end. */
  wave(s: number, long: number, shift: number): number {
    const turns = Math.max(1, Math.round(this.round / long)), a = s / this.round * Math.PI * 2;
    return (Math.sin(a * turns + shift) + .6 * Math.sin(a * Math.round(turns * 2.3) + shift * 2.7) + .35 * Math.sin(a * Math.round(turns * 4.7) + shift * 5.1)) / 1.95;
  }
  /** How near a corner: 1 at it, 0 from `reach` pixels on. */
  corner(s: number, reach: number): number {
    let near = Infinity;
    for (const v of this.sides) { const d = Math.abs(s - v.start); near = Math.min(near, d, this.round - d); }
    return Math.max(0, 1 - near / reach);
  }
  /** Light round what shines: each empty pixel up to three pixels from it, and how far. `shines` reads a pixel by its place in the picture. */
  halo(shines: (at: number) => boolean, light: (x: number, y: number, near: number) => void): void {
    const { wide, tall } = this.frame, far = new Float32Array(wide * tall).fill(9);
    for (let at = 0; at < far.length; at++) if (shines(at)) {
      const row = Math.floor(at / wide), col = at % wide;
      for (let j = Math.max(-3, -row); j <= Math.min(3, tall - 1 - row); j++) for (let i = Math.max(-3, -col); i <= Math.min(3, wide - 1 - col); i++) {
        const to = at + j * wide + i; far[to] = Math.min(far[to], Math.hypot(i, j));
      }
    }
    for (let y = 4; y < tall - 4; y++) for (let x = 4; x < wide - 4; x++) {
      const near = far[(tall - 1 - y) * wide + x];
      if (near < 3.2 && !this.taken(x, y) && this.free(x, y)) light(x, y, near);
    }
  }
  /** One dark pixel under and beside everything that is drawn, so that it lies on the stone. */
  shade(ink: number, weight = 150): void {
    const { wide, tall } = this.frame, { data } = this, old = data.slice();
    for (let y = 1; y < tall; y++) for (let x = 1; x < wide; x++) {
      const i = ((tall - 1 - y) * wide + x) * 4;
      if (old[i + 3] || !(old[i + wide * 4 + 3] && old[i + wide * 4 + 2] !== LIGHT || old[i - 4 + wide * 4 + 3] && old[i - 4 + wide * 4 + 2] !== LIGHT)) continue;
      if (this.free(x, y, 1)) data.set([ink, 0, STILL, weight], i);
    }
  }
}

/** A leaf or a petal: round at its foot, thin at its tip, with one light half, one dark half and a middle line. */
function leaf(pen: Pen, x: number, y: number, angle: number, long: number, fat: number, inks: readonly [dark: number, plain: number, light: number, vein: number], phase: number): void {
  const cos = Math.cos(angle), sin = Math.sin(angle), r = Math.ceil(long), cells: [number, number, number][] = [];
  for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
    const u = (i * cos + j * sin) / long, v = -i * sin + j * cos;
    if (u < 0 || u > 1) continue;
    const half = fat * long * Math.sin(Math.PI * u ** .72) * .5 + .28;
    if (Math.abs(v) > half) continue;
    // The light comes from above, whichever way the leaf points.
    const up = cos >= 0 ? -v : v, tone = long > 4.5 && Math.abs(v) < .5 && u > .12 && u < .8 ? inks[3] : up > half * .3 ? inks[2] : up < -half * .35 ? inks[0] : inks[1];
    cells.push([Math.floor(x) + i, Math.floor(y) + j, tone]);
  }
  if (cells.every(([a, b]) => pen.free(a, b, 3))) for (const [a, b, ink] of cells) pen.dot(a, b, ink, SWAY, phase);
}

/** One crystal: a long point with a light side, a dark side and a dark outline. */
function shard(pen: Pen, x: number, y: number, angle: number, long: number, half: number): void {
  const cos = Math.cos(angle), sin = Math.sin(angle);
  // Shorter before a jewel, never across it.
  while (long > 3 && [.4, .7, 1].some(u => pen.onGem(x + cos * long * u, y + sin * long * u, half + 1, 2))) long *= .8;
  const r = Math.ceil(long + 2);
  for (let j = -r; j <= 3; j++) for (let i = -r; i <= r; i++) {
    const u = (i * cos + j * sin) / long, v = -i * sin + j * cos, w = half * Math.min(1, (1 - u) / .42, .75 + u);
    if (u < -.06 || u > 1.08 || Math.abs(v) > w + 1) continue;
    pen.dot(x + i, y + j, Math.abs(v) > w || u > 1 ? 1 : v < -w * .15 ? u > .55 ? 5 : 4 : v < w * .3 ? 3 : 2);
  }
}

interface Plant { stem: readonly [dark: number, plain: number, light: number]; thick: number; swing: number; every: number; on(pen: Pen, x: number, y: number, angle: number, side: number, u: number, s: number): void }
/** One stem that winds along the frame from `s`, with what grows on it. It is thick at its root and thin at its tip. */
function stem(pen: Pen, plant: Plant, s: number, long: number, middle: number, thick = plant.thick): void {
  const way = Math.sign(long), n = Math.abs(long), turn = pen.from(0, 6), bend = pen.from(26, 38) * pen.unit, points: [number, number, number][] = [];
  for (let i = 0; i <= n; i += .7) {
    const u = i / n, swing = plant.swing * pen.unit * (.55 + .45 * Math.sin(i / bend * .37 + turn));
    const [x, y] = pen.at(s + way * i, middle + swing * Math.sin(i / bend * Math.PI + turn) + .8 * Math.sin(i * .4 + turn));
    points.push([x, y, u]);
  }
  let next = pen.from(2, 6), side = 1;
  const grown: (() => void)[] = [];
  points.forEach(([x, y, u], i) => {
    const w = Math.max(1, Math.round(thick * pen.unit * (1 - u * .85)));
    for (let k = 0; k < w; k++) pen.dot(x, y + k - (w >> 1), plant.stem[w === 1 ? 1 : k === 0 ? 2 : k === w - 1 ? 0 : 1]);
    if (i * .7 > next && i > 1) {
      const [bx, by] = points[i - 2];
      side = -side; next += pen.from(.75, 1.3) * plant.every * pen.unit;
      const at = side, angle = Math.atan2(y - by, x - bx), along = s + way * i * .7;
      grown.push(() => plant.on(pen, x, y, angle, at, u, along));
    }
  });
  for (const one of grown) one();
}
/** Where stems begin: the two near corners first, then one far corner, and a few short ones between. */
function grow(pen: Pen, plant: Plant, middle: number, much = 1): void {
  const [left, far, right, near] = pen.sides.map(v => v.start), long = (n: number) => pen.sides[n].long * much;
  stem(pen, plant, left - 6, long(0) * .52, middle); stem(pen, plant, near + 6, -long(2) * .4, middle);
  stem(pen, plant, near - 8, long(3) * .26, middle, plant.thick * .8); stem(pen, plant, pen.round + 8, -long(3) * .3, middle, plant.thick * .8);
  stem(pen, plant, right - 10, long(2) * .33, middle); stem(pen, plant, right + 10, -long(1) * .24, middle, plant.thick * .8);
  stem(pen, plant, far + 8, -long(0) * .2, middle, plant.thick * .8); stem(pen, plant, far - 6, long(1) * .16, middle, plant.thick * .7);
}

/** Clouds as balls: across, down, size. Heaps for the corners, wisps for the way between. */
const HEAPS = [
  [[0, 0, 1], [-1.05, .25, .72], [1, .3, .78], [-.45, -.45, .7], [.5, -.4, .62], [-1.8, .5, .45], [1.8, .52, .48]],
  [[-.55, -.5, .95], [-.9, .2, .8], [.3, .1, .8], [1.15, .35, .6], [1.9, .55, .4], [-1.7, .5, .5]],
  [[-1.25, .15, .68], [-.3, .28, .6], [.75, -.05, .8], [1.5, .35, .55], [-2, .52, .4], [2.05, .6, .32]],
], WISPS = [
  [[0, .1, .85], [.85, .4, .55], [-.8, .45, .5]],
  [[-1.3, .5, .42], [-.45, .32, .6], [.5, .42, .52], [1.35, .55, .4], [2, .62, .28]],
  [[-.35, -.15, .8], [.5, .3, .65], [1.3, .55, .4], [-1.1, .5, .45]],
];

const STYLES: Record<LandName, Style> = {
  // A thin river of lava runs round the frame. Where the stone is weak, it glows through.
  flame: {
    inks: '16070a 3d0a08 74120a b11d06 e23c05 f8720c fcb32c ffe7a4 ff6410',
    draw(pen) {
      const { unit } = pen, middle = (s: number) => (2.6 + 1.1 * pen.wave(s, 60, 1)) * unit;
      const half = (s: number) => (1.7 + .8 * pen.wave(s, 34, 4) + 1.6 * pen.corner(s, 26 * unit) ** 2) * unit;
      pen.band(-6, 14, (x, y, out, s) => {
        const far = Math.abs(out - middle(s)), h = half(s);
        if (far < h) pen.dot(x, y, far < h - 1.1 * unit ? 5 : 4, FLOW, s);
        else if (far < h + 1) pen.dot(x, y, out < middle(s) ? 0 : 1);
        else if (far < h + 3.2) pen.dot(x, y, 8, LIGHT, s, 96);
        else if (far < h + 6.2) pen.dot(x, y, 8, LIGHT, s, 40);
      });
      for (let s = pen.from(6, 20); s < pen.round; s += pen.from(20, 52) * unit) {
        const inside = pen.any() < .34, way = inside ? -1 : 1, long = (inside ? pen.from(4, 9) : pen.from(9, 27)) * unit;
        const walk = (at: number, o: number, left: number, all: number, slip: number): void => {
          for (; left > 0; left--) {
            const [x, y] = pen.at(at, o), u = left / all;
            if (!pen.free(x, y, 3)) return;
            pen.dot(x, y + 1, 0); pen.dot(x, y, u > .7 ? 5 : u > .42 ? 4 : u > .18 ? 3 : 2, PULSE, s * 1.7);
            o += way * (pen.any() < .72 ? 1 : 0); at += pen.any() < .62 ? Math.sign(slip) : 0;
            if (pen.any() < .16) slip = -slip;
            if (left > 6 && pen.any() < .07) walk(at, o, left * .5, all, -slip);
          }
        };
        walk(s, middle(s) + way * (half(s) + .5), long, long, pen.any() - .5);
      }
    },
  },
  // Vines creep over the frame from its corners.
  earth: {
    inks: '07140f 1f4022 356a2a 5c9330 a3c044 3b2918 6b4a28 a37a42 fbf0c4 f2b622 2a5426',
    draw(pen) {
      const plant: Plant = { stem: [5, 6, 7], thick: 3.8, swing: 7.5, every: 7.5, on(p, x, y, angle, side, u, s) {
        const size = (9.4 - 4.4 * u) * p.unit * p.from(.8, 1.12), lean = angle + side * p.from(.75, 1.25);
        leaf(p, x, y, lean, size, .72, u > .55 ? [2, 3, 4, 2] : [1, 2, 3, 1], s);
        if (p.any() < .75 - u * .6) leaf(p, x, y, lean + side * .95, size * .8, .7, [1, 2, 3, 1], s);
        if (p.any() < .06 && u < .8) {
          const fx = Math.floor(x + Math.cos(lean) * size * .3), fy = Math.floor(y + Math.sin(lean) * size * .3);
          if (p.free(fx, fy, 5)) { for (const [i, j] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1]]) p.dot(fx + i, fy + j, 8, SWAY, s); p.dot(fx, fy, 9, SWAY, s); }
        }
      } };
      grow(pen, plant, 1.5 * pen.unit);
      pen.shade(0);
    },
  },
  // Ice crystals stand on the frame, most of them in the corners. Between them lies a thin line of rime.
  frost: {
    inks: '04142a 174479 3b7bbf 79b2e8 bfe0fa f6fcff',
    draw(pen) {
      const { unit } = pen;
      pen.band(-4, 6, (x, y, out, s) => {
        const much = .55 * pen.wave(s, 44, 2) + .5 * pen.wave(s, 15, 5) + 1.5 * pen.corner(s, 110 * unit) - .12, h = much * 2.1 * unit;
        if (h > .4 && Math.abs(out - .8 * unit) < h) pen.dot(x, y, out < .8 * unit - h + 1.2 ? 5 : out > .8 * unit + h - 1.2 ? 3 : 4);
      });
      const bunch = (s: number, size: number) => {
        const n = Math.round(3 + size * 2.6), shards: [number, number, number, number, number][] = [];
        for (let i = 0; i < n; i++) {
          const u = n > 1 ? i / (n - 1) * 2 - 1 : 0, [x, y] = pen.at(s + u * n * 1.5 * unit, pen.from(-.5, 3) * unit);
          const long = (6 + 11 * size * (1 - Math.abs(u) * .62)) * unit * pen.from(.75, 1.1);
          shards.push([x, y, -Math.PI / 2 + u * .75 + pen.from(-.16, .16), long, Math.max(1.6, long * .15 + .9 * unit)]);
        }
        // The tall ones stand behind.
        for (const [x, y, angle, long, half] of shards.sort((a, b) => b[3] - a[3])) shard(pen, x, y, angle, long, half);
        for (let i = -n * 2; i <= n * 2; i++) { const [x, y] = pen.at(s + i * unit, 1.5 * unit), h = Math.round((1 - (i / n / 2) ** 2) * 2.4 * unit + pen.any()); for (let k = 0; k < h; k++) pen.dot(x, y + 1 - k, k === h - 1 ? 5 : k ? 4 : 3); }
      };
      for (const v of pen.sides) {
        bunch(v.start, 1.15); bunch(v.start + 24 * unit, .55); bunch(v.start - 22 * unit, .6);
        for (let s = pen.from(62, 90) * unit; s < v.long - 60 * unit; s += pen.from(46, 96) * unit) bunch(v.start + s, pen.from(.08, .42));
      }
      pen.shade(0);
    },
  },
  // Black thorns with a violet glow under them.
  shadow: {
    inks: '050107 160818 2f1233 5b2052 8c3d7a c37fbb f1dcee 7a2fae',
    draw(pen) {
      const { unit } = pen;
      const plant: Plant = { stem: [0, 1, 3], thick: 3.4, swing: 7, every: 7, on(p, x, y, angle, side, u, s) {
        const lean = angle + side * p.from(1, 1.5), long = p.from(3.4, 6.2) * p.unit * (1 - u * .3);
        for (let i = 0; i < long; i++) p.dot(x + Math.cos(lean) * i, y + Math.sin(lean) * i, i > long - 1.6 ? 5 : i > long * .5 ? 4 : 2, i > long * .5 ? PULSE : STILL, s);
      } };
      grow(pen, plant, 1.5 * unit); grow(pen, { ...plant, thick: 2.2 }, 2.5 * unit, .8);
      const drawn = pen.data.slice();
      pen.shade(0, 170);
      pen.halo(i => drawn[i * 4 + 3] > 0, (x, y, near) => pen.dot(x, y, 7, LIGHT, 0, near < 2.1 ? 110 : 52));
    },
  },
  // Small clouds rest against the frame and lift a little.
  sky: {
    inks: '1d4a8c 3474c3 5b9be2 8fc2f3 c9e0f6 f6fbff',
    draw(pen) {
      const lie: number[][] = [], { unit } = pen, puff = (s: number, o: number, size: number) => {
        // A cloud lies beside a jewel, never before it.
        for (let i = 0; i < 40; i++) { const [x, y] = pen.at(s, o); if (!pen.onGem(x, y, size * 2.2, size)) break; s += 3 * unit; }
        const [cx, cy] = pen.at(s, o), [[left, top], [right]] = pen.frame.outer;
        if (cx < left + (right - left) * .22 && cy < top + 30 * unit) return; // the King opposite stands there on a tall screen
        // Small enough to lie whole on the picture of the board.
        size = Math.min(size, (cx - 3) / 2.45, (pen.frame.wide - 3 - cx) / 2.45, (cy - 2) / 1.3);
        // Beside each other they make a bank; one on top of the other looks like a mistake.
        if (size < 2.5 || lie.some(([x, y, r]) => Math.abs(cx - x) < .8 * (size + r) && Math.abs(cy - y) < 1.05 * (size + r))) return;
        // A shape that the two nearest clouds do not have.
        const kinds = size > 7 * unit ? HEAPS : WISPS, near = [...lie].sort((a, b) => Math.hypot(a[0] - cx, a[1] - cy) - Math.hypot(b[0] - cx, b[1] - cy)).slice(0, 2).map(cloud => cloud[3]);
        const kind = [0, 1, 2].map(k => (lie.length + k) % 3 + (kinds === HEAPS ? 0 : 3)).find(k => !near.includes(k))!, way = pen.any() < .5 ? -1 : 1;
        lie.push([cx, cy, size, kind]);
        const balls = kinds[kind % 3].map(([x, y, r]) => [cx + x * way * size * pen.from(.92, 1.08), cy + y * size * .8, r * size]);
        const foot = cy + size * .72;
        // Down each column, so that no hole stays open.
        for (let x = Math.floor(cx - size * 2.6); x <= cx + size * 2.6; x++) for (let y = Math.floor(cy - size * 1.7), top = -9; y <= foot; y++) {
          let here = -9;
          for (const [bx, by, r] of balls) { const k = 1 - Math.hypot(x - bx, y - by) / r; if (k > 0) here = Math.max(here, (by - y) / r + (bx - x) / r * .35); }
          if (here > -9) top = here;
          if (top > -9) pen.dot(x, y, y > foot - 1.2 ? 1 : top > .42 ? 5 : top > -.05 ? 4 : top > -.5 ? 3 : 2, HANG, s);
        }
      };
      // Heaps in the corners, a few loose ones between them, and bare stone for the rest.
      const around = pen.sides.flatMap(v => [[v.start, 17, 14], [v.start + 34 * unit, 16, 9.5], [v.start - 32 * unit, 17, 10], [v.start + 63 * unit, 13, 5.5], [v.start - 58 * unit, 15, 6.5]]);
      for (const v of pen.sides) for (let s = pen.from(120, 190); s < v.long / unit - 100; s += pen.from(170, 300)) around.push([v.start + s * unit, pen.from(16, 26), pen.from(6, 10)]);
      for (const [s, o, r] of around) puff(s, o * unit, r * unit);
      pen.shade(0, 130);
    },
  },
  // White roots with blossom that gives a little light.
  spirit: {
    inks: '1c1636 5a4a72 9a86a4 e6d3d6 fff6e4 c98a3a f3bd68 ffe6a6 d886b8 ffb84a',
    draw(pen) {
      const plant: Plant = { stem: [1, 2, 3], thick: 3.2, swing: 7, every: 13, on(p, x, y, angle, side, u, s) {
        const lean = angle + side * p.from(.7, 1.2), long = p.from(3, 6) * p.unit, bx = Math.floor(x + Math.cos(lean) * long), by = Math.floor(y + Math.sin(lean) * long);
        for (let i = 0; i < long; i++) p.dot(x + Math.cos(lean) * i, y + Math.sin(lean) * i, 2);
        const kind = p.any(), petals = kind < .5 ? [4, 3] : kind < .8 ? [7, 6] : [8, 8], r = p.unit * (3.7 - 1.9 * u) * p.from(.85, 1.1);
        if (!p.free(bx, by, 6)) return;
        for (let j = -4; j <= 4; j++) for (let i = -4; i <= 4; i++) {
          const d = Math.hypot(i, j), five = r * (.78 + .3 * Math.cos(Math.atan2(j, i) * 5 + s));
          if (d <= five) p.dot(bx + i, by + j, d < .8 ? 5 : j > .3 * r ? petals[1] : petals[0], SWAY, s);
        }
      } };
      grow(pen, plant, 1.5 * pen.unit);
      pen.shade(0);
      const drawn = pen.data.slice();
      pen.halo(i => drawn[i * 4 + 2] === SWAY, (x, y) => pen.dot(x, y, 9, LIGHT, 0, 44));
    },
  },
};

/** The picture of the frame of this land, and its colours. */
export function drawEdge(land: LandName, frame: Frame): { data: Uint8Array<ArrayBuffer>; inks: string[] } {
  const { inks, draw } = STYLES[land], pen = new Pen(frame, 7 + land.length * 101 + land.charCodeAt(0));
  draw(pen);
  return { data: pen.data, inks: inks.split(' ').map(c => '#' + c) };
}

export const edgeHead = /* glsl */ `
  uniform sampler2D edge, edgeB;
  uniform vec3 edgeInk[${INKS}], edgeInkB[${INKS}];
  uniform vec4 edgeNow; // seconds, wind, and how far the camera has moved
  uniform float edgeOn;
  uniform vec4 edgeBox; // the middle, the near and the far edge of the squares, half the near side
  uniform float edgeTake; // how many pixels the winner has taken, both ways round from the near middle
  float edgeFront = -1e4;
  vec4 edgeAt(ivec2 p) {
    if (any(lessThan(p, ivec2(0))) || any(greaterThanEqual(p, textureSize(edge, 0)))) return vec4(0.);
    return floor((edgeFront > 0. ? texelFetch(edgeB, p, 0) : texelFetch(edge, p, 0)) * 255. + .5);
  }
  /** The pixel of the frame that shows here now. */
  vec4 edgeHere(ivec2 p) {
    if (edgeOn < .5) return vec4(0.);
    p -= ivec2(edgeNow.zw);
    if (edgeTake >= 0.) {
      vec2 at = vec2(p);
      float side = abs(at.x - edgeBox.x), rise = edgeBox.z - edgeBox.y;
      float way = at.y < edgeBox.y ? side : at.y > edgeBox.z ? edgeBox.w * 2. + rise - side : edgeBox.w + at.y - edgeBox.y;
      edgeFront = edgeTake - way - 7. * fract(sin(dot(floor(at / 2.), vec2(12.9898, 78.233))) * 43758.5453);
    }
    // A leaf leans by one whole pixel, never by a part.
    int lean = int(floor(.5 + (.18 + 1.1 * edgeNow.y) * sin(edgeNow.x * 2.1 - float(p.x + p.y) * .045)));
    vec4 e = edgeAt(p), moved = edgeAt(p - ivec2(lean, 0));
    #define LEANS(v) (v.z == ${SWAY}. || v.z == ${HANG}.)
    return moved.w > 0. && LEANS(moved) ? moved : LEANS(e) && lean != 0 ? vec4(0.) : e;
  }
  vec3 edgeColour(float ink) { return edgeFront > 0. ? edgeInkB[int(ink)] : edgeInk[int(ink)]; }
  vec3 edged(vec3 c, vec4 e) {
    float t = edgeNow.x, wind = edgeNow.y;
    if (e.w <= 0.) return c;
    float ink = e.x, a = e.y / 256. * 6.28318;
    // What was there goes dark just before the winner's land comes, and that comes in bright.
    float dark = edgeFront > -30. && edgeFront <= 0. ? edgeFront > -14. ? .25 : .55 : 1., young = edgeFront > 0. && edgeFront < 9. ? .45 : 0.;
    if (e.z == ${LIGHT}.) return min(vec3(1.), c * mix(vec3(1.), edgeColour(ink) * 2.6 + .35, e.w / 255. * dark));
    #define RUN (sin(a * 5. - t * 1.5) * .5 + sin(a * 11. - t * 2.3 + 1.) * .6 + sin(a * 23. - t * 3.1 + 2.) * .45)
    if (e.z == ${FLOW}.) ink = clamp(floor(ink + RUN * (1.1 + wind) + wind * .6 + .5), 2., 7.);
    if (e.z == ${PULSE}.) ink = clamp(floor(ink + .9 * sin(t * 1.1 + a) + wind * .7 + .2), 1., ink + 1.);
    return mix(c, min(vec3(1.), edgeColour(ink) * dark + young), e.w / 255.);
  }
  bool hangs(vec4 e) { return e.w > 0. && e.z == ${HANG}.; }`;
