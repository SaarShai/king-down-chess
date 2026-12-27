import { expect, it } from 'vitest';
import { LEARN, leafAt, TALL, TICKS, WIDE } from './leaf';

/** Two pages whose dots tell where they come from: the old one is red, the new one is blue, and green counts the rows. */
const drawn = (red: number, blue: number) => { const page = new Uint8ClampedArray(WIDE * TALL * 4); for (let n = 0; n < WIDE * TALL; n++) page.set([red, Math.floor(n / WIDE) % 100, blue, 255], n * 4); return page; };
const old = drawn(200, 0), next = drawn(0, 200), red = (page: Uint8ClampedArray, x: number, y: number) => page[(y * WIDE + x) * 4], blue = (page: Uint8ClampedArray, x: number, y: number) => page[(y * WIDE + x) * 4 + 2];

it('begins with the old page and ends with the new one, dot by dot', () => { expect(leafAt(0, old, next)).toBe(old); expect(leafAt(TICKS, old, next)).toBe(next); });

it('leaves the corner first, stands on the spine in the middle, and lies down on the left', () => {
  const start = leafAt(8, old, next), middle = leafAt(20, old, next), end = leafAt(35, old, next);
  // The old right page still lies there, and the new one shows below its lower corner.
  expect(red(start, 400, 300)).toBeGreaterThan(100); expect(blue(start, 588, 516)).toBeGreaterThan(100);
  // In the middle both pages are free, and the sheet stands higher than the book.
  expect(blue(middle, 520, 400)).toBeGreaterThan(100); expect(red(middle, 180, 400)).toBeGreaterThan(100); expect(Array.from({ length: WIDE }, (_, x) => blue(middle, x, 200)).some(tone => tone < 180)).toBe(true);
  // At the end its back is the new left page.
  expect(blue(end, 200, 400)).toBeGreaterThan(100);
});

it('moves only the book: above and below it the new page stands from the first moment', () => {
  for (let i = 1; i < TICKS; i++) { const page = leafAt(i, old, next); for (const [x, y] of [[40, 40], [600, 40], [100, 700], [359, 900], [660, 560]]) expect([red(page, x, y), blue(page, x, y)], `${i}: ${x}, ${y}`).toEqual([0, 200]); }
  expect(LEARN.rows).toEqual([241, 557]);
});
