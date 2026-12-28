import type { LandName } from './pick';
import { distant } from './focus';

/** The board samples in blocks from the bottom left of its own canvas.
 * The painting's scale describes the framing, not the size of those blocks. */
export interface SceneGrid { x: number; y: number; cols: number; rows: number; dot: number }
export function sceneGrid(art: SceneGrid, board: Pick<DOMRect, 'left' | 'bottom'>, game: Pick<DOMRect, 'x' | 'y'>, dot: number, dpr: number): SceneGrid {
  const left = Math.round(board.left * dpr) / dpr - game.x, foot = Math.round(board.bottom * dpr) / dpr - game.y;
  const x = left + Math.round((art.x - left) / dot) * dot;
  const y = foot + Math.round((art.y - foot) / dot) * dot;
  return { x, y, dot, cols: Math.round(art.cols * art.dot / dot), rows: Math.round(art.rows * art.dot / dot) };
}


type Tint = readonly [number, number, number];
/** Lift the darkest shadows towards the colour of the air. Cloud, fire
 * and stone keep their own hues. The same ink shades the moving layers. */
export const air: Record<LandName, Tint> = {
  shadow: [10, 9, 22], frost: [10, 17, 30], earth: [5, 18, 22],
  sky: [10, 20, 35], spirit: [16, 11, 25], flame: [15, 8, 22],
};
export function shade(data: Uint8ClampedArray, i: number, side = 0, tint = air.shadow): void {
  const r = data[i], g = data[i + 1], b = data[i + 2], value = (r + 2 * g + b) / 4;
  const light = .716 - value * .00042 - side;
  const colour = light * .924, grey = value * (light - colour);
  data[i] = r * colour + grey + tint[0];
  data[i + 1] = g * colour + grey + tint[1];
  data[i + 2] = b * colour + grey + tint[2];
}

/** The middle of the clock painting contains a second crescent and a
 * straight cut at the top of the city. A wide monitor can see behind the
 * rail. Carry the bank of clouds inside the crescent through the gap, before
 * the lens samples the sky. Leave the actual moon and clock alone. */
function nightSky({ width, height, data }: ImageData) {
  if (width !== 1440 || height !== 900) return;
  const mix = (x: number, y: number, source: number, weight: number) => {
    const i = 4 * (y * width + x);
    for (let k = 0; k < 3; k++) data[i + k] += (data[source + k] - data[i + k]) * weight;
  };
  for (let y = 164; y < 467; y++) {
    if (y < 212) {
      for (let x = 430; x < 926; x++) mix(x, y, 4 * ((327 - y) * width + x), (212 - y) / 48);
    }
    const light = Math.min(1, (y - 164) / 12, (467 - y) / 35);
    for (let x = 692; x < 1048; x++) {
      const cloud = 207 + Math.floor((x - 692) * .46), row = 195 + ((y - 164) >> 1);
      mix(x, y, 4 * (row * width + cloud), light * Math.min(1, (x - 692) / 65, (1048 - x) / 42));
    }
  }
}

/** In the window drawing the near walls run off the sides. Put them
 * in shade, progressively, on the same grid in a still or a living view. */
export function wallShade(land: LandName, width: number, x: number): number {
  if (width !== 718 || land === 'sky') return 0;
  const edge = Math.min(x, width - 1 - x);
  return Math.max(0, 12 - Math.floor(edge / 6)) * .018;
}

/** On the laptop plate the light drops in small steps beyond the board. */
export function gradeScenery(image: ImageData, wide: boolean, land: LandName): void {
  if (wide && land === 'shadow') nightSky(image);
  const { width, height, data } = image, tint = air[land];
  const sides = new Float32Array(width);
  for (let x = 0; x < width; x++) {
    if (!wide) { sides[x] = wallShade(land, width, x); continue; }
    const distance = Math.abs((x + .5) / width - .5);
    sides[x] = Math.max(0, Math.min(8, Math.floor((distance - .17) * 35))) * .014;
  }
  for (let y = 0, i = 0; y < height; y++) {
    const edge = wide ? Math.floor(6 * Math.min(1, Math.max(0, (Math.abs((y + .5) / height - .44) - .17) * 3.75))) * .014 : 0;
    for (let x = 0; x < width; x++, i += 4) if (data[i + 3]) shade(data, i, sides[x] + edge, tint);
  }
}

/** The source images are shared across matches. Keep one prepared view on
 * this painting through resizes and the transfer of the winner's frame. */
export function scenery(view: HTMLCanvasElement | HTMLImageElement, wide: boolean, land: LandName): HTMLCanvasElement {
  if (view instanceof HTMLCanvasElement) return view;
  const canvas = document.createElement('canvas');
  canvas.width = view.naturalWidth; canvas.height = view.naturalHeight;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(view, 0, 0);
  const image = g.getImageData(0, 0, canvas.width, canvas.height);
  gradeScenery(image, wide, land);
  distant(image);
  g.putImageData(image, 0, 0);
  return canvas;
}
