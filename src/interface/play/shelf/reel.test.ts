import { describe, expect, it } from 'vitest';
import { cutOf, dailyCut, Reel, type Box } from './reel';

/** A board of 8 x 8 squares of 72 dots, from 71 to 647 across and from 124 to 700 down. */
const square = (file: number, row: number): Box => ({ left: 71 + 72 * file, right: 143 + 72 * file, top: 124 + 72 * row, bottom: 196 + 72 * row }), FLOOR = 700;
const holds = ({ x, y, side }: { x: number; y: number; side: number }, box: Box) => x <= box.left && y <= box.top && x + side >= box.right && y + side >= box.bottom;

describe('the square of the clip', () => {
  it('is the smallest of three that holds the turns, and every dot stays whole', () => {
    const near = [square(3, 3), square(4, 4)], wide = [square(1, 2), square(4, 5)], all = [square(0, 0), square(7, 7)];
    for (const [squares, side] of [[near, 270], [wide, 360], [all, 540]] as const) { const cut = cutOf(squares, squares, FLOOR); expect(cut.side).toBe(side); expect(1080 % side).toBe(0); expect([cut.x, cut.y].every(Number.isInteger)).toBe(true); }
    for (const squares of [near, wide]) for (const box of squares) expect(holds(cutOf(squares, squares, FLOOR), box)).toBe(true);
  });
  it('never goes below the board, where the letters of the files stand, nor beside the screen', () => {
    for (let file = 0; file < 8; file++) for (let row = 0; row < 8; row++) { const box = square(file, row), cut = cutOf([box], [box], FLOOR); expect(cut.y + cut.side).toBeLessThanOrEqual(FLOOR); expect(cut.x).toBeGreaterThanOrEqual(0); expect(cut.x + cut.side).toBeLessThanOrEqual(718); expect(holds(cut, box)).toBe(true); }
  });
  it('holds the last turn when two turns go over the whole board', () => {
    const last = [square(6, 6), square(7, 7)]; for (const box of last) expect(holds(cutOf([square(0, 0), ...last], last, FLOOR), box)).toBe(true);
  });
});

describe('the pictures of the clip', () => {
  const RED = 0xff0000ff, BLUE = 0xffff0000, back = (reel: Reel, at: number) => { const dots = new Uint32Array(reel.side ** 2); reel.lay(at, dots); return [...dots]; };
  it('come back as they were seen, and a still picture is kept once', () => {
    const reel = new Reel(2); for (const dots of [[RED, RED, RED, RED], [RED, RED, RED, RED], [RED, BLUE, RED, RED]]) reel.add(Uint32Array.from(dots));
    expect(reel.pictures[1]).toBe(reel.pictures[0]); expect(reel.inks).toEqual([RED, BLUE]); expect(back(reel, 0)).toEqual([RED, RED, RED, RED]); expect(back(reel, 2)).toEqual([RED, BLUE, RED, RED]);
  });
});

it.each([585, 718])('keeps all 64 squares of a shared Daily at width %i', wide => {
  const cells = Array.from({ length: 64 }, (_, i) => {
    const box = square(i % 8, Math.floor(i / 8));
    const shift = (718 - wide) / 2;
    return { ...box, left: box.left - shift, right: box.right - shift };
  });
  const cut = dailyCut(cells, FLOOR, wide);
  expect(cut.x).toBeGreaterThanOrEqual(0);
  expect(cut.x + cut.side).toBeLessThanOrEqual(wide);
  expect(cells.every(box => holds(cut, box))).toBe(true);
});
