import sharp from 'sharp';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import atlas from './atlas.json';
import { draw, drawings, inflate, type Frame } from './sheet-pack';
import { unpackFrames } from './frames-unpack';
import { packFrames, packPart, packSheet, pixelSheet as sheetPlugin } from '../../../tools/lib/pixel-sheet';

const at = (name: string) => new URL(name, import.meta.url).pathname.replace(/%20/g, ' ');
const frames = atlas.frames as unknown as Record<string, Frame>;
let sheet: Awaited<ReturnType<typeof packSheet>>;
beforeAll(async () => { sheet = await packSheet(1); });

let answers: boolean[] = [], asked = 0, drawn: unknown[][] = [];
beforeEach(() => {
  vi.resetModules(); vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); answers = []; asked = 0; drawn = [];
  // An answer that is not in the list never comes.
  vi.stubGlobal('fetch', vi.fn(() => { asked++; const ok = answers.shift(); return ok === undefined ? new Promise(() => {}) : ok ? Promise.resolve(new Response(new Uint8Array(sheet.rest))) : Promise.reject(new Error('offline')); }));
  vi.stubGlobal('document', { createElement: () => {
    const g = { save() {}, restore() {}, beginPath() {}, rect() {}, clip() {}, drawImage: (...args: unknown[]) => { drawn.push(args); },
      createImageData: (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }), putImageData(image: { data: Uint8ClampedArray }) { canvas.pixels = image.data; } };
    const canvas: Record<string, unknown> = { width: 0, height: 0, getContext: () => g }; return canvas;
  } });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
/** The streams of the browser and the pauses of the page take turns. */
const pass = async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); for (let i = 0; i < 40; i++) await new Promise(next => setImmediate(next)); };
/** The number of pixels that differ from atlas.webp in one frame. A clear pixel has no colour. */
async function original() { return (await sharp(at('./atlas.webp')).ensureAlpha().raw().toBuffer()) as Uint8Array; }
function differs(pixels: Uint8ClampedArray, want: Uint8Array, [x, y, w, h]: Frame) {
  let other = 0;
  for (let row = y; row < y + h; row++) for (let col = x; col < x + w; col++) {
    const i = (row * atlas.width + col) * 4, clear = !want[i + 3];
    if (pixels[i + 3] !== want[i + 3] || !clear && (pixels[i] !== want[i] || pixels[i + 1] !== want[i + 1] || pixels[i + 2] !== want[i + 2])) other++;
  }
  return other;
}

it('brings back every pixel of every frame of atlas.webp', async () => {
  answers = [true]; const { loadPixelArt } = await import('./PixelBoardSheet'), art = loadPixelArt(); await pass(0);
  const canvas = await art as unknown as { width: number; height: number; pixels: Uint8ClampedArray }, want = await original();
  expect([canvas.width, canvas.height]).toEqual([atlas.width, atlas.height]);
  expect(Object.keys(frames).filter(key => differs(canvas.pixels, want, frames[key]))).toEqual([]);
  expect(Object.keys(frames).length).toBeGreaterThan(800);
});

it('writes the frame list in a short form that gives the same list back', () => {
  const short = packFrames(frames, atlas.width)!;
  expect(JSON.stringify(unpackFrames(short, atlas.width))).toBe(JSON.stringify(frames));
  expect(short.length).toBeLessThan(9000);
  // Frames that are not in rows from left to right stay a plain list (tools/lib/pixel-sheet.ts).
  expect(packFrames({ 'fx-a-0': [0, 0, 9, 9, 4], 'fx-a-1': [30, 5, 9, 9, 4] }, 64)).toBeUndefined();
});

it('has both drawings of the breath in the code of the board, and each other drawing one time in the sheet', () => {
  const standing = drawings(frames, 'standing').flat(), rest = drawings(frames, 'rest').flat();
  for (const name of ['pawn', 'king-frost', 'ogre']) for (const army of ['white', 'black']) for (const i of [0, 1]) expect(standing).toContain(`${name}-${army}-${i}`);
  expect(standing).toHaveLength(68); expect([...standing, ...rest].sort()).toEqual(Object.keys(frames).sort());
});

it('waits for no stand-in when the sheet is there', async () => {
  answers = [true]; const { pixelSheet, loadPixelArt } = await import('./PixelBoardSheet'), real = loadPixelArt(); await pass(0); await real;
  const { sheet: art, late } = await pixelSheet();
  expect(art).toBe(await real); expect(late).toBeUndefined(); expect(drawn).toHaveLength(0);
});

it('needs no stand-in when the sheet comes while the board waits its one frame', async () => {
  answers = [true]; const { pixelSheet, loadPixelArt } = await import('./PixelBoardSheet'), opening = pixelSheet();
  await loadPixelArt(); // the clock of the page stands, so the frame is not over
  const { sheet: art, late } = await opening;
  expect(art).toBe(await loadPixelArt()); expect(late).toBeUndefined(); expect(drawn).toHaveLength(0);
});

it('opens with figures that breathe when the sheet is lost, and brings the real sheet when the line is back', async () => {
  answers = [false, false, false, true]; const { pixelSheet, loadPixelArt } = await import('./PixelBoardSheet'), opening = pixelSheet();
  await pass(150); const { sheet: art, late } = await opening;
  expect([art.width, art.height]).toEqual([atlas.width, atlas.height]); expect(drawn.length).toBeGreaterThan(600);
  // Each half of the breath is its own drawing, in its own frame.
  const from = (key: string) => { const [x, y, , , pivot] = frames[key]; return drawn.find(([, , , , , left, top]) => left === x + pivot - frames[key][4] && top === y)?.[1]; };
  expect(from('pawn-white-0')).toBeTypeOf('number'); expect(from('pawn-white-1')).toBeTypeOf('number'); expect(from('pawn-white-1')).not.toBe(from('pawn-white-0'));
  let came = false; void late!.then(() => { came = true; });
  await pass(3800); expect(came).toBe(false);
  await pass(12000); await late; expect(asked).toBe(4);
  expect(await loadPixelArt()).toBe(await late); expect(asked).toBe(4);
});

it('never holds a match for a sheet that does not answer', async () => {
  const { pixelSheet } = await import('./PixelBoardSheet'), opening = pixelSheet(); await pass(200);
  expect((await opening).late).toBeInstanceOf(Promise);
});

it.each(['no inflate', 'no canvas'])('ends with an error when this browser cannot make any sheet (%s), so that the match can take other figures', async fault => {
  answers = [true, true, true];
  if (fault === 'no inflate') vi.stubGlobal('DecompressionStream', undefined);
  else vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
  const { pixelSheet } = await import('./PixelBoardSheet'); let end = '';
  void pixelSheet().then(() => { end = 'sheet'; }, () => { end = 'error'; });
  await pass(200); expect(end).toBe(''); // the real sheet has one more try, after 700 ms
  await vi.waitFor(() => expect(end).toBe('error'), { timeout: 4000 }); // the real unpacking takes as long as a busy machine needs
});

it('opens with the real sheet when only the first try of this browser failed', async () => {
  answers = [true, true]; const inflater = DecompressionStream; vi.stubGlobal('DecompressionStream', undefined);
  const { pixelSheet, loadPixelArt } = await import('./PixelBoardSheet'), opening = pixelSheet(); await pass(200);
  vi.stubGlobal('DecompressionStream', inflater); await pass(700);
  const { sheet: art, late } = await opening; expect(art).toBe(await loadPixelArt()); expect(late).toBeUndefined();
});

it('has a standing figure for every frame but the effects and the loose crowns', async () => {
  const { standing } = await import('./PixelBoardSheet');
  const without = Object.keys(frames).filter(key => !standing(key));
  expect(without.filter(key => !key.startsWith('fx-') && !key.includes('-crown-'))).toEqual([]);
  expect(standing('archer-attack-white-3')).toBe('archer-white-0'); expect(standing('king-mud-kneel-black')).toBe('king-mud-black-0');
  expect(standing('archer-black-1')).toBe('archer-black-1');
});

it('never shows a figure without his head, on the real sheet and on the stand-in', async () => {
  const { placeOf, standing } = await import('./PixelBoardSheet'), art = await original();
  const row = ([x, y, w]: Frame, down: number) => { let n = 0; for (let col = 0; col < w; col++) n += Number(art[((y + down) * atlas.width + x + col) * 4 + 3] > 0); return n; };
  // The first row of a whole figure is the tip of a crown, a helmet or a hood. A cut goes flat through his shoulders.
  const tip = 16, kings = ['stratus', 'flame', 'frost', 'mud', 'shadow', 'spirit'];
  for (const king of kings) for (const army of ['white', 'black']) {
    const [x, y, w, h] = frames[`king-${king}-${army}-0`];
    for (const pose of ['bare', 'buckle', 'kneel']) {
      const key = `king-${king}-${pose}-${army}`;
      expect(row(placeOf(key, false), 0), `${key} on the real sheet`).toBeGreaterThan(0); expect(row(placeOf(key, false), 0), `${key} on the real sheet`).toBeLessThanOrEqual(tip);
      expect(placeOf(key, true), `${key} on the stand-in`).toEqual(frames[`king-${king}-${army}-0`]);
      expect(row(placeOf(key, true), 0)).toBeLessThanOrEqual(tip);
    }
    // This is what the stand-in showed: his standing drawing in the low place of the king on his knee.
    expect(row([x, y, w, h, 0], h - frames[`king-${king}-kneel-${army}`][3]), `${king} ${army}, cut`).toBeGreaterThan(tip);
  }
  for (const key of Object.keys(frames)) if (standing(key)) expect(placeOf(key, true)).toEqual(frames[standing(key)!]);
});

it('packs any art: many colours, soft pixels, two outlines, a lone black drawing and armies of two sizes', async () => {
  const small: Record<string, Frame> = { 'pawn-attack-white-0': [0, 0, 20, 20, 0], 'pawn-attack-black-0': [20, 0, 20, 20, 0], 'fx-a-0': [40, 0, 20, 20, 0], 'ogre-attack-black-0': [60, 0, 5, 5, 0], 'rook-attack-white-0': [65, 0, 5, 6, 0], 'rook-attack-black-0': [70, 0, 6, 6, 0] };
  const pixels = new Uint8Array(80 * 20 * 4), list = drawings(small, 'rest');
  expect(list).toContainEqual(['pawn-attack-white-0', 'pawn-attack-black-0']); expect(list).toContainEqual(['ogre-attack-black-0']); expect(list).toContainEqual(['rook-attack-white-0']);
  const own = (i: number) => [i & 255, i >> 8, i % 7, 255 - i % 9], few = (i: number) => [(i % 80 >> 2) * 9, (i / 80 >> 1) * 20, 7, 255];
  for (const colour of [own, few]) { // each pixel its own colour, then a few colours
    for (let i = 0; i < 80 * 20; i++) pixels.set(colour(i), i * 4);
    for (const [x, y] of [[3, 3], [23, 3], [24, 5], [50, 9]]) pixels.set([0, 0, 0, 0], (y * 80 + x) * 4); // [24, 5] is clear in black only
    const bytes = packPart(list, small, pixels, 80), out = new Uint32Array(80 * 20);
    draw(new Uint8Array(bytes), list, small, out, 80);
    const got = new Uint8Array(out.buffer); for (const [x, y, w, h] of Object.values(small)) for (let r = y; r < y + h; r++) expect(got.slice((r * 80 + x) * 4, (r * 80 + x + w) * 4)).toEqual(pixels.slice((r * 80 + x) * 4, (r * 80 + x + w) * 4));
    expect(() => draw(new Uint8Array([...bytes, 0]), list, small, out, 80)).toThrow('wrong length');
  }
  const many = new Uint8Array(new Uint32Array(300 * 300).map((_, i) => 0xff000000 + i).buffer), one: Record<string, Frame> = { 'fx-a-0': [0, 0, 300, 300, 0] };
  expect(() => packPart([['fx-a-0']], one, many, 300)).toThrow('90000 colours');
});

it('gives the bytes back from the deflate', async () => { expect((await inflate(new Uint8Array(sheet.standing)))[0]).toBe(1); });

it('has a file type that the release tools of an older version know, so that an undo can go out', async () => {
  const plugin = sheetPlugin() as unknown as { configResolved(config: object): void; load(this: object, id: string): Promise<string> }, names: string[] = [];
  plugin.configResolved({ command: 'build' });
  await plugin.load.call({ addWatchFile() {}, emitFile: ({ name }: { name: string }) => { names.push(name); return 'sheet'; } }, '\0pixel-sheet');
  // The types of tools/deploy-keep-assets.mjs in the public version of 24 December 2026 (b780f50dc). It stops at a live file of any other type.
  expect(names).toHaveLength(1); expect(['js', 'mjs', 'css', 'json', 'svg', 'png', 'webp', 'woff2', 'wasm']).toContain(names[0].split('.').at(-1));
}, 60_000);
