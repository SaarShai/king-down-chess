import { turnOf, type KingTurn } from './king-turn';
import { reducedMotion } from '../../interface/play/fx';

/** YOUR TURN BEGINS (Saar, 26 December: turn-light B; king-lights for the slow wheel). The King on the anvil lifts his head, his light bursts out behind him, and it turns very slowly while you think. When your turn is over he lowers his head again.
 * Only the Spirit King and the Frost King have their approved light. Every other King keeps his two pictures. The painter drew it by numbers, and these are his numbers: one dot is one CSS pixel, and every edge is hard. */
const W = 198, H = 138, TOP = 725;
/** The ticks of the film: his head is down, it is up and lit, and from here the light turns. */
const DOWN = 5, UP = 42, TURNS = 32;
type Dot = readonly [number, number, number];
const hex = (ink: string): Dot => [1, 3, 5].map(at => parseInt(ink.slice(at, at + 2), 16)) as unknown as Dot;
interface Light { ink: readonly string[]; /** Dots from the middle of the King to the left edge of his picture. */ x: number; size: number; speed: number; heart: number; window: readonly [high: number, low: number]; far: number; /** One full set of rays, and after how many degrees it comes again. */ rays: readonly (readonly [angle: number, length: number, width: number])[]; round: number }
const angled = (x: number, y: number, w: number) => [Math.atan2(y, x) * 180 / Math.PI, Math.hypot(x, y), w] as const;
const LIGHTS: Readonly<Record<string, Light>> = {
  spirit: { ink: ['#983520', '#e7781d', '#ffbb34', '#fff38a', '#ffffec'], x: 41, size: 114, speed: 1.95, heart: 96, window: [62, -19], far: 90, round: 101, rays: [[62, 76, 5], [50, 91, 9], [41, 77, 4], [32, 99, 10], [22, 87, 4], [13, 99, 9], [3, 87, 4], [-8, 97, 8], [-19, 85, 4], [-29, 95, 9]] },
  frost: { ink: ['#154da9', '#0876cd', '#20d8f3', '#aaffff', '#faffff'], x: 42, size: 112, speed: 4.85, heart: 106, window: [66.5, -3], far: 99, round: 177, rays: [angled(9, 87, 6), angled(24, 91, 10), angled(39, 89, 6), angled(62, 85, 9), angled(64, 60, 6), angled(89, 63, 10), angled(81, 34, 6), angled(97, 26, 8), angled(91, -4, 6), angled(98, -24, 9), angled(73, -39, 6), angled(75, -60, 9), angled(37, -71, 6), angled(27, -77, 8), angled(10, -80, 6)] },
};
const sat = (n: number) => Math.max(0, Math.min(1, n)), ease = (n: number) => { const u = sat(n); return u * u * (3 - 2 * u); };
const between = (t: number, points: readonly (readonly [number, number])[]) => { const next = points.findIndex(([at]) => at >= t); if (next < 0) return points.at(-1)![1]; if (!next) return points[0][1]; const [a, from] = points[next - 1], [b, to] = points[next]; return from + (to - from) * (t - a) / (b - a); };
/** How he stands at a tick: how low his head, his beard and his shoulders are, his eyes, and how far the light is. */
export function stand(t: number) {
  return { head: Math.round(between(t, [[9, 14], [11, 13], [13, 10], [16, 4], [18, 2], [20, 1], [22, 0]])), beard: Math.round(between(t, [[11, 14], [13, 13], [16, 7], [19, 2], [22, 1], [24, 0]])), back: t < 15 ? 2 : t < 20 ? 1 : 0, eyes: t < 7 ? 1 : t < 9 ? 2 : 3, level: ease((t - 7) / 15), wake: sat((t - 11) / 21), sweep: sat((t - 18) / 24) };
}
interface Ray { angle: number; length: number; width: number; n: number; /** How much of it is seen at the ends of the window. */ seen: number }
/** The rays that can be seen on one side after the light has turned by `spin` degrees. A ray comes in at one end of the window and goes out at the other; the set begins again without an end. */
export function raysAt(light: Light, side: 1 | -1, spin: number): Ray[] {
  const [high, low] = light.window, out: Ray[] = [];
  for (let k = Math.floor((low - 100 + side * spin) / light.round); k <= Math.ceil((high + 100 + side * spin) / light.round); k++) light.rays.forEach(([angle, length, width], n) => {
    const at = angle + k * light.round - side * spin, seen = ease((high + 9 - at) / 9) * ease((at - low + 12) / 12); if (seen > 0) out.push({ angle: at, length, width: width * seen, n, seen });
  });
  return out;
}
export { LIGHTS };

type Point = readonly [number, number];
/** A shape without a hollow, filled in whole dots, its edge too. */
function fill(pen: CanvasRenderingContext2D, ink: string, points: readonly Point[]): void {
  pen.fillStyle = ink; const ys = points.map(([, y]) => y), last = Math.min(H - 1, Math.max(...ys));
  for (let y = Math.max(0, Math.min(...ys)); y <= last; y++) {
    let from = Infinity, to = -Infinity; points.forEach(([ax, ay], i) => { const [bx, by] = points[(i + 1) % points.length]; if (Math.min(ay, by) > y || Math.max(ay, by) < y) return; for (const x of ay === by ? [ax, bx] : [ax + (bx - ax) * (y - ay) / (by - ay)]) { from = Math.min(from, x); to = Math.max(to, x); } });
    if (to >= from) pen.fillRect(Math.round(from), y, Math.round(to) - Math.round(from) + 1, 1);
  }
}
function stroke(pen: CanvasRenderingContext2D, ink: string, ...points: Point[]): void { pen.fillStyle = ink; for (let i = 1; i < points.length; i++) { const [ax, ay] = points[i - 1], [bx, by] = points[i], n = Math.max(Math.abs(bx - ax), Math.abs(by - ay)); for (let k = 0; k <= n; k++) pen.fillRect(Math.round(ax + (bx - ax) * k / (n || 1)), Math.round(ay + (by - ay) * k / (n || 1)), 1, 1); } }

function fan(pen: CanvasRenderingContext2D, king: string, t: number, wake: number): void {
  const light = LIGHTS[king], { ink, heart, far } = light, gold = king === 'spirit', spin = Math.max(0, (t - TURNS) / 60) * light.speed; pen.clearRect(0, 0, W, H);
  for (const side of [-1, 1] as const) {
    // The rays of the Spirit King open one after the other from his shoulders, the lowest last.
    const all = gold && !spin ? light.rays.slice(0, 9).map(([angle, length, width], n) => { const u = ease((wake - n * .027) / .78); return { angle: angle + (1 - u) * (72 - angle) * .82, length: 22 + (length - 22) * u, width: width * (.25 + .75 * u), n, seen: u }; }).filter(({ seen }) => seen > 0) : raysAt(light, side, spin);
    for (const { angle, length, width: w, n, seen } of all) {
      const at = angle * Math.PI / 180, cos = Math.cos(at), sin = Math.sin(at); let r = length;
      if (!gold || spin) { r = Math.min(length, 97.4 / Math.max(.01, cos), far / Math.max(.01, sin), 39 / Math.max(.01, -sin)); if (!gold) r *= .24 + .76 * ease(wake * 1.45 - n * .032); r *= .36 + .64 * seen; }
      const p = (out: number, off = 0): Point => [Math.round(98 + side * (out * cos + off * sin)), Math.round(heart - out * sin + off * cos)];
      if (gold) {
        for (const [i, high, less] of [[0, .84, 1], [1, .69, 0], [2, .54, 1], [3, .42, 2]] as const) fill(pen, ink[i], [p(15), p(r * .55, -w * high), p(r - less), p(r * .63, w * high)]);
        fill(pen, ink[4], [p(.6 * r, -w * .37), p(r - 1), p(.68 * r, w * .1)]);
      } else {
        const tip = p(r), l = p(r * .74, -w), b = p(r * .32), q = p(r * .7, w), m = p(r * .63);
        fill(pen, ink[0], [l, tip, q, b]); fill(pen, ink[1], [l, tip, m, b]); fill(pen, ink[2], [tip, q, b]); fill(pen, ink[3], [tip, q, m]); fill(pen, ink[4], [tip, l, p(r * .78, -2)]); stroke(pen, ink[4], tip, p(r * .47)); stroke(pen, ink[3], l, b, q);
      }
    }
  }
}
/** How far each dot is from the figure. */
function away(on: Uint8Array): Float32Array {
  const far = 1e6, out = new Float32Array(W * H), line = (from: number, step: number, n: number, f: Float32Array) => {
    const at: number[] = [], edge: number[] = []; let k = -1;
    for (let q = 0; q < n; q++) { let s = -Infinity; while (k >= 0) { s = (f[q] + q * q - f[at[k]] - at[k] * at[k]) / (2 * q - 2 * at[k]); if (s > edge[k]) break; k--; } if (k < 0) s = -Infinity; k++; at[k] = q; edge[k] = s; }
    const last = k; k = 0; for (let q = 0; q < n; q++) { while (k < last && edge[k + 1] < q) k++; out[from + q * step] = (q - at[k]) ** 2 + f[at[k]]; }
  };
  for (let y = 0; y < H; y++) line(y * W, 1, W, Float32Array.from({ length: W }, (_, x) => on[y * W + x] ? 0 : far)); for (let x = 0; x < W; x++) line(x, W, H, Float32Array.from({ length: H }, (_, y) => out[y * W + x])); return out.map(Math.sqrt);
}
const sheetOf = (w: number, h: number) => { const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h; const pen = canvas.getContext('2d', { willReadFrequently: true })!; pen.imageSmoothingEnabled = false; return { canvas, pen }; };

export class TurnLight {
  readonly canvas = document.createElement('canvas');
  private readonly pen = this.canvas.getContext('2d')!; private readonly figure = sheetOf(W, H); private readonly small = sheetOf(112, 112); private readonly under = sheetOf(W, H); private readonly rays = sheetOf(W, H); private readonly over = sheetOf(W, H);
  private readonly poses = new Map<string, { dots: Uint8ClampedArray; on: Uint8Array; far: Float32Array }>();
  private t = DOWN; private light = 0; private asked = 0; private drawn = '';
  constructor(readonly name: string, private readonly king: string, private readonly parts: HTMLImageElement, private readonly turn: KingTurn) { this.canvas.className = 'kd-turn-light'; this.canvas.ariaHidden = 'true'; this.canvas.width = W; this.canvas.height = H; }
  /** Redraws of the sword do not restart the lift or the slow wheel. */
  show(): void {
    this.rest();
    this.step(performance.now());
  }
  rest(): void { cancelAnimationFrame(this.asked); this.asked = 0; }
  private readonly step = (now: number): void => {
    this.asked = 0; if (!this.canvas.isConnected) return;
    const { tick, level, moving } = this.turn.at(now);
    this.t = reducedMotion() ? level ? UP : DOWN : tick;
    this.light = level;
    this.draw();
    if (!reducedMotion() && (level > 0 || moving)) this.asked = requestAnimationFrame(this.step);
  };
  /** The figure for one place of his head, and how far every dot is from it. */
  private pose(head: number, beard: number, back: number, eyes: number) {
    const key = `${head}|${beard}|${back}|${eyes}`, known = this.poses.get(key); if (known) return known;
    const { pen } = this.figure, cell = (to: CanvasRenderingContext2D, n: number, x: number, y: number) => to.drawImage(this.parts, n * 112, 0, 112, 112, x, y, 112, 112); pen.clearRect(0, 0, W, H);
    if (this.king === 'spirit') { const small = this.small.pen; small.clearRect(0, 0, 112, 112); if (head || beard || back) { cell(small, 0, 0, back); cell(small, eyes, 0, head); cell(small, 4, 0, Math.round((head + beard) / 2)); cell(small, 5, 0, head); } else cell(small, 6, 0, 0); pen.drawImage(this.small.canvas, 41, 29, 114, 114); }
    else if (head || back) { cell(pen, 0, 42, 29 + back); cell(pen, 1, 42, 29 + head); } else cell(pen, 2, 42, 29);
    const dots = pen.getImageData(0, 0, W, H).data, on = Uint8Array.from({ length: W * H }, (_, i) => Number(dots[i * 4 + 3] > 0)), made = { dots, on, far: away(on) }; this.poses.set(key, made); return made;
  }
  draw(): void {
    const { t, king } = this, { head, beard, back, eyes, level: glow, wake, sweep } = stand(Math.min(t, UP)), level = Math.min(glow, this.light), inks = LIGHTS[king].ink.map(hex), settled = t >= UP, turned = settled && !reducedMotion() ? Math.floor(t / 4) * 4 : t;
    // The light can reverse inside one rounded pose tick.
    const key = `${settled ? 'up' : t}|${turned}|${Math.round(level * 255)}`;
    if (key === this.drawn) return;
    if (!settled || !this.drawn.startsWith('up')) {
      const { dots, on, far } = this.pose(head, beard, back, eyes), under = new ImageData(W, H), over = new ImageData(W, H), beam = king === 'frost' ? .94 * Math.exp(-(((t - 18) / 11) ** 2)) : 0;
      for (let i = 0; i < W * H; i++) {
        const o = i * 4, x = i % W, y = Math.floor(i / W);
        if (!on[i]) {
          const z = far[i], glow = Math.round(Math.max(0, 1 - z / 30) ** 2 * 8) / 8 * .69 * level; under.data.set([...inks[1], Math.round(glow * 255)], o);
          // The lines of light round him: from the dark one outside to the white one at his edge.
          let [r, g, b] = [0, 0, 0], a = 0; for (const [wide, ink, part] of [[6, [53, 20, 43], .95], [5, inks[1], 1], [4, inks[2], 1], [3, inks[3], 1], [1.5, inks[4], 1]] as const) if (z <= wide) { const w = level * part, sum = w + a * (1 - w); if (sum) [r, g, b] = [r, g, b].map((old, n) => (ink[n] * w + old * a * (1 - w)) / sum); a = sum; }
          over.data.set([r, g, b, Math.round(a * 255)], o); continue;
        }
        const v = [dots[o], dots[o + 1], dots[o + 2]], dark = nightDot(v), high = sat((v[0] - 145) / 85), to = (face: number[], w: number, ink: Dot) => face.map((c, n) => c + (ink[n] - c) * sat(w));
        let face = v.map((c, n) => dark[n] + (c - dark[n]) * level); face = to(face, high * level * .29, inks[4]);
        if (beam && Math.abs(x - 97) < 15 && Math.abs(y - 80 - head + .5 * Math.abs(x - 97)) < 1.25 && face[0] < 55) face = to(face, level * beam, [149, 255, 255]);
        if (sweep && !settled) face = to(face, high * Math.max(0, 1 - Math.abs(y + x * .25 - (210 - sweep * 205)) / 15) ** 2 * .89, inks[4]);
        over.data.set([...face, 255], o);
      }
      this.under.pen.putImageData(under, 0, 0); this.over.pen.putImageData(over, 0, 0);
    }
    this.drawn = key; fan(this.rays.pen, king, turned, wake); this.pen.clearRect(0, 0, W, H); this.pen.drawImage(this.under.canvas, 0, 0); this.pen.globalAlpha = level; this.pen.drawImage(this.rays.canvas, 0, 0); this.pen.globalAlpha = 1; this.pen.drawImage(this.over.canvas, 0, 0);
  }
}
/** The colour of a figure while it is not his turn, as a painter gave it to the two Kings with a light of their own. */
const nightDot = (v: readonly number[]): Dot => { const mean = (v[0] + v[1] + v[2]) / 3; return v.map((c, n) => (.55 * c + .45 * mean) * .45 + [5, 7, 21][n]) as unknown as Dot; };
const nights = new Map<string, HTMLCanvasElement>();
/** Any other King, and every King on a phone, stands in the same night while the Bot plays. So you see whose turn it is, and no word says it. */
export function inNight(name: string, image: HTMLImageElement): HTMLCanvasElement {
  let made = nights.get(name); if (made) return made;
  const { canvas, pen } = sheetOf(image.naturalWidth, image.naturalHeight); pen.drawImage(image, 0, 0); const all = pen.getImageData(0, 0, canvas.width, canvas.height), { data } = all;
  for (let i = 0; i < data.length; i += 4) if (data[i + 3]) data.set(nightDot([data[i], data[i + 1], data[i + 2]]).map(Math.round), i);
  pen.putImageData(all, 0, 0); nights.set(name, made = canvas); return made;
}
let shown: TurnLight | undefined;
/** Stands behind the canvas of the sword, below his name. False: this King has no light of his own yet, or he is in check, or you look back: then the sword draws his picture. */
export function turnLight(sword: HTMLCanvasElement, view: { king: string; army: string; pose: string } | undefined, get: (name: string) => HTMLImageElement | undefined): boolean {
  const name = view && LIGHTS[view.king] ? `${view.king}-${view.army}` : '', parts = name && get(`kings/${name}-parts`), hides = !parts || view!.pose === 'check' || sword.parentElement?.matches('[data-look-past], [data-state=result], [data-moment]');
  if (!parts || shown && (shown.name !== name || shown.canvas.parentElement !== sword.parentElement)) { shown?.canvas.remove(); shown = undefined; } if (hides) { if (shown) { shown.canvas.style.visibility = 'hidden'; shown.rest(); } return false; }
  const turn = turnOf(sword.parentElement!); shown ??= new TurnLight(name, view!.king, parts, turn); const { canvas } = shown; if (!canvas.isConnected) sword.before(canvas);
  const dot = parseFloat(sword.style.width) / sword.width;
  Object.assign(canvas.style, { position: 'absolute', zIndex: '2', left: sword.style.left, top: `${parseFloat(sword.style.top) + TOP * dot}px`, width: `${W * dot}px`, height: `${H * dot}px`, pointerEvents: 'none', imageRendering: 'pixelated', visibility: '' }); shown.show(); return true;
}
