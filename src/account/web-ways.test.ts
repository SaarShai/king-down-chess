import { afterEach, expect, it, vi } from 'vitest';
import { onlineHost } from '../interface/people/host';
import { memoryStorage } from '../interface/people/fake-server';
import { socialBrowser, webWays } from './web-ways';

vi.mock('./public-config', () => ({ publicAccountConfig: () => ({ url: 'https://account.invalid', publishableKey: 'fixture' }) }));
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

function controls(apple: boolean, enabled: string[], agent = '') {
  vi.stubEnv('VITE_KINGDOWN_APPLE_SIGN_IN', apple ? '1' : '0');
  vi.stubGlobal('location', new URL('https://kingdown.test/next.html'));
  vi.stubGlobal('history', { state: {}, replaceState() {} });
  vi.stubGlobal('navigator', { userAgent: agent });
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('sessionStorage', memoryStorage());
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ external: Object.fromEntries(enabled.map(name => [name, true])) })));
  return onlineHost({ storage: memoryStorage(), rules: () => 'pieces', setRules() {}, changed() {}, open() {}, home() {}, toast() {} }).host;
}
const all = ['apple', 'google', 'facebook', 'github', 'email'];
it.each([false, true])('reserves all possible rows before discovery with the Apple flag %s', async apple => {
  const host = controls(apple, all);
  const possible = host.possibleWays?.();
  expect(fetch).not.toHaveBeenCalled();
  expect(possible).toEqual(apple ? all : all.slice(1));
  expect(await host.ways()).toEqual(possible);
  expect(fetch).toHaveBeenCalledTimes(1);
});
it.each(all)('shows only %s if it is the only enabled service', async way => {
  const host = controls(true, [way]);
  expect(await host.ways()).toEqual([way]);
  expect(host.possibleWays?.()).toHaveLength(5);
});
it.each(['Instagram 300', '[FBAN/FBIOS;FBAV/1]', 'TikTok 39.3', 'musical_ly_34.5'])('puts email first inside %s', async agent => {
  const host = controls(true, all, agent);
  expect(await host.ways()).toEqual(['email', 'apple', 'facebook', 'github']);
  expect(host.possibleWays?.()).toEqual(await host.ways());
});
it('leaves Safari alone and does not invent email', () => {
  expect(socialBrowser('Version/18 Mobile Safari/604.1')).toBe(false);
  expect(webWays(['google', 'facebook'], true)).toEqual(['facebook']);
});
