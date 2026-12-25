import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { alarmActs, answerActs, coinOf, crownOf, DROP, facePath, FALLS, leanActs, winceActs, type Act } from './kings';
import { DOWN_MS } from '../../render/pixel/cast/meet';
import { POSE, STEP, TIMES } from './times';

const pixels = (width: number, height: number, at: (x: number, y: number) => number[]) =>
  ({ width, height, data: new Uint8ClampedArray(Array.from({ length: width * height }, (_, i) => at(i % width, Math.floor(i / width))).flat()) });

it('a coin starts over its square, ends at the king and stands on whole art pixels', () => {
  for (const [dx, dy] of [[-120, 210], [35, -300], [0, 12]]) {
    const path = facePath(dx, dy);
    expect(path[0]).toEqual({ x: dx, y: dy - 4 });
    expect(path.at(-1)).toMatchObject({ x: 0, y: 0 });
    for (const { x, y } of path) { expect(Number.isInteger(x)).toBe(true); expect(Number.isInteger(y)).toBe(true); }
  }
});

it('the coin, its fall and the answer of the king fit the table of times', () => {
  const flight = facePath(40, 200).length * STEP, answer = answerActs(9).length * POSE;
  expect(flight + Math.max(answer, DROP.length * STEP)).toBeLessThanOrEqual(TIMES.spoils.pixel);
  for (const away of [1, -1]) expect(winceActs(away).length * POSE).toBeLessThanOrEqual(TIMES.wince.pixel);
  for (const acts of [alarmActs(9), leanActs(1), leanActs(-1)]) expect(acts.length * POSE).toBeLessThanOrEqual(TIMES.alarm.pixel);
});

it('the crown keeps to the room over the king', () => {
  const highest = (acts: Act[]) => Math.max(...acts.map(({ y = 0, cy = 0 }) => -y - cy));
  for (const room of [2, 3, 4, 20]) { expect(highest(answerActs(room))).toBeLessThanOrEqual(room); expect(highest(alarmActs(room))).toBeLessThanOrEqual(room + 1); }
  expect(highest(answerActs(20))).toBe(5);
});

it('takes the crown from the two pictures of a king', () => {
  const bare = pixels(3, 2, (_, y) => y ? [90, 60, 40, 255] : [0, 0, 0, 0]), full = pixels(3, 2, (x, y) => y ? [90, 60, 40, 255] : x === 1 ? [250, 200, 90, 255] : [0, 0, 0, 0]);
  const crown = crownOf(full, bare);
  expect([...crown.slice(4, 8)]).toEqual([250, 200, 90, 255]);
  expect(crown.filter((v, i) => i % 4 === 3 && v)).toHaveLength(1);
});

it('two living figures: the coin waits for the fall, and nothing of it is seen before', () => {
  expect(FALLS).toBeGreaterThan(300); expect(FALLS).toBeLessThan(DOWN_MS);
  const source = readFileSync(new URL('./kings.ts', import.meta.url), 'utf8');
  expect(source).toContain("visibility: wait ? 'hidden' : ''");
  expect(source.match(/poses\((?:node|spark), shown\(/g)).toHaveLength(3);
});

it('strikes the coin with the head of the piece in its middle', () => {
  // A figure whose head stands left of the middle of its picture, under empty rows.
  const coin = coinOf(pixels(52, 50, (x, y) => y > 5 && x > 8 && x < 20 ? [200, 0, 0, 255] : [0, 0, 0, 0]), false), at = (x: number, y: number) => [...coin.slice((y * 36 + x) * 4, (y * 36 + x) * 4 + 3)];
  expect(at(18, 18)).toEqual([200, 0, 0]);
  expect(coin[3]).toBe(0);
  expect(at(18, 35)).toEqual([0x33, 0x17, 0x0e]);
});
