import { afterEach, expect, it, vi } from 'vitest';
import { gameLayout } from '../../interface/play/layout';
import { beforeDeadline, finishPainting, fitting, matchFit, PAINT_LIMIT, startPainting } from './fit';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
function website(search = '') {
  vi.stubGlobal('location', { search });
  vi.stubGlobal('document', { documentElement: { hasAttribute: (name: string) => name === 'data-kingdown-site' } });
}

it('only fits the new website match', () => {
  expect(fitting()).toBe(false);
  website('?look=before'); expect(fitting()).toBe(false);
  website('?bar=c'); expect(fitting()).toBe(false);
  website(); expect(fitting()).toBe(true);
});

it('keeps the full slim board and both ends of the painting in reach', () => {
  for (const [w, h, dpr = 3] of [[390, 664], [390, 745], [393, 659], [402, 681], [430, 739], [360, 640], [360, 740], [412, 785, 2.625], [390, 844], [375, 812], [412, 915, 2.625]]) {
    const fit = matchFit(w, h, dpr)!;
    const { lower, board, dot, y } = fit;
    expect(fit.cols).toBe(585);
    for (const setup of ['pieces', 'both'] as const) expect(board).toBeGreaterThanOrEqual(gameLayout(w, h, setup, 2).board);
    expect(dot * fit.cols).toBeCloseTo(w);
    expect(y + (140 + Math.max(0, 182 - fit.horizon)) * dot).toBeGreaterThan(0);
    expect(lower.y + 834 * lower.dot).toBeGreaterThan(y + 820 * dot);
    expect(lower.y + 1213 * lower.dot).toBeLessThan(h);
    expect(84 * lower.dot).toBeGreaterThanOrEqual(44);
  }
  expect(matchFit(390, 844, 3)?.top).toBeCloseTo(188.29);
  expect(matchFit(768, 954, 2)?.cols).toBe(718);
  expect(matchFit(375, 548, 2)).toBeUndefined();
});

it('uncovers the plain board by three seconds even across a resize and ignores a late layer', async () => {
  website(); vi.useFakeTimers(); vi.stubGlobal('window', globalThis);
  const game = { isConnected: true, matches: () => false, dataset: {} } as unknown as HTMLElement;
  let release!: () => void;
  const layer = new Promise<string>(resolve => { release = () => resolve('painted'); });
  startPainting(game);
  await vi.advanceTimersByTimeAsync(1700);
  const first = beforeDeadline(game, layer);
  const resized = beforeDeadline(game, layer);
  await vi.advanceTimersByTimeAsync(PAINT_LIMIT - 1700);
  expect(game.dataset.plain).toBe('');
  release();
  expect(await first).toBeUndefined();
  expect(await resized).toBeUndefined();
  finishPainting(game);
  expect(await beforeDeadline(game, Promise.reject(new Error('offline')))).toBeUndefined();
  finishPainting(game);
  expect(await beforeDeadline(game, layer)).toBe('painted');
  finishPainting(game);
  expect(vi.getTimerCount()).toBe(0);
});
