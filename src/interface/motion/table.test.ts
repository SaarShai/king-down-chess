import { expect, it } from 'vitest';
import { grey, holesOf, without } from './past';
import { between, GROW, SHRINK } from './ways';

const area = (path: string) => [...path.matchAll(/h([\d.]+)v([\d.]+)h/g)].reduce((sum, [, w, h]) => sum + +w * +h, 0);

it('the grey spreads from the scroll over the whole glass, and leaves it again in the same order', () => {
  const at = (part: number, back = false) => area(grey(720, 720, 200, 720, part, 24, back, [])), steps = [0, .25, .5, .75, 1];
  expect(at(0)).toBe(0); expect(at(1)).toBe(720 * 720);
  expect(steps.every((part, i) => !i || at(part) > at(steps[i - 1]))).toBe(true);
  for (const part of steps) expect(at(part) + at(part, true)).toBe(720 * 720);
});
it('the figures of the move keep their colour at every step', () => {
  const holes = holesOf('path(evenodd, "M0 0H718V800H0zM100.5 200h80v94h-80zM300 420h80v94h-80z")');
  expect(holes).toEqual([{ x: 100.5, y: 200, w: 80, h: 94 }, { x: 300, y: 420, w: 80, h: 94 }]);
  // The same path as a browser gives it back, and a figure whose head stands above its square.
  expect(holesOf('path(evenodd, "M 0 0 H 718 V 800 H 0 Z M 100.5 200 h 80 v 94 h -80 Z M 300 420 h 80 v 94 h -80 Z")')).toEqual(holes);
  expect(holesOf('path(evenodd, "M 0 0 H 718 V 800 H 0 Z M 100 200 h 26 v -18 h 48 v 18 h 26 v 100 h -100 Z")')).toEqual([{ x: 100, y: 200, w: 100, h: 100 }, { x: 126, y: 182, w: 48, h: 18 }]);
  expect(area(grey(720, 720, 200, 720, 1, 24, false, holes))).toBeCloseTo(720 * 720 - 2 * 80 * 94);
  expect(without({ x: 0, y: 0, w: 10, h: 10 }, { x: 20, y: 0, w: 5, h: 5 })).toEqual([{ x: 0, y: 0, w: 10, h: 10 }]);
});
it('a panel grows out of the button and goes back into it, on whole art pixels', () => {
  const button = { left: 650, top: 20, width: 44, height: 44 }, page = { left: 150, top: 300, width: 420, height: 330 };
  const boxes = [...GROW, ...SHRINK].map(part => between(button, page, part, 2));
  for (const box of boxes) for (const side of Object.values(box)) expect(side % 2).toBe(0);
  expect(boxes[0].left).toBeGreaterThan(boxes[3].left); expect(SHRINK.length).toBeLessThan(GROW.length);
});
