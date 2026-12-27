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
it('grows in whole pixels, and the part that is seen is always full', () => {
  const shot = { x: 0, y: 42, w: 694, h: 620 };
  for (const x of [20, 351.7, 670]) for (const y of [30.4, 300, 700]) for (const scale of [1, 2, 3]) {
    const [sx, sy] = closeShift(x, y, 694, 744, scale, shot, 1);
    expect(Number.isInteger(sx) && Number.isInteger(sy)).toBe(true);
    expect(sx).toBeLessThanOrEqual(shot.x); expect(sx + 694 * scale).toBeGreaterThanOrEqual(shot.x + shot.w);
    expect(sy).toBeLessThanOrEqual(shot.y); expect(sy + 744 * scale).toBeGreaterThanOrEqual(shot.y + shot.h);
  }
});
