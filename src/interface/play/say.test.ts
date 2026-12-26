import { expect, it } from 'vitest';
import { Game } from '../../game';
import { M, N, parseSq as sq } from '../../rules/engine';
import { rulesOf } from './saved';
import { foot, matchRule, say, whyMove } from './say';

const rival = 'Shadow King';
it('says one thing in your scroll, and leaves it to your last move at rest', () => {
  expect(say({ moment: 'first', rival })).toEqual({ title: 'Checkmate their king to win', line: 'Tap a piece to see its moves.' });
  expect(say({ moment: 'piece', rival, name: 'Archer', rule: 'It shoots.' })).toEqual({ title: 'Archer', line: 'It shoots.', clip: true });
  for (const moment of ['rest', 'thinking', 'past', 'offer', 'result'] as const) expect(say({ moment, rival })).toBeNull();
});
it('warns only before a real loss', () => {
  expect(say({ moment: 'staged', rival, turn: 'Pawn e2 to e4' })).toEqual({ title: 'Pawn e2 to e4' });
  expect(say({ moment: 'staged', rival, turn: 'Knight captures Pawn', loss: 'Their Knight can capture it here.' })).toEqual({ title: 'Knight captures Pawn', line: 'Their Knight can capture it here.', warn: true });
});
it('names whose turn it is in the foot', () => {
  expect(foot({ moment: 'rest', rival })).toBe('Your turn'); expect(foot({ moment: 'thinking', rival })).toBe('Shadow King’s turn');
  expect(foot({ moment: 'thing', rival })).toBe('Choose a piece'); expect(foot({ moment: 'staged', rival })).toBe('');
});
it('tells how far the Maester goes and who changes places with him', () => {
  expect(matchRule(M, true, 'x')).toBe('Steps, captures, or swaps with a friend beside it or your King along your first row.');
  expect(matchRule(M, false, 'x')).toBe('Steps, captures, or swaps with a friend beside it or its King along its first row.');
  expect(matchRule(N, true, 'It jumps.')).toBe('It jumps.');
});
it.each([
  ['Darkness', '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1', 'e1', 'c3', 'Darkness: he can move two squares.'],
  ['Darkness', '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1', 'e1', 'd1', ''],
  ['Darkness', '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1', 'e2', 'd3', 'Darkness: pawns can step diagonally.'],
  ['Mercy', '4k3/8/8/8/8/8/8/4K3 w - - 0 1', 'e1', 'e3', 'Mercy: he can move two squares.'],
  ['DeathTouch', '4k3/8/8/8/8/8/3n4/4K3 w - - 0 1', 'e1', 'e1', 'Death Touch: he captures from his place.'],
  ['March', '4k3/8/8/8/8/4P3/8/4K3 w - - 0 1', 'e3', 'e5', 'March: pawns can always move two squares.'],
  ['March', '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1', 'e2', 'e4', ''],
] as const)('%s names itself only when the move needs it (%#)', (power, fen, from, to, line) => {
  const game = new Game(undefined, rulesOf('powers', [{ king: 'Shadow', power }, null] as unknown as Parameters<typeof rulesOf>[1], [[], []]));
  game.load(game.context.fromFen(fen));
  const move = game.context.legalMoves(game.pos).find(m => m.from === sq(from) && m.to === sq(to))!;
  expect(move).toBeTruthy(); expect(whyMove(game.context, game.pos, move)).toBe(line);
});
