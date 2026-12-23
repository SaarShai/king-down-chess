import { expect, it } from 'vitest';
import { decreeOf } from '../../../interface/play/cast';
import { arc, visibleScars } from './path';

it('opens the Burn painting on a capture and leaves a plain capture alone', () => {
  const move = { from: 18, to: 36, captures: [36] };
  expect(decreeOf({ ...move, power: 'burn' })).toBe('Burn');
  expect(decreeOf(move)).toBeUndefined();
  expect(decreeOf({ ...move, power: 'burn', pass: true })).toBeUndefined();
});

it('the fire starts at the painting and reaches the piece in either orientation', () => {
  for (const x of [-2, 2, 0]) {
    const a = { x, y: 3 }, b = { x: -x, y: -2 };
    expect(arc(a,b,.8,0)).toMatchObject(a);
    expect(arc(a,b,.8,1)).toMatchObject(b);
    expect(arc(a,b,.8,.5).x).toBeGreaterThan(0);
  }
});

it('keeps the burned stone for one reply and erases only the undone cast', () => {
  const first = { square: 36, ply: 17 }, reply = { square: 27, ply: 18 };
  const marks = [first, reply];
  expect(visibleScars(marks, 16)).toEqual([]);
  expect(visibleScars(marks, 17)).toEqual([first]);
  expect(visibleScars(marks, 18)).toEqual(marks);
  expect(visibleScars(marks, 19)).toEqual([reply]);
  expect(visibleScars(marks, 20)).toEqual([]);
});
