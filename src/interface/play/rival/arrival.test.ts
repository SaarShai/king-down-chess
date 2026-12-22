import { expect, it } from 'vitest';
import { meeting, muster } from './arrival';

it('keeps the confrontation between the opening armies on both boards', () => {
  for (const [top, bottom, width] of [[220, 365, 390], [228, 511, 800], [220, 620, 800]]) {
    const { y, height } = meeting(top, bottom, width);
    expect(y).toBeGreaterThanOrEqual(top);
    expect(y + height).toBeLessThanOrEqual(bottom);
    expect(y + height / 2).toEqual((top + bottom) / 2);
  }
});

it('presents only the pieces in this army, left to right, with room at both edges', () => {
  for (let n = 1; n <= 6; n++) {
    const line = Array.from({ length: n }, (_, i) => muster(i, n));
    expect(line[0].x - line[0].width / 2).toBeGreaterThan(10);
    expect(line.at(-1)!.x + line.at(-1)!.width / 2).toBeLessThan(90);
    expect(line.slice(1).every((p, i) => p.x - p.width > line[i].x && p.delay > line[i].delay)).toBe(true);
  }
});
