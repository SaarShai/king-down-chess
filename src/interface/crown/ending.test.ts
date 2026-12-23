import { getEventListeners } from 'node:events';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { sound } from '../play/fx';
import { playEndingCue } from '../../render/sfx';

// Use the real timeline, event listeners and teardown with a small stage in place of painted art.
class Stage extends EventTarget {
  dataset: Record<string, string> = {};
  style: Record<string, string> = {};
  isConnected = true;
  closest() { return null; }
  hasAttribute() { return false; }
  setAttribute() {}
  remove() { this.isConnected = false; }
  append() {}
  focus = vi.fn();
  cancel = vi.fn();
  getAnimations() { return [{ cancel: this.cancel }]; }
  querySelector() { return this; }
  get lastElementChild() { return this; }
  animate() { return { cancel: vi.fn() }; }
}
vi.mock('../play/fx', () => ({ pulse: vi.fn(), sound: vi.fn(), reducedMotion: vi.fn(() => false) }));
vi.mock('./camera', () => ({ layer: () => new Stage(), followCheck: vi.fn() }));
vi.mock('./swell', () => ({ prepareSwell: async () => {} }));
vi.mock('../../render/sfx', () => ({ playEndingCue: vi.fn() }));
vi.mock('./fall', async () => ({
  fallScene: vi.fn(), returnLight: vi.fn(), fallScore: (await import('./score')).fallScore,
  settle: (_root: Stage, _card: Stage, _plate: Stage, ms: number, done: () => void) => setTimeout(done, ms),
}));
vi.mock('./crest', () => ({
  crownResult: vi.fn(),
  trophy: () => ({ prize: new Stage(), jewel: new Stage(), plate: new Stage() }),
}));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('Element', Stage);
  vi.stubGlobal('document', new EventTarget());
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout }));
  vi.stubGlobal('matchMedia', () => new EventTarget());
  vi.stubGlobal('innerWidth', 375);
  vi.stubGlobal('innerHeight', 812);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  vi.resetModules();
});

function play(showMate: typeof import('./ending').showMate, won = true) {
  const screen = new Stage(), skip = vi.fn();
  const body = screen as unknown as HTMLElement;
  const reveal = showMate({ screen: body, board: body, square: 63, army: [], cells: [], won, skip,
    king: 'Frost', winner: 'king-flame-w', dark: true, plain: false, fast: false });
  return { screen, skip, reveal };
}

it('shortens the second full ending in the same visit, including the return to the board', async () => {
  const { showMate } = await import('./ending');
  const first = play(showMate);
  await vi.dynamicImportSettled();
  first.reveal(true);
  vi.advanceTimersByTime(3600);
  expect(first.screen.dataset.finale).toBe('play');
  vi.advanceTimersByTime(1140);
  expect(first.screen.dataset.finale).toBeUndefined();
  expect(getEventListeners(first.screen, 'click')).toHaveLength(0);
  const second = play(showMate);
  await vi.dynamicImportSettled();
  second.reveal(true);
  vi.advanceTimersByTime(3000);
  expect(second.screen.dataset.finale).toBe('play');
  vi.advanceTimersByTime(600);
  expect(second.screen.dataset.finale).toBeUndefined();
  expect(second.skip).not.toHaveBeenCalled();
  expect(getEventListeners(second.screen, 'click')).toHaveLength(0);
  expect(vi.getTimerCount()).toBe(0);
});

it.each([1, 420, 810, 1300, 2250, 2570, 3370, 4400])('a tap at %i ms ends the film and cancels later sounds', async ms => {
  const { showMate } = await import('./ending');
  const { screen, skip, reveal } = play(showMate);
  await vi.dynamicImportSettled();
  if (ms >= 880) {
    vi.advanceTimersByTime(880);
    reveal(true);
    vi.advanceTimersByTime(ms - 880);
  } else vi.advanceTimersByTime(ms);
  expect(screen.dataset.finale).toBeDefined();
  const tap = new Event('click', { cancelable: true });
  const count = vi.mocked(sound).mock.calls.length;
  const notes = vi.mocked(playEndingCue).mock.calls.length;
  expect(notes).toBe(ms >= 3370 ? 2 : ms >= 2250 ? 1 : 0);
  screen.dispatchEvent(tap);
  expect(tap.defaultPrevented).toBe(true);
  expect(screen.dataset.finale).toBeUndefined();
  expect(skip).toHaveBeenCalledTimes(ms < 880 ? 1 : 0);
  expect(screen.focus).toHaveBeenCalledTimes(ms < 880 ? 0 : 1);
  expect(getEventListeners(screen, 'click')).toHaveLength(0);
  expect(screen.dispatchEvent(new Event('click', { cancelable: true }))).toBe(true);
  vi.runAllTimers();
  expect(sound).toHaveBeenCalledTimes(count);
  expect(playEndingCue).toHaveBeenCalledTimes(notes);
  expect(vi.getTimerCount()).toBe(0);
});

it('a tap beside a still board ends the hold once, and releases the next tap', async () => {
  const { skipHold } = await import('./ending');
  const screen = new Stage(), show = vi.fn(() => hold.cancel());
  const hold = skipHold(screen as unknown as HTMLElement, show);
  const press = () => screen.dispatchEvent(new Event('click', { cancelable: true }));
  expect(press()).toBe(false);
  expect(press()).toBe(true);
  expect(show).toHaveBeenCalledOnce();
  expect(screen.cancel).toHaveBeenCalledOnce();
});
