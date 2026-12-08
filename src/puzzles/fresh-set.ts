/**
 * The fresh set: new puzzles that show the new pieces, the king powers and the cards. Each puzzle is a mate in two
 * or three turns with a proof tree, a planted trap and the balanced powers of a new game, as a Season 1 puzzle.
 * No screen loads this module yet: the set waits for a place in the game. src/puzzles/fresh-set.test.ts proves
 * each puzzle with the engine.
 */
import data from './fresh-set.json';
import type { TacticPuzzle } from './types';

/** The puzzles of the fresh set, in pack order. */
export const FRESH_SET: readonly TacticPuzzle[] = (data as unknown as { puzzles: readonly TacticPuzzle[] }).puzzles;
