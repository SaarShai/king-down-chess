import { cubeAt, paletteCube } from '../papercraft/PixelPalette';
import { Cells } from './paint';

/** The pole on the corner of the board, its point and its cloth, in the pixels of a character. The first drawing (Landscape.css) turns three pieces of cloth and shades the pole
 * without steps, so its pixels lie at every angle. Here each column of the cloth moves up or down by whole pixels. It moves when that one moved: once, when a match opens. */
const POLE: Record<number, string[]> = { 2: ['7b4225', 'facd61'], 3: ['33170e', 'a8641e', 'facd61'], 4: ['33170e', '7b4225', 'facd61', 'a8641e'], 5: ['33170e', '7b4225', 'd08224', 'fff3a6', 'a8641e'], 6: ['33170e', '7b4225', 'a8641e', 'eea930', 'fff3a6', 'a8641e'] };
const GUST = 3300, TICK = 100;

/** The pole with its point. `n` is its width, `tall` its height, `tip` the height of the point above it. The middle is in the middle of the drawing. */
export function pole(n: number, tall: number, tip: number): Cells {
  const wide = n + 2 * Math.max(2, Math.round(n * .65)), out = new Cells(wide, tall + tip), left = (wide - n) / 2, tones = POLE[n], fat = Math.round(tip * .68);
  for (let y = 0; y < tall; y++) tones.forEach((ink, x) => out.dot(left + x, tip + y, ink));
  for (let y = 0; y < tip; y++) {
    const half = y < fat ? Math.max(1, Math.round((y + 1) / fat * wide / 2)) : Math.max(n / 2, Math.round(wide / 2 - (y + 1 - fat) / (tip - fat) * (wide - n) / 2)), a = Math.floor(wide / 2 - half), b = Math.ceil(wide / 2 + half);
    for (let x = a; x < b; x++) out.dot(x, y, x === a ? '33170e' : x < wide / 2 - 1 ? 'a8641e' : x < wide / 2 ? 'fff3a6' : x === b - 1 ? 'd08224' : 'facd61');
  }
  return out;
}
/** How far each column of a cloth `w` wide stands from its place, `ms` after a gust began. Columns side by side differ by one pixel at most, so a thin end never falls apart. */
export function wave(w: number, ms: number): { at: number[]; fold: number[] } {
  const e = ms <= 0 || ms >= GUST ? 0 : Math.min(1, ms / 500) * Math.min(1, (GUST - ms) / 1500), t = ms / 1000, at: number[] = [], fold: number[] = [];
  for (let i = 0, was = 0; i < w; i++) {
    const u = i / w, want = Math.round(e * w * .045 * Math.min(1, u * 1.6) * (Math.sin(u * 7 - t * 6.5) + .4 * Math.sin(u * 12.5 - t * 9)));
    was = Math.max(was - 1, Math.min(was + 1, want)); at.push(was);
    const lean = e * Math.min(1, u * 2.4) * Math.cos(u * 7 - t * 6.5); fold.push(lean > .6 ? 0 : lean < -.65 ? 2 : 1);
  }
  return { at, fold };
}

const painted = (): string | undefined => getComputedStyle(document.documentElement).getPropertyValue('--pixel-standard').match(/url\(["']?(.*?)["']?\)/)?.[1];
let paint: MutationObserver | undefined, canvas: HTMLCanvasElement | undefined, seen: MutationObserver | undefined, key = '', timer = 0, began = 0, pictures: HTMLCanvasElement[] = [], turn = 0;

/** The cloth as it is drawn for the board, and the same cloth in shade and in light, in the colours of the palette. */
async function weave(url: string): Promise<HTMLCanvasElement[]> {
  const image = new Image(); image.src = url; await image.decode(); const inks = new Uint32Array(paletteCube().buffer);
  return [.72, 1, 1.28].map(k => {
    const c = document.createElement('canvas'); c.width = image.naturalWidth; c.height = image.naturalHeight; const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(image, 0, 0);
    const sheet = g.getImageData(0, 0, c.width, c.height), { data } = sheet, out = new Uint32Array(data.buffer);
    if (k !== 1) for (let i = 0, j = 0; j < out.length; i += 4, j++) if (data[i + 3]) out[j] = inks[cubeAt(...[0, 1, 2].map(n => Math.min(255, data[i + n] * k)) as [number, number, number]) >> 2];
    g.putImageData(sheet, 0, 0); return c;
  });
}

/** Draws the banner of this board, or does nothing when it is as it was. Call it when the board stands on the grid; `again` is called when its cloth was painted anew. `one` is a character's pixel in CSS pixels. */
export function raise(game: Element, one: number, again: () => void): void {
  const stand = game.querySelector<HTMLElement>('.play-board-host .kd-standard'), host = stand?.closest<HTMLElement>('.play-board-host'); if (!stand || !host) return;
  const box = stand.getBoundingClientRect(), url = painted();
  if (!paint) { let was = url; paint = new MutationObserver(() => { const now = painted(); if (now !== was) { was = now; again(); } }); paint.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] }); }
  if (!box.width || getComputedStyle(stand).visibility === 'hidden' || !url) return;
  const n = Math.max(2, Math.min(6, Math.round(box.width / one))), tall = Math.round(box.height / one), tip = Math.round(tall * .19), up = Math.round(tall * .1);
  const x = Math.round((box.x + box.width / 2) / one - n / 2), y = Math.round(box.y / one), name = [url, n, tall, one].join();
  let fresh = false; canvas ??= Object.assign(document.createElement('canvas'), { className: 'one-standard' }); if (canvas.parentElement !== stand) { stand.append(canvas); key = ''; fresh = true; }
  const wood = pole(n, tall - up, tip), left = (wood.w - n) / 2, place = () => Object.assign(canvas!.style, { left: `${+((x - left) * one - box.x).toFixed(4)}px`, top: `${+((y - Number(canvas!.dataset.air)) * one - box.y).toFixed(4)}px` });
  if (name === key) { place(); return; } key = name; const mine = ++turn;
  void weave(url).then(cloth => {
    if (mine !== turn || !canvas) return; pictures = cloth;
    const [{ width: w, height: h }] = cloth, sewn = Math.round(n * .5), air = Math.max(tip - up, Math.ceil(w * .07)); canvas.width = left + n + w + 1; canvas.height = air + tall + 12; canvas.dataset.air = String(air); canvas.style.width = `${canvas.width * one}px`; canvas.style.height = `${canvas.height * one}px`; place();
    const g = canvas.getContext('2d')!, stick = new ImageData(wood.data, wood.w, wood.h), post = document.createElement('canvas'); post.width = wood.w; post.height = wood.h; post.getContext('2d')!.putImageData(stick, 0, 0);
    const draw = (ms: number) => {
      const { at, fold } = wave(w, ms); g.clearRect(0, 0, canvas!.width, canvas!.height);
      g.fillStyle = '#070a1c8c'; for (let i = 0; i < 6; i++) g.fillRect(left - Math.round(i * 1.84), air + tall + i, n, 1); // its shadow runs down the corner stone
      g.drawImage(post, 0, air + up - tip);
      for (let i = 0; i < w; i++) g.drawImage(pictures[fold[i]], i, 0, 1, h, left + sewn + i, air + 1 + at[i], 1, h);
    };
    draw(0); clearTimeout(timer); timer = 0;
    const step = () => { timer = 0; const ms = performance.now() - began; if (mine !== turn || !canvas?.isConnected) return; draw(ms); if (ms < GUST) timer = window.setTimeout(step, TICK); };
    const blow = () => { if (host.dataset.calm !== 'false' || timer) return; began = performance.now(); step(); }; // `calm` is also set for a hidden page and for a player who wants no motion
    if (fresh) blow(); seen?.disconnect(); seen = new MutationObserver(blow);
    seen.observe(host, { attributes: true, attributeFilter: ['data-calm'] });
  }, () => { key = ''; });
}
export function lower(): void { paint?.disconnect(); paint = undefined; turn++; key = ''; clearTimeout(timer); timer = 0; seen?.disconnect(); seen = undefined; canvas?.remove(); canvas = undefined; pictures = []; }
