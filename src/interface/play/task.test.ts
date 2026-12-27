import { expect, it } from 'vitest';
import { TACTICS_PACK } from '../../puzzles';
import { CAMPAIGN } from '../../puzzles/campaign';
import { goalLine } from '../learn/controller';
import { readTask } from './task';

it('reads a mate goal in large words and leaves the rest for the line below', () => {
  expect(readTask('Mate in 1. The Ogre can push a Guard.')).toEqual({ goal: 'Checkmate in 1', line: 'The Ogre can push a Guard.' });
  expect(readTask('Force mate within two turns.')).toEqual({ goal: 'Checkmate in 2', line: '' });
  expect(readTask('Now mate in 1.')).toEqual({ goal: 'Checkmate in 1', line: '' });
  expect(readTask('Your King is in check. Block it and mate in 1.')).toEqual({ goal: 'Checkmate in 1', line: 'Your King is in check. Block it.' });
  expect(readTask('Find the only move that holds the draw.')).toEqual({ goal: 'Find the only move that holds the draw', line: '' });
  expect(readTask('Capture the Queen. Shoot over the Pawn.')).toEqual({ goal: 'Capture the Queen', line: 'Shoot over the Pawn.' });
});

it('has room for the goal and the hint of each Daily and Learn puzzle', () => {
  for (const prompt of [...TACTICS_PACK.map(p => p.prompt), ...CAMPAIGN.map(step => goalLine(step.puzzle))]) {
    const { goal, line = '' } = readTask(prompt);
    expect(goal, prompt).not.toBe('');
    expect(goal.length, goal).toBeLessThanOrEqual(44);
    expect(line.length, line).toBeLessThanOrEqual(80);
    expect(goal, prompt).not.toMatch(/\bmate (?:with)?in\b/);
  }
});
