import { expect, it } from 'vitest';
import { curve, DUSK } from './offline';

it('begins with the full light and ends in the dusk', () => {
  expect(curve(0)).toEqual([0, .125, .25, .375, .5, .625, .75, .875, 1]); expect(curve(1)).toEqual(DUSK.map(light => +light.toFixed(4)));
});
it('keeps black black, and a brighter dot brighter', () => {
  for (const part of [0, .3, 1]) { const all = curve(part); expect(all[0]).toBe(0); expect(all.every((light, n) => !n || light > all[n - 1])).toBe(true); }
});
