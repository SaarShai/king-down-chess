/** The tactics pack and its look-ups: one puzzle by id, the puzzles of one category, the puzzle of a day. */
import { TACTICS_PACK } from './tactics-pack';
import type { PuzzleCategory, TacticPuzzle } from './types';

export { TACTICS_PACK };
export type { PuzzleCategory, PuzzleGoal, TacticPuzzle } from './types';

/** The puzzle with this id, or undefined. */
export const puzzleById = (id: string): TacticPuzzle | undefined => TACTICS_PACK.find(p => p.id === id);

/** The puzzles of one category, in pack order. */
export const puzzlesOf = (category: PuzzleCategory): readonly TacticPuzzle[] => TACTICS_PACK.filter(p => p.category === category);

/** The puzzle of a day: the pack in order, one puzzle for each UTC day, and again from the start after the last. */
export function dailyPuzzle(date: Date = new Date()): TacticPuzzle {
  const day = Math.floor(date.getTime() / 86_400_000);
  return TACTICS_PACK[((day % TACTICS_PACK.length) + TACTICS_PACK.length) % TACTICS_PACK.length];
}
