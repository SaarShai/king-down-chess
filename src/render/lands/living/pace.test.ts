import { expect, it } from 'vitest';
import { every, livingAt, mayMove, Pace } from './pace';

const window = { cols: 718, rows: 937, drop: 42, edged: true };
const even = (ms: number) => Array.from({ length: 30 }, () => ms), jumpy = even(16.7).map((ms, i) => i % 3 ? ms : 50);

it('moves only in the window that has drawings for it, with the lower board and its new edge', () => {
  expect(livingAt(window, '?land=on')).toBe(true);
  expect(livingAt(window, '?land=on&living=off')).toBe(false);
  expect(livingAt({ ...window, edged: false }, '')).toBe(false);
  expect(livingAt({ ...window, drop: 0 }, '')).toBe(false);
  expect(livingAt({ cols: 585, rows: 1266, drop: 0, edged: true }, '')).toBe(false);
});

it('stands still with reduced motion, in a hidden page and under an open dialog', () => {
  const seen = { calm: false, hidden: false, dialog: false };
  expect(mayMove(seen)).toBe(true);
  for (const why of ['calm', 'hidden', 'dialog'] as const) expect(mayMove({ ...seen, [why]: true })).toBe(false);
});

it('steps down to half the pictures and then to the still picture when the page stays slow, and never up again', () => {
  const pace = new Pace();
  expect(pace.judge(even(16.7))).toBe(false); // the page by itself
  expect([jumpy, jumpy, jumpy].map(gaps => pace.judge(gaps))).toEqual([false, false, true]);
  expect(pace.level).toBe(1);
  for (let i = 0; i < 20; i++) expect(pace.judge(even(16.7))).toBe(false);
  expect([jumpy, jumpy, jumpy].map(gaps => pace.judge(gaps))).toEqual([false, false, true]);
  expect(pace.level).toBe(2);
  expect(pace.judge(jumpy)).toBe(false);
  expect(['flame', 'sky'].map(land => [0, 1, 2].map(level => every(land as 'flame', level)))).toEqual([[40, 80, 0], [100, 200, 0]]);
});

it('takes one heavy moment for a capture, and an even screen of 30 frames a second for a whole one', () => {
  const pace = new Pace(); pace.judge(even(33.3));
  for (let i = 0; i < 9; i++) expect(pace.judge(even(33.3))).toBe(false);
  for (let i = 0; i < 9; i++) expect(pace.judge(i % 3 ? jumpy.map(ms => ms * 2) : even(33.3))).toBe(false);
  expect(pace.level).toBe(0);
});

it('steps down when a picture takes most of its own time, although the page is even', () => {
  const pace = new Pace(); pace.judge(even(16.7));
  expect([1, 2, 3].map(() => pace.judge(even(16.7), 30, 40))).toEqual([false, false, true]);
  expect([1, 2, 3].map(() => pace.judge(even(16.7), 30, 80))).toEqual([false, false, false]);
});
