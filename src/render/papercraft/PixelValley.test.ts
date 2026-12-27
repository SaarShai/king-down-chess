import { afterEach, expect, it, vi } from 'vitest';
import { drawValley } from './PixelValley';

afterEach(() => vi.unstubAllGlobals());

it('loads a painting again after a failed load', async () => {
  const asked: string[] = [];
  vi.stubGlobal('Image', class { onerror = (_fault: string) => {}; set src(url: string) { asked.push(url); queueMicrotask(() => this.onerror('offline')); } });
  vi.stubGlobal('document', { documentElement: { style: { setProperty() {} } } });
  vi.stubGlobal('innerWidth', 390);
  vi.stubGlobal('getComputedStyle', () => ({ backgroundImage: 'valley landing standard', width: '300px', height: '200px' }));
  const part = { clientWidth: 300, querySelector: () => null }, game = { ...part, querySelectorAll: () => [part] };
  const host = { closest: () => game } as unknown as HTMLElement;
  await drawValley(host, 3); const first = asked.length;
  await drawValley(host, 3);
  expect(first).toBeGreaterThan(0); expect(asked).toHaveLength(first * 2);
});
