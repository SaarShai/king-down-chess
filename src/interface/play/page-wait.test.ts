import { afterEach, beforeEach, expect, it, vi } from 'vitest';

type Fetch = (url: string) => Promise<unknown>;
const file = { arrayBuffer: async () => new ArrayBuffer(0) };
function page(fetch: Fetch) {
  const steps: string[] = [];
  vi.stubGlobal('document', { querySelectorAll: () => [{ href: '/assets/controller-A.js' }, { href: '/assets/controller-A.css' }, { href: '/assets/main-A.js' }] });
  vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ name: '/assets/main-A.js', decodedBodySize: 9 }, { name: '/assets/controller-A.js', decodedBodySize: 0 }] as never);
  vi.stubGlobal('fetch', (url: string) => { steps.push(url); return fetch(url); });
  vi.stubGlobal('location', { reload: () => steps.push('reload') });
  return steps;
}
beforeEach(() => { vi.resetModules(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const FAILED = ['/assets/controller-A.js', '/assets/controller-A.css'];

it('asks for each file that did not load, and then loads the page again', async () => {
  const { freshPage } = await import('./page-wait'), steps = page(async () => file);
  expect(await freshPage(() => true)).toBe(true);
  expect(steps).toEqual([...FAILED, 'reload']);
});

it('keeps the page on a dead line, on a line that gives no answer, and for a player who has gone on', async () => {
  const { freshPage } = await import('./page-wait');
  let steps = page(async () => { throw new Error('dead'); });
  expect(await freshPage(() => true)).toBe(false);
  expect(steps).toEqual(FAILED);
  let here = true;
  steps = page(async () => { here = false; return file; });
  expect(await freshPage(() => here)).toBe(false);
  expect(steps).toEqual(FAILED);
  vi.useFakeTimers();
  steps = page(() => new Promise(() => {}));
  const wait = freshPage(() => true);
  await vi.advanceTimersByTimeAsync(8000);
  expect(await wait).toBe(false);
  expect(steps).toEqual(FAILED);
});

it('loads the page again at the next try after a failure, of any page, and never opens one in the old page', async () => {
  const { loadPage } = await import('./page-wait'), steps = page(async () => file), daily = vi.fn(async () => { throw new Error('line'); }), learn = vi.fn(async () => 'learn');
  expect(await loadPage('learn', learn, () => true)).toBe('learn');
  await expect(loadPage('daily', daily, () => true)).rejects.toThrow('line');
  expect(steps).toEqual([]);
  void loadPage('learn', learn, () => true);
  await vi.waitFor(() => expect(steps).toContain('reload'));
  expect(learn).toHaveBeenCalledTimes(1);
});

it('with no line, one page that is not stored does not lock the pages that are', async () => {
  const { loadPage } = await import('./page-wait'), steps = page(async () => { throw new Error('dead'); }), guide = vi.fn(async () => { throw new Error('not stored'); });
  for (const onLine of [false, true]) {
    vi.stubGlobal('navigator', { onLine });
    await expect(loadPage('guide', guide, () => true)).rejects.toThrow();
    expect(await loadPage('learn', async () => 'learn', () => true)).toBe('learn');
  }
  expect(guide).toHaveBeenCalledTimes(1);
  expect(steps).not.toContain('reload');
});
