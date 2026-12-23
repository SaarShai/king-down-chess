import { expect, it } from 'vitest';
import { blockOf } from './PixelCourt';

it('gives a pixel of the board the size of a figure\'s pixel, in whole device pixels', () => {
  // A 1x and a 2x desk, then a 2x and a 3x phone.
  expect([1, 2, 78 / 66, 117 / 66].map(blockOf)).toEqual([1, 2, 1, 2]);
  expect(blockOf(.2)).toBe(1);
});
