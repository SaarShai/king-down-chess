/// <reference path="./sheet-data.d.ts" />
// The build gives this file its own chunk. Its name starts with PixelBoard, so that public/sw.js keeps it for offline play.
import { sheetUrl, standing as standingPart } from 'virtual:pixel-sheet';
import atlas from './atlas.json';
import { breathes, draw, drawings, inflate, type Frame } from './sheet-pack';

export { sheetUrl };
export type Sheet = HTMLCanvasElement;
const FRAMES = atlas.frames as unknown as Record<string, Frame>;
/** The pauses before a lost sheet is asked for again, then one try each half minute. */
const AGAIN_MS = [700, 3000, 12000, 30000];
/** The board waits one frame for the real sheet: a sheet that is ready arrives in it. A late one does not hold the board:
 *  the stand-in has both standing drawings of each figure, so the figures stand and breathe, and only the attacks and
 *  effects wait for it. 150 ms made the first board of a new player on fast 4G slower than Paper's. */
const GRACE_MS = 16;
/** A browser that cannot make the stand-in (no inflate, no memory for a canvas) seldom makes the real sheet. The board gives it one more try. */
const LAST_MS = 1500;

/** A picture made from numbers. The taps read it back, so it stays in the main memory. */
function picture(width: number, height: number, paint: (pixels: Uint32Array) => void): HTMLCanvasElement {
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  const g = canvas.getContext('2d', { willReadFrequently: true })!, image = g.createImageData(width, height);
  paint(new Uint32Array(image.data.buffer)); g.putImageData(image, 0, 0);
  return canvas;
}
let unpacked: Uint8Array | undefined;
/** The standing figures are part of this code, so they need no line. */
const figures = async () => unpacked ??= await inflate(Uint8Array.from(atob(standingPart), c => c.charCodeAt(0)));

/** One request for the sheet. A later try asks the line itself, not the browser's memory. */
async function ask(again: boolean): Promise<Sheet> {
  // The board's own art, as the paper stills (play/main.ts warmFigures): ahead of the scenery and the voices.
  const answer = await fetch(sheetUrl, again ? { cache: 'reload' } : { priority: 'high' });
  if (!answer.ok) throw new Error(`The pixel art did not load: ${answer.status} ${sheetUrl}`);
  const rest = await inflate(answer.body!), stand = await figures();
  return picture(atlas.width, atlas.height, pixels => {
    draw(stand, drawings(FRAMES, 'standing'), FRAMES, pixels, atlas.width);
    draw(rest, drawings(FRAMES, 'rest'), FRAMES, pixels, atlas.width);
  });
}
let art: Promise<Sheet> | undefined;
/** The picture sheet. It loads one time, and a lost sheet is asked for again until it comes. */
export const loadPixelArt = () => art ??= (async () => {
  for (let turn = 0; ; turn++) {
    try { return await ask(turn > 0); } catch { await new Promise(next => setTimeout(next, AGAIN_MS[Math.min(turn, AGAIN_MS.length - 1)])); }
  }
})();

/** The standing figure that a frame shows without the real sheet, or undefined for an effect or a loose crown. The two
 *  drawings of the breath show themselves. */
export function standing(key: string): string | undefined {
  if (breathes(key)) return key;
  if (key.startsWith('fx-') || key.includes('-crown-')) return;
  const name = /^(king-[a-z]+|[a-z]+)-/.exec(key)?.[1], army = /-(white|black)(-|$)/.exec(key)?.[1], rest = `${name}-${army}-0`;
  return FRAMES[rest] && rest;
}
/** The place of the drawing that a board shows. Until the real sheet is there it is always a whole standing figure: he does not
 *  fit into the place of a lower drawing (a king on his knee, a long blow), and it would cut off his head. */
export const placeOf = (key: string, standIn: boolean): Frame => FRAMES[standIn && standing(key) || key];
/** A sheet with the layout of the real one. The figures breathe; in every other frame they stand still, and the effects are empty. */
async function standInSheet(): Promise<Sheet> {
  const list = drawings(FRAMES, 'standing'), left = new Map<string, number>(); let width = 0, height = 0;
  for (const key of list.flat() as string[]) { left.set(key, width); width += FRAMES[key][2]; height = Math.max(height, FRAMES[key][3]); }
  const bytes = await figures(), small = picture(width, height, pixels => draw(bytes, list, FRAMES, pixels, width, key => [left.get(key)!, 0]));
  // The real sheet's size: the board can change the picture of its texture in place.
  const canvas = document.createElement('canvas'); canvas.width = atlas.width; canvas.height = atlas.height;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  for (const [key, [x, y, w, h, pivot, below = 0]] of Object.entries(FRAMES)) {
    const rest = standing(key); if (!rest) continue;
    const [, , rw, rh, rp, rb = 0] = FRAMES[rest];
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    g.drawImage(small, left.get(rest)!, 0, rw, rh, x + pivot - rp, y + h - below - rh + rb, rw, rh); g.restore();
  }
  return canvas;
}

/** The sheet for a board that opens now. When the real one is late, the board opens with the stand-in; `late` then brings the real one.
 *  It fails when this browser can make neither: then board-api.ts takes other figures, and the match starts. */
export async function pixelSheet(): Promise<{ sheet: Sheet; late?: Promise<Sheet> }> {
  const real = loadPixelArt(), within = (ms: number) => Promise.race([real, new Promise<void>(end => setTimeout(end, ms))]);
  const soon = await within(GRACE_MS);
  if (soon) return { sheet: soon };
  try { return { sheet: await standInSheet(), late: real }; } catch (error) {
    const last = await within(LAST_MS);
    if (!last) throw error;
    return { sheet: last };
  }
}
