import { expect, it } from 'vitest';
import { below, facePath, lies, over, wayRound, type Part } from './kings';

// The numbers of the page itself (px): a1 and a8 (left, top, width, height), the left edge of h1 and h8, the board from left to right, and the middle of the two kings.
const UNIT = 2, PAGES = {
  tablet: { low: [53.4, 623.5, 76.4, 72.2], high: [88.3, 174.5, 67.7, 58.6], right: [588.2, 562], board: [12, 706.3], kings: [[84, 129], [68, 727]] },
  phone: { low: [20.4, 483.6, 45.1, 42.1], high: [34.9, 213, 41.3, 36.3], right: [335.8, 324.1], board: [2, 388], kings: [[57, 161], [66, 618]] },
};

it.each(Object.entries(PAGES))('from each of the 64 squares, to both kings, the medal never flies over the face of the winner (%s)', (_, { low, high, right, board, kings }) => {
  let straight = 0, seen = 0; const bad: string[] = [];
  // So many squares to the side the captured one lies: beside her at the least, and up to the middle of the next square and more.
  for (const away of [.62, .8, 1, 1.4]) for (let sq = 0; sq < 64; sq++) for (const [kingX, kingY] of kings) for (const side of [1, -1]) {
    const row = (sq >> 3) / 7, at = (i: number) => low[i] + (high[i] - low[i]) * row, wide = at(2), tall = at(3), top = at(1);
    const middle = at(0) + (sq & 7) / 7 * (right[0] + (right[1] - right[0]) * row - at(0)) + wide / 2;
    const face = { left: middle - .36 * wide, right: middle + .36 * wide, top: top - .2 * tall, bottom: top + .5 * tall };
    const lying = { x: lies(middle, wide, side * away, board[0], board[1]), y: top + .78 * tall }, from = below(lying, face, UNIT);
    const part: Part = { left: (face.left - kingX) / UNIT, right: (face.right - kingX) / UNIT, top: (face.top - kingY) / UNIT, bottom: (face.bottom - kingY) / UNIT };
    const way = (point: typeof from) => [Math.round((point.x - kingX) / UNIT), Math.round((point.y - kingY) / UNIT)] as const, flies = wayRound(...way(from), part);
    seen++; straight += Number(over(facePath(...way(lying)), part) > 0);
    if (over(flies, part)) bad.push(`${'abcdefgh'[sq & 7]}${(sq >> 3) + 1} ${side} ${away} ${kingY}`);
    expect(flies).toHaveLength(facePath(1, 1).length); expect(flies.at(-1)).toMatchObject({ x: 0, y: 0 });
  }
  expect(bad).toEqual([]); expect(seen).toBe(1024); expect(straight).toBeGreaterThan(100); // the way of every coin does cross it
});

it('the medal leaves lower only where the winner stands over it', () => {
  const face = { left: 100, right: 150, top: 80, bottom: 130 };
  expect(below({ x: 200, y: 140 }, face, 2)).toEqual({ x: 200, y: 140 });
  expect(below({ x: 125, y: 140 }, face, 2)).toEqual({ x: 125, y: 154 });
  expect(below({ x: 125, y: 170 }, face, 2)).toEqual({ x: 125, y: 170 });
});
