import { expect, test } from 'vitest';
import { daysOf, edges, leafOf, sliding } from './hall-drawers';

test('Each day has one drawer: tomorrow, today and four days first, then a week on each leaf, and the last leaf ends with the first day', () => {
  expect(daysOf(0, 27)).toEqual([28, 27, 26, 25, 24, 23]); expect(daysOf(1, 27)).toEqual([22, 21, 20, 19, 18, 17, 16]); expect(daysOf(4, 27)).toEqual([7, 6, 5, 4, 3, 2, 1]); expect(daysOf(0, 2)).toEqual([3, 2, 1, 0, 0, 0]);
  for (let day = 1; day <= 60; day++) expect(daysOf(leafOf(day, 60), 60), `day ${day}`).toContain(day);
});
test('The chest keeps its height while one drawer goes in and another one comes out', () => {
  for (const [leaf, rows] of [[0, 6], [1, 7]]) for (const part of [0, .1, .5, .93, 1]) for (const from of [false, true]) {
    const at = edges(leaf, rows, Array.from({ length: rows }, (_, i) => i === 3 ? part : i === 1 && (from || !leaf) ? 1 - part : 0)); expect(at.length).toBe(rows + 1); expect([at[0], at.at(-1)]).toEqual([0, 432]);
    at.slice(1).forEach((edge, i) => expect(edge - at[i], `${leaf} ${part} ${i}`).toBeGreaterThanOrEqual(47));
  }
  expect(edges(0, 6, [0, 1, 0, 0, 0, 0])).toEqual([0, 59, 208, 264, 320, 376, 432]); expect(edges(1, 7, Array(7).fill(0))).toEqual([0, 62, 123, 185, 247, 309, 370, 432]);
});
test('A drawer that is all the way out is the painted one, and one on its way hides the rest behind the rail', () => {
  const tray = new Uint8ClampedArray(596 * 149 * 4); for (let y = 0; y < 149; y++) for (let x = 0; x < 596; x++) tray.set([x & 255, y, x >> 8, 255], (y * 596 + x) * 4);
  const out = sliding(tray, 93), dot = (from: Uint8ClampedArray, x: number, y: number) => [...from.slice((y * 596 + x) * 4, (y * 596 + x) * 4 + 4)];
  expect(out.length).toBe(tray.length); for (const [x, y] of [[100, 5], [300, 50], [560, 95], [30, 120], [510, 110], [560, 148]]) expect(dot(out, x, y), `${x} ${y}`).toEqual(dot(tray, x, y));
  const half = sliding(tray, 40); expect(half.length).toBe(596 * 96 * 4); expect(dot(half, 300, 43 + 10)).toEqual(dot(tray, 300, 106)); expect(dot(half, 20, 60)).toEqual([0, 0, 0, 0]);
});
