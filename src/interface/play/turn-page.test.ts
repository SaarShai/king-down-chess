import { expect, it } from 'vitest';
import { Game } from '../../game';
import { parseSq } from '../../rules/engine';
import { DraftTurn } from './turn';
import { turnRows } from './turn-page';

it('shows the piece that would be captured, then clears the page on Undo', () => {
  const game = new Game('RNBQKBNR');
  game.load(game.context.fromFen('7k/8/8/4p3/8/5N2/8/K7 w - - 0 1'));
  const turn = new DraftTurn(game);
  turn.stage(turn.at(parseSq('f3'), parseSq('e5'))[0]);
  expect(turnRows(turn)).toMatchObject([{ name: 'Knight', route: 'f3 × e5', victim: 'Pawn' }]);
  turn.undo();
  expect(turnRows(turn)).toBeUndefined();
  expect(game.history).toHaveLength(0);
});
