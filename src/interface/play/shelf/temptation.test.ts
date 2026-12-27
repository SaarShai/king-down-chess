import { expect, test } from 'vitest';
import { setPuzzles } from '../../../puzzles/daily';
import { DAILY_SETS } from '../../../puzzles/daily-sets';
import { puzzleGame } from '../../../puzzles/play';
import { recording } from '../match-replay';
import { dailyOpening } from './temptation';

test('a shared Daily shows only the initial puzzle, with no attempted move, reply or solution', () => {
  for (const [i] of DAILY_SETS.entries()) {
    const puzzle = setPuzzles(i + 1)[2];
    const game = dailyOpening({ ...puzzle, get trap(): never { throw Error('Read a wrong move'); } });
    const reel = recording(game);
    expect(reel.length, puzzle.id).toBe(0);
    expect(reel.frame(0).position, puzzle.id).toEqual(puzzleGame(puzzle).pos);
    expect(reel.frame(1).action).toBeNull();
  }
});
