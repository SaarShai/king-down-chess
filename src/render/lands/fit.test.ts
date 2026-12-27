import { afterEach, expect, it, vi } from 'vitest';
import { gameLayout } from '../../interface/play/layout';
import { beforeDeadline, finishPainting, fitting, matchFit, startPainting } from './fit';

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

it('keeps the sword between the phone and the tablet and only snaps a large enough board', () => {
  for (const w of [500, 501, 525, 540, 560, 561]) {
    const { board, x, dot, cols, lower } = matchFit(w, 900, 2)!;
    expect(Math.abs(2 * x + cols * dot - w)).toBeLessThanOrEqual(.5);
    expect(board).toBeGreaterThanOrEqual(w <= 500 ? w - 4 : w - Math.round(w * .067));
    expect(lower.y + (cols === 585 ? 1213 : 931) * lower.dot).toBeLessThanOrEqual(900);
  }
  expect(matchFit(768, 960, 2)!.board).toBeGreaterThanOrEqual(697);
});

it('keeps both hands, the crown and the sword clear on a near-square tablet', () => {
  for (const [w, h, minimum] of [[820, 1024, 765], [1024, 1080, 829], [1119, 1119, 868]]) for (const dpr of [1, 1.25, 2, 3]) {
    const { board, dot, y, lower, horizon, cardTrim = 0 } = matchFit(w, h, dpr)!;
    expect(board).toBeGreaterThanOrEqual(minimum);
    expect(y + (175 - horizon) * dot).toBeCloseTo(0);
    expect(lower.y + (151 - cardTrim + 28) * lower.dot).toBeLessThanOrEqual(y + 175 * dot + .01);
    expect((92 - cardTrim) * lower.dot).toBeGreaterThanOrEqual(44);
    expect(y + 720 * dot).toBeLessThan(lower.y + 727 * lower.dot);
    expect(lower.y + 931 * lower.dot).toBeLessThan(h);
  }
});

it('keeps the cover for a slow first painting and cancels the fallback when it arrives', async () => {
  website(); vi.useFakeTimers(); vi.stubGlobal('window', globalThis);
  const game = { isConnected: true, matches: () => false, dataset: {} } as unknown as HTMLElement;
  startPainting(game);
  await vi.advanceTimersByTimeAsync(6000);
  expect(game.dataset.plain).toBeUndefined();
  expect(await beforeDeadline(game, Promise.resolve('painted'))).toBe('painted');
  finishPainting(game);
  await vi.advanceTimersByTimeAsync(2000);
  expect(game.dataset.plain).toBeUndefined();
});

it('uncovers the plain board immediately if the optional painting code cannot load offline', async () => {
  website(); vi.useFakeTimers(); vi.stubGlobal('window', globalThis);
  const game = { isConnected: true, matches: () => false, dataset: {} } as unknown as HTMLElement;
  startPainting(game, false, Promise.resolve(false));
  await vi.advanceTimersByTimeAsync(0);
  expect(game.dataset.plain).toBe('');
  expect(vi.getTimerCount()).toBe(0);
  finishPainting(game);
  delete game.dataset.plain;
  startPainting(game, false, Promise.reject(new Error('offline')));
  finishPainting(game);
  await vi.advanceTimersByTimeAsync(0);
  expect(game.dataset.plain).toBeUndefined();
});

it('shares a bounded fallback across resizes and ignores a late layer', async () => {
  website(); vi.useFakeTimers(); vi.stubGlobal('window', globalThis);
  const game = { isConnected: true, matches: () => false, dataset: {} } as unknown as HTMLElement;
  let release!: () => void;
  const layer = new Promise<string>(resolve => { release = () => resolve('painted'); });
  startPainting(game);
  await vi.advanceTimersByTimeAsync(1700);
  const first = beforeDeadline(game, layer);
  const resized = beforeDeadline(game, layer);
  await vi.advanceTimersByTimeAsync(8000 - 1700);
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

it('keeps Play from here on an expired table even when the view finishes loading', async () => {
  website(); vi.useFakeTimers(); vi.stubGlobal('window', globalThis);
  const retry = { dataset: {} } as unknown as HTMLElement;
  startPainting(retry, true);
  expect(retry.dataset.plain).toBe('');
  expect(await beforeDeadline(retry, Promise.resolve('painted'))).toBeUndefined();
  expect(vi.getTimerCount()).toBe(0);
  finishPainting(retry);
});
