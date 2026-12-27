import { afterEach, expect, it, vi } from 'vitest';
import { loadSword } from './sword';
import { readyPainting } from './painted';
import { startPainting, finishPainting } from './fit';
import { prepareTable, tablePictures } from './early';

vi.mock('./sword', () => ({ loadSword: vi.fn(async () => {}) }));
vi.mock('./giant', () => ({ loadGiant: async () => {} }));
vi.mock('./pick', () => ({ landAsked: () => 'rival', ownLand: () => 'mud' }));
vi.mock('./painted', () => ({ hasPainting: () => true, readyPainting: vi.fn(async () => []) }));
vi.mock('../../interface/play/window-size', () => ({ windowSize: () => [718, 937] }));

function tablet() {
  vi.useFakeTimers();
  vi.stubGlobal('location', { search: '' });
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('devicePixelRatio', 2);
  vi.stubGlobal('document', { documentElement: { hasAttribute: (key: string) => key === 'data-kingdown-site' } });
  return { isConnected: true, dataset: {}, matches: () => false } as unknown as HTMLElement;
}
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it.each(['king', 'board'])('uncovers a timed match on the first failed %s picture after an offline king change', async missing => {
  const game = tablet();
  vi.mocked(missing === 'king' ? loadSword : readyPainting).mockRejectedValueOnce(new Error('offline'));
  startPainting(game, false, prepareTable(game, 'shadow'));
  await vi.advanceTimersByTimeAsync(0);
  expect(game.dataset.plain).toBe('');
  expect(vi.getTimerCount()).toBe(0);
  finishPainting(game);
});

it('ignores a failed tablet request when the phone layout has already replaced it', async () => {
  const game = tablet();
  vi.mocked(loadSword).mockRejectedValueOnce(new Error('offline'));
  startPainting(game, false, prepareTable(game, 'shadow'));
  await tablePictures(game, true, 'shadow');
  await vi.advanceTimersByTimeAsync(0);
  expect(game.dataset.plain).toBeUndefined();
  finishPainting(game);
});
