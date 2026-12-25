import { afterEach, expect, it, vi } from 'vitest';
import { whenAtRest } from './at-rest';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('waits for the first board, but not for ever', () => {
  vi.useFakeTimers();
  let grid: { inert: boolean } | null = null;
  vi.stubGlobal('document', { body: { dataset: { page: 'game' } }, querySelector: () => grid });
  const none = vi.fn(), board = vi.fn();
  whenAtRest(none);
  vi.advanceTimersByTime(29_000);
  expect(none).not.toHaveBeenCalled();
  vi.advanceTimersByTime(2000);
  expect(none).toHaveBeenCalledOnce();

  whenAtRest(board);
  grid = { inert: true };
  vi.advanceTimersByTime(5000);
  expect(board).not.toHaveBeenCalled();
  grid = { inert: false };
  vi.advanceTimersByTime(1000);
  expect(board).toHaveBeenCalledOnce();
});

it('comes on a Home that never falls quiet', () => {
  vi.useFakeTimers();
  let finished = () => {};
  vi.stubGlobal('PerformanceObserver', class {
    constructor(callback: () => void) { finished = callback; }
    observe() {}
    disconnect() {}
  });
  vi.stubGlobal('document', { body: { dataset: { page: 'home' } }, querySelector: () => null });
  const run = vi.fn(), polls = setInterval(() => finished(), 2900);
  whenAtRest(run);
  vi.advanceTimersByTime(37_000);
  expect(run).not.toHaveBeenCalled();
  vi.advanceTimersByTime(2000);
  expect(run).toHaveBeenCalledOnce();
  clearInterval(polls);
});
