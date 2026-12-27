import { expect, it } from 'vitest';
import { pole, wave } from './standard';

it('stands a banner on a pole with a point in the middle, for every width that a screen needs', () => {
  for (let n = 2; n <= 6; n++) {
    const c = pole(n, 60, 14), left = (c.w - n) / 2;
    expect(Number.isInteger(left)).toBe(true);
    for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) expect(Boolean(c.at(x, y)), `${n}: ${x},${y}`).toBe(Boolean(c.at(c.w - 1 - x, y)));
    for (let y = 14; y < c.h; y++) expect(Array.from({ length: c.w }, (_, x) => Number(Boolean(c.at(x, y)))).reduce((a, b) => a + b)).toBe(n);
  }
});

it('moves the cloth by whole pixels, never tears it, and leaves it as it was', () => {
  for (let ms = -100; ms < 3600; ms += 100) {
    const { at, fold } = wave(142, ms);
    expect(at.every(Number.isInteger)).toBe(true); expect(Math.abs(at[0])).toBeLessThanOrEqual(1);
    for (let i = 1; i < at.length; i++) expect(Math.abs(at[i] - at[i - 1])).toBeLessThanOrEqual(1);
    if (ms <= 0 || ms >= 3300) { expect(at.every(v => v === 0)).toBe(true); expect(fold.every(v => v === 1)).toBe(true); }
  }
  expect(Math.max(...wave(142, 1200).at.map(Math.abs))).toBeGreaterThan(2);
});
