import { expect, it } from 'vitest';
import type { LandName } from './pick';
import { stones } from './meeting';
import { around, SIZE } from './scene';
import { SCENES } from './scenes';

const LANDS = Object.keys(SCENES) as LandName[];

it('lays the stone under the Kings from edge to edge, the same at every visit', () => {
  for (const cols of [196, 391, 719, 1441, 1921]) {
    const row = stones(cols);
    expect(row).toEqual(stones(cols));
    expect(row[0].x).toBe(0);
    row.slice(1).forEach((stone, i) => expect(stone.x).toBe(row[i].x + row[i].w));
    expect(row.at(-1)!.x + row.at(-1)!.w).toBeGreaterThanOrEqual(cols);
    for (const { x, w, up, down } of row) for (const n of [x, w, up, down]) expect(Number.isInteger(n)).toBe(true);
  }
});

it('puts the wonder of each land between the Kings, and its neighbours close the picture on both sides', () => {
  for (const land of LANDS) for (const [cols, rows, soles] of [[586, 1267, 780], [719, 938, 622], [1441, 901, 600], [1921, 1081, 700]]) {
    const scene = SCENES[land]!, middle = cols >> 1, laid = around('wide', middle, soles - 24 - SIZE.wide[1], cols, rows, scene), [mark] = laid;
    expect(mark.tile).toBe('wide');
    expect(Math.abs(mark.x + scene.wide.mark * SIZE.wide[0] - middle), land).toBeLessThanOrEqual(1);
    const row = laid.filter(t => t.tile === 'side' || t === mark).map(t => [t.x, t.x + SIZE[t.tile][0]]).sort((a, b) => a[0] - b[0]);
    expect(row[0][0], land).toBeLessThanOrEqual(0);
    row.slice(1).forEach(([x], i) => expect(x, land).toBeLessThanOrEqual(row[i][1]));
    expect(row.at(-1)![1], land).toBeGreaterThanOrEqual(cols);
  }
});
