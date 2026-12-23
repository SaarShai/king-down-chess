import { expect, it } from 'vitest';
import { blockOf } from './PixelCourt';

it('gives the board whole device pixels for a block, near two art pixels of a figure', () => {
  // A 1x and a 2x desk, then a 2x and a 3x phone.
  expect([1, 2, 78 / 66, 117 / 66].map(blockOf)).toEqual([2, 4, 3, 4]);
  expect(blockOf(.2)).toBe(1);
});
