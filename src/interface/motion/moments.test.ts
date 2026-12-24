import { expect, it } from 'vitest';
import { crownPath } from './crown';
import { aimed, fall } from './rivet';
import { POSE, TIMES } from './times';

it('the crown starts over the head, ends on the plate, and stands on whole art pixels all the way', () => {
  const count = TIMES.crown.pixel / POSE, path = crownPath(12, -240, count);
  expect(path).toHaveLength(count);
  expect(path[0]).toEqual({ x: 12, y: -243 });
  expect(path.at(-1)).toEqual({ x: 0, y: 0 });
  expect(path.every(p => Number.isInteger(p.x) && Number.isInteger(p.y))).toBe(true);
});

it('the gem reaches its place on the beam at the set time', () => {
  const from = { x: 200, y: 240 }, to = { x: 351, y: 520 }, at = fall({ ...from, ...aimed(from, to, 504), size: 4, colour: '' }, 504);
  expect(at.x).toBeCloseTo(to.x); expect(at.y).toBeCloseTo(to.y);
});
