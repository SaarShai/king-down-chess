import { expect, it } from 'vitest';
import { Game } from '../../game';
import { POWERS_BALANCED } from '../../rules/rules';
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

it('lists a card that carries a piece under the card name, so Undo still has one line per step', () => {
  const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, kings: [null, null], hands: [['Vault'], []] });
  game.load(game.context.fromFen('7k/8/8/8/8/8/4P3/K4B2 w - - 0 1'));
  const turn = new DraftTurn(game);
  turn.arm('vault');
  const move = turn.armedMoves.find(m => m.from === parseSq('f1') && m.to !== m.from);
  expect(move).toBeDefined();
  turn.stage(move!);
  const rows = turnRows(turn);
  expect(rows).toHaveLength(1);
  expect(rows![0].route).toMatch(/^Bishop f1 → [a-h][1-8]$/);
  expect(rows![0].name).not.toBe('Bishop');
});
