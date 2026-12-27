import { expect, it } from 'vitest';
import { Game } from '../../game';
import { P, typeOf } from '../../rules/engine';
import { pieceLabels } from './piece-names';

it('puts one name on each continuous row of pawns of the same side', () => {
  const ctx = new Game('RNBQKBNR').context;
  const { board } = ctx.fromFen('7k/8/8/8/7p/pp1Pp2p/P2PN3/K7 w - - 0 1');
  const labels = pieceLabels(board, code => typeOf(code) === P ? 'Pawn' : 'Other');
  expect(labels.find(label => label.first === 16)).toEqual({ first: 16, last: 17, side: 1, text: 'Pawns' });
  expect(labels.filter(label => label.text === 'Pawn').map(item => item.first)).toEqual([8, 11, 19, 20, 23, 31]);
  expect(labels.at(-1)?.first).toBe(63);
});

it('breaks a group on the edge of the board', () => {
  const { board } = new Game('RNBQKBNR').context.fromFen('7k/8/8/8/8/P7/7P/K7 w - - 0 1');
  expect(pieceLabels(board, () => 'One').every(item => item.first === item.last)).toBe(true);
});
