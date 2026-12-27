import { afterEach, expect, test, vi } from 'vitest';
import { WAYS } from './copy';
import { doorPage } from './hall-door';

afterEach(() => { vi.unstubAllGlobals(); });

test('the phone door keeps all five providers and retry above the legal links', () => {
  vi.stubGlobal('location', { search: '?bar=sword' });
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('390px') }));
  vi.stubGlobal('document', { createElement: () => ({ setAttribute() {} }) });
  const host = { start: vi.fn(), ways: vi.fn() }, actions = { ask: vi.fn(), email: vi.fn(), done: vi.fn() };
  for (const count of [0, 1, 5]) {
    const page = doorPage(count ? { host, ways: WAYS.slice(-count) } : undefined, actions).first();
    expect(page.phone).toBe(true);
    const keys = page.keys.filter(key => key.marks?.role !== 'link');
    for (const [i, key] of keys.entries()) {
      const [, top, , height] = key.at;
      expect(height * 2 / 3).toBeGreaterThanOrEqual(44);
      expect(top + height).toBeLessThanOrEqual(keys[i + 1]?.at[1] ?? 1100);
    }
    if (!count) expect(keys[1].id).toBe('again');
    else {
      const email = keys.find(key => key.id === 'email')!;
      expect(email.text).toBe('Email');
      expect(email.name).toBe('Continue with email');
      email.press();
    }
  }
  expect(actions.email).toHaveBeenCalledTimes(2);
  expect(host.start).not.toHaveBeenCalled();
});
