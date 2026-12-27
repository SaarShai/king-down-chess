import { expect, it } from 'vitest';
import { sqName } from '../../../rules/engine';
import { oneHop } from './hop';
import { hopOptions } from './hop-routes';
import { DraftTurn } from '../turn';

it('shows both jumps and keeps both available after Undo', () => {
  const { game } = oneHop(), turn = new DraftTurn(game);
  const lines = () => hopOptions(game).map(({ from, over, to }) => [from, over, to].map(sqName)).sort();
  const choices = [['h1', 'b1', 'a1'], ['h1', 'h7', 'h8']];
  expect(lines()).toEqual(choices);
  for (const move of game.legal.filter(m => m.power === 'vault')) {
    turn.stage(move);
    expect(game.history).toHaveLength(0);
    expect(game.status).not.toBe('checkmate');
    turn.undo();
    expect(lines()).toEqual(choices);
  }
});

it('reuses One Hop, returns the card on a miss and wins only by jumping the Pawn', () => {
  const { game, puzzle, finish } = oneHop(), from = game.pos;
  expect(puzzle.solutionLans).toEqual(['Qh1-h8!V']);
  expect(game.rules.hands[0]).toEqual(['Vault']);
  for (const move of game.legal) {
    const lan = game.context.toLan(game.pos, move);
    if (lan === puzzle.solutionLans[0]) continue;
    expect(game.playLan([lan])).toBe(1);
    expect(finish(), lan).toBe('Not this move.');
    expect(game.history).toHaveLength(0);
    expect(game.pos).toBe(from);
  }
  expect(game.playLan([...puzzle.solutionLans])).toBe(1);
  expect(finish()).toBe('');
  expect(game.status).toBe('checkmate');
});
