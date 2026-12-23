import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { settle } from './landing';

const tally = vi.hoisted(() => vi.fn());
vi.mock('../play/fx', () => ({ reducedMotion: () => false, tween: tally }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', { setTimeout });
  vi.stubGlobal('document', { createElement: () => ({ setAttribute() {} }) });
});
afterEach(() => {
  vi.useRealTimers(); vi.unstubAllGlobals(); vi.clearAllMocks();
});

function start(ms: number) {
  const signal = new AbortController();
  const reveal = { cancel: vi.fn() };
  const body = { animate: vi.fn().mockReturnValue(reveal) };
  const title = { offsetWidth: 230, getBoundingClientRect: () => ({ left: 770, top: 154, width: 230, height: 115 }) };
  const count = { textContent: '38', replaceChildren: vi.fn() };
  const card = { querySelector: (selector: string) => selector === '.crown-crest' ? title : body,
    querySelectorAll: () => [count] };
  const root = { dataset: {}, querySelectorAll: () => [] };
  const plate = { offsetWidth: 610, animate: vi.fn(), parentElement: { animate() {} },
    getBoundingClientRect: () => ({ left: 207, top: 230, width: 610, height: 305 }) };
  const end = vi.fn();
  const finish = vi.fn(() => signal.abort());
  tally.mockReturnValue({ finish: end });
  const timer = settle(root as unknown as HTMLElement, card as unknown as HTMLElement, plate as unknown as HTMLElement,
    ms, finish, signal.signal);
  return { reveal, plate, body, end, finish, skip: () => { clearTimeout(timer); signal.abort(); } };
}

it.each([640, 340])('holds the score until the plate clears it and counts in the time left (%i ms)', ms => {
  const { plate, body, finish, end } = start(ms);
  const { duration } = plate.animate.mock.calls[0][1];
  const { delay } = body.animate.mock.calls[0][1];
  expect(delay).toBeGreaterThan(duration * .8);
  vi.advanceTimersByTime(Math.floor(delay) - 1);
  expect(tally).not.toHaveBeenCalled();
  vi.advanceTimersByTime(2);
  expect(tally.mock.calls[0][0] + delay).toBeCloseTo(ms);
  vi.runAllTimers();
  expect(finish).toHaveBeenCalledOnce();
  expect(end).toHaveBeenCalledOnce();
});

it('a skip during travel makes the real score visible immediately and cancels the count', () => {
  const { skip, reveal, finish } = start(640);
  vi.advanceTimersByTime(90);
  skip();
  expect(reveal.cancel).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
  expect(tally).not.toHaveBeenCalled();
  expect(finish).not.toHaveBeenCalled();
});
