import { expect, it } from 'vitest';
import { lookOf } from './look';

it('uses the new board and movements only on the site, with explicit choices first', () => {
  const defaults = { land: 'on', pixels: 'one', boards: 'lower', bar: 'sword' };
  expect(Object.fromEntries(lookOf('', true))).toEqual(defaults);
  expect(Object.fromEntries(lookOf('?bar=c&land=off', true))).toEqual({ ...defaults, bar: 'c', land: 'off' });
  expect(Object.fromEntries(lookOf('?look=before', true))).toEqual({ look: 'before' });
  expect(Object.fromEntries(lookOf('', false))).toEqual({});
  expect(Object.fromEntries(lookOf('?bar=sword', false))).toEqual({ bar: 'sword' });
});
