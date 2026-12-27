import { expect, it } from 'vitest';
import { missingChessRule } from './chess-rule';

it('tells a chess player what King Down does not have, on the King and the Pawn page only', () => {
  expect(missingChessRule('piece/K')).toBe('No castling in King Down.');
  expect(missingChessRule('piece/P')).toBe('No en passant in King Down.');
  for (const id of ['piece/R', 'piece/A', 'power/March', 'card/March']) expect(missingChessRule(id)).toBe('');
});
it('says nothing in a Classic match, which has both', () => {
  for (const id of ['piece/K', 'piece/P']) expect(missingChessRule(id, true)).toBe('');
});
