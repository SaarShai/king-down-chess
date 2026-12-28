import { expect, it } from 'vitest';
import { beam } from './first-light';

it('keeps overlapping shafts, the masked king and the clipped edge at the peak of first light', () => {
  const width = 718, mask = new Uint8Array(width * 937), glow = new Float32Array(mask.length * 3);
  mask[160 * width + 709] = 1;
  // Show the two bands separately, in their original 28 and 16 steps.
  beam(glow, 18, 708, 300, { ray: [28, 0, 0], ice: [0, 16, 0] }, mask);
  const row = (y: number) => [0, 650, 670, 690, 700, 705, 708, 710, 717].map(x => {
    const i = 3 * (y * width + x);
    return [glow[i], glow[i + 1]];
  });
  expect(row(90)).toEqual([[0, 0], [1, 0], [5, 0], [9, 0], [7, 4], [11, 8], [10, 10], [8, 8], [7, 4]]);
  expect(row(160)).toEqual([[0, 0], [2, 0], [10, 0], [19, 0], [14, 5], [21, 9], [21, 11], [17, 10], [13, 5]]);
  const king = 3 * (160 * width + 709);
  expect(glow[king]).toBeCloseTo(.57);
  expect(glow[king + 1]).toBeCloseTo(1.1);
});
