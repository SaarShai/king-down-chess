import { expect, it } from 'vitest';
import { Game } from '../../game';
import { A, M, O, S, sqName } from '../../rules/engine';
import { armyGroups, nextOrigin } from './piece-finder';

it('lists the new pieces for the seat, from near to far and left to right, with one key for duplicates', () => {
  const context = new Game('RNBQKBNR').context;
  const { board } = context.fromFen('ka1o2ma/s7/8/8/8/6S1/1P6/A1M1KA1O w - - 0 1');
  const white = armyGroups(board, 0), black = armyGroups(board, 1);
  expect([...white.keys()]).toEqual([A, M, O, S]);
  expect([...black.keys()]).toEqual([A, M, O, S]);
  expect(white.get(A)!.map(sqName)).toEqual(['a1', 'f1']);
  expect(black.get(A)!.map(sqName)).toEqual(['h8', 'b8']);
});

it('selects only the named origins even when a friendly piece is a legal target', () => {
  // The Ogre can push a friendly Archer. Its key must only find the Archer.
  const game = new Game('RNBQKBNR');
  game.load(game.context.fromFen('7k/8/8/8/8/8/1OA5/K7 w - - 0 1'));
  expect(game.context.legalMoves(game.pos).some(m => m.from === 9 && m.shove?.from === 10)).toBe(true);
  const hits = armyGroups(game.pos.board, 0).get(A)!;
  expect(nextOrigin(hits, 9)).toBe(10);
  expect(nextOrigin(hits, 10)).toBeNull();
  expect(nextOrigin([], 9)).toBeNull();
  expect(nextOrigin([12, 40], null)).toBe(12);
  expect(nextOrigin([12, 40], 12)).toBe(40);
  expect(nextOrigin([12, 40], 40)).toBe(12);
});

it('keeps the opening portrait order after a reload even if the first piece has moved', () => {
  const context = new Game('RNBQKBNR').context;
  const open = context.fromFen('7k/8/8/8/8/8/8/AM4OK w - - 0 1');
  const now = context.fromFen('7k/8/8/8/8/8/A7/1M4OK w - - 0 1');
  const groups = armyGroups(now.board, 0, open.board);
  expect([...groups.keys()]).toEqual([A, M, O]);
  expect(groups.get(A)!.map(sqName)).toEqual(['a2']);
});
