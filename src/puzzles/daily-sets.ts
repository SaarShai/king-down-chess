/**
 * The Daily Sets: the 83 sets of Season 1 (src/puzzles/season-1.ts), each puzzle in one set only. Seal I is the
 * hook, Seal II the twist, Seal III the Crown: a mate in two or three turns. No set holds a Learn puzzle.
 * src/puzzles/daily.test.ts and src/puzzles/season-1.test.ts check each rule of the table.
 *
 * The launch week (sets 27 to 35: 26 December 2026 to 3 January 2027) holds no card and no king power, because a new
 * player has met neither yet. Each such puzzle changes places with one of the same seal from a later set, and the
 * launch day (set 28) and the day after start with a mate in one. No set up to set 26 moves.
 */
import { SEASON_1_SETS } from './season-1';

/** [the card or power puzzle that moves later, the board puzzle that comes to the launch week]. */
const LAUNCH_SWAPS: readonly (readonly [string, string])[] = [
  ['better-late', 'the-last-claim'],
  ['return-address', 'the-last-courtesy'],
  ['last-witness', 'the-back-pew'],
  ['an-open-letter', 'an-open-landing'],
  ['mixed-post', 'three-answers'],
  ['a-clear-passage', 'a-single-sheet'],
  ['behind-the-scenes', 'the-sleeping-house'],
  ['a-day-in-reserve', 'the-cabinet-maker'],
  ['red-thread', 'an-even-reckoning'],
  ['the-closing-bell', 'a-long-exhale'],
  ['the-third-envelope', 'the-modest-heir'],
  ['the-paper-seam', 'last-orders'],
  ['a-new-heir', 'a-clear-invitation'],
  ['time-in-hand', 'the-second-course'],
  ['room-for-two', 'an-open-shutter'],
  ['too-close', 'the-cover-charge'],
  ['both-on-the-bill', 'admission-paid'],
  ['one-pace-more', 'the-spare-key'],
  ['tickets-please', 'an-open-bid'],
  ['almost-royal', 'an-extra-stair'],
  ['private-property', 'the-spare-change'],
  ['the-short-straw', 'gently-does-it'],
  ['the-night-mail', 'the-unclaimed-ticket'],
];
const other = new Map(LAUNCH_SWAPS.flatMap(([a, b]) => [[a, b], [b, a]]));

export const DAILY_SETS: readonly (readonly [string, string, string])[] =
  SEASON_1_SETS.map(([one, two, three]) => [other.get(one) ?? one, other.get(two) ?? two, other.get(three) ?? three]);
