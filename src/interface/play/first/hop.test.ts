import { expect, it } from 'vitest';
import { oneHop } from './hop';

it('reuses One Hop, returns the card on a miss and wins only by jumping the Pawn', () => {
  const { game, puzzle, finish } = oneHop(), from = game.pos;
  expect(puzzle.solutionLans).toEqual(['Qh1-h8!V']);
  expect(game.rules.hands[0]).toEqual(['Vault']);
  for (const move of game.legal) {
    const lan = game.context.toLan(game.pos, move);
    if (lan === puzzle.solutionLans[0]) continue;
    expect(game.playLan([lan])).toBe(1);
    expect(finish(), lan).toBeTruthy();
    expect(game.history).toHaveLength(0);
    expect(game.pos).toBe(from);
  }
  expect(game.playLan([...puzzle.solutionLans])).toBe(1);
  expect(finish()).toBe('');
  expect(game.status).toBe('checkmate');
});
