import { expect, it } from 'vitest';
import { piece, R, K, G } from '../../rules/engine';
import { checkPath, survivors } from './check';

it('connects a checker and its king on ranks of different projected widths', () => {
  const from = { left: 100, top: 100, width: 80, height: 80 } as DOMRect;
  const to = { left: 300, top: 180, width: 60, height: 60 } as DOMRect;
  const line = checkPath(from, to, false), lob = checkPath(from, to, true);
  expect(line[0]).toEqual({ x: 140, y: 165 });
  expect(line.at(-1)).toEqual({ x: 330, y: 223.5 });
  expect(lob[0]).toEqual(line[0]);
  expect(lob[6].x).toBeLessThan(line[6].x);
  expect(lob.at(-1)).toEqual(line.at(-1));
});

it('lights only the surviving pieces of the winning army', () => {
  const board = new Uint8Array(64);
  board[0] = piece(R, 0);
  board[7] = piece(K, 0);
  board[20] = piece(G, 1);
  board[57] = piece(K, 1);
  expect(survivors({ board, turn: 0 })).toEqual([20, 57]);
  expect(survivors({ board, turn: 1 })).toEqual([0, 7]);
});
