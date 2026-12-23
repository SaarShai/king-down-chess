import { expect, it } from 'vitest';
import { Game } from '../../../game';
import { FIRST_DEAL } from '../../../first-deal';
import { backRank } from './army';

it('the first match keeps the order and the two pieces the player met in practice', () => {
  const game = new Game(FIRST_DEAL);
  const rank = backRank(game);
  expect(rank.map(p => p.name)).toEqual(['queen', 'rook', 'knight', 'archer', 'king', 'bishop', 'bishop', 'beast']);
  expect(rank.filter(p => p.familiar).map(p => p.file)).toEqual(['archer-w', 'beast-w']);
  expect(game.history).toHaveLength(0);
});
