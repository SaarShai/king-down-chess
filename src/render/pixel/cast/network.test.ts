import { afterEach, expect, it, vi } from 'vitest';
import { loadCast, paintEarly } from './load';

afterEach(() => vi.unstubAllGlobals());
it.each([{ saveData: true }, { effectiveType: '3g' }, { downlink: 1.2 }])('skips speculative and direct cast requests on %o', async connection => {
  const request = vi.fn().mockRejectedValue(new Error('offline'));
  vi.stubGlobal('fetch', request);
  vi.stubGlobal('navigator', { connection });
  vi.stubGlobal('location', { search: '?bar=sword' });
  paintEarly('pawn');
  await loadCast('queen');
  expect(request).not.toHaveBeenCalled();
});
