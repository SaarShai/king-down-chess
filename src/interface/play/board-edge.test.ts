import { expect, it } from 'vitest';
import { edgePoints } from './board-edge';

const rect = (left: number, top: number, width: number, height: number) => ({ x: left, y: top, left, top, width, height, right: left + width, bottom: top + height }) as DOMRectReadOnly;

it('the line of the last seconds takes the outer corners of a tilted board, for both sides', () => {
  const board = rect(10, 100, 380, 380), far = [rect(40, 110, 40, 40), rect(320, 110, 40, 40)], near = [rect(340, 430, 48, 48), rect(12, 430, 48, 48)];
  const white = edgePoints(board, [...far, ...near]), black = edgePoints(board, [...near, ...far]);
  expect(white).toBe('30.0,10.0 350.0,10.0 378.0,378.0 2.0,378.0');
  expect(new Set(black.split(' '))).toEqual(new Set(white.split(' ')));
});
