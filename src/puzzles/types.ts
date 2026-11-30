/** The shape of one tactics puzzle (src/puzzles/tactics-pack.ts). No DOM, no storage. */
import type { Rules } from '../rules/rules';

/** The piece, card or king power that the puzzle shows. */
export type PuzzleCategory = 'archer' | 'beast' | 'ogre' | 'paladin' | 'guard' | 'maester' | 'card' | 'king';

/**
 * What the solution does, which src/puzzles/tactics-pack.test.ts proves with the engine:
 * - `mate-in-1`: the last solution move gives checkmate.
 * - `card-mate`: as `mate-in-1`, and a card or a king power is the key move.
 * - `chain-win`: a Beast captures two or more pieces in one move and wins material.
 * - `material-win`: the solution wins 3 or more points of material against every defence.
 * - `mate-in-2`: two turns of the solver; the Bot's reply is in the solution (the teaching pack only).
 */
export type PuzzleGoal = 'mate-in-1' | 'chain-win' | 'material-win' | 'card-mate' | 'mate-in-2';

export interface TacticPuzzle {
  /** Stable and unique: a share link and a daily index use it. */
  id: string;
  title: string;
  category: PuzzleCategory;
  /** 1 easy, 2 medium, 3 hard. */
  difficulty: 1 | 2 | 3;
  /** The hook that the player reads first: 10 words at most. */
  prompt: string;
  /** The start position (src/rules/setup.ts `toFen`). The side to move solves. */
  fen: string;
  /** The rules of the puzzle on top of its base: the kings and the hands. */
  rules: Partial<Rules>;
  /** The base rules: the defaults (no value), or the balanced powers of a new game (`puzzleRules` in index.ts). */
  base?: 'balanced';
  /** The solver's turns: 1 (no value) or 2. */
  turns?: 1 | 2;
  /**
   * The solution in long algebraic notation (src/rules/setup.ts `toLan`): each action of the solver and,
   * between two turns, the Bot's reply. A turn can hold two actions (a Haste move, a free mark).
   */
  solutionLans: readonly string[];
  goal: PuzzleGoal;
  /** Why the solution works: 14 words at most. */
  explanation: string;
}
