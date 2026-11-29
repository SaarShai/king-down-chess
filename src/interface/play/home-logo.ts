import { reducedMotion, sound, type SoundName } from './fx';

/** The King Down helmet with the sword through it: the Home title. */
export const LOGO_SRC = '/interface/king-down-logo.webp';

/** The anatomy of the logo (319 × 800), measured from the art. Rows and columns are logo pixels. */
export const ART = {
  w: 319, h: 800,
  clear: 168,            // above this row there is only the sword (the crown's arms start at row 170)
  blade: [124, 197],     // columns of the guard and the upper blade from `clear` to `rowTop`
  rowTop: 218,           // the last whole blade row above the tip of the crown's centre spike (row 219)
  collar: 227,           // the collar ears start at this row: from here to `entry` the blade is the cool pixels of `span`
  span: [139, 182],      // above `collar` it is the cool pixels of `blade`; the warm ones are the crown's centre spike
  entry: 237,            // from this row the helmet hides the blade
  plate: 503,            // the blade comes out under the DOWN plate at this row
  gap: [135, 182, 558],  // below the plate the blade covers the columns between these two, down to this row
  lit: 560,              // the first whole lit blade row under the helmet; the plate shades the blade above it
  hit: [161, 228],       // the impact point: the crown's centre spike
  tip: [160, 795],       // the blade tip
} as const;

/** Seconds from the end of the film. */
export const SLICE = {
  helmet: [0, .28],      // the helmet fades and grows into place
  glide: [.22, .58],     // the clean sword glides in over the crown
  glint: [.44, .58, .74],// the glint on the tip: rises, peaks, gone
  back: [.58, .68],      // the draw-back, then the hang
  drop: .74,             // the plunge starts
  impact: .92,           // the sword hits the crown: the painted logo with the blood
  recoil: .18,
  sheen: [1.1, 1.85],    // one light sweep across the gilding
  end: 1.95,             // the last frame; then no more frames
} as const;
/** The slice's three sounds, each once, at its beat: the draw as the sword glides in, the whoosh at the plunge, the cleave at the hit. */
export const SLICE_SOUNDS: readonly (readonly [number, SoundName])[] = [[SLICE.glide[0], 'swordDraw'], [SLICE.drop, 'swordWhoosh'], [SLICE.impact, 'swordCleave']];
/** A cue for each beat that `t` has reached since the last call; each beat plays once. */
export function sliceSounds(play: (name: SoundName) => void = sound) {
  let next = 0;
  return (t: number) => { while (next < SLICE_SOUNDS.length && t >= SLICE_SOUNDS[next][0]) play(SLICE_SOUNDS[next++][1]); };
}
const ENTER = -720, HANG = -590, WINDUP = 36;  // sword offsets (logo px; 0 = home)
const SMEAR = { n: 5, dt: .008, alpha: .2 };
// The canvas reaches past the logo for the hanging sword, the glint and the sparks (shares of the logo width and height).
const PAD = { x: .9, top: .82, bottom: .06 };

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const span = (t: number, [a, b]: readonly number[]) => clamp((t - a) / (b - a));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const out3 = (t: number) => 1 - (1 - t) ** 3, in3 = (t: number) => t ** 3, smooth = (t: number) => t * t * (3 - 2 * t);

/** The sword offset from home at time `t`. */
export function swordOffset(t: number): number {
  if (t <= SLICE.glide[0]) return ENTER;
  if (t < SLICE.glide[1]) return lerp(ENTER, HANG, out3(span(t, SLICE.glide)));
  if (t < SLICE.back[1]) return HANG - WINDUP * smooth(span(t, SLICE.back));
  if (t < SLICE.drop) return HANG - WINDUP;
  return lerp(HANG - WINDUP, 0, in3(span(t, [SLICE.drop, SLICE.impact])));
}

/** Runs `draw` once each frame from 0 s to `SLICE.end`, then calls `done` and asks for no more frames. The result stops it at once. */
export function runSlice(draw: (t: number) => void, done: () => void,
  frames: { request(step: (now: number) => void): number; cancel(id: number): void } = { request: requestAnimationFrame.bind(window), cancel: cancelAnimationFrame.bind(window) }) {
  let start: number | undefined, id = 0, over = false;
  const finish = () => { if (over) return; over = true; if (id) frames.cancel(id); id = 0; done(); };
  const step = (now: number) => {
    id = 0; start ??= now;
    const t = (now - start) / 1000;
    draw(Math.min(t, SLICE.end));
    if (t >= SLICE.end) finish(); else id = frames.request(step);
  };
  id = frames.request(step);
  return finish;
}

type Pixels = Uint8ClampedArray;
export interface LogoPixels { helmet: Pixels; sword: Pixels; front: Pixels; shade: Pixels; gild: Pixels }

/**
 * Split the logo into the helmet without the sword and the clean sword, pommel to tip (after the trailer's title shot).
 * `front`: the helmet parts in front of the blade. `shade`: the plate's shadow on the blade. `gild`: the gold, for the sheen.
 */
export function splitLogo(o: Pixels): LogoPixels {
  const { w, h } = ART, at = (x: number, y: number) => (y * w + x) * 4;
  const helmet = new Uint8ClampedArray(o), sword = new Uint8ClampedArray(o.length), front = new Uint8ClampedArray(o.length);
  const warm = (i: number) => o[i] - o[i + 2] >= 14;  // the gold and the helmet are warm; the steel is grey or blue
  const isSword = (x: number, y: number) => {
    if (y < ART.clear) return true;
    if (y <= ART.rowTop) return x >= ART.blade[0] && x < ART.blade[1];
    const i = at(x, y);
    const [a, b] = y < ART.collar ? [ART.blade[0], ART.blade[1] - 1] : ART.span;
    return y < ART.entry && x >= a && x <= b && o[i + 3] > 0 && !warm(i);
  };
  const copy = (to: Pixels, x: number, y: number) => { const i = at(x, y); for (let c = 0; c < 4; c++) to[i + c] = o[i + c]; };
  const clear = (x: number, y: number) => helmet.fill(0, at(x, y), at(x, y) + 4);
  /** Alpha-weighted mix of the pixels at `a` and `b` into `to` at `i`; `alpha` is the coverage left. */
  const mix = (to: Pixels, i: number, a: number, b: number, k: number, src = o) => {
    const wa = src[a + 3] * (1 - k), wb = src[b + 3] * k, sum = wa + wb;
    for (let c = 0; c < 3; c++) to[i + c] = sum ? (src[a + c] * wa + src[b + c] * wb) / sum : 0;
    to[i + 3] = sum;
  };

  for (let y = 0; y < ART.entry; y++) {
    for (let x = 0; x < w; x++) {
      if (!isSword(x, y)) { if (y >= ART.clear) front[at(x, y) + 3] = o[at(x, y) + 3]; continue; }
      if (y <= ART.rowTop) { copy(sword, x, y); clear(x, y); continue; }
      // Between the collar ears the blade covers the top of the helmet: fill that from the helmet either side, else clear it.
      let l = x, r = x;
      while (l > 0 && isSword(l - 1, y)) l--;
      while (r < w - 1 && isSword(r + 1, y)) r++;
      const L = at(l - 1, y), R = at(r + 1, y);
      for (let k = l; k <= r; k++) {
        if (o[L + 3] >= 128 && o[R + 3] >= 128) mix(helmet, at(k, y), L, R, (k - l + 1) / (r - l + 2)); else clear(k, y);
      }
      x = r;
    }
  }
  for (let i = at(0, ART.entry) + 3; i < at(0, ART.plate); i += 4) front[i] = 255;

  // The sword: rebuild the stretch the helmet hides, from the lit row above the crown to the lit row under the helmet.
  const row = (y: number, a: number, b: number) => { while (o[at(a, y) + 3] < 8) a++; while (o[at(b, y) + 3] < 8) b--; return [a, b]; };
  const [t0, t1] = row(ART.rowTop, ART.blade[0], ART.blade[1] - 1), [b0, b1] = row(ART.lit, ART.gap[0] + 1, ART.gap[1] - 1);
  const sample = (y: number, a: number, b: number, u: number, to: Pixels, i: number) => {
    const fx = clamp(a + u * (b - a), a, b), x = Math.floor(fx);
    mix(to, i, at(x, y), at(Math.min(x + 1, b), y), fx - x);
  };
  const both = new Uint8ClampedArray(8);  // the top sample, then the bottom one
  for (let y = ART.rowTop + 1; y < ART.lit; y++) {
    const k = (y - ART.rowTop) / (ART.lit - ART.rowTop), x0 = lerp(t0, b0, k), x1 = lerp(t1, b1, k);
    for (let x = Math.floor(x0); x <= Math.ceil(x1); x++) {
      const u = clamp((x - x0) / (x1 - x0));
      sample(ART.rowTop, t0, t1, u, both, 0); sample(ART.lit, b0, b1, u, both, 4);
      mix(sword, at(x, y), 0, 4, k, both);
    }
  }
  // Under the helmet: the original blade, with the blood painted over in the steel just above it (the stab draws the blood).
  for (let y = ART.lit; y < h; y++) for (let x = ART.gap[0] + 1; x < ART.gap[1]; x++) {
    const i = at(x, y); copy(sword, x, y);
    if (sword[i + 3] && sword[i] - Math.max(sword[i + 1], sword[i + 2]) > 10) for (let c = 0; c < 3; c++) sword[i + c] = sword[i - w * 4 + c];
  }

  // The plate's shadow falls on the blade where it comes out: the original brightness over the rebuilt brightness, row by row.
  const shade = new Uint8ClampedArray(o.length), luma = (p: Pixels, i: number) => p[i] * .3 + p[i + 1] * .59 + p[i + 2] * .11;
  for (let y = ART.plate; y < ART.lit; y++) {
    let was = 0, now = 0;
    for (let x = 150; x <= 168; x++) { was += luma(o, at(x, y)); now += luma(sword, at(x, y)); }
    const dark = Math.round(255 * clamp(1 - was / Math.max(now, 1), 0, .9));
    for (let x = ART.gap[0]; x <= ART.gap[1]; x++) shade[at(x, y) + 3] = dark;
  }

  // Below the plate the helmet shows through the gap the blade leaves: fill each row from the pixels either side.
  const [g0, g1, g2] = ART.gap, n = g1 - g0;
  for (let y = ART.plate; y < h; y++) {
    const L = at(g0, y), R = at(g1, y);
    for (let x = 1; x < n; x++) {
      const i = at(g0 + x, y);
      if (y < g2) mix(helmet, i, L, R, x / n); else helmet.fill(0, i, i + 4);
    }
  }

  // Gilding: white, with alpha from how warm each pixel is (gold is warm in red and green; blood only in red).
  const gild = new Uint8ClampedArray(o.length);
  for (let i = 0; i < o.length; i += 4) {
    const heat = Math.min(o[i] - o[i + 2], 1.6 * (o[i + 1] - o[i + 2]));
    gild[i] = gild[i + 1] = gild[i + 2] = 255; gild[i + 3] = o[i + 3] * clamp((heat - 60) / 50);
  }
  return { helmet, sword, front, shade, gild };
}

interface Layers { logo: HTMLCanvasElement; helmet: HTMLCanvasElement; sword: HTMLCanvasElement; front: HTMLCanvasElement; shade: HTMLCanvasElement; gild: HTMLCanvasElement }
let layers: Promise<Layers> | undefined;
const canvas = (w: number, h: number) => Object.assign(document.createElement('canvas'), { width: w, height: h });
function logoLayers(art: HTMLImageElement): Promise<Layers> {
  return layers ??= art.decode().then(() => {
    const logo = canvas(ART.w, ART.h), g = logo.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(art, 0, 0, ART.w, ART.h);
    const split = splitLogo(g.getImageData(0, 0, ART.w, ART.h).data);
    const paint = (p: Pixels) => { const c = canvas(ART.w, ART.h); c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(p), ART.w, ART.h), 0, 0); return c; };
    return { logo, helmet: paint(split.helmet), sword: paint(split.sword), front: paint(split.front), shade: paint(split.shade), gild: paint(split.gild) };
  }).catch(error => { layers = undefined; throw error; });
}

/** A four-point star glint. */
function glint(g: CanvasRenderingContext2D, x: number, y: number, size: number, a: number) {
  if (a <= 0) return;
  g.save(); g.globalCompositeOperation = 'lighter'; g.translate(x, y);
  for (const [sx, sy] of [[size, size * .07], [size * .07, size * .45]]) {
    const ray = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    ray.addColorStop(0, `rgba(255,250,235,${a})`); ray.addColorStop(1, 'rgba(255,250,235,0)');
    g.save(); g.scale(sx, sy); g.fillStyle = ray; g.beginPath(); g.arc(0, 0, 1, 0, 6.283); g.fill(); g.restore();
  }
  g.restore();
}

/** Soft sparks off the crown: a fixed seed, so each play is the same. */
function sparks(g: CanvasRenderingContext2D, tau: number, [x, y]: readonly number[]) {
  let seed = 17;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
  for (let i = 0; i < 28; i++) {
    const dir = -Math.PI / 2 + (rand() - .5) * Math.PI * 1.1, speed = 320 + 820 * rand(), life = .2 + .45 * rand(), width = 4 + 5 * rand();
    if (tau > life) continue;
    const drag = Math.exp(-3 * tau), px = x + Math.cos(dir) * speed * (1 - drag) / 3, py = y + Math.sin(dir) * speed * (1 - drag) / 3 + 420 * tau * tau;
    const vx = Math.cos(dir) * speed * drag, vy = Math.sin(dir) * speed * drag + 840 * tau, a = (1 - tau / life) ** 1.5;
    g.strokeStyle = `rgba(255,214,140,${a})`; g.lineWidth = width;
    g.beginPath(); g.moveTo(px - vx * .03, py - vy * .03); g.lineTo(px, py); g.stroke();
    g.strokeStyle = `rgba(255,248,226,${a})`; g.lineWidth = width * .45;
    g.beginPath(); g.moveTo(px - vx * .012, py - vy * .012); g.lineTo(px, py); g.stroke();
  }
  g.restore();
}

/** One frame of the entrance at `t` s, in logo pixels. `work` is a 319 × 1600 scratch canvas: the sword before the helmet hides it. */
function paint(g: CanvasRenderingContext2D, L: Layers, work: CanvasRenderingContext2D, sheen: CanvasRenderingContext2D, t: number) {
  const tau = t - SLICE.impact;
  if (tau < 0) {
    const a = out3(span(t, SLICE.helmet)), s = .94 + .06 * a;
    g.save(); g.globalAlpha = a; g.translate(ART.w / 2, ART.h / 2); g.scale(s, s); g.translate(-ART.w / 2, -ART.h / 2);
    g.drawImage(L.helmet, 0, 0); g.restore();
    if (t <= SLICE.glide[0]) return;
    // The sword shows above the collar (behind the spike and the ears) and below the plate, smeared over its last places as it falls.
    work.globalCompositeOperation = 'source-over'; work.globalAlpha = 1;
    work.clearRect(0, 0, ART.w, ART.h * 2); work.drawImage(L.sword, 0, ART.h + swordOffset(t));
    if (t > SLICE.drop) for (let i = SMEAR.n; i > 0; i--) { work.globalAlpha = SMEAR.alpha * (1 - i / (SMEAR.n + 1)); work.drawImage(L.sword, 0, ART.h + swordOffset(t - i * SMEAR.dt)); }
    work.globalAlpha = 1;
    work.globalCompositeOperation = 'destination-out'; work.drawImage(L.front, 0, ART.h);
    work.globalCompositeOperation = 'source-atop'; work.drawImage(L.shade, 0, ART.h);
    g.globalAlpha = out3(span(t, [SLICE.glide[0], SLICE.glide[0] + .16])); g.drawImage(work.canvas, 0, -ART.h); g.globalAlpha = 1;
    const [g0, g1, g2] = SLICE.glint, shine = t < g1 ? span(t, [g0, g1]) : 1 - span(t, [g1, g2]);
    glint(g, ART.tip[0] + 1, ART.tip[1] + swordOffset(t) - 14, 110, .95 * shine);
    return;
  }
  // The impact: the painted logo with the blood, a dip and a settle, the crown overexposed for a moment, a warm burst and sparks.
  const r = span(tau, [0, SLICE.recoil]), dip = 7 * Math.sin(Math.PI * r) * (1 - r);
  g.save(); g.translate(0, dip);
  g.drawImage(L.logo, 0, 0);
  const flash = Math.exp(-tau * 16);
  if (flash > .01) { g.globalCompositeOperation = 'lighter'; g.globalAlpha = flash * .85; g.drawImage(L.logo, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; }
  const sw = span(t, SLICE.sheen);
  if (sw > 0 && sw < 1) {
    const width = 95, tilt = .58, row = 370, x = lerp(-width - 230 * tilt, ART.w + width + 230 * tilt, smooth(sw));
    const band = sheen.createLinearGradient(x - width, row - width * tilt, x + width, row + width * tilt);
    for (const [o, k] of [[0, 0], [.3, .12], [.44, .5], [.5, 1], [.56, .5], [.7, .12], [1, 0]]) band.addColorStop(o, `rgba(255,244,215,${.9 * k})`);
    sheen.globalCompositeOperation = 'copy'; sheen.fillStyle = band; sheen.fillRect(0, 0, ART.w, ART.h);
    sheen.globalCompositeOperation = 'destination-in'; sheen.drawImage(L.gild, 0, 0);
    g.globalCompositeOperation = 'lighter'; g.drawImage(sheen.canvas, 0, 0); g.globalCompositeOperation = 'source-over';
  }
  g.restore();
  const burst = Math.exp(-tau * 7);
  if (burst > .01) {
    const [x, y] = ART.hit, light = g.createRadialGradient(x, y, 0, x, y, 170);
    light.addColorStop(0, `rgba(255,240,206,${.95 * burst})`); light.addColorStop(.35, `rgba(255,200,124,${.45 * burst})`); light.addColorStop(1, 'rgba(255,196,120,0)');
    g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = light; g.fillRect(x - 170, y - 170, 340, 340); g.restore();
  }
  if (tau < .6) sparks(g, tau, ART.hit);
}

/**
 * The Home title: an `<h1>` named King Down with the logo. `play()` runs the sword-slice entrance once on a canvas, then
 * gives the static logo back and stops drawing. With reduced motion, a hidden page or no canvas it shows the static logo.
 */
export function homeLogo(name: string) {
  const title = document.createElement('h1'), label = document.createElement('span'), art = document.createElement('img');
  title.className = 'home-logo'; title.tabIndex = -1;
  label.className = 'kd-sr'; label.textContent = name;
  Object.assign(art, { className: 'home-logo-art', src: LOGO_SRC, alt: '', width: ART.w, height: ART.h, decoding: 'async', draggable: false });
  title.append(label, art);
  let started = false, stop: (() => void) | undefined;

  async function play() {
    if (started || reducedMotion() || document.hidden) return;
    started = true;
    const brand = title.parentElement, events = new AbortController();
    let film: HTMLCanvasElement | undefined, running = true;
    const finish = () => {
      if (!running) return;
      running = false; events.abort(); film?.remove(); art.style.visibility = ''; delete brand?.dataset.logo;
    };
    stop = finish;
    // Hide the static logo at once: the film's last frame stays clean until the helmet fades in.
    art.style.visibility = 'hidden';
    if (brand) brand.dataset.logo = 'slice';
    for (const type of ['resize', 'pagehide']) window.addEventListener(type, () => stop?.(), { signal: events.signal });
    document.addEventListener('visibilitychange', () => stop?.(), { signal: events.signal });
    const parts = await logoLayers(art).catch(() => undefined);
    const box = art.getBoundingClientRect(), frame = title.getBoundingClientRect();
    if (!running || !parts || !box.height) { finish(); return; }
    const dpr = Math.min(3, window.devicePixelRatio || 1), k = box.height * dpr / ART.h;
    const pad = { x: box.width * PAD.x, top: box.height * PAD.top, bottom: box.height * PAD.bottom };
    film = canvas(Math.ceil((box.width + 2 * pad.x) * dpr), Math.ceil((box.height + pad.top + pad.bottom) * dpr));
    film.setAttribute('aria-hidden', 'true');
    Object.assign(film.style, { left: `${box.left - frame.left - pad.x}px`, top: `${box.top - frame.top - pad.top}px`, width: `${film.width / dpr}px`, height: `${film.height / dpr}px` });
    const g = film.getContext('2d'), work = canvas(ART.w, ART.h * 2).getContext('2d'), sheen = canvas(ART.w, ART.h).getContext('2d');
    if (!g || !work || !sheen) { finish(); return; }
    g.imageSmoothingQuality = 'high';
    title.append(film);
    const beats = sliceSounds(name => { if (!reducedMotion()) sound(name); });
    stop = runSlice(t => {
      beats(t);
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, film!.width, film!.height);
      g.setTransform(k, 0, 0, k, pad.x * dpr, pad.top * dpr);
      paint(g, parts, work, sheen, t);
    }, finish);
  }
  return { element: title, play: () => { void play(); }, dispose: () => stop?.() };
}
