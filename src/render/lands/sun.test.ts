import { expect, it } from 'vitest';
import type { LandName } from './pick';
import { NO_SUN, rimOf, sunAsked, sunOf } from './sun';

it('lights a land with its own lamp, and no other match', () => {
  expect(sunAsked('')).toBeUndefined();
  expect(sunAsked('?sun=land')).toBeUndefined(); // the light belongs to a land
  expect(sunAsked('?land=on')).toBe('land');
  expect(sunAsked('?land=on&sun=evening')).toBe('evening');
  expect(sunAsked('?land=on&sun=off')).toBeUndefined();
});

it('gives every land one row of numbers that can be mixed with another', () => {
  for (const land of ['frost', 'earth', 'flame', 'sky', 'shadow', 'spirit'] as LandName[]) {
    const row = sunOf('land', land);
    expect(row).toHaveLength(NO_SUN.length);
    expect(row.every(Number.isFinite)).toBe(true);
    expect(rimOf('land', land)).toHaveLength(3);
    // The lamp is brighter than the dusk, or the light would not be seen.
    expect(Math.max(...row.slice(0, 3))).toBeGreaterThan(Math.max(...row.slice(12, 15)));
  }
  expect(sunOf(undefined, 'frost')).toBe(NO_SUN);
});
