/** The puzzle packs and their look-ups: one puzzle by id, the puzzles of one category, the puzzle of a day. */
import { POWERS_BALANCED, type Rules } from '../rules/rules';
import { TACTICS_PACK } from './tactics-pack';
import { TEACHING_PACK } from './teaching-pack';
import type { PuzzleCategory, TacticPuzzle } from './types';

export { TACTICS_PACK, TEACHING_PACK };
export type { PuzzleCategory, PuzzleGoal, TacticPuzzle } from './types';

/** The 70 puzzles: the tactics pack, then the teaching pack. */
export const ALL_PUZZLES: readonly TacticPuzzle[] = [...TACTICS_PACK, ...TEACHING_PACK];

/** The rules that the puzzle loads: its base, then its own kings and hands. */
export const puzzleRules = (p: TacticPuzzle): Partial<Rules> => p.base === 'balanced' ? { ...POWERS_BALANCED, ...p.rules } : p.rules;

/** The puzzle with this id, or undefined. */
export const puzzleById = (id: string): TacticPuzzle | undefined => ALL_PUZZLES.find(p => p.id === id);

/** The puzzles of one category, in pack order (the tactics pack only). */
export const puzzlesOf = (category: PuzzleCategory): readonly TacticPuzzle[] => TACTICS_PACK.filter(p => p.category === category);

/** The puzzle of a day: the pack in order, one puzzle for each UTC day, and again from the start after the last. */
export function dailyPuzzle(date: Date = new Date()): TacticPuzzle {
  const day = Math.floor(date.getTime() / 86_400_000);
  return TACTICS_PACK[((day % TACTICS_PACK.length) + TACTICS_PACK.length) % TACTICS_PACK.length];
}
