import { expect, it } from 'vitest';
import { blocks } from './pixel-marks';

const runs = (d: string) => [...d.matchAll(/M(\S+) (\S+)h(\S+)v(\S+)H\S+z/g)].map(m => m.slice(1).map(Number));

it('draws a disc and a line in whole blocks', () => {
  const at = { x: 20, y: 30 }, disc = runs(blocks([[at, at]], 10, 2));
  expect(disc).toHaveLength(5);
  expect(Math.max(...disc.map(r => r[2]))).toBe(10);
  expect(runs(blocks([[at, { x: 40, y: 30 }]], 2, 2))).toEqual([[20, 30, 22, 2]]);
  for (const row of [...disc, ...runs(blocks([[at, { x: 47.3, y: 71.9 }]], 6, 2))]) for (const n of row) expect(n % 2).toBe(0);
});

it('leaves no gap on a slope', () => {
  const rows = runs(blocks([[{ x: 0, y: 0 }, { x: 7, y: 19 }]], 1, 1));
  expect(rows).toHaveLength(20);
  for (let i = 1; i < rows.length; i++) expect(rows[i][0]).toBeLessThanOrEqual(rows[i - 1][0] + rows[i - 1][2]);
});
