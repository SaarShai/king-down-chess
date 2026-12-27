import { cells } from './PixelGrid';
import type { PixelGlow } from './PixelGlow';
import type { PixelInk } from './PixelInk';

/** A Queen is lost: the board goes dark, she goes as petals, and one light stays with her crown until it is gone too.
 * Everything is a function of the time from the contact, on whole art pixels from her foot. */
export const QUEEN_MS = 1400;
/** She stands white this long, then she comes apart. */
export const BREAK_MS = 45;
/** A tap or the next move leaves only the end of it. */
const LAST_MS = 150;
const DROP = .0024, SHADE = '#0b1118', DUST = ['#efe4c8', '#b9ab90'];
/** Her crown on her still drawing: the first nine rows, from this column. */
const CROWN = { from: 11, wide: 20, high: 9, rest: 760 };

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const out = (t: number) => 1 - (1 - t) ** 3;
/** The same numbers each time: a still picture can be made again. */
function dice(seed: number): () => number {
  return () => {
    let t = seed = seed + 0x6d2b79f5 | 0;
    t = Math.imul(t ^ t >>> 15, 1 | t);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/** Thrown over the stones: up, down, one low bounce, rest. `floor` is its own line on the ground. */
interface Thrown { x: number; y: number; vx: number; vy: number; floor: number }
const landing = (p: Thrown) => (p.vy + Math.sqrt(p.vy * p.vy + 2 * DROP * Math.max(0, p.y - p.floor))) / DROP;
export function flight(p: Thrown, ms: number): { x: number; y: number } {
  if (ms <= 0) return { x: p.x, y: p.y };
  const land = landing(p);
  if (ms < land) return { x: p.x + p.vx * ms, y: p.y + p.vy * ms - DROP * ms * ms / 2 };
  const again = Math.min(.2, (DROP * land - p.vy) * .34), t = Math.min(ms - land, 2 * again / DROP);
  return { x: p.x + p.vx * (land + t * .45), y: p.floor + again * t - DROP * t * t / 2 };
}

/** A low puff of whole rows: wide, flat below, lit from above. Neighbours run into one cloud. */
function puff(ink: PixelInk, x: number, y: number, r: number): void {
  const n = Math.round(r), wide = Math.round(n * 1.5), high = Math.max(1, Math.round(n * .9)), px = Math.round(x), py = Math.round(y);
  if (n < 1) return;
  ink.block(px - wide, py, 2 * wide, Math.max(1, high - 1), DUST[1]);
  ink.block(px - wide + 1, py + Math.ceil(high / 2), 2 * wide - 2, Math.ceil(high / 2), DUST[0]);
  if (n > 1) ink.block(px - Math.round(n * .8), py + high, Math.round(n * 1.6), Math.max(1, Math.round(n * .5)), DUST[0]);
}

interface Petal extends Thrown { u: number; v: number; w: number; h: number; wait: number }
type Mask = { w: number; a: ArrayLike<number> };

export class QueenFall {
  ms = 0;
  /** A king saw a check in this moment. */
  private alarm?: number;
  /** The dark that a tap found. It goes from there, without a step. */
  private late?: number;
  private readonly petals: Petal[] = [];
  private readonly falls: Thrown;

  /** `way`: where the blow goes on the screen, -1 to 1. `whole`: her own story shows her, and here is only the dark and the light. */
  constructor(private readonly cell: string, way: number, private readonly flip: boolean, readonly whole = false, mask?: Mask | null) {
    this.falls = { x: 0, y: 56, vx: way * .098, vy: .22, floor: -7 };
    if (whole) return;
    const next = dice(7), [, , w, h, pivot, below = 0] = cells[cell], left = flip ? w - pivot : pivot;
    for (let v = CROWN.high, high = 0; v < h; v += high) {
      // Her head goes first and in small pieces: a face never hangs in the air.
      const head = v < 26;
      high = Math.min(h - v, (head ? 2 : 3) + Math.floor(next() * (head ? 2 : 3)));
      for (let u = 0, wide = 0; u < w; u += wide) {
        wide = Math.min(w - u, (head ? 2 : 3) + Math.floor(next() * (head ? 2 : 4)));
        let full = 0;
        if (mask) for (let y = v; y < v + high; y++) for (let x = u; x < u + wide; x++) if (mask.a[y * mask.w + x]) full++;
        if (mask && full < wide * high * .25) continue;
        const x = (flip ? w - u - wide : u) - left, y = h - v - high - below, cx = x + wide / 2, far = Math.hypot(cx, y + high / 2 - 28) || 1;
        // Up and along the blow, never as parts of a body.
        this.petals.push({ u, v, w: wide, h: high, x: x + way * 5, y, vx: way * (.05 + .12 * next()) + cx / far * .07, vy: .08 + .17 * next(), floor: Math.min(y, Math.round((next() - .55) * 17)), wait: BREAK_MS + (v - CROWN.high) * 1.9 + 24 * next() });
      }
    }
  }

  get over(): boolean { return this.ms >= QUEEN_MS; }
  /** Only her pieces show. */
  get broken(): boolean { return this.ms >= BREAK_MS; }
  warn(): void { this.alarm ??= this.ms; }
  hurry(now = false): void {
    if (this.ms >= QUEEN_MS - LAST_MS || this.ms <= 120 && !now) return;
    this.late = this.dark;
    this.ms = QUEEN_MS - LAST_MS;
  }
  private get dark(): number {
    const left = QUEEN_MS - this.ms;
    return this.late === undefined ? .72 * clamp(this.ms / 70) * clamp(left / 380) : this.late * clamp(left / LAST_MS);
  }

  /** Her pieces fall in half time, while the board holds its breath. */
  private get slow(): number { const t = this.ms - BREAK_MS; return t > 0 ? BREAK_MS + Math.min(t, 640) * .5 + Math.max(0, t - 640) : this.ms; }
  private crownAt() { return this.whole ? { x: 0, y: 0 } : flight(this.falls, (this.ms - BREAK_MS) * .62); }

  /** (x, y) is her foot and `z` the size of an art pixel, both in pixels of the board. `king`: the foot of a king in check. The dark may not hide him. */
  shine(glow: PixelGlow, x: number, y: number, z: number, king?: { x: number; y: number }): void {
    const { ms } = this, left = QUEEN_MS - ms, t = ms / 234, u = ms / 210;
    if (t < 1) glow.light(x, y + 4 * z, 72 * z * (.8 + .35 * out(t)), (1 - t * t) * 1.08, '#ffc27a');
    glow.dusk(this.dark);
    glow.light(x + this.crownAt().x * z, y - 5 * z, 34 * z, clamp((ms - 200) / 260) * clamp(left / 260), '#ffd98a');
    if (king && this.alarm !== undefined) glow.light(king.x, king.y + 16 * z, 50 * z, .55 * clamp((ms - this.alarm) / 90) * clamp(left / 260), '#ff5a46');
    if (u < 1) glow.wave(x, y, 88 * z * out(u), 3.6 * (1 - u));
  }

  /** Under the figures: the dust and her petals. A neighbour never looks hit. */
  floor(ink: PixelInk): void {
    const { ms, cell, flip, slow } = this, gone = clamp((ms / 900 - .62) / .38) * 8;
    if (this.whole) return;
    const t = ms / 420;
    if (t < 1) for (let i = 0; i < 12; i++) {
      const a = (i + .5) / 12 * 2 * Math.PI, far = 9 + (18 + i * 7 % 15) * out(t);
      puff(ink, Math.cos(a) * far, Math.sin(a) * far * .36 - 2 + 4 * t, (4 + i * 5 % 3) * (t < .2 ? .6 + 2 * t : 1.25 - 1.25 * t));
    }
    if (!this.broken || gone >= 8) return;
    for (const p of this.petals) { const at = flight(p, slow - p.wait); if (at.y > p.floor + 2) ink.block(Math.round(at.x) + 1, p.floor - 1, Math.max(2, p.w - 2), 1, SHADE); }
    for (const p of this.petals) {
      const at = flight(p, slow - p.wait);
      ink.chip(cell, p.u, p.v, p.w, p.h, Math.round(at.x) + (p.w >> 1), Math.round(Math.max(at.y, p.floor)) + (p.h >> 1), flip, gone, ms < BREAK_MS + 60 ? 'white' : undefined);
    }
  }

  /** Over the figures: her own drawn crown leaves her head, falls beside the square, rocks and lies there alone. */
  air(ink: PixelInk): void {
    const { ms, cell, flip } = this, t = ms - BREAK_MS;
    if (this.whole || t < 0) return;
    const p = this.crownAt(), { from, wide, high, rest } = CROWN, gone = clamp((ms - QUEEN_MS + 220) / 220) * 8, x = Math.round(p.x);
    const u = (t - landing(this.falls) / .62) / 300;
    if (u > 0 && u < 1) for (const side of [-1, 1]) puff(ink, x + side * (6 + 12 * out(u)), -9 + 2 * u, 4 * (1 - u));
    if (gone < 4) ink.block(x - 9, -9, 19, 2, SHADE);
    // It turns in the air and rocks on the floor, each two columns on their own step.
    const lean = t < rest ? Math.sin(t / 58) * (t < 420 ? 4 : 2.4 * (1 - (t - 420) / (rest - 420))) : 0;
    for (let i = 0; i < wide; i += 2)
      ink.chip(cell, from + i, 0, 2, high, x - 9 + (flip ? wide - 2 - i : i), Math.round(Math.max(p.y, -7) + (i - 9) / 9 * lean) + (high >> 1), flip, gone, t < 60 ? 'white' : undefined);
  }
}
