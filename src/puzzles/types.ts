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
 * - `mate-in-2`: two turns of the solver; the Bot's reply is in the solution, or the Bot sleeps (`sleeps`).
 * - `mate-in-3`: three turns of the solver; the Bot plays its longest defence of the tree (Season 1 only).
 * - `only-save`: the solver's turn is the only one that holds the draw: a stalemate, a draw of material or the
 *   50-move draw (Season 1 only).
 * - `capture-queen`: the solver captures the Bot's queen within the turns, against every defence (the new pack only).
 * - `lone-king`: within the turns only the Bot's King is left, against every defence (the new pack only).
 * - `save-queen`: the solver's queen still stands after the Bot's last answer (the new pack only).
 * - `stay-alive`: the Bot gives no checkmate within the turns (the new pack only).
 * - `stuck`: within the turns the solver has no move left, so the game is a draw (the new pack only).
 * - `crown-pawn`: within the turns one pawn of the solver promotes. The Bot sleeps (the new pack only).
 */
export type PuzzleGoal = 'mate-in-1' | 'chain-win' | 'material-win' | 'card-mate' | 'mate-in-2' | 'mate-in-3' | 'only-save'
  | 'capture-queen' | 'lone-king' | 'crown-pawn' | 'save-queen' | 'stay-alive' | 'stuck';

/**
 * One node of a puzzle's proof tree: one child for each action (engine notation), and the position key
 * (`positionKey` of src/rules/position-key.ts: the full state with the marks, the spent cards and the reserves) where
 * the judge reads it: each node where the Bot is to move, and each end. A turn of two actions (a free mark, then a
 * move) is two edges. On the solver's nodes the tree holds only the actions that win; on the Bot's nodes it holds
 * every legal defence. A node with no child is the end: a checkmate, a draw or the won material.
 */
export interface PuzzleTreeNode {
  readonly key?: number;
  readonly moves: Readonly<Record<string, PuzzleTreeNode>>;
}

/** The natural wrong first action (engine notation), the Bot's answer to it, and why it fails. */
export interface PuzzleTrap {
  readonly lan: string;
  readonly reply?: string;
  readonly why: string;
}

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
  /** The solver's turns: 1 (no value), 2 or 3. */
  turns?: 1 | 2 | 3;
  /**
   * The solution in long algebraic notation (src/rules/setup.ts `toLan`): each action of the solver and,
   * between two turns, the Bot's reply. A turn can hold two actions (a Haste move, a free mark).
   */
  solutionLans: readonly string[];
  goal: PuzzleGoal;
  /** The Bot makes no turn (src/puzzles/sleeping.ts): `solutionLans` holds only the solver's turns, one action each. */
  sleeps?: true;
  /** Why the solution works: 14 words at most (Season 1: 20 words at most). */
  explanation: string;
  /** The planted wrong first action: the board tells its `why` after it. */
  trap?: PuzzleTrap;
  /** The key of the end position (the last position of `solutionLans`). */
  endKey?: number;
  /** The proof tree from the start position. With a tree, the judge reads the tree, not `solutionLans`. */
  tree?: PuzzleTreeNode;
}
