import type { LandName } from '../pick';
import { air, shade, wallShade } from '../scenery';
import { distant } from '../focus';

// Only these source sheets carry background colour. The other channels
// encode motion, depth, coverage or the moving parts of the frame.
const PAINT: Record<LandName, RegExp> = {
  shadow: /^(plate|clouds-(far|near)|moon(-bank|-tones)?|fog-\d|lamp-(dim|dark)|minute|great-wheel|(red|small)-cloth|rope-(far|near))$/,
  spirit: /^(plate|mist-\d|light-(dim|lit)|lantern-high-(dim|lit|mid)|gate-rope|elder|maple|scarlet|bush|crown|low|petals)$/,
  earth: /^(land|under|mill)$/,
  frost: /^(land|trees|floes)$/,
  sky: /^(base|clouds|mill|(islet|bird-left|bird-right|banner|fall)-\d|fall-left)$/,
  flame: /^(ground|sky|lake|rivers|banners|falls-left|falls-right|melt)$/,
};

export function colourSheet(land: LandName, file: string, image: ImageData, keep?: Uint8Array): void {
  if (!PAINT[land].test(file.replace(/\.webp$/, ''))) return;
  const { data } = image, mask = file === 'ground.webp' ? keep : undefined;
  const tint = air[land], span = image.width;
  const sides = Float32Array.from({ length: span }, (_, x) => wallShade(land, span, x));
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] && !mask?.[i >> 2]) shade(data, i, sides[(i >> 2) % span], tint);
  // Do not diffuse the packed clouds, birds or animation maps. The volcano
  // is one painting with a mask that separates its chains from the view.
  if (/^(plate|base|land|ground)\.webp$/.test(file)) distant(image, mask);
}

interface Ramp { ramp?: string[]; tones?: string[] | string }
interface Colours { parts?: Ramp[]; volcano?: { lava: string[]; ash: string[] } }

/** The painter received its own copy. Prepare generated water, cloud and
 * lava colours once, before it builds the animation tables. */
export function colourRamps(painting: unknown, land: LandName): void {
  const spec = painting as Colours;
  const ink = (hex: string) => {
    const start = hex.startsWith('#') ? 1 : 0;
    const c = Uint8ClampedArray.from([0, 2, 4], i => parseInt(hex.slice(start + i, start + i + 2), 16));
    shade(c, 0, 0, air[land]);
    return hex.slice(0, start) + Array.from(c, v => v.toString(16).padStart(2, '0')).join('');
  };
  for (const part of spec.parts ?? []) {
    if (part.ramp) part.ramp = part.ramp.map(ink);
    if (Array.isArray(part.tones)) part.tones = part.tones.map(ink);
  }
  if (spec.volcano) {
    spec.volcano.lava = spec.volcano.lava.map(ink);
    spec.volcano.ash = spec.volcano.ash.map(ink);
  }
}

/** Keep the moving parts in their original coordinates. Only the final
 * copy samples their nearest dots on the same grid as the still picture. */
export class LivingSurface {
  private source?: OffscreenCanvasRenderingContext2D;
  private last?: ImageData;
  private pad = 0;
  constructor(private readonly target: OffscreenCanvasRenderingContext2D) {}

  resize(width: number, height: number, pad: number): void {
    this.pad = pad;
    this.target.canvas.width = width + 2 * pad; this.target.canvas.height = height;
    if (this.last) this.putImageData(this.last);
  }

  private sheet(image: ImageData) {
    return this.source ??= new OffscreenCanvas(image.width, image.height).getContext('2d')!;
  }

  /** Clouds cross the join. Copy only the two outer strips, before the
   * frame goes on, so a post or chain can never get a second image. */
  extend(image: ImageData): void {
    const { target: g, pad } = this;
    if (!pad) return;
    const { height } = g.canvas, width = g.canvas.width - 2 * pad;
    const source = this.sheet(image), strip = Math.ceil(pad * image.width / width);
    for (const x of [0, image.width - strip]) source.putImageData(image, 0, 0, x, 0, strip, image.height);
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, g.canvas.width, height);
    g.setTransform(-1, 0, 0, 1, pad, 0);
    g.drawImage(source.canvas, 0, 0, width, height);
    g.drawImage(source.canvas, -2 * width, 0, width, height);
    g.resetTransform();
  }

  putImageData(image: ImageData): void {
    this.last = image;
    const { target: g, pad } = this, { height } = g.canvas, width = g.canvas.width - 2 * pad;
    if (width === image.width && height === image.height) {
      g.putImageData(image, pad, 0);
      return;
    }
    const source = this.sheet(image);
    source.putImageData(image, 0, 0);
    g.imageSmoothingEnabled = false;
    if (!pad) g.globalCompositeOperation = 'copy';
    g.drawImage(source.canvas, pad, 0, width, height);
  }
}
