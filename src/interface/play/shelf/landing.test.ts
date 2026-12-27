import { expect, test } from 'vitest';
import { BADGES, type Badge } from '../../../match/badges';
import { held, lean, lengthOf, pose, ROWS } from './landing';

const ALL = Object.keys(BADGES) as Badge[], RADIUS = 158;
test('Every statue falls from above the picture, meets the shelf once, tips less each time and stands still', () => {
  expect([...ROWS].sort()).toEqual([...ALL].sort());
  for (const badge of ALL) {
    const end = lengthOf(badge), hit = Array.from({ length: end + 1 }, (_, k) => k).find(k => k > 5 && pose(badge, k, RADIUS).gap === 0)!; expect(hit).toBeGreaterThan(30); expect(hit).toBeLessThan(45);
    expect(pose(badge, 0, RADIUS).y).toBeLessThan(40); // the foot is still above the arch
    expect(pose(badge, 0, RADIUS, 71).y).toBeLessThan(40 - 71); expect(pose(badge, hit, RADIUS, 71)).toEqual(pose(badge, hit, RADIUS)); // from higher up on a phone, in the same time
    let last = Infinity; for (let k = 10; k <= end; k++) { const { gap, y } = pose(badge, k, RADIUS); expect(gap).toBeLessThanOrEqual(last); expect(gap).toBeGreaterThanOrEqual(0); expect(Number.isInteger(y)).toBe(true); last = gap; }
    const far = (from: number, to: number) => Math.max(...Array.from({ length: to - from }, (_, i) => Math.abs(lean(badge, from + i)))); expect(far(0, hit)).toBeGreaterThan(far(hit + 7, hit + 22)); expect(far(hit + 7, hit + 22)).toBeGreaterThan(far(hit + 26, end)); expect(lean(badge, end)).toBe(0); expect(lean(badge, end - 20)).toBe(0);
  }
});
test('The film shows each picture for one tick or two, in order, up to the last one', () => {
  for (const badge of ALL) { let before = 0; for (let tick = 0; tick <= lengthOf(badge) + 40; tick++) { const k = held(badge, tick); expect(k).toBeGreaterThanOrEqual(before); expect(k).toBeLessThanOrEqual(tick); if (tick > 12 && tick <= lengthOf(badge)) expect(tick - k).toBeLessThan(2); before = k; } expect(before).toBe(lengthOf(badge)); }
});
