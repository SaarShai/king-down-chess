import { expect, it } from 'vitest';
import { parseSq } from '../../rules/engine';
import { Game } from '../../game';
import { DraftTurn } from './turn';
import { dock, landing } from './drag-preview';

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

it('docks the caption outside the board: above it, then beside it, then at the top of the screen', () => {
  const size = { width: 200, height: 58 };
  const phone = dock({ top: 132, left: 8, right: 382, bottom: 520 }, size, { width: 390, height: 844 });
  expect(phone.side).toBe('above');
  expect(phone.y + size.height).toBeLessThanOrEqual(132);
  const desk = dock({ top: 20, left: 80, right: 900, bottom: 880 }, size, { width: 1440, height: 900 });
  expect(desk).toMatchObject({ side: 'beside', x: 1006 });
  expect(dock({ top: 10, left: 0, right: 390, bottom: 400 }, size, { width: 390, height: 844 }).side).toBe('top');
  // The caption never leaves the screen on a narrow phone.
  const edge = dock({ top: 132, left: -40, right: 150, bottom: 520 }, size, { width: 320, height: 568 });
  expect(edge.x - size.width / 2).toBeGreaterThanOrEqual(0);
});
