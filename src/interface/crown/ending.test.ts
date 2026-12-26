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
vi.mock('../play/fx', () => ({
  pulse: vi.fn(), sound: vi.fn(), reducedMotion: vi.fn(() => false),
  later(ms: number, action: () => void) {
    const id = setTimeout(action, ms);
    return { cancel: () => clearTimeout(id), finish: action };
  },
}));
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

it('can skip before the very first camera frame without mounting it later', async () => {
  const { showMate, afterLayout } = await import('./ending');
  const { followCheck } = await import('./camera');
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => setTimeout(fn, 16));
  const { screen, skip } = play(showMate);
  const button = new Stage();
  afterLayout(button as unknown as HTMLElement, button.focus);
  expect(screen.dataset.finale).toBeUndefined();
  const tap = new Event('click', { cancelable: true });
  screen.dispatchEvent(tap);
  button.remove();
  await vi.dynamicImportSettled();
  vi.runAllTimers();
  expect(tap.defaultPrevented).toBe(true);
  expect(skip).toHaveBeenCalledOnce();
  expect(followCheck).not.toHaveBeenCalled();
  expect(screen.dataset.finale).toBeUndefined();
  expect(button.focus).not.toHaveBeenCalled();
  expect(getEventListeners(screen, 'click')).toHaveLength(0);
});

it('checks that a staged mate still stands in the idle slice and ignores a hidden game', async () => {
  const { prepareMate } = await import('./ending');
  let idle!: () => void;
  vi.stubGlobal('requestIdleCallback', (fn: () => void) => { idle = fn; });
  let staged = true;
  const stillMated = vi.fn(() => staged);
  prepareMate(stillMated);
  expect(stillMated).not.toHaveBeenCalled();
  staged = false;
  idle();
  expect(stillMated).toHaveReturnedWith(false);
  prepareMate(stillMated);
  Object.assign(document, { hidden: true });
  idle();
  expect(stillMated).toHaveBeenCalledOnce();
});

it.each([true, false])('warms a lesson only after the film leaves and while its offer remains (%s)', async here => {
  const { afterFall } = await import('./ending');
  let changed!: () => void;
  const observe = vi.fn(), disconnect = vi.fn(), load = vi.fn();
  vi.stubGlobal('MutationObserver', class {
    constructor(callback: () => void) { changed = callback; }
    observe = observe;
    disconnect = disconnect;
  });
  const screen = new Stage(), offer = new Stage();
  screen.dataset.finale = 'play';
  afterFall(screen as unknown as HTMLElement, offer as unknown as HTMLElement, load);
  expect(observe).toHaveBeenCalledWith(screen, { attributes: true, attributeFilter: ['data-finale'] });
  screen.dataset.finale = 'land';
  changed();
  expect(load).not.toHaveBeenCalled();
  if (!here) offer.remove();
  delete screen.dataset.finale;
  changed();
  expect(disconnect).toHaveBeenCalledOnce();
  expect(load).toHaveBeenCalledTimes(here ? 1 : 0);
});

it('spreads the result over three beats and cancels any work after a skip', async () => {
  const { behindPortrait } = await import('./ending');
  const steps: number[] = [];
  const run = () => behindPortrait(() => steps.push(1), () => steps.push(2), () => steps.push(3));
  const cues = run();
  vi.advanceTimersByTime(220);
  expect(steps).toEqual([1]);
  cues.forEach(cue => cue.cancel());
  vi.runAllTimers();
  expect(steps).toEqual([1]);
  run();
  vi.advanceTimersByTime(296);
  expect(steps).toEqual([1, 1, 2]);
  vi.advanceTimersByTime(64);
  expect(steps).toEqual([1, 1, 2, 3]);
});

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

it('returns a full review to the timeline once and leaves the first real ending at full length', async () => {
  const { replayMate, showMate } = await import('./ending');
  const screen = new Stage() as unknown as HTMLElement;
  const scene = { screen, board: screen, square: 63, army: [], cells: [], won: true,
    king: 'Frost' as const, winner: 'king-flame-w', dark: true, plain: false, fast: false };
  const review = { kneel: vi.fn(), land: vi.fn(), done: vi.fn() };
  const stop = replayMate(scene, review);
  await vi.dynamicImportSettled();
  vi.advanceTimersByTime(1039);
  expect(review.kneel).not.toHaveBeenCalled();
  vi.advanceTimersByTime(3440);
  expect(review.kneel).toHaveBeenCalledOnce();
  expect(review.land).toHaveBeenCalledOnce();
  expect(review.done).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  stop();
  expect(review.done).toHaveBeenCalledExactlyOnceWith('landed');
  expect(screen.dataset.finale).toBeUndefined();
  const game = play(showMate);
  await vi.dynamicImportSettled();
  game.reveal(true);
  vi.advanceTimersByTime(3600);
  expect(game.screen.dataset.finale).toBe('play');
  vi.runAllTimers();
  const skip = replayMate(scene, review);
  await vi.dynamicImportSettled();
  vi.advanceTimersByTime(400);
  skip();
  expect(review.done).toHaveBeenLastCalledWith('skipped');
  expect(review.kneel).toHaveBeenCalledOnce();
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

it.each([[300, true], [1300, false], [2570, false], [3400, true]])('a Menu tap at %i ms opens it only when the fall scene leaves it in view (%s)', async (ms, opens) => {
  const { showMate } = await import('./ending');
  const { screen, reveal } = play(showMate);
  await vi.dynamicImportSettled();
  vi.advanceTimersByTime(Math.min(ms, 880));
  if (ms > 880) { reveal(true); vi.advanceTimersByTime(ms - 880); }
  expect(screen.dataset.finale).toBeDefined();
  const menu = new Stage();
  menu.closest = ((selector: string) => selector.includes('.play-menu-button') ? menu : null) as Stage['closest'];
  const tap = new Event('click', { cancelable: true });
  Object.defineProperty(tap, 'target', { value: menu });
  screen.dispatchEvent(tap);
  // Hidden behind the scene, the tap only ends the film: it must not open a Menu the player cannot see.
  expect(tap.defaultPrevented).toBe(!opens);
  expect(screen.dataset.finale).toBeUndefined();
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
