import { expect, it } from 'vitest';
import { embeddedBrowser, options } from './options';
const all = ['google', 'apple', 'facebook', 'github', 'email'] as const;
it('intersects discovery with the Apple flag and keeps email at the end', () => {
  expect(options(all, true, false)).toEqual(all);
  expect(options(all, false, false)).toEqual(['google', 'facebook', 'github', 'email']);
  expect(options(['google', 'facebook'], true, false)).toEqual(['google', 'facebook']);
  expect(options(['facebook', 'email'], false, false)).toEqual(['email', 'facebook']);
  expect(options([], true, false)).toEqual([]);
});
it('can hide only Facebook even when discovery lists it', () => {
  expect(options(all, true, false, false)).toEqual(['google', 'apple', 'github', 'email']);
  expect(options(all, true, true, false)).toEqual(['email', 'apple', 'github']);
  expect(options(['facebook'], true, false, false)).toEqual([]);
});
it.each(['Instagram 300', '[FBAN/FBIOS;FBAV/123]', 'musical_ly_32', 'TikTok/37'])('respects Google restrictions in %s', agent => {
  expect(embeddedBrowser(agent)).toBe(true);
  expect(options(all, true, embeddedBrowser(agent))).toEqual(['email', 'apple', 'facebook', 'github']);
  expect(options(['google'], true, true)).toEqual([]);
});
it('keeps Google in standalone browsers', () => {
  expect(embeddedBrowser('Mozilla/5.0 Version/18.2 Mobile Safari/604.1')).toBe(false);
});
