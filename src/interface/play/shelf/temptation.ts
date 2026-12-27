import { puzzleGame } from '../../../puzzles/play';
import type { TacticPuzzle } from '../../../puzzles/types';

/** Make a fresh starting board. The player's moves and the study's trap both stay private. */
export function dailyOpening(puzzle: TacticPuzzle) {
  return puzzleGame(puzzle);
}
