import { expect, it } from 'vitest';
import { parseSq } from '../../rules/engine';
import { Game } from '../../game';
import { DraftTurn } from './turn';
import { landing } from './drag-preview';

it('leaves a push or capture undecided until the choice appears', () => {
  const game = new Game('RNBQKBNR');
  game.load(game.context.fromFen('7k/8/8/4p3/3O4/8/8/K7 w - - 0 1'));
  const turn = new DraftTurn(game), square = parseSq('e5');
  const moves = turn.at(parseSq('d4'), square);
  expect(landing(moves, square, game.pos.board[square]).word).toBe('Choose');
  expect(landing(moves.filter(m => !m.shove), square, game.pos.board[square]))
    .toEqual({ word: 'Capture', target: 'Pawn', square: 'e5' });
  expect(turn.length).toBe(0);
});
