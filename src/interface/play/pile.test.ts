import { expect, it } from 'vitest';
import { folds, topCard, type PileState } from './pile';

const rest: PileState = { table: true, opened: false, picked: false, staged: false, thinking: false, armed: false, choice: false, ended: false };
it.each<[string, Partial<PileState>, boolean]>([
  ['nothing is chosen in your turn', {}, false],
  ['a piece is chosen', { picked: true }, true],
  ['a move waits for End turn', { staged: true }, true],
  ['the rival plays', { thinking: true }, true],
  ['a card is chosen', { armed: true }, false],
  ['a card is chosen, then its piece', { armed: true, picked: true }, false],
  ['a second card after a free one', { armed: true, staged: true }, false],
  ['you opened the pile while a move waits', { staged: true, opened: true }, false],
  ['a choice needs the whole wood', { staged: true, choice: true }, false],
  ['the match is over', { thinking: true, ended: true }, false],
  ['a screen without the table', { picked: true, table: false }, false],
])('%s', (_, state, folded) => expect(folds({ ...rest, ...state })).toBe(folded));

it('the top card of the pile is one that you can play', () => {
  const card = (ready: boolean, spent = false) => ({ ready, spent });
  expect(topCard([card(false), card(true), card(true)])).toBe(1);
  expect(topCard([card(false, true), card(false), card(false)])).toBe(1);
  expect(topCard([card(false, true)])).toBe(-1);
});
