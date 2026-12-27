import { expect, it } from 'vitest';
import { wall } from './wall';
import { parseSq } from '../../../rules/engine';

it('uses the original second shot and its trap without consuming the retry', () => {
  const shot = wall(), { game } = shot;
  expect(shot.prompt).toBe('Mate in 1. Shoot 2 diagonally forward.');
  expect(shot.archer).toBe(parseSq('f4'));
  expect(shot.helmets).toEqual(['g5', 'h6'].map(parseSq));
  const original = game.pos.board.slice();
  expect(game.playLan(['Rh1xh6'])).toBe(1);
  expect(shot.finish()).toBe('Not this move.');
  expect(game.history).toHaveLength(0);
  expect(game.pos.board).toEqual(original);
  expect(game.playLan(['Af4*h6'])).toBe(1);
  expect(shot.finish()).toBe('');
  expect(game.status).toBe('checkmate');
});
