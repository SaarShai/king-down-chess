import { expect, it } from 'vitest';
import { wall } from './wall';

it('uses the original second shot and its trap without consuming the retry', () => {
  const shot = wall(), { game } = shot;
  const original = game.pos.board.slice();
  expect(game.playLan(['Rh1xh6'])).toBe(1);
  expect(shot.finish()).toMatch(/pawn on g7 captures the rook/i);
  expect(game.history).toHaveLength(0);
  expect(game.pos.board).toEqual(original);
  expect(game.playLan(['Af4*h6'])).toBe(1);
  expect(shot.finish()).toBe('');
  expect(game.status).toBe('checkmate');
});
