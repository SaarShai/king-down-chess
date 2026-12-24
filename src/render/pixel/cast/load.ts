// The sheets of the living figures (clips.ts), one picture for each character (tools/cast-sheets.mjs). They are not in the
// offline install: a match asks for its own characters after the board can be played, one after the other, and keeps them.
// A sheet that does not come, or comes wrong, is no fault: that figure stays the still one of today.
import type { CastSheet } from './clips';

const urls = Object.fromEntries(Object.entries(import.meta.glob<string>('./sheets/*.png', { query: '?url', import: 'default', eager: true }))
  .map(([file, url]) => [/([\w-]+)\.png$/.exec(file)![1], url]));
export interface CastArt { sheet: CastSheet; width: number; height: number; numbers: Uint8Array<ArrayBuffer> }
export const castNames = () => Object.keys(urls);

/** The figure's own text in its picture. */
export function castText(file: Uint8Array): CastSheet {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  for (let at = 8; at + 12 <= file.length;) {
    const size = view.getUint32(at), type = String.fromCharCode(...file.subarray(at + 4, at + 8)), body = file.subarray(at + 8, at + 8 + size);
    if (type === 'tEXt' && String.fromCharCode(...body.subarray(0, 5)) === 'cast\0') return JSON.parse(new TextDecoder().decode(body.subarray(5))) as CastSheet;
    at += size + 12;
  }
  throw new Error('no movements in the picture');
}
/** Every number has a colour and every cell is in the picture, or the sheet is not used. */
export function castWhole({ sheet, width, height, numbers }: CastArt): boolean {
  const { cells, clips, codes, colours, rest } = sheet;
  return numbers.length === width * height && !!cells[rest] && colours.white.length === codes && colours.black.length === codes
    && cells.every(([x, y, w, h]) => x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= width && y + h <= height)
    && Object.values(clips).every(c => c.frames.length > 0 && c.frames.every(f => !!cells[f[0]] && f[3] > 0)) && numbers.every(n => n < codes);
}

async function read(url: string): Promise<CastArt> {
  const answer = await fetch(url, { priority: 'low' } as RequestInit);
  if (!answer.ok) throw new Error(`${answer.status} ${url}`);
  const blob = await answer.blob(), sheet = castText(new Uint8Array(await blob.arrayBuffer()));
  // Grey is the number itself: no colour profile and no mixing with a clear ground may touch it.
  const image = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), { width, height } = image;
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  const g = canvas.getContext('2d', { willReadFrequently: true })!; g.drawImage(image, 0, 0); image.close();
  const { data } = g.getImageData(0, 0, width, height), numbers = new Uint8Array(width * height);
  for (let i = 0; i < numbers.length; i++) numbers[i] = data[i * 4];
  const art = { sheet, width, height, numbers };
  if (!castWhole(art)) throw new Error(`a wrong sheet: ${url}`);
  return art;
}
const kept = new Map<string, Promise<CastArt | undefined>>();
let turn: Promise<unknown> = Promise.resolve();
/** The sheet of a character, or undefined. It never throws. A lost one is asked for again by the next match. */
export function loadCast(name: string): Promise<CastArt | undefined> {
  const known = kept.get(name); if (known) return known;
  const url = urls[name], saves = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
  if (!url || saves) return Promise.resolve(undefined);
  const art = turn.then(() => read(url)).catch(() => { kept.delete(name); return undefined; });
  kept.set(name, art); turn = art;
  return art;
}
// On a first visit the offline worker takes over after the pictures came: let it keep them too.
navigator.serviceWorker?.addEventListener('controllerchange', () => { for (const name of kept.keys()) void fetch(urls[name], { priority: 'low' } as RequestInit).catch(() => {}); });
