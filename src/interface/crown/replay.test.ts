import { expect, it } from 'vitest';
import { Game } from '../../game';
import { recordedMate } from './replay';

it.each([
  ['7k/1R6/8/8/7p/6p1/1P4PP/R5K1 w - - 0 20', 0, 56, 63],
  ['r5k1/1p4pp/6P1/7P/8/8/1r6/7K b - - 0 20', 56, 0, 7],
] as const)('replays the check in %s from either seat without writing a step', (fen, from, to, square) => {
  const game = new Game('RNBQKBNR');
  game.load(game.context.fromFen(fen));
  expect(recordedMate(game, true)).toBeNull();
  game.play(game.legal.find(m => m.from === from && m.to === to)!);
  expect(game.status).toBe('checkmate');
  const saved = structuredClone({ pos: game.pos, history: game.history });
  const win = recordedMate(game, true);
  expect(win).toMatchObject({ square, turns: 20, threats: [{ sq: to, king: square }] });
  expect(win?.army).toContain(to);
  expect(win?.army).not.toContain(square);
  expect(recordedMate(game, false)).toEqual({ ...win, army: [] });
  expect(recordedMate(game, true)).toEqual(win);
  expect({ pos: game.pos, history: game.history }).toEqual(saved);
});

it('never invents a fall for a draw, an unfinished record or a missing king', () => {
  const game = new Game('RNBQKBNR');
  game.playLan(['e2-e4']);
  expect(recordedMate(game, false)).toBeNull();
  game.load(game.context.fromFen('k7/8/1QK5/8/8/8/8/8 w - - 0 22'));
  game.play(game.legal.find(m => m.from === 41 && m.to === 50)!);
  expect(game.status).toBe('stalemate');
  expect(recordedMate(game, false)).toBeNull();
  game.status = 'checkmate';
  game.pos.board[56] = 0;
  expect(recordedMate(game, false)).toBeNull();
});
