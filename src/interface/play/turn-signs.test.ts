import { expect, it } from 'vitest';
import { Game } from '../../game';
import { parseSq as sq } from '../../rules/engine';
import { rulesOf } from './saved';
import { DraftTurn } from './turn';
import { lenderOf } from './turn-signs';

const draftOf = (fen: string, hand: string[] = []) => {
  const game = new Game(undefined, rulesOf(hand.length ? 'cards' : 'pieces', [null, null], [hand, hand] as never));
  game.load(game.context.fromFen(fen)); return new DraftTurn(game);
};

it('names the piece that lends its move only when it is certain', () => {
  const draft = draftOf('7k/8/8/8/8/8/2BN4/7K w - - 0 1', ['Control']);
  expect(lenderOf(draft, sq('c2'))).toBeNull(); // no card is chosen
  draft.arm('control');
  expect(lenderOf(draft, null)).toBeNull();
  expect(lenderOf(draft, sq('c2'))).toEqual({ from: sq('d2'), to: sq('c2') });
  // With two lenders there is no line, until the chosen square or the staged move says which one it is.
  const two = draftOf('7k/8/8/8/8/2R5/2BN4/7K w - - 0 1', ['Control']); two.arm('control');
  expect(lenderOf(two, sq('c2'))).toBeNull();
  expect(lenderOf(two, sq('c2'), sq('e4'))).toBeNull(); // the Bishop goes there by itself
  expect(lenderOf(two, sq('c2'), sq('d4'))).toEqual({ from: sq('d2'), to: sq('c2') });
  two.stage(two.at(sq('c2'), sq('d4'))[0]);
  expect(lenderOf(two, null)).toEqual({ from: sq('d2'), to: sq('c2') });
  two.undo(); expect(lenderOf(two, null)).toBeNull();
});

it('an ordinary move has no lender', () => {
  const draft = draftOf('7k/8/8/8/8/8/2BN4/7K w - - 0 1');
  expect(lenderOf(draft, sq('c2'))).toBeNull(); draft.stage(draft.at(sq('c2'), sq('d3'))[0]); expect(lenderOf(draft, null)).toBeNull();
});
