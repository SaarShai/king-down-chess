/**
 * The Daily Sets: the 83 sets of Season 1 (src/puzzles/season-1.ts), each puzzle in one set only. Seal I is the
 * hook, Seal II the twist, Seal III the Crown: a mate in two or three turns. No set holds a Learn puzzle.
 * src/puzzles/daily.test.ts, src/puzzles/launch-order.test.ts and src/puzzles/season-1.test.ts check each rule.
 *
 * The first two weeks have an order of their own (sets 28 to 41: 27 December 2026 to 9 January 2027). A new player
 * has met no card and no king power, so sets 27 to 35 hold neither. The first day and the day after start with a mate
 * in one. From set 27 through 41, neighbouring days change every seal and never reuse the same trio in any order.
 * We aim to leave two full days between tactics. The exceptions are listed by puzzle in launch-order.test.ts.
 * A puzzle only changes places with one of the same seal, so each set keeps its climb. No set up to set 26 moves.
 */
import { SEASON_1_SETS } from './season-1';

/** The sets that differ from the certified table: the first two weeks, then the later sets that gave them a puzzle. */
const REPLACED: Readonly<Record<number, readonly [string, string, string]>> = {
  27: ['last-witness', 'the-alternate-ending', 'the-unclaimed-ticket'],
  28: ['the-back-pew', 'an-open-landing', 'three-answers'],
  29: ['a-single-sheet', 'the-sleeping-house', 'wide-of-the-mark'],
  30: ['the-house-special', 'a-clear-invitation', 'room-for-another'],
  31: ['an-even-reckoning', 'gently-does-it', 'the-empty-hook'],
  32: ['last-orders', 'the-courtesy-seat', 'after-the-vote'],
  33: ['the-second-course', 'the-abrupt-farewell', 'a-smaller-portion'],
  34: ['the-spare-change', 'an-open-shutter', 'the-modest-heir'],
  35: ['the-spare-key', 'a-long-exhale', 'one-extra-beat'],
  36: ['the-vacant-room', 'the-balance-due', 'in-its-place'],
  37: ['two-guest-rooms', 'the-late-arrival', 'the-last-courtesy'],
  38: ['one-step-aside', 'the-whole-company', 'the-empty-berth'],
  39: ['the-last-broadcast', 'the-supper-bill', 'two-signatures'],
  40: ['the-cover-charge', 'the-whole-file', 'the-heavy-lifting'],
  41: ['the-last-claim', 'ordinary-clothes', 'the-last-waltz'],

  42: ['three-in-a-row', 'the-wrong-table', 'an-extra-stair'],
  43: ['red-thread', 'without-a-pause', 'the-second-thought'],
  46: ['the-clockmaker', 'admission-paid', 'split-decision'],
  47: ['a-full-plate', 'a-familiar-hand', 'the-willing-guest'],
  48: ['crossed-letters', 'the-short-straw', 'registered-mail'],
  49: ['the-middle-mile', 'the-night-deposit', 'a-day-in-reserve'],
  50: ['one-pace-more', 'the-closing-bell', 'the-third-envelope'],
  51: ['a-paper-fence', 'baggage-claim', 'the-price-of-admission'],
  52: ['the-paper-seam', 'an-open-bid', 'separate-covers'],
  53: ['a-narrow-margin', 'a-new-heir', 'the-spare-inch'],
  54: ['a-short-inheritance', 'tickets-please', 'reserved-seating'],
  55: ['under-glass', 'the-missing-receipt', 'almost-royal'],
  57: ['too-close', 'behind-the-scenes', 'the-night-mail'],
  59: ['half-a-beat', 'both-on-the-bill', 'two-at-the-counter'],
  61: ['the-better-side', 'an-open-letter', 'mixed-post'],
  62: ['all-quiet', 'a-paper-promise', 'the-last-visitor'],
  63: ['private-property', 'an-offered-place', 'return-address'],
  68: ['a-late-arrival', 'the-far-table', 'return-to-sender'],
  69: ['still-on-display', 'a-longer-journey', 'the-cabinet-maker'],
  70: ['the-other-witness', 'the-small-stage', 'either-occupant'],
  74: ['better-late', 'out-of-reach', 'the-ivory-button'],
  76: ['a-clear-passage', 'a-distant-escort', 'the-distant-relative'],
  82: ['time-in-hand', 'one-square-apart', 'the-second-verse'],
  83: ['the-letterbox', 'room-for-two', 'separate-rooms'],
};

export const DAILY_SETS: readonly (readonly [string, string, string])[] =
  SEASON_1_SETS.map((set, i) => REPLACED[i + 1] ?? set);
