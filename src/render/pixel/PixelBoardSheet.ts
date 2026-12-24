// The build gives this file its own chunk. Its name starts with PixelBoard, so that public/sw.js keeps it for offline play.
import atlasUrl from './atlas.webp';
import atlas from './atlas.json';
import standInUrl from './stand-in.webp?inline';

export { atlasUrl };
export type Sheet = HTMLImageElement | HTMLCanvasElement;
type Frame = [x: number, y: number, w: number, h: number, pivot: number, below?: number];
const FRAMES = atlas.frames as unknown as Record<string, Frame>;
/** The pauses before a lost sheet is asked for again, then one try each half minute. */
const AGAIN_MS = [700, 3000, 12000, 30000];
/** The board waits one frame for the real sheet: a sheet that the browser already has arrives in it. A late one does not
 *  hold the board: the stand-in's standing figures are the same pixels (tools/build-pixel-stand-in.mjs), so only the
 *  moves and effects wait for it. 150 ms made the first board of a new player on fast 4G slower than Paper's. */
const GRACE_MS = 16;

/** One request for the sheet. A new Image may get the lost answer from the page's memory, so a later try asks the line itself. */
async function ask(again: boolean): Promise<HTMLImageElement> {
  const image = new Image(), done = new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error('The pixel art did not load.')); });
  // The board's own art, as the paper stills (play/main.ts warmFigures): ahead of the scenery and the voices.
  if (!again) { image.fetchPriority = 'high'; image.src = atlasUrl; await done; return image; }
  const answer = await fetch(atlasUrl, { cache: 'reload' });
  if (!answer.ok) throw new Error(`The pixel art did not load: ${answer.status} ${atlasUrl}`);
  const local = URL.createObjectURL(await answer.blob());
  image.src = local;
  try { await done; } finally { URL.revokeObjectURL(local); }
  return image;
}
let art: Promise<HTMLImageElement> | undefined;
/** The picture sheet. It loads one time, and a lost sheet is asked for again until it comes. */
export const loadPixelArt = () => art ??= (async () => {
  for (let turn = 0; ; turn++) {
    try { return await ask(turn > 0); } catch { await new Promise(next => setTimeout(next, AGAIN_MS[Math.min(turn, AGAIN_MS.length - 1)])); }
  }
})();

/** The standing figure that a frame shows without the real sheet, or undefined for an effect or a loose crown. */
export function standing(key: string): string | undefined {
  if (key.startsWith('fx-') || key.includes('-crown-')) return;
  const name = /^(king-[a-z]+|[a-z]+)-/.exec(key)?.[1], army = /-(white|black)(-|$)/.exec(key)?.[1], rest = `${name}-${army}-0`;
  return FRAMES[rest] && rest;
}
/** Where each standing figure is on the stand-in picture (tools/build-pixel-stand-in.mjs): side by side, in order. */
export function standInCells(): Map<string, number> {
  const cells = new Map<string, number>(); let x = 0;
  for (const key of Object.keys(FRAMES).filter(key => standing(key) === key).sort()) { cells.set(key, x); x += FRAMES[key][2]; }
  return cells;
}
/** A sheet with the layout of the real one. In each frame the figure stands still; the effects are empty. Its picture is part of
 * this code, so it needs no line. */
async function standInSheet(): Promise<HTMLCanvasElement> {
  const small = new Image(); small.src = standInUrl; await small.decode();
  const canvas = document.createElement('canvas'), cells = standInCells(); let width = 0, height = 0;
  for (const [x, y, w, h] of Object.values(FRAMES)) { width = Math.max(width, x + w); height = Math.max(height, y + h); }
  // The real sheet's size: the board can change the picture of its texture in place.
  canvas.width = atlas.width; canvas.height = atlas.height;
  if (width > canvas.width || height > canvas.height) throw new Error('atlas.json has a wrong size.');
  const g = canvas.getContext('2d')!;
  for (const [key, [x, y, w, h, pivot, below = 0]] of Object.entries(FRAMES)) {
    const rest = standing(key); if (!rest) continue;
    const [, , rw, rh, rp, rb = 0] = FRAMES[rest];
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    g.drawImage(small, cells.get(rest)!, 0, rw, rh, x + pivot - rp, y + h - below - rh + rb, rw, rh); g.restore();
  }
  return canvas;
}

/** The sheet for a board that opens now. When the real one is late, the board opens with the stand-in; `late` then brings the real one. */
export async function pixelSheet(): Promise<{ sheet: Sheet; late?: Promise<HTMLImageElement> }> {
  const real = loadPixelArt(), soon = await Promise.race([real, new Promise<void>(end => setTimeout(end, GRACE_MS))]);
  if (soon) return { sheet: soon };
  try { return { sheet: await standInSheet(), late: real }; } catch { return { sheet: await real }; }
}
