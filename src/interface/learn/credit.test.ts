import { it, expect } from 'vitest';
import { firstState, isComplete, recordSolve, toLearnState } from '../../puzzles/campaign-store';
import { CAMPAIGN, CAMPAIGN_ACTS } from '../../puzzles/campaign';
import { creditBeast, firstActSolved, actTrail, nextOpeningPuzzle, isOpen, puzzleOrder, puzzleScore, mapTarget } from './trail';

it('credits only the exact Beast mate and keeps the Archer puzzle open', () => {
  const now = new Date(0), state = firstState();
  for (const n of [0, 1]) expect(creditBeast(state, n, now)).toBe(state);
  const earned = creditBeast(state, 2, now);
  expect(earned.solved).toEqual([CAMPAIGN[1].puzzle.id]);
  expect(creditBeast(earned, 3, now)).toBe(earned);
  expect(mapTarget(earned)).toBe(0);
  expect(isOpen(earned, 1)).toBe(true);
  expect(isOpen(earned, 2)).toBe(false);
  const shot = recordSolve(earned, CAMPAIGN[0].puzzle.id, now);
  expect(mapTarget(shot)).toBe(2);
  expect(creditBeast(shot, 3, now)).toBe(shot);
});

it.each([0, 1, 2, 3])('keeps all unique wins through saves with %i opening seals', earned => {
  const now = new Date(0);
  let state = creditBeast(firstState(), earned, now);
  const trail = CAMPAIGN_ACTS.flatMap(act => actTrail(act, earned));
  expect(new Set(trail).size).toBe(trail.length);
  expect(trail).toHaveLength(22);
  expect(trail.slice(0, 4)).toEqual(['queen', 1, 'trap', 2]);
  expect(puzzleScore(state, earned).total).toBe(trail.length);
  expect(nextOpeningPuzzle(state, earned)).toBe(earned === 3 ? null : earned);
  expect(puzzleScore(state, earned).wins).toBe(earned);
  const held = [...state.solved];
  for (const index of puzzleOrder(earned)) {
    const id = CAMPAIGN[index].puzzle.id;
    if (held.includes(id)) continue;
    expect(mapTarget(state, earned)).toBe(index);
    expect(isOpen(state, index, earned)).toBe(true);
    const start = puzzleScore(state, earned).wins;
    state = toLearnState(JSON.parse(JSON.stringify(recordSolve(state, id, now))))!;
    expect(puzzleScore(state, earned).wins).toBe(start + 1);
    expect(puzzleScore(recordSolve(state, id, now), earned).wins).toBe(start + 1);
    for (const key of held) expect(state.solved).toContain(key);
    held.push(id);
  }
  expect(isComplete(state)).toBe(true);
  expect(state.solved).toHaveLength(CAMPAIGN.length);
  expect(puzzleScore(state, earned).wins).toBe(CAMPAIGN.length + Number(earned > 0) + Number(earned === 3));
  expect(nextOpeningPuzzle(state, earned)).toBe(earned === 0 ? 0 : earned === 3 ? null : 2);
  expect(puzzleScore(state, 3)).toEqual({ wins: 22, total: 22, tag: '22/22' });
  expect(puzzleScore(state)).toEqual({ wins: 20, total: 20, tag: '20/20' });
});

it('the first act is solved only with its three opening boards and all its campaign puzzles', () => {
  let state = firstState();
  expect(firstActSolved(3, null)).toBe(false);
  for (let i = CAMPAIGN_ACTS[0].first; i <= CAMPAIGN_ACTS[0].last; i++) {
    expect(firstActSolved(3, state)).toBe(false);
    state = recordSolve(state, CAMPAIGN[i].puzzle.id, new Date(0));
  }
  expect(firstActSolved(3, state)).toBe(true);
  expect(firstActSolved(2, state)).toBe(false);
});

it('introduces the Ogre after three seals and keeps the diagonal Archer mate for the end of the act', () => {
  const state = creditBeast(firstState(), 3, new Date(0));
  expect(puzzleScore(state, 3).tag).toBe('3/22');
  expect(mapTarget(state, 3)).toBe(2);
  expect(actTrail(CAMPAIGN_ACTS[0], 3)).toEqual(['queen', 1, 'trap', 2, 3, 4, 5, 0]);
  expect(isOpen(state, 1, 3)).toBe(true);
  expect(isOpen(state, 2, 3)).toBe(true);
  expect(isOpen(state, 3, 3)).toBe(false);
});
