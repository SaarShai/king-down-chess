export const SAMPLES = 8;
const shifts = [0, SAMPLES / 4, SAMPLES / 2, -SAMPLES / 4];

/** Each quarter-cell shift is an integer number of samples. Rasterize once and shift
 * the counting windows instead. Anything beyond the edge of the drawing is clear. */
export function iconCoverage(data: Uint8ClampedArray, n: number): Float32Array | undefined {
  const side = n * SAMPLES, stride = side + 1, sums = new Uint32Array(stride * stride);
  // The extra row and column make the sum of any rectangle four lookups.
  for (let y = 0; y < side; y++) {
    let row = 0;
    for (let x = 0; x < side; x++) {
      if (data[(y * side + x) * 4 + 3] > 128) row++;
      sums[(y + 1) * stride + x + 1] = sums[y * stride + x + 1] + row;
    }
  }
  let best: Float32Array | undefined, sharp = -1;
  for (const dx of shifts) for (const dy of shifts) {
    const cells = new Float32Array(n * n);
    let sum = 0, count = 0;
    for (let y = 0; y < n; y++) {
      const top = Math.max(0, y * SAMPLES - dy) * stride, bottom = Math.min(side, (y + 1) * SAMPLES - dy) * stride;
      for (let x = 0; x < n; x++) {
        const left = Math.max(0, x * SAMPLES - dx), right = Math.min(side, (x + 1) * SAMPLES - dx);
        const v = (sums[bottom + right] - sums[top + right] - sums[bottom + left] + sums[top + left]) / (SAMPLES * SAMPLES);
        cells[y * n + x] = v;
        if (v > .04) { sum += Math.abs(v - .5); count++; }
      }
    }
    if (count && sum / count > sharp + .004) { sharp = sum / count; best = cells; }
  }
  return best;
}
