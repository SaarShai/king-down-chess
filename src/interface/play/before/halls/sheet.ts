// THE SIX HALLS THAT MOVE, as Saar approved their films on 26 December: eight seconds without a seam, 24 pictures a second. The painters made the films with a program
// (studio/painters/halls-alive, C++), and this is that program, line for line: it gives the drawings of the films dot for dot. So a hall costs some kilobytes and no film.
// A hall reads its painting, moves light, snow, mist, cloth or dust, and never touches the king, the name or the keys. A colour is one number, 0xrrggbb. No page and no clock in here.

export const W = 718, H = 937, N = W * H;
/** The drawings of one round, and how long each stands. */
export const STEPS = 192, STEP_MS = 1000 / 24;
/** The rows of the room: the name stands above them, the keys below. */
export const TOP = 72, FOOT = 657;

export const { sqrt, floor, abs, min, max, trunc } = Math;
/** A colour or a place as a whole number: halves go up. */
export const ir = (x: number): number => floor(x + .5);
export const clamp = (x: number, low: number, high: number): number => x < low ? low : x > high ? high : x;
export const sat = (p: number): number => clamp(p, 0, 1), sq = (p: number): number => p * p, frac = (p: number): number => p - floor(p);
export const smooth = (p: number): number => { p = sat(p); return p * p * (3 - 2 * p); }, fade = (a: number, b: number, p: number): number => smooth((p - a) / (b - a));
export const span = (a: number, b: number, c: number, d: number, x: number): number => fade(a, b, x) * fade(d, c, x);
export const tau = 6.283185307179586, wave = (p: number): number => Math.sin(p * tau), cosine = (p: number): number => Math.cos(p * tau), bell = (n: number): number => Math.exp(-(n * n));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t, at = (x: number, y: number): number => y * W + x;
export const inside = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < W && y < H, mod = (x: number, n: number): number => (x % n + n) % n;
/** A line through some points: x, y, x, y, … */
export function curve(f: number, keys: readonly number[]): number {
  if (f < keys[0]) return keys[1];
  for (let i = 2; i < keys.length; i += 2) if (f < keys[i]) return lerp(keys[i - 1], keys[i + 1], (f - keys[i - 2]) / (keys[i] - keys[i - 2]));
  return keys[keys.length - 1];
}
/** The same number from 0 to 1 for the same two whole numbers. */
export function roll(a: number, b = 22): number {
  let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263)) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return ((h ^ (h >>> 16)) >>> 0) * (1 / 4294967296);
}

export const red = (c: number): number => c >> 16, green = (c: number): number => c >> 8 & 255, blue = (c: number): number => c & 255;
export const light = (c: number): number => trunc((red(c) * 3 + green(c) * 6 + blue(c)) / 10);
export const distance = (p: number, q: number): number => abs(red(p) - red(q)) + abs(green(p) - green(q)) + abs(blue(p) - blue(q));
export const farthest = (p: number, q: number): number => max(abs(red(p) - red(q)), abs(green(p) - green(q)), abs(blue(p) - blue(q)));
const part = (x: number): number => clamp(ir(x), 0, 255);
export const rgb = (r: number, g: number, b: number): number => part(r) << 16 | part(g) << 8 | part(b);
export const mix = (p: number, q: number, a: number): number => rgb(lerp(red(p), red(q), a), lerp(green(p), green(q), a), lerp(blue(p), blue(q), a));
export const add = (p: number, r: number, g: number, b: number): number => rgb(red(p) + r, green(p) + g, blue(p) + b);

/** Everything inside the corners x, y, x, y, … */
export function poly(corners: readonly number[]): Uint8Array {
  const q = new Uint8Array(N), n = corners.length;
  for (let y = 0; y < H; y++) {
    const xs: number[] = []; let ax = corners[n - 2], ay = corners[n - 1];
    for (let i = 0; i < n; i += 2) { const bx = corners[i], by = corners[i + 1]; if (ay > y !== by > y) xs.push(ax + (bx - ax) * (y - ay) / (by - ay)); ax = bx; ay = by; }
    xs.sort((a, b) => a - b); for (let j = 0; j + 1 < xs.length; j += 2) for (let x = max(Math.ceil(xs[j]), 0); x <= min(ir(xs[j + 1]), W - 1); x++) q[at(x, y)] = 1;
  }
  return q;
}
/** A list of rows of numbers that grows. The columns that the painters kept as single precision stay so. */
export class Rows<K extends string> {
  size = 0; private room = 4096; readonly is: Record<K, Float64Array | Float32Array | Int32Array>;
  constructor(private readonly kinds: Record<K, 'float' | 'double' | 'int'>) { this.is = Object.fromEntries(Object.entries(kinds).map(([k, kind]) => [k, this.made(kind as string)])) as typeof this.is; }
  private made(kind: string) { return kind === 'float' ? new Float32Array(this.room) : kind === 'double' ? new Float64Array(this.room) : new Int32Array(this.room); }
  push(row: Record<K, number>): void {
    if (this.size === this.room) { this.room *= 2; for (const k in this.kinds) { const old = this.is[k], next = this.made(this.kinds[k]); next.set(old); this.is[k] = next; } }
    for (const k in this.kinds) this.is[k][this.size] = row[k]; this.size++;
  }
}

/** The painting with the king, the same room without him, and where he stands. */
export interface Room { base: Int32Array; empty: Int32Array; king: Uint8Array }
export abstract class Hall {
  readonly base: Int32Array; readonly empty: Int32Array; readonly king: Uint8Array; readonly lock = new Uint8Array(N);
  /** The painting without what moves, and the drawing of now. */
  readonly still: Int32Array; readonly current: Int32Array;
  constructor({ base, empty, king }: Room) {
    this.base = base; this.empty = empty; this.king = king; this.still = base.slice(); this.current = base.slice(); for (let i = 0; i < N; i++) this.lock[i] = king[i] || i < TOP * W || i >= FOOT * W ? 1 : 0;
  }
  /** `t`: from 0 to 1 in one round. */
  protected abstract draw(t: number): void;
  frame(n: number): Int32Array { const { current, base, lock } = this; current.set(this.still); this.draw(n % STEPS / STEPS); for (let i = TOP * W; i < FOOT * W; i++) if (lock[i]) current[i] = base[i]; return current; }
}
