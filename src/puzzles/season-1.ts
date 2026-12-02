/**
 * Season 1 of the Daily Puzzles: 250 puzzles in 83 sets of three, and one reserve. Each set climbs: Seal I a hook,
 * Seal II a twist, Seal III the Crown (two or three turns). Each puzzle has a proof tree, a planted trap and the
 * balanced powers of a new game. The Learn puzzles (teaching-pack.ts) are in no set.
 *
 * Only the Daily Puzzles chunk loads this module (src/puzzles/daily.ts): the default page and Learn hold none of its
 * data. tools/season-1-pack.mjs writes season-1.json from the certified pack; src/puzzles/season-1.test.ts proves
 * each puzzle with the engine.
 */
import data from './season-1.json';
import type { TacticPuzzle } from './types';

interface SeasonData {
  version: number;
  sets: readonly (readonly [string, string, string])[];
  reserve: { id: string; day: number; seal: number };
  puzzles: readonly TacticPuzzle[];
}

const season = data as unknown as SeasonData;

/** The 250 puzzles of Season 1: the 249 of the sets, then the reserve. */
export const SEASON_1: readonly TacticPuzzle[] = season.puzzles;
/** The 83 sets in play order: Seal I, Seal II, Seal III. */
export const SEASON_1_SETS: readonly (readonly [string, string, string])[] = season.sets;
/** The spare puzzle: in no set. It can replace a puzzle of `day` at seal `seal`. */
export const SEASON_1_RESERVE: { readonly id: string; readonly day: number; readonly seal: number } = season.reserve;

const byId = new Map(SEASON_1.map(p => [p.id, p]));
/** The Season 1 puzzle with this id, or undefined. */
export const seasonPuzzle = (id: string): TacticPuzzle | undefined => byId.get(id);
