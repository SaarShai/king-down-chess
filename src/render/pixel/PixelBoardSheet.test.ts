import sharp from 'sharp';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import atlas from './atlas.json';
import { standInPixels } from '../../../tools/build-pixel-stand-in.mjs';

const at = (name: string) => new URL(name, import.meta.url).pathname.replace(/%20/g, ' ');
let answers: boolean[] = [], asked = 0, drawn: unknown[][] = [];
beforeEach(() => {
  vi.resetModules(); vi.useFakeTimers(); answers = []; asked = 0; drawn = [];
  vi.stubGlobal('Image', class {
    onload = () => {}; onerror = () => {}; url = '';
    async decode() {}
    set src(url: string) { this.url = url; if (url.startsWith('data:')) return; if (url.startsWith('blob:')) { queueMicrotask(() => this.onload()); return; } asked++; const ok = answers.shift(); if (ok !== undefined) queueMicrotask(() => ok ? this.onload() : this.onerror()); }
  });
  vi.stubGlobal('fetch', vi.fn(async () => { asked++; if (!answers.shift()) throw new Error('offline'); return { ok: true, blob: async () => ({}) }; }));
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:sheet', revokeObjectURL: () => {} }));
  const g = { save() {}, restore() {}, beginPath() {}, rect() {}, clip() {}, drawImage: (...args: unknown[]) => { drawn.push(args); } };
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => g }) });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('waits for no stand-in when the sheet is there', async () => {
  answers = [true]; const { pixelSheet } = await import('./PixelBoardSheet'), { sheet, late } = await pixelSheet();
  expect(sheet).toBeInstanceOf(Image); expect(late).toBeUndefined(); expect(drawn).toHaveLength(0);
});

it('opens with the stand-in when the sheet is lost, and brings the real sheet when the line is back', async () => {
  answers = [false, false, false, true]; const { pixelSheet, loadPixelArt } = await import('./PixelBoardSheet'), opening = pixelSheet();
  await vi.advanceTimersByTimeAsync(150); const { sheet, late } = await opening;
  expect([sheet.width, sheet.height]).toEqual([atlas.width, atlas.height]); expect(drawn.length).toBeGreaterThan(600);
  let came = false; void late!.then(() => { came = true; });
  await vi.advanceTimersByTimeAsync(3800); expect(came).toBe(false);
  await vi.advanceTimersByTimeAsync(12000); expect(came).toBe(true); expect(asked).toBe(4);
  expect(await loadPixelArt()).toBe(await late); expect(asked).toBe(4);
});

it('never holds a match for a sheet that does not answer', async () => {
  const { pixelSheet } = await import('./PixelBoardSheet'), opening = pixelSheet(); await vi.advanceTimersByTimeAsync(200);
  expect((await opening).late).toBeInstanceOf(Promise);
});

it('has a standing figure for every frame but the effects and the loose crowns', async () => {
  const { standing } = await import('./PixelBoardSheet');
  const without = Object.keys(atlas.frames).filter(key => !standing(key));
  expect(without.filter(key => !key.startsWith('fx-') && !key.includes('-crown-'))).toEqual([]);
  expect(standing('archer-attack-white-3')).toBe('archer-white-0'); expect(standing('king-mud-kneel-black')).toBe('king-mud-black-0');
});

it('keeps the stand-in picture and the size in atlas.json up to date with the sheet', async () => {
  const { standInCells } = await import('./PixelBoardSheet'), { keys, image } = await standInPixels();
  const { width, height } = await sharp(at('./atlas.webp')).metadata(); expect([atlas.width, atlas.height]).toEqual([width, height]);
  expect([...standInCells().keys()]).toEqual(keys);
  const [made, kept] = await Promise.all([image.png().toBuffer().then((png: Buffer) => sharp(png).ensureAlpha().raw().toBuffer()), sharp(at('./stand-in.webp')).ensureAlpha().raw().toBuffer()]);
  let other = 0; for (let i = 0; i < made.length; i += 4) if (made[i + 3] !== kept[i + 3] || made[i + 3] && (made[i] !== kept[i] || made[i + 1] !== kept[i + 1] || made[i + 2] !== kept[i + 2])) other++;
  expect(other, 'run node tools/build-pixel-stand-in.mjs').toBe(0);
});
