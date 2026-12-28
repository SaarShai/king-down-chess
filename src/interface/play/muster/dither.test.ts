import { expect, it } from 'vitest';
import { dither } from './dither';

function surface() {
  const width = 37, height = 23, pixels = new Uint8ClampedArray(width * height * 4);
  let read = 0;
  const g = {
    canvas: { width, height },
    getImageData(x: number, y: number, w: number, h: number) {
      read += w * h;
      const data = new Uint8ClampedArray(w * h * 4);
      for (let row = 0; row < h; row++) {
        const start = ((row + y) * width + x) * 4;
        data.set(pixels.subarray(start, start + w * 4), row * w * 4);
      }
      return { data, width: w, height: h };
    },
    putImageData({ data, width: w, height: h }: ImageData, x: number, y: number) {
      for (let row = 0; row < h; row++) pixels.set(data.subarray(row * w * 4, (row + 1) * w * 4), ((row + y) * width + x) * 4);
    },
  } as unknown as CanvasRenderingContext2D;
  return { g, pixels, read: () => read };
}

it.each([[7.3, 6.9, 23.1, 15], [-3, 10, 18, 28], [15, -2, 40, 12]])('keeps the pattern fixed as light moves or clips at %s, %s', (left, top, right, bottom) => {
  const full = surface(), patch = surface();
  for (let y = 0; y < 23; y++) for (let x = 0; x < 37; x++) {
    if (x + 1 > left && x < right && y + 1 > top && y < bottom) full.pixels[(y * 37 + x) * 4 + 3] = (x * 37 + y * 19) % 256;
  }
  patch.pixels.set(full.pixels);
  dither(full.g);
  dither(patch.g, 4, left, top, right, bottom);
  expect(patch.read()).toBeLessThan(full.read());
  expect(patch.pixels).toEqual(full.pixels);
});

it('does not read back empty or offscreen light', () => {
  const frame = surface();
  dither(frame.g, 4, 50, 2, 65, 10);
  dither(frame.g, 4, Infinity, Infinity, -Infinity, -Infinity);
  expect(frame.read()).toBe(0);
});
