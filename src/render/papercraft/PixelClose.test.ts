import { expect, it } from 'vitest';
import { closeShift } from './PixelClose';

it('brings the king to the middle of the picture', () => expect(closeShift(200, 180, 400, 420, 3)).toEqual([200 - 600, 210 - 540]));
it('never shows past the edge of the board, whatever his square', () => {
  for (const x of [0, 20, 200, 380, 400]) for (const y of [0, 30, 210, 400, 420]) for (const scale of [1, 2, 3]) {
    const [sx, sy] = closeShift(x, y, 400, 420, scale);
    expect(sx).toBeLessThanOrEqual(0); expect(sx + 400 * scale).toBeGreaterThanOrEqual(400);
    expect(sy).toBeLessThanOrEqual(0); expect(sy + 420 * scale).toBeGreaterThanOrEqual(420);
    // He is always in the picture.
    expect(sx + x * scale).toBeGreaterThanOrEqual(0); expect(sx + x * scale).toBeLessThanOrEqual(400);
  }
});
it('does not move the board at its own size', () => expect(closeShift(380, 20, 400, 420, 1)).toEqual([0, 0]));
