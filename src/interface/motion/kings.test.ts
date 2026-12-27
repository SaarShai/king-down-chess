import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { alarmActs, answerActs, coinOf, crownOf, DROP, facePath, FALLS, leanActs, over, winceActs, wayRound, type Act, lies } from './kings';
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

it('a painted movement says when the coin leaves and from where, and it never leaves outside of the board', () => {
  // x of the middle of the square, its width, squares to the side; the board is 0 to 390.
  expect(lies(180, 45, -1, 0, 390)).toBe(135); expect(lies(30, 45, -1, 0, 390)).toBe(22.5); expect(lies(360, 45, 1, 0, 390)).toBe(367.5);
  const source = readFileSync(new URL('./kings.ts', import.meta.url), 'utf8');
  expect(source).toContain('wait: medal?.wait ?? FALLS * (fast() ? .5 : 1)'); // without one: as before
});

it('no coin flies over the face of the winner, whichever king gets it', () => {
  // A square is 38 art pixels wide and 32 high here, and the winner stands beside the one who lies low on the floor.
  for (const side of [1, -1]) for (const [kingX, kingY] of [[-160, 170], [-160, -190], [150, 170], [-20, -200], [-20, 180]]) {
    const dx = -kingX + side * 24, dy = -kingY + 25, face = { left: -kingX - 14, right: -kingX + 14, top: -kingY - 6, bottom: -kingY + 16 }, way = wayRound(dx, dy, face);
    expect(over(way, face), `${side} ${kingX} ${kingY}`).toBe(0); expect(way).toHaveLength(facePath(dx, dy).length); expect(way.at(-1)).toMatchObject({ x: 0, y: 0 });
  }
  // Others stand round him: their faces are spared where a way does it, and never at the cost of his.
  let free = 0, met = 0;
  for (const side of [1, -1]) for (const [kingX, kingY] of [[-160, 170], [-160, -190], [150, 170], [-20, -200], [-20, 180], [-100, 120], [-60, -90]]) for (const crowd of [[[1, 0]], [[1, 0], [1, 1], [0, 1]], [[1, 0], [1, -1], [0, -1]]]) {
    const dx = -kingX + side * 24, dy = -kingY + 25, face = { left: -kingX - 14, right: -kingX + 14, top: -kingY - 6, bottom: -kingY + 16 };
    const others = crowd.map(([x, y]) => ({ left: -kingX + side * x * 38 - 5, right: -kingX + side * x * 38 + 5, top: -kingY + y * 32 - 3, bottom: -kingY + y * 32 + 12 })), way = wayRound(dx, dy, face, undefined, others), meets = (path: typeof way) => others.reduce((sum, other) => sum + over(path, other), 0);
    expect(over(way, face)).toBe(0); expect(meets(way)).toBeLessThanOrEqual(meets(wayRound(dx, dy, face))); met += meets(wayRound(dx, dy, face)); free += meets(way);
  }
  expect(free).toBeLessThan(met / 2);
  // Nobody in the way: the way of every coin.
  expect(wayRound(-120, 210, { left: 0, right: 0, top: 900, bottom: 910 })).toEqual(facePath(-120, 210));
});
