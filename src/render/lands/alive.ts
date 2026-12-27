import { Wind } from '../living/wind';
import type { Life, Point } from './lives';

/** One picture every 100 ms: the pace of a drawn game, and little work for a phone. */
export const TICK = 100;
/** The painting in numbers of its palette, and its place on the screen (`x` to `h`), all in pixels of the land. */
export interface Stage { cells: Uint8Array; cols: number; rows: number; x: number; y: number; w: number; h: number; light: readonly number[]; group: readonly string[]; /** Colours of gold, moss and fire: water never takes one. */ warm?: readonly boolean[]; size: readonly [number, number]; seen(x: number, y: number): boolean }
export type Box = [x: number, y: number, w: number, h: number];

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const soft = (v: number) => (v = clamp(v, 0, 1)) * v * (3 - 2 * v);
/** The same number for the same place, 0 to 1. Chance for each picture would make the scene boil. */
export const roll = (a: number, b: number) => { let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };

/** Soft lumps that repeat after 128 pixels. */
let lumps: Float32Array | undefined;
function haze(): Float32Array {
  if (lumps) return lumps;
  lumps = new Float32Array(128 * 128);
  for (const [cell, part] of [[32, .6], [16, .28], [8, .12]]) for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
    const n = 128 / cell, i = Math.floor(x / cell), j = Math.floor(y / cell), u = soft(x / cell - i), v = soft(y / cell - j), at = (a: number, b: number) => roll(a % n + cell * 91, b % n + cell);
    lumps[y * 128 + x] += part * ((at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v);
  }
  return lumps;
}
const inside = (area: readonly Point[], x: number, y: number) => {
  let hit = false;
  for (let i = 0, j = area.length - 1; i < area.length; j = i++) { const [ax, ay] = area[i], [bx, by] = area[j]; if (ay > y !== by > y && x < (bx - ax) * (y - ay) / (by - ay) + ax) hit = !hit; }
  return hit;
};

interface Part { box: Box; tick(n: number, now: number, wind: Wind): boolean }
interface Pixels { at: number[]; x: number[]; y: number[]; box: Box }

/** Moves the pixels that the painter put there. Nothing is laid over the painting, and no colour comes from outside it. */
export class Alive {
  /** The picture of this moment, in numbers of the palette. */
  readonly out: Uint8Array;
  private readonly parts: Part[] = [];
  private readonly taken: Uint8Array;
  /** For each colour: the colours of its own material from dark to light, and its place among them. */
  private readonly ramp: { of: number[]; own: number }[];
  private n = 0;
  private count = 0;

  constructor(private readonly stage: Stage, lives: readonly Life[]) {
    const { cells, light, group, warm } = stage;
    this.out = cells.slice(); this.taken = new Uint8Array(cells.length);
    const sorted = light.map((_, i) => i).sort((a, b) => light[a] - light[b]);
    this.ramp = light.map((_, i) => { const of = sorted.filter(k => group[k] === group[i] && (warm?.[i] || !warm?.[k])); return { of, own: of.indexOf(i) }; });
    for (const life of lives) { const part = this.make(life); if (part) this.parts.push(part); }
  }

  /** The places that changed. */
  tick(now: number, wind: Wind): Box[] {
    this.n++;
    return this.parts.filter(p => p.tick(this.n, now, wind)).map(p => p.box);
  }
  /** Which part holds which pixel: a wrong outline shows here first. */
  get masks(): Uint8Array { return this.taken; }

  private place(area: readonly Point[]): Point[] { const { x, y, w, h, size } = this.stage; return area.map(([a, b]) => [x + a / size[0] * w, y + b / size[1] * h]); }
  private up(cell: number, by: number): number { const { of, own } = this.ramp[cell]; return of[clamp(own + by, 0, of.length - 1)]; }
  /** The pixels of an outline that a player can see. The first part that takes one keeps it. */
  private take(area: readonly Point[], test: (x: number, y: number, cell: number) => boolean = () => true): Pixels {
    const { cells, cols, rows, seen } = this.stage, xs = area.map(p => p[0]), ys = area.map(p => p[1]), id = ++this.count, got: Pixels = { at: [], x: [], y: [], box: [0, 0, 0, 0] };
    let l = Infinity, t = Infinity, r = -1, b = -1;
    for (let y = Math.max(0, Math.floor(Math.min(...ys))); y < Math.min(rows, Math.max(...ys)); y++) for (let x = Math.max(0, Math.floor(Math.min(...xs))); x < Math.min(cols, Math.max(...xs)); x++) {
      const i = y * cols + x;
      if (this.taken[i] || !seen(x, y) || !inside(area, x + .5, y + .5) || !test(x, y, cells[i])) continue;
      this.taken[i] = id; got.at.push(i); got.x.push(x); got.y.push(y);
      l = Math.min(l, x); t = Math.min(t, y); r = Math.max(r, x); b = Math.max(b, y);
    }
    if (got.at.length) got.box = [l, t, r - l + 1, b - t + 1]; // an outline can lie beside the screen
    return got;
  }

  private make(life: Life): Part | undefined {
    const { stage } = this, scale = stage.w / stage.size[0], area = this.place(life.area);
    const part = 'keep' in life ? (this.take(area), undefined) : 'slide' in life ? this.slide(life, area, scale) : 'flow' in life ? this.flow(life, area, scale)
      : 'curtain' in life ? this.curtain(life, area, scale) : 'mist' in life ? this.mist(life, area) : this.warp(life, area, scale);
    return part && part.box[2] > 0 ? part : undefined;
  }

  /** Clouds: the painted sky slides and turns back. The slide dies out before a thing that stands still, so it never tears there. */
  private slide({ slide, to, near, left }: Extract<Life, { slide: number }>, area: Point[], scale: number): Part {
    const { cells, cols, rows } = this.stage, { out } = this, p = this.take(area), id = this.count, { box } = p, [bx, by, bw, bh] = box, far = slide * scale, fade = 24 * scale;
    // How far each pixel is from the nearest still one.
    const room = new Float32Array(Math.max(0, bw * bh)), at = (x: number, y: number) => x < bx || x >= bx + bw ? 0 : y < by ? by || to ? 0 : 1e3 : y >= by + bh ? 0 : room[(y - by) * bw + x - bx];
    for (let i = 0; i < p.at.length; i++) room[(p.y[i] - by) * bw + p.x[i] - bx] = 1e3;
    for (let y = by; y < by + bh; y++) for (let x = bx; x < bx + bw; x++) { const i = (y - by) * bw + x - bx; if (room[i]) room[i] = Math.min(room[i], at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 1.4, at(x + 1, y - 1) + 1.4); }
    for (let y = by + bh - 1; y >= by; y--) for (let x = bx + bw - 1; x >= bx; x--) { const i = (y - by) * bw + x - bx; if (room[i]) room[i] = Math.min(room[i], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 1.4, at(x - 1, y + 1) + 1.4); }
    const goal = to && this.place([to])[0], dx = new Float32Array(p.at.length), dy = new Float32Array(p.at.length);
    for (let i = 0; i < p.at.length; i++) {
      const x = p.x[i], y = p.y[i], k = soft(room[(y - by) * bw + x - bx] / fade) * (near ? .35 + .9 * (y - by) / bh : 1.2 - .5 * (y - by) / bh);
      if (goal) { const long = Math.hypot(goal[0] - x, goal[1] - y) || 1; dx[i] = (goal[0] - x) / long * k; dy[i] = (goal[1] - y) / long * k; } else dx[i] = left ? -k : k;
    }
    let drift = 0, way = 1, shown = 0;
    return { box, tick: (_n, now, wind) => {
      const blow = wind.at(now, .5, 0);
      if (blow > .3) way = 1; // a gust never sends the clouds back against the wind
      drift += way * scale * (.1 + blow * .7) * Math.max(.06, 1 - (drift / far) ** 2 * Number(way * drift > 0));
      if (Math.abs(drift) > far * .97 && blow < .3) way = -Math.sign(drift);
      drift = clamp(drift, -far, far);
      const step = Math.round(drift * 2);
      if (step === shown) return false;
      shown = step;
      for (let i = 0; i < p.at.length; i++) {
        const x = p.x[i] - Math.round(drift * dx[i]), y = p.y[i] - Math.round(drift * dy[i]), from = y * cols + x;
        out[p.at[i]] = x >= 0 && y >= 0 && x < cols && y < rows && this.taken[from] === id ? cells[from] : cells[p.at[i]];
      }
      return true;
    } };
  }

  /** Water, lava, sparks and rays: threads run along a path, or out from one point. Each has its own speed, a bright head and a thin tail. */
  private flow({ flow, over, speed = 1, only }: Extract<Life, { flow: readonly Point[] }>, area: Point[], scale: number): Part {
    const { cells, light, group, warm } = this.stage, { out } = this, path = this.place(flow), long = path.slice(1).map((q, i) => Math.hypot(q[0] - path[i][0], q[1] - path[i][1]));
    const p = this.take(area, (_x, _y, c) => light[c] >= over && (!only || (only === 'cool' ? !warm?.[c] : only === group[c]))), along: number[] = [], across: number[] = [];
    for (let i = 0; i < p.at.length; i++) {
      const x = p.x[i], y = p.y[i];
      if (!long.length) { const [cx, cy] = path[0]; along.push(Math.hypot(x - cx, y - cy)); across.push(Math.floor(Math.atan2(y - cy, x - cx) * 9)); continue; }
      let best = Infinity, run = 0, a = 0, b = 0;
      for (let k = 0; k < long.length; k++) {
        const [ax, ay] = path[k], ux = path[k + 1][0] - ax, uy = path[k + 1][1] - ay, t = clamp(((x - ax) * ux + (y - ay) * uy) / long[k] ** 2, 0, 1), d = Math.hypot(x - ax - t * ux, y - ay - t * uy);
        if (d < best) { best = d; a = run + t * long[k]; b = Math.round(((x - ax) * uy - (y - ay) * ux) / long[k]); }
        run += long[k];
      }
      along.push(a); across.push(b);
    }
    const pace = speed * Math.max(.7, scale);
    return { box: p.box, tick: n => {
      for (let i = 0; i < p.at.length; i++) {
        const c = across[i], strand = 9 + Math.floor(roll(c, 9) * 9), s = along[i] - n * pace * (1.7 + roll(c, 5) * 1.3) + roll(c, 2) * 99, k = Math.floor(s / strand), part = s / strand - k, dice = roll(k, c);
        out[p.at[i]] = this.up(cells[p.at[i]], dice > .52 ? part > .72 ? 2 : part > .3 ? 1 : 0 : dice < .26 ? part > .5 ? -2 : -1 : 0);
      }
      return true;
    } };
  }

  /** Northern lights: each column of the curtain rises and sinks a little later than its neighbour, and a bright fold runs along it. */
  private curtain({ curtain, only }: Extract<Life, { curtain: number }>, area: Point[], scale: number): Part {
    const { cells, cols, rows, group } = this.stage, { out } = this, p = this.take(area), id = this.count, lift = new Float32Array(cols), low = p.box[1] + p.box[3], fold = new Int8Array(cols);
    return { box: p.box, tick: (n, now, wind) => {
      if (n % 2) return false;
      const t = now / 1000, h = haze(), slow = Math.round(t * 5);
      for (let x = 0, was = 0; x < cols; x++) {
        const u = x / scale, blow = wind.at(now, x / cols, 0);
        was = lift[x] = clamp(curtain * scale * (.7 + blow * .6) * (Math.sin(u * .045 - t * .55) + .5 * Math.sin(u * .11 - t * .9)), was - 1, was + 1);
        const v = h[(slow >> 2 & 127) * 128 + (Math.round(u * .8) - slow & 127)];
        fold[x] = v > .6 ? 1 : v < .4 ? -1 : 0;
      }
      for (let i = 0; i < p.at.length; i++) {
        const y = p.y[i] - Math.round(lift[p.x[i]] * Math.min(1, (low - p.y[i]) / 14)), from = y * cols + p.x[i], c = y >= 0 && y < rows && this.taken[from] === id ? cells[from] : cells[p.at[i]];
        out[p.at[i]] = group[c] === only ? this.up(c, fold[p.x[i]]) : c;
      }
      return true;
    } };
  }

  /** Mist: soft lumps slide with the wind, one or two steps up its own ramp. */
  private mist({ mist, over = 0, only }: Extract<Life, { mist: number }>, area: Point[]): Part {
    const { cells, light, group } = this.stage, { out } = this, p = this.take(area, (_x, _y, c) => light[c] >= over && (!only || only === group[c]));
    let slide = 0;
    return { box: p.box, tick: (n, now, wind) => {
      if (n % 2) return false;
      slide += .35 + wind.at(now, .5, 0) * 2.4;
      const h = haze(), a = Math.round(slide), b = Math.round(slide * .55);
      for (let i = 0; i < p.at.length; i++) {
        const x = p.x[i], y = p.y[i], v = h[(y * 2 & 127) * 128 + (x - a & 127)] * .6 + h[(y * 3 + 40 & 127) * 128 + (x - b + 71 & 127)] * .4;
        out[p.at[i]] = v > .54 ? this.up(cells[p.at[i]], v > .62 ? mist : 1) : v < .37 ? this.up(cells[p.at[i]], -1) : cells[p.at[i]];
      }
      return true;
    } };
  }

  /** A thing that floats, and its limbs: a flag, a chain, a crown of leaves, a trail of smoke. A limb holds on at its root and swings most at its end. */
  private warp({ rise = 0, beat = 6, limbs = [] }: Extract<Life, { limbs?: unknown }>, area: Point[], scale: number): Part {
    const { cells, cols, rows } = this.stage, { out } = this, p = this.take(area), start = roll(Math.round(area[0][0]), 3) * 6.3;
    const own = limbs.map(l => ({ ...l, area: this.place(l.area), root: this.place([l.root])[0] }));
    // All pixels of one row or column of a limb move alike. A tick works on those that take another step; a large crown costs a phone little.
    const lines = new Map<string, { limb?: typeof own[number]; swings: number; far: number; at: number[]; move: number; box: Box }>();
    for (let i = 0; i < p.at.length; i++) {
      const k = own.findIndex(l => inside(l.area, p.x[i] + .5, p.y[i] + .5)), limb = own[k], on = !limb ? 0 : limb.across ? p.y[i] : p.x[i], key = k + ':' + on;
      let line = lines.get(key);
      if (!line) lines.set(key, line = { limb, swings: k, far: limb ? Math.abs(on - limb.root[limb.across ? 1 : 0]) / scale : 0, at: [], move: NaN, box: [cols, rows, 0, 0] });
      line.at.push(i);
      const { box } = line; box[0] = Math.min(box[0], p.x[i]); box[1] = Math.min(box[1], p.y[i]); box[2] = Math.max(box[2], p.x[i] + 1); box[3] = Math.max(box[3], p.y[i] + 1);
    }
    const all = [...lines.values()]; let shown = NaN;
    const part: Part = { box: p.box, tick: (_n, now, wind) => {
      const t = now / 1000, bob = Math.round(rise * scale * Math.sin(t * 6.283 / beat + start)), swing = own.map(l => .35 + 1.1 * wind.at(now, l.root[0] / cols, .3));
      let l = cols, u = rows, r = 0, d = 0;
      for (const line of all) {
        const { limb, far, at, box } = line, move = limb ? Math.round(limb.swing * scale * swing[line.swings] * Math.min(1, far / limb.long) * Math.sin(far * (limb.wave ?? .16) - t * (limb.pace ?? 4))) || 0 : 0;
        if (move === line.move && bob === shown) continue;
        line.move = move; l = Math.min(l, box[0]); u = Math.min(u, box[1]); r = Math.max(r, box[2]); d = Math.max(d, box[3]);
        const dx = limb?.across ? move : 0, dy = limb && !limb.across ? move + bob : bob;
        for (const i of at) { const x = p.x[i] - dx, y = p.y[i] - dy; out[p.at[i]] = x >= 0 && y >= 0 && x < cols && y < rows ? cells[y * cols + x] : cells[p.at[i]]; }
      }
      shown = bob;
      if (r <= l) return false;
      part.box = [l, u, r - l, d - u];
      return true;
    } };
    return part;
  }
}
