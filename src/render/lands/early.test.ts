import { afterEach, expect, it, vi } from 'vitest';
import { loadSword } from './sword';
import { openPainting, readyPainting, type Painting } from './painted';
import { startPainting, finishPainting, matchFit, paintingFailed } from './fit';
import { firstPainting, prepareTable, tablePictures, warmTable } from './early';

vi.mock('../onepixel/load', () => ({ gridStyle: vi.fn() }));
vi.mock('./sword', () => ({ loadSword: vi.fn(async () => {}) }));
vi.mock('./giant', () => ({ loadGiant: async () => {} }));
vi.mock('./pick', () => ({ landAsked: () => 'rival', ownLand: () => undefined, landOf: () => 'shadow' }));
vi.mock('./painted', () => ({ hasPainting: () => true, readyPainting: vi.fn(async () => []), openPainting: vi.fn(async () => ({ name: 'shadow' })) }));
vi.mock('../../interface/play/window-size', () => ({ windowSize: () => [718, 937] }));

function tablet() {
  vi.useFakeTimers();
  vi.stubGlobal('location', { search: '' });
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('devicePixelRatio', 2);
  vi.stubGlobal('document', { documentElement: { hasAttribute: (key: string) => key === 'data-kingdown-site' } });
  vi.clearAllMocks();
  return { isConnected: true, dataset: { rival: 'shadow' }, style: { visibility: 'hidden' }, matches: () => false } as unknown as HTMLElement;
}
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it.each([{ saveData: true }, { effectiveType: '3g' }, { downlink: 1.5 }])('reserves the line for Play on %j', async connection => {
  const game = tablet();
  vi.stubGlobal('navigator', { connection });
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

it('fits an already prepared table on a delayed mount only while still hidden', async () => {
  const game = tablet(), fit = matchFit(718, 937, 2)!;
  startPainting(game, false, prepareTable(game, 'shadow'));
  await vi.advanceTimersByTimeAsync(7349);
  expect(openPainting).toHaveBeenCalledTimes(1);
  expect(game.dataset.plain).toBeUndefined();
  await vi.advanceTimersByTimeAsync(1);
  expect(game.dataset.plain).toBe('');
  expect(await firstPainting(game, 'shadow', fit)).toEqual({ name: 'shadow' });
  expect(await firstPainting(game, 'shadow', { ...fit, wide: true })).toBeUndefined();
  expect(await firstPainting(game, 'shadow', matchFit(390, 664, 2)!)).toBeUndefined();
  game.dataset.rival = 'frost';
  expect(await firstPainting(game, 'shadow', fit)).toBeUndefined();
  game.dataset.rival = 'shadow';
  game.style.visibility = '';
  expect(await firstPainting(game, 'shadow', fit)).toBeUndefined();
  expect(vi.getTimerCount()).toBe(0);
  expect(openPainting).toHaveBeenCalledTimes(1);
  expect(loadSword).toHaveBeenCalledTimes(1);
  finishPainting(game);
});

it('skips late sheet assembly and lets a new match try again', async () => {
  const game = tablet(), fit = matchFit(718, 937, 2)!;
  let release!: () => void;
  vi.mocked(readyPainting).mockReturnValueOnce(new Promise(resolve => { release = () => resolve([]); }));
  startPainting(game, false, prepareTable(game, 'shadow'));
  const pending = firstPainting(game, 'shadow', fit);
  await vi.advanceTimersByTimeAsync(7350);
  expect(await pending).toBeUndefined();
  finishPainting(game);
  release();
  await vi.advanceTimersByTimeAsync(0);
  expect(openPainting).not.toHaveBeenCalled();
  const next = tablet();
  startPainting(next, false, prepareTable(next, 'shadow'));
  expect(await firstPainting(next, 'shadow', fit)).toEqual({ name: 'shadow' });
  expect(openPainting).toHaveBeenCalledTimes(1);
  finishPainting(next);
});

it('does not assemble a table left behind during a download', async () => {
  const game = tablet();
  const prepared = prepareTable(game, 'shadow');
  Object.assign(game, { isConnected: false });
  await prepared;
  expect(openPainting).not.toHaveBeenCalled();
});

it('does no painting work for a retry that inherited the fallback', async () => {
  const game = tablet();
  startPainting(game, true);
  expect(await prepareTable(game, 'shadow')).toBe(false);
  expect(await firstPainting(game, 'shadow', matchFit(718, 937, 2)!)).toBeUndefined();
  expect(loadSword).not.toHaveBeenCalled();
  expect(readyPainting).not.toHaveBeenCalled();
  expect(openPainting).not.toHaveBeenCalled();
  finishPainting(game);
});

it('releases only the affected match on a missing scenery module', async () => {
  const first = tablet(), second = tablet();
  startPainting(first);
  startPainting(second);
  paintingFailed({ closest: () => first } as unknown as HTMLCanvasElement);
  expect(first.dataset.plain).toBe('');
  expect(second.dataset.plain).toBeUndefined();
  expect(vi.getTimerCount()).toBe(1);
  finishPainting(first);
  finishPainting(second);
});

it('reuses the current painting on a retained board without making new sheets', async () => {
  const game = tablet(), fit = matchFit(718, 937, 2)!;
  game.style.visibility = '';
  const current = { name: 'shadow' } as Painting;
  startPainting(game, false, prepareTable(game, 'shadow'));
  expect(await firstPainting(game, 'shadow', fit, current)).toBe(current);
  await vi.advanceTimersByTimeAsync(0);
  expect(openPainting).not.toHaveBeenCalled();
  expect(loadSword).toHaveBeenCalledTimes(1);
  finishPainting(game);
});
