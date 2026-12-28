import { fitting } from '../../../render/lands/fit';
import './first-light.css';
import type { KingName } from '../../../rules/engine';
import { onTouch, still } from '../../motion/play';
import { hallFits } from '../hall/asked';


const W = 718, H = 937, NIGHT = [9, 7, 21] as const, HOLD = 14, CUT = 18, LAST = 46;
type Tone = readonly [r: number, g: number, b: number];
const COLD = { ray: [110, 230, 255], ice: [225, 255, 255] } as const, WARM = { ray: [255, 174, 62], ice: [255, 251, 185] } as const;
const RIVAL: Readonly<Record<KingName, Tone>> = { Flame: [255, 74, 12], Shadow: [200, 102, 255], Frost: [110, 230, 255], Stratus: [255, 206, 96], Mud: [120, 214, 92], Spirit: [255, 226, 160] };
/** The shafts of the light: how far from the middle, how wide, how bright. */
const SHAFTS = [[-164, 6, .5], [-109, 23, .28], [-75, 7, .65], [-44, 32, .39], [-10, 5, 1], [0, 27, .8], [25, 2, .65], [69, 19, .4], [94, 3, .6], [139, 10, .28]] as const;
const sat = (f: number) => f < 0 ? 0 : f > 1 ? 1 : f, soft = (f: number) => { const a = sat(f); return a * a * (3 - 2 * a); }, band = (f: number, n: number) => Math.round(sat(f) * n) / n;
/** From 0 at `a` to 1 at `b`, also backwards. */
export const ease = (t: number, a: number, b: number): number => soft((t - a) / (b - a));

/** What the light finds: your king's square, all squares, and who stands on the other side. */
export interface Ground { king: { x: number; y: number }; squares: readonly { left: number; top: number; right: number; bottom: number }[]; rival?: KingName }
/** Where the large king stands on the page: the dots of his picture. */
interface Large { page: Uint8ClampedArray; mask: Uint8Array; edge: Uint8Array; inner: Uint8Array; x: number; foot: number; k: number; far: number }

/** The dots of `mask` that lie within `n` dots of its edge. */
function rimOf(mask: Uint8Array, n: number): Uint8Array {
  const wide = new Uint8Array(W * H), out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0, run = 0; x < W + n; x++) { run = x < W && mask[y * W + x] ? run + 1 : 0; if (x >= n && run > 2 * n) wide[y * W + x - n] = 1; }
  for (let x = 0; x < W; x++) for (let y = 0, run = 0; y < H + n; y++) { run = y < H && wide[y * W + x] ? run + 1 : 0; if (y >= n && run > 2 * n) out[(y - n) * W + x] = 1; }
  for (let i = 0; i < out.length; i++) out[i] = mask[i] && !out[i] ? 1 : 0;
  return out;
}
function largeOf(page: HTMLCanvasElement, king: HTMLImageElement): Large | undefined {
  const own = document.createElement('canvas'); own.width = W; own.height = H; const pen = own.getContext('2d', { willReadFrequently: true })!; pen.drawImage(page, 0, 0); const seen = pen.getImageData(0, 0, W, H).data;
  pen.clearRect(0, 0, W, H); pen.drawImage(king, 0, 0); const cut = pen.getImageData(0, 0, W, H).data, mask = new Uint8Array(W * H);
  let left = W, right = 0, top = H, foot = 0; for (let i = 0; i < mask.length; i++) if (cut[4 * i + 3] > 200) { mask[i] = 1; const x = i % W, y = (i - x) / W; if (x < left) left = x; if (x > right) right = x; if (y < top) top = y; if (y > foot) foot = y; }
  if (foot <= top) return undefined;
  const x = left + right >> 1; return { page: seen, mask, edge: rimOf(mask, 2), inner: rimOf(mask, 6), x, foot, k: (foot - top) / 565, far: Math.hypot(Math.max(x, W - x) * 1.53, H - (foot + top) / 2) };
}

/** Adds the shaft and its pool to `glow` (three numbers for a dot). `x`, `y`: where it stands. */
export function beam(glow: Float32Array, t: number, x: number, y: number, tones: { ray: Tone; ice: Tone }, mask?: Uint8Array): void {
  const amp = ease(t, 9, 18) * ease(t, 31, 19), spread = 1 - ease(t, 11, 18), flare = ease(t, 14, 18) * ease(t, 24, 18), hot = ease(t, 8, 18) * ease(t, 32, 19); if (!amp && !hot) return;
  const reach = Math.ceil(202 + 60 * flare), long = Math.ceil(198 + 161 * flare), high = Math.ceil(21 + 47 * flare);
  // Each shaft covers a narrow run of a row. Sum those runs in drawing order
  // at full precision before rounding the light, instead of testing every shaft at every dot.
  const rays = new Float64Array(W);
  for (let Y = 0; Y < Math.min(H, y + high); Y++) {
    const fall = sat((y + 4 - Y) / 8) * (.2 + .8 * sat(Y / y) ** 2), slant = 1 + (y - Y) * .0005, thin = sat(1 - Math.abs(Y - y) / (3 + 3 * flare)), low = 1 - ((Y - y) / high) ** 2, across = Math.max(reach, thin ? long : 0);
    const left = Math.max(0, x - across), right = Math.min(W, x + across), frost = flare ? fall ** .4 : 0;
    if (fall && amp) {
      rays.fill(0, left, right);
      for (let n = 0; n < SHAFTS.length; n++) {
        const [at, wide, light] = SHAFTS[n], centre = at * (.23 + .77 * spread) * slant, r = (wide + 5 * spread) * (.18 + .82 * amp);
        const strength = sat((Y - n * 20 + 200 * amp) / 380), end = Math.min(right, Math.ceil(x + centre + r));
        for (let X = Math.max(left, Math.floor(x + centre - r)); X < end; X++) {
          const q = Math.abs(X - x - centre);
          if (q < r) rays[X] += light * Math.sqrt(1 - q / r) * strength;
        }
      }
    }
    for (let X = left; X < right; X++) {
      const dx = X - x, away = Math.abs(dx), i = Y * W + X, king = mask?.[i] ?? 0; let ray = 0, ice = 0;
      if (fall && amp) {
        ray = amp * band(fall * (.32 * sat(1 - away / 157) ** 2 + rays[X]), 28) * (1 - king * .97);
        if (flare) ice = flare * band(sat(1 - away / (4 + 11 * flare)) * frost, 16) * (1 - king * .9);
      }
      if (hot) { const streak = thin && sat(1 - away / long) ** 1.25 * thin, pool = low > 0 ? sat(low - (dx / reach) ** 2) ** 3 * (1 - king) : 0; ray += hot * band(pool + streak, 20); ice += hot * band(streak, 12); }
      if (ray || ice) for (let c = 0; c < 3; c++) glow[3 * i + c] += ray * tones.ray[c] + ice * tones.ice[c];
    }
  }
}

class Light {
  private readonly host = document.createElement('div'); private readonly pen: CanvasRenderingContext2D; private readonly sheet: ImageData; private readonly glow = new Float32Array(W * H * 3);
  private ground?: Ground & { far: Float32Array; tile: Float32Array }; private at = 0; private began = performance.now(); private cut = 0; private fall = 0; private forget = () => {}; private limit = 0; private over = false;
  constructor(private readonly tones: typeof WARM | typeof COLD, private readonly large?: Large, private dark?: () => void) {
    const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H; this.host.className = 'first-light'; this.host.ariaHidden = 'true'; this.host.append(canvas); this.pen = canvas.getContext('2d')!; this.sheet = this.pen.createImageData(W, H);
    this.host.popover = 'manual'; document.body.append(this.host); this.host.showPopover(); this.limit = window.setTimeout(this.end, 12_000); this.step();
  }
  land(ground: Ground): void {
    const far = new Float32Array(W * H), tile = new Float32Array(W * H).fill(-1), { x, y } = ground.king, from = (X: number, Y: number) => Math.hypot((X - x) * .95, (Y - y + 6) * .86);
    for (let i = 0; i < far.length; i++) far[i] = from(i % W, Math.floor(i / W));
    for (const { left, top, right, bottom } of ground.squares) { const own = from((left + right) / 2, bottom - 8); for (let Y = Math.max(0, Math.round(top)); Y < Math.min(H, bottom); Y++) for (let X = Math.max(0, Math.round(left)); X < Math.min(W, right); X++) tile[Y * W + X] = own; }
    this.ground = { ...ground, far, tile }; this.forget = onTouch(this.end); clearTimeout(this.limit); this.limit = window.setTimeout(this.end, 4000);
  }
  readonly end = (): void => { if (this.over) return; this.over = true; cancelAnimationFrame(this.at); clearTimeout(this.limit); this.forget(); this.host.remove(); if (now === this) now = undefined; const go = this.dark; this.dark = undefined; go?.(); };
  private step = (): void => {
    const time = performance.now(), n = (time - this.began) * .06;
    if (!this.cut) {
      // The match loads when the dark stands: its work would hold the drawing.
      if (n >= (this.large ? HOLD : 8) && this.dark) { const go = this.dark; this.dark = undefined; requestAnimationFrame(() => setTimeout(go)); }
      // The king stands in the dark until the match is there: the light over him breathes. Then the shaft falls.
      if (this.ground && n >= HOLD) this.fall ||= n;
      const t = n < HOLD ? n : this.fall ? HOLD + n - this.fall : HOLD + Math.sin((n - HOLD) / 14);
      if (t >= CUT - 1 && this.fall) this.cut = time; else this.dusk(t);
    }
    if (this.cut) { const t = (time - this.cut) * .06 - (this.large ? 5 : 0); if (t < 0) this.glide(1 + t / 5); else if (CUT + t >= LAST) { this.end(); return; } else this.dawn(CUT + t); }
    this.at = requestAnimationFrame(this.step);
  };
  /** The page round the king goes dark, and he becomes a shape before the light. */
  private dusk(t: number): void {
    const { glow, large } = this, { data } = this.sheet; t = Math.min(t, CUT - 1);
    if (!large) { this.pen.clearRect(0, 0, W, H); this.pen.fillStyle = `rgb(${NIGHT.join(' ')} / ${band(t / 7, 5)})`; this.pen.fillRect(0, 0, W, H); return; }
    glow.fill(0);
    const { page, mask, edge, inner, x, foot, k, far } = large, dim = ease(t, 1, 14), less = 1 - .56 * ease(t, 11, 18), weight = 1 - .97 * ease(t, 8, 17), shine = ease(t, 2, 11) * ease(t, 18, 12), rim = ease(t, 4, 14) * (1 + ease(t, 14, 17) * .43), floor = .36 * ease(t, 15, 9), mid = foot - 271 * k, grey = 772 / far;
    beam(glow, t, x, foot, this.tones, mask);
    for (let i = 0, Y = 0; Y < H; Y++) for (let X = 0; X < W; X++, i++) {
      const king = mask[i], dx = X - x, dy = Y - mid; let f = weight, add = 0;
      if (!king) { const off = soft((Math.sqrt((dx * 1.53) ** 2 + dy * dy) * grey - 710 + dim * 1020) / 327), pool = sat(1 - (dx / (269 * k)) ** 2 - ((Y - foot + 9 * k) / (23 * k)) ** 2), halo = sat(1 - (dx / (310 * k)) ** 2 - (dy / (430 * k)) ** 2); f = Math.max((1 - off) * less, floor * pool * pool); add = band(halo * halo * shine, 29) * .45; }
      else add = (edge[i] * .74 + inner[i] * .25) * rim * (.49 + .51 * sat(1 - (foot - Y) / (650 * k)));
      f = band(f, 52); for (let c = 0; c < 3; c++) data[4 * i + c] = (page[4 * i + c] - NIGHT[c]) * f + NIGHT[c] + add * this.tones.ray[c] + glow[3 * i + c]; data[4 * i + 3] = 255;
    }
    this.pen.putImageData(this.sheet, 0, 0);
  }
  /** In the dark the light goes from the boots of the large king to the square of the small one. */
  private glide(part: number): void {
    const { king } = this.ground!, { x, foot } = this.large!, to = soft(part), { data } = this.sheet; this.glow.fill(0); beam(this.glow, CUT, Math.round(x + (king.x - x) * to), Math.round(foot + (king.y - foot) * to), this.tones);
    for (let i = 0; i < W * H; i++) { for (let c = 0; c < 3; c++) data[4 * i + c] = NIGHT[c] + this.glow[3 * i + c]; data[4 * i + 3] = 255; } this.pen.putImageData(this.sheet, 0, 0);
  }
  /** The light goes over the squares. What it has reached is the match itself: here lies only the dark that is left, and the glow. */
  private dawn(t: number): void {
    const { glow } = this, { king, far, tile, rival } = this.ground!, { data } = this.sheet, radius = 13 + 855 * ease(t, 19, 45), first = .095 * ease(t, 18, 27), all = ease(t, 32, 44), echo = soft((t - 21) / 12), warm = .24 * ease(t, 24, 33) * ease(t, 41, 33), enemy = RIVAL[rival ?? 'Shadow'], { ray } = this.tones;
    glow.fill(0); if (t < 32) beam(glow, t, Math.round(king.x), Math.round(king.y), this.tones);
    for (let i = 0, Y = 0; Y < H; Y++) {
      const board = soft((738 - Y) / 40), sky = .355 * board * soft((Y - 108) / 96);
      for (let X = 0; X < W; X++, i++) {
        const r = far[i], way = tile[i] < 0 ? r : .57 * r + .43 * tile[i], heart = Y < 256 && X < 244 ? sat(1 - ((X - 83) / 161) ** 2 - ((Y - 100) / 156) ** 2) : 0;
        const dark = 1 - band(Math.max((first + .905 * Math.max(soft((radius - way + 98) / 172), echo * heart)) * board, all), 48), ring = sat(1 - Math.abs(r - radius) / 129), hot = band(ring * ring, 21) * sky, his = band(heart, 14) * warm;
        const a = glow[3 * i] + hot * ray[0] + his * enemy[0], b = glow[3 * i + 1] + hot * ray[1] + his * enemy[1], c = glow[3 * i + 2] + hot * ray[2] + his * enemy[2], cover = Math.min(1, Math.max(dark, a / 255, b / 255, c / 255)), o = 4 * i;
        if (!cover) { data[o + 3] = 0; continue; } data[o] = (a + NIGHT[0] * dark) / cover; data[o + 1] = (b + NIGHT[1] * dark) / cover; data[o + 2] = (c + NIGHT[2] * dark) / cover; data[o + 3] = 255 * cover;
      }
    }
    this.pen.putImageData(this.sheet, 0, 0);
  }
}
let now: Light | undefined;
/** The light goes down on the page that stands. `dark` runs when it is dark. `page` and `king`: the drawn page, and the picture of the large king on it; without them only the
 * light goes. False: no light here, and nothing was started. */
export function strike(dark: () => void, own?: KingName, page?: HTMLCanvasElement | null, king?: HTMLImageElement): boolean {
  if (now || still() || !hallFits()) return false;
  const large = page && king?.naturalWidth ? largeOf(page, king) : undefined;
  // The light starts before the renderer's deadline. Keep the king until
  // land() or out(), or leave Home covering the board if his picture failed.
  if (!large && fitting() && document.querySelector('.play-home')) return false;
  now = new Light(own === 'Frost' ? COLD : WARM, large, dark); return true;
}
/** The match stands below: the light falls on it. */
export const land = (ground: Ground): void => now?.land(ground);
/** No match came. */
export const out = (): void => now?.end();
export const struck = (): boolean => !!now;
