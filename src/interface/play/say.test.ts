import { expect, it } from 'vitest';
import { foot, say } from './say';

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
