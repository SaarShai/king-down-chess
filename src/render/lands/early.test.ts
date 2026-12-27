import { afterEach, expect, it, vi } from 'vitest';
import { loadSword } from './sword';
import { readyPainting } from './painted';
import { startPainting, finishPainting } from './fit';
import { prepareTable, tablePictures, warmTable } from './early';

vi.mock('./sword', () => ({ loadSword: vi.fn(async () => {}) }));
vi.mock('./giant', () => ({ loadGiant: async () => {} }));
vi.mock('./pick', () => ({ landAsked: () => 'rival', ownLand: () => 'mud', landOf: () => 'earth' }));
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

it.each([{ saveData: true }, { effectiveType: '3g' }, { downlink: 1.5 }])('reserves the line for Play on %j', async connection => {
  const game = tablet();
  vi.stubGlobal('navigator', { connection });
  vi.clearAllMocks();
  const seats = { king: 'mud', army: 'w', clock: false, hand: [], theirs: [] };
  warmTable('shadow', seats);
  expect(loadSword).not.toHaveBeenCalled();
  expect(readyPainting).not.toHaveBeenCalled();
  expect(await prepareTable(game, 'shadow')).toBe(true);
  expect(loadSword).toHaveBeenCalledTimes(1);
  expect(readyPainting).toHaveBeenCalledTimes(1);
  vi.stubGlobal('navigator', { connection: { effectiveType: '4g', downlink: 10 } });
  warmTable('shadow', seats);
  expect(readyPainting).toHaveBeenCalledTimes(2);
});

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
