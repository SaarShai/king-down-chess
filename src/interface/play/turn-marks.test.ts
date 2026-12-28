import { expect, it } from 'vitest';
import { Game } from '../../game';
import { parseSq } from '../../rules/engine';
import { POWERS_BALANCED } from '../../rules/rules';
import { DraftTurn } from './turn';
import { cardTurn } from './turn-marks';

function table(power = false) {
  const game = new Game('RNBQKBNR', { ...POWERS_BALANCED, markFree: true,
    kings: [power ? { king: 'Frost', power: 'Freeze' } : null, null], hands: [power ? [] : ['Freeze'], []] });
  game.load(game.context.fromFen('7k/7p/8/8/3q4/8/2P5/1K6 w - - 0 1'));
  return new DraftTurn(game);
}
function freeze(turn: DraftTurn) {
  const d4 = parseSq('d4');
  turn.arm('freeze'); turn.stage(turn.at(d4, d4)[0]);
}
function pawn(turn: DraftTurn) { turn.stage(turn.at(parseSq('c2'), parseSq('c3'))[0]); }

it('shows only this turn in order, drops one sign on Undo and returns to history on End turn', () => {
  const turn = table(), card = { card: 'freeze', text: 'd4' };
  expect(cardTurn(turn)).toBeUndefined();
  freeze(turn); expect(cardTurn(turn)).toEqual([card]);
  pawn(turn); expect(cardTurn(turn)).toEqual([card, { piece: 'pawn', text: 'c2→c3' }]);
  turn.undo(); expect(cardTurn(turn)).toEqual([card]);
  pawn(turn); turn.commit();
  expect(cardTurn(turn)).toBeUndefined();
  expect(turn.game.history).toHaveLength(2);
});

it('leaves a piece alone and a King power on their original scrolls', () => {
  const plain = table(), king = table(true);
  pawn(plain); expect(cardTurn(plain)).toBeUndefined();
  freeze(king); pawn(king); expect(cardTurn(king)).toBeUndefined();
});
