import { expect, it } from 'vitest';
import { landing, meeting } from './arrival';

it('lands two copies on their own squares after a single introduction', () => {
  const ranks = { left: 20, top: 200, width: 400, height: 180 };
  const slot = { left: 40, top: 10, width: 20, height: 60 };
  for (const left of [70, 320]) {
    const path = landing(ranks, slot, { left, top: 430, width: 50, height: 50 });
    expect(220 + path.x).toBe(left + 25);
    expect(272 + path.y).toBe(455);
    expect(path.scale * 108).toBeCloseTo(45);
  }
});

it('keeps the confrontation between the opening armies on both boards', () => {
  for (const [top, bottom, width] of [[220, 365, 390], [228, 511, 800], [220, 620, 800]]) {
    const { y, height } = meeting(top, bottom, width);
    expect(y).toBeGreaterThanOrEqual(top);
    expect(y + height).toBeLessThanOrEqual(bottom);
    expect(y + height / 2).toEqual((top + bottom) / 2);
  }
});
