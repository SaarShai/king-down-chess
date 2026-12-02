/**
 * The Daily Sets: the 83 sets of Season 1 (src/puzzles/season-1.ts), each puzzle in one set only. Seal I is the
 * hook, Seal II the twist, Seal III the Crown: a mate in two or three turns. No set holds a Learn puzzle.
 * src/puzzles/daily.test.ts and src/puzzles/season-1.test.ts check each rule of the table.
 */
import { SEASON_1_SETS } from './season-1';

export const DAILY_SETS: readonly (readonly [string, string, string])[] = SEASON_1_SETS;
