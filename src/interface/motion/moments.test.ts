import { expect, it } from 'vitest';
import { crownFlight, crownPath, intoSlot } from './crown';
import { LIMIT, POSE, STEP, TIMES } from './times';

it('the crown starts over the head, ends on the plate, and stands on whole art pixels all the way', () => {
  const count = TIMES.crown.pixel / POSE, path = crownPath(12, -240, count);
  expect(path).toHaveLength(count);
  expect(path[0]).toEqual({ x: 12, y: -243 });
  expect(path.at(-1)).toEqual({ x: 0, y: 0 });
  expect(path.every(p => Number.isInteger(p.x) && Number.isInteger(p.y))).toBe(true);
});

it('keeps the crown on the screen, and drops it behind the plate of a short phone', () => {
  expect(Math.min(...crownPath(0, -240, 15, 2).map(pose => pose.y!))).toBe(-242);
  const path = intoSlot(crownPath(0, -240, 15));
  // Every part that is under the edge of the plate is cut away, and the last pose shows less than a third.
  for (const { y, cut } of path) expect(cut![2]).toBe(Math.max(0, 3 + y!));
  expect(21 - path.at(-1)!.cut![2]).toBeLessThan(7);
});

it('the slow crown starts on the head, ends on the plate, stands on whole art pixels and is over in time', () => {
  for (const [x, y, room] of [[-90, -260, 9], [12, -140, 0]] as const) {
    const path = crownFlight(x, y, room);
    expect(path[0]).toEqual({ x, y });
    expect(path.at(-1)).toEqual({ x: 0, y: 0 });
    for (const pose of path) { expect(Number.isInteger(pose.x)).toBe(true); expect(Number.isInteger(pose.y)).toBe(true); }
    expect(Math.min(...path.map(pose => pose.y!))).toBeGreaterThanOrEqual(y - room);
    expect(path.length * STEP).toBeLessThanOrEqual(LIMIT.moment);
  }
});
