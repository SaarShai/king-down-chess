/**
 * The Daily Sets: the 83 sets of Season 1 (src/puzzles/season-1.ts), each puzzle in one set only. Seal I is the
 * hook, Seal II the twist, Seal III the Crown: a mate in two or three turns. No set holds a Learn puzzle.
 * src/puzzles/daily.test.ts, src/puzzles/launch-order.test.ts and src/puzzles/season-1.test.ts check each rule.
 *
 * The first two weeks have an order of their own (sets 28 to 41: 27 December 2026 to 9 January 2027). A new player
 * has met no card and no king power, so sets 27 to 35 hold neither. The first day and the day after start with a mate
 * in one. Two days in a row never show the same piece on the same seal, and an idea rests for two days or more.
 * A puzzle only changes places with one of the same seal, so each set keeps its climb. No set up to set 26 moves.
 */
import { SEASON_1_SETS } from './season-1';

/** The sets that differ from the certified table: the first two weeks, then the later sets that gave them a puzzle. */
const REPLACED: Readonly<Record<number, readonly [string, string, string]>> = {
  27: ['the-last-claim', 'the-alternate-ending', 'the-last-courtesy'],
  28: ['the-back-pew', 'an-open-landing', 'three-answers'],
  29: ['a-single-sheet', 'the-sleeping-house', 'the-empty-berth'],
  30: ['the-house-special', 'admission-paid', 'either-occupant'],
  31: ['an-even-reckoning', 'an-open-shutter', 'the-modest-heir'],
  32: ['the-spare-key', 'the-courtesy-seat', 'after-the-vote'],
  33: ['the-second-course', 'the-abrupt-farewell', 'the-last-waltz'],
  34: ['last-orders', 'a-clear-invitation', 'the-cabinet-maker'],
  35: ['the-spare-change', 'an-open-bid', 'an-extra-stair'],
  36: ['the-last-broadcast', 'the-balance-due', 'the-second-verse'],
  37: ['one-step-aside', 'the-late-arrival', 'two-signatures'],
  38: ['the-paper-seam', 'the-whole-company', 'the-last-visitor'],
  39: ['two-guest-rooms', 'ordinary-clothes', 'the-unclaimed-ticket'],
  40: ['the-vacant-room', 'the-far-table', 'the-heavy-lifting'],
  41: ['last-witness', 'the-supper-bill', 'split-decision'],

  43: ['red-thread', 'without-a-pause', 'the-second-thought'],
  47: ['a-full-plate', 'a-familiar-hand', 'the-willing-guest'],
  48: ['crossed-letters', 'the-short-straw', 'registered-mail'],
  49: ['the-middle-mile', 'the-night-deposit', 'a-day-in-reserve'],
  50: ['one-pace-more', 'the-closing-bell', 'the-third-envelope'],
  51: ['a-paper-fence', 'baggage-claim', 'the-price-of-admission'],
  52: ['the-cover-charge', 'gently-does-it', 'separate-covers'],
  53: ['a-narrow-margin', 'a-new-heir', 'the-spare-inch'],
  54: ['a-short-inheritance', 'tickets-please', 'reserved-seating'],
  55: ['under-glass', 'the-missing-receipt', 'almost-royal'],
  57: ['too-close', 'behind-the-scenes', 'the-night-mail'],
  59: ['half-a-beat', 'both-on-the-bill', 'two-at-the-counter'],
  61: ['the-better-side', 'an-open-letter', 'mixed-post'],
  63: ['private-property', 'an-offered-place', 'return-address'],
  68: ['a-late-arrival', 'a-long-exhale', 'return-to-sender'],
  69: ['still-on-display', 'a-longer-journey', 'the-empty-hook'],
  74: ['better-late', 'out-of-reach', 'the-ivory-button'],
  76: ['a-clear-passage', 'a-distant-escort', 'the-distant-relative'],
  82: ['time-in-hand', 'one-square-apart', 'in-its-place'],
  83: ['the-letterbox', 'room-for-two', 'separate-rooms'],
};

export const DAILY_SETS: readonly (readonly [string, string, string])[] =
  SEASON_1_SETS.map((set, i) => REPLACED[i + 1] ?? set);
