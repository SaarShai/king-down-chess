import { expect, it } from 'vitest';
import { BAYER, CUBE, cubeAt, paletteCube } from './PixelPalette';

const near = (r: number, g: number, b: number) => [...paletteCube().subarray(cubeAt(r, g, b), cubeAt(r, g, b) + 3)];

it('gives every colour one of a small, fixed set', () => {
  const cube = paletteCube(), inks = new Set<string>();
  expect(cube).toHaveLength(CUBE ** 3 * 4);
  for (let i = 0; i < cube.length; i += 4) { inks.add(cube.subarray(i, i + 3).join()); expect(cube[i + 3]).toBe(255); }
  expect(inks.size).toBeLessThanOrEqual(55);
  expect(paletteCube()).toBe(cube);
});

it('keeps light, dark and the strong colours apart', () => {
  const sum = (c: number[]) => c.reduce((a, b) => a + b);
  expect(sum(near(255, 255, 255))).toBeGreaterThan(700);
  expect(sum(near(0, 0, 0))).toBeLessThan(40);
  const [r, g, b] = near(220, 50, 45);
  expect(r).toBeGreaterThan(2 * Math.max(g, b));
  const ice = near(120, 190, 235);
  expect(ice[2]).toBeGreaterThan(ice[0]);
});

it('uses each step of the break-up once', () => { expect([...BAYER].sort((a, b) => a - b)).toEqual([...Array(16).keys()]); });
