/**
 * Season 1 of the Daily Puzzles: 250 puzzles in 83 sets of three, and one reserve. Each set climbs: Seal I a hook,
 * Seal II a twist, Seal III the Crown (two or three turns). Each puzzle has a proof tree, a planted trap and the
 * balanced powers of a new game. The Learn puzzles (teaching-pack.ts) are in no set.
 *
 * Only the Daily Puzzles chunk loads this module (src/puzzles/daily.ts): the default page and Learn hold none of its
 * data. tools/season-1-pack.mjs writes season-1.json from the certified pack; src/puzzles/season-1.test.ts proves
 * each puzzle with the engine.
 */
import added from './daily-new.json';
import studies from './daily-studies.json';
import { NEW_PACK } from './new-pack';
import data from './season-1.json';
import { TRIAL_PACK } from './trial/pack';
import type { TacticPuzzle } from './types';

interface SeasonData {
  version: number;
  sets: readonly (readonly [string, string, string])[];
  reserve: { id: string; day: number; seal: number };
  puzzles: readonly TacticPuzzle[];
}

const season = data as unknown as SeasonData;

/** The published puzzles with Death Touch began under its long reach (rules/readings.ts, `wall`), and six of them need it. They keep it,
 *  every wrong try included, so a started set, its seals and its streak go on. The page says that these are earlier rules. */
const published = (p: TacticPuzzle): TacticPuzzle => p.rules.kings?.some(k => k?.power === 'DeathTouch') ? { ...p, rules: { ...p.rules, deathTouchReach: true } } : p;

/** The 250 puzzles of Season 1: the 249 of the sets, then the reserve. */
export const SEASON_1: readonly TacticPuzzle[] = season.puzzles.map(published);
/** The 83 sets in play order: Seal I, Seal II, Seal III. */
export const SEASON_1_SETS: readonly (readonly [string, string, string])[] = season.sets;
/** The spare puzzle: in no set. It can replace a puzzle of `day` at seal `seal`. */
export const SEASON_1_RESERVE: { readonly id: string; readonly day: number; readonly seal: number } = season.reserve;

/** The new puzzles that stand in a Daily set (daily-sets.ts) for one that a player solves at the first look. */
export const DAILY_NEW: readonly TacticPuzzle[] = (added as unknown as { puzzles: readonly TacticPuzzle[] }).puzzles;

// A playtest build also finds the new puzzles that are in no set yet: `?daily=1&id=<slug>` opens one.
const byId = new Map([...(import.meta.env.VITE_NEW_PUZZLES === '1' ? [...TRIAL_PACK, ...NEW_PACK, ...(studies.puzzles as unknown as TacticPuzzle[])] : []), ...SEASON_1, ...DAILY_NEW].map(p => [p.id, p]));
/** The puzzle of Season 1 or of a Daily set with this id, or undefined. */
export const seasonPuzzle = (id: string): TacticPuzzle | undefined => byId.get(id);
