import type { Sheet } from './painted';
import type { LandName } from './pick';

/** The sides use the same 718-dot camera as the window. The wider view
 * puts its origin 34 rows higher. These are the edges of the stone, not
 * the outer edges of the carved frame. */
function stone(width: number): readonly [number, number] {
  if (width === 585) return [318, 788];
  if (width === 1440) return [141, 663];
  return [175, 697];
}

/** Distance from the focal plane. The centre of the board is in focus.
 * The first and last ranks fall away gradually. */
export function focusFalloff(y: number, top: number, bottom: number): number {
  const distance = Math.abs(2 * (y - top) / (bottom - top) - 1);
  const t = Math.max(0, Math.min(1, (distance - .46) / .67));
  return t * t * (3 - 2 * t);
}

type Dots = Pick<ImageData, 'width' | 'height' | 'data'> | Sheet;

/** Tint the rim on the original grid. Keep the darks and the colour of
 * each land. Take the brightest lights down behind the figures. Letters
 * and marks have their own texture. Never write their colour here. */
export function quietRim({ width, data }: Dots, mask?: Uint8Array): void {
  const [top, bottom] = stone(width);
  for (let start = 0, y = 0; start < data.length; start += width * 4, y++) {
    const amount = Math.round(38 + 43 * focusFalloff(y + .5, top, bottom));
    for (let i = start; i < start + width * 4; i += 4) {
      if (data[i + 3] < 128 || mask && !mask[i >> 2]) continue;
      const grey = (data[i] * 2 + data[i + 1] * 5 + data[i + 2]) >> 3;
      // The darkest facets stay distinct instead of sinking into the sky.
      const shade = (grey * amount * 3) >> 10;
      for (let k = 0; k < 3; k++) {
        const c = data[i + k];
        data[i + k] = Math.max(0, c - shade + (((grey - c) * amount * 5) >> 10));
      }
    }
  }
}

/** A small optical footprint on the source art, only once before texture
 * upload. Each scan line uses the original dots. Preserve alpha and never
 * pull the transparent outside edge into the painting. The pieces, feet,
 * shadows, labels and clues are drawn later and keep their sharp outline. */
export function focusDepth({ width, height, data }: Dots, layer: 'stone' | 'rim'): void {
  const [top, bottom] = stone(width), stride = 4 * width;
  const first = layer === 'stone' ? top : 1, end = layer === 'stone' ? bottom : height - 1;
  if (width < 3 || end >= height) return;
  let above = new Uint8Array(stride), row = new Uint8Array(stride), previous = -1;
  for (let y = first; y < end; y++) {
    const fall = focusFalloff(y + .5, top, bottom);
    const strength = Math.round(layer === 'rim' ? 42 * fall : fall * (y < (top + bottom) / 2 ? 30 : 22));
    if (!strength) continue;
    const start = y * stride;
    if (previous !== y - 1) above.set(data.subarray(start - stride, start));
    row.set(data.subarray(start, start + stride));
    for (let x = 4; x < stride - 4; x += 4) {
      if (row[x + 3] < 128 || above[x + 3] < 128 || data[start + stride + x + 3] < 128 ||
          row[x - 1] < 128 || row[x + 7] < 128) continue;
      for (let i = x; i < x + 3; i++) {
        const light = row[i - 4] + row[i + 4] + above[i] + data[start + stride + i] - 4 * row[i];
        data[start + i] = row[i] + ((strength * light + 128) >> 8);
      }
    }
    [above, row] = [row, above];
    previous = y;
  }
}

/** The lamp is a little above and to the right of centre. Move the light
 * in small steps across the stone facets, in the same direction as the
 * contact shadows. Only the bright lava seams have their own exposure. */
export function lightStone({ width, height, data }: Sheet, name: LandName): void {
  const [top, bottom] = stone(width);
  const d = new Uint8ClampedArray(data.buffer, data.byteOffset, data.length);
  const beam = new Float32Array(width);
  for (let x = 0; x < width; x++) beam[x] = .25 * ((x + .5) / width - .62) ** 2;
  const flame = name === 'flame';
  for (let y = top; y < Math.min(height, bottom); y++) {
    const light = .069 - .23 * ((y - top) / (bottom - top) - .41) ** 2;
    for (let x = 0, i = y * width * 4; x < width; x++, i += 4) {
      if (d[i + 3] < 128) continue;
      const r = d[i], g = d[i + 1], b = d[i + 2], key = Math.round(64 * (light - beam[x])) / 64;
      const fire = flame ? Math.max(0, Math.min(.32, (r - b - 53) * .0022)) : 0;
      const contrast = (((r + 2 * g + b) >> 2) - 136) * .08;
      d[i] = (r + contrast) * (1 + key * 1.4 - fire * .88);
      d[i + 1] = (g + contrast) * (1 + key - fire);
      d[i + 2] = (b + contrast) * (1 + key * .64) + .028 * (240 - b) + fire * 36;
    }
  }
}

/** A deeper aperture behind the table. Only three source lines have to
 * stay in memory, as the other two have yet to be painted. Never sample
 * across a cut in the art. The fire chains have a separate mask. */
export function distant({ width, height, data }: Dots, keep?: Uint8Array): void {
  if (width < 5 || height < 5) return;
  const stride = width * 4, [top, bottom] = stone(width);
  let far = new Uint8Array(stride), near = new Uint8Array(stride), line = new Uint8Array(stride);
  far.set(data.subarray(0, stride)); near.set(data.subarray(stride, stride * 2));
  for (let y = 2; y < height - 2; y++) {
    const start = y * stride;
    line.set(data.subarray(start, start + stride));
    const fall = focusFalloff(y + .5, top, bottom);
    const inner = Math.round(16 + 16 * fall), outer = Math.round(10 + 12 * fall);
    for (let x = 8; x < stride - 8; x += 4) {
      const i = start + x;
      if (line[x + 3] < 128 || keep?.[i >> 2] ||
          line[x - 5] < 128 || line[x - 1] < 128 || line[x + 7] < 128 || line[x + 11] < 128 ||
          near[x + 3] < 128 || far[x + 3] < 128 || data[i + stride + 3] < 128 || data[i + 2 * stride + 3] < 128) continue;
      for (let k = x; k < x + 3; k++) {
        const a = near[k] + data[start + stride + k] + line[k - 4] + line[k + 4] - 4 * line[k];
        const b = far[k] + data[start + 2 * stride + k] + line[k - 8] + line[k + 8] - 4 * line[k];
        data[start + k] = line[k] + ((inner * a + outer * b + 128) >> 8);
      }
    }
    [far, near, line] = [near, line, far];
  }
}
