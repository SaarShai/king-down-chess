import { expect, it } from 'vitest';
import { iconCoverage } from './icon-coverage';

/** The original sixteen draws, translating each sample and clipping at the canvas edges. */
function translated(data: Uint8ClampedArray, n: number) {
  const side = n * 8;
  let best: Float32Array | undefined, sharp = -1;
  for (const dx of [0, 2, 4, -2]) for (const dy of [0, 2, 4, -2]) {
    const cells = new Float32Array(n * n);
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
      const X = x + dx, Y = y + dy;
      if (X < 0 || Y < 0 || X >= side || Y >= side || data[(y * side + x) * 4 + 3] <= 128) continue;
      cells[Math.floor(Y / 8) * n + Math.floor(X / 8)] += 1 / 64;
    }
    let total = 0, count = 0;
    for (const value of cells) if (value > .04) { total += Math.abs(value - .5); count++; }
    if (count && total / count > sharp + .004) { sharp = total / count; best = cells; }
  }
  return best;
}

it.each([1, 11, 22, 33])('keeps the sharpest alignment and clipped edge cells at %i dots', n => {
  const side = n * 8, rgba = new Uint8ClampedArray(side * side * 4);
  expect(iconCoverage(rgba, n)).toBeUndefined();
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    rgba[(y * side + x) * 4 + 3] = Math.abs(x - y) < 7 ? 129 : x < 2 || y > side - 4 ? 255 : 128;
  }
  expect(iconCoverage(rgba, n)).toEqual(translated(rgba, n));
});
