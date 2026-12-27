// Draws the living place of one match away from the page, so that no frame of the match waits for it. The page says when it may move and how fast.
import type { LandName } from '../pick';
import { livingPlace as flame } from './flame.mjs';
import { nightPlace } from './night.mjs';
import { skyPlace } from './sky.mjs';
import { wildPlace } from './wild.mjs';

type Pen = OffscreenCanvasRenderingContext2D;
interface Place { draw(ms: number): unknown; gust?(ms: number, power: number): void }
/** What the page asks: a place on its canvas; or `every`, the time of one picture in ms (0: stand still); or a gust. */
export interface Ask { canvas?: OffscreenCanvas; land?: LandName; spec?: unknown; every?: number; gust?: number }
/** What it hears: the first picture stands there, how long the last pictures took (the middle one and the longest, in ms), or no place can come. */
export interface Tell { ready?: true; took?: readonly [middle: number, longest: number]; failed?: true }

const OPEN: Record<LandName, (pen: Pen, spec: unknown, read: (file: string) => Promise<ImageData>) => Promise<Place>> = { flame, earth: wildPlace, frost: wildPlace, spirit: nightPlace, shadow: nightPlace, sky: skyPlace };
/** The dots of a picture as they were painted, without a colour profile. */
const reader = (land: LandName) => async (file: string): Promise<ImageData> => {
  const answer = await fetch(`/ui/lands/living/${land}/${file}`, { priority: 'low' }); if (!answer.ok) throw new Error(file);
  const image = await createImageBitmap(await answer.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), { width, height } = image, pen = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!;
  pen.drawImage(image, 0, 0); image.close(); return pen.getImageData(0, 0, width, height);
};
const tell = (told: Tell) => self.postMessage(told);
/** The time of the place. It goes on only while the place moves, in whole pictures, so a pause leaves no jump. */
let place: Place | undefined, clock = 0, every = 0, due = 0, timer: ReturnType<typeof setTimeout> | undefined, blown = -1e9;
let took: number[] = [];

function show(): void {
  const start = performance.now(); place!.draw(clock); took.push(performance.now() - start);
  if (took.length < 50) return;
  took.sort((a, b) => a - b); tell({ took: [took[25], took[49]] }); took = [];
}
function next(): void {
  const late = Math.max(1, Math.floor((performance.now() - due) / every) + 1);
  clock += every * Math.min(5, late); due += every * late; show();
  timer = setTimeout(next, Math.max(0, due - performance.now()));
}
self.onmessage = async ({ data }: MessageEvent<Ask>) => {
  if (data.canvas) {
    try { place = await OPEN[data.land!](data.canvas.getContext('2d')!, data.spec, reader(data.land!)); place.draw(0); tell({ ready: true }); } catch { tell({ failed: true }); }
  }
  if (!place) return;
  // Two gusts at once would bend a branch twice as far as it was drawn.
  if (data.gust && clock - blown > 4000) { blown = clock; place.gust?.(clock, data.gust); }
  if (data.every !== undefined && data.every !== every) {
    clearTimeout(timer); every = data.every;
    if (every) { due = performance.now() + every; timer = setTimeout(next, every); }
  }
};
