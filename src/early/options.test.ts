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
it.each(['Instagram 300', '[FBAN/FBIOS;FBAV/123]', 'musical_ly_32', 'TikTok/37',
  'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36',
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148'])('respects Google restrictions in %s', agent => {
  expect(embeddedBrowser(agent)).toBe(true);
  expect(options(all, true, embeddedBrowser(agent))).toEqual(['email', 'apple', 'facebook', 'github']);
  expect(options(['google'], true, true)).toEqual([]);
});
it('keeps Google in standalone browsers', () => {
  for (const agent of [
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.0.0 Mobile/15E148 Safari/604.1',
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  ]) expect(embeddedBrowser(agent), agent).toBe(false);
});
