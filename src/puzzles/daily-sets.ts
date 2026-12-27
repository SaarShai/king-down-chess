/**
 * The Daily Sets: the 83 sets of Season 1 (src/puzzles/season-1.ts), each puzzle in one set only. Seal I is the
 * hook, Seal II the twist, Seal III the Crown: a mate in two or three turns. No set holds a Learn puzzle.
 * src/puzzles/daily.test.ts, src/puzzles/launch-order.test.ts and src/puzzles/season-1.test.ts check each rule.
 *
 * The first two weeks have an order of their own (sets 28 to 41: 27 December 2026 to 9 January 2027). A new player
 * has met no card and no king power, so sets 27 to 35 hold neither. The first day and the day after start with a mate
 * in one. From set 27 through 41, neighbouring days change every seal and never reuse the same trio in any order.
 * Keep the original launch order available to a player who has started one of its sets.
 * We aim to leave two full days between tactics. The exceptions are listed by puzzle in launch-order.test.ts.
 * An exchange keeps the same seal. The launch day itself never changes.
 */
import { SEASON_1_SETS } from './season-1';

/** Out of the sets, still in Season 1: a test player finds the first move of each at the first look. The new puzzle in its place. */
export const TOO_PLAIN: Readonly<Record<string, string>> = {
  'the-abrupt-farewell': 'caught-in-the-middle', 'the-balance-due': 'hold-my-place', 'the-long-gallery': 'vanishing-act',
  'a-new-heir': 'the-night-watch', 'tickets-please': 'watch-your-back', 'at-arm-s-length': 'hungry-guest',
  'the-blue-room': 'two-roads-closed', 'the-earlier-arrival': 'nothing-to-spare', 'the-finer-point': 'nothing-left-behind',
};

/** The sets that differ from the certified table: the first two weeks, then the later sets that gave them a puzzle or got a new one. */
const REPLACED: Readonly<Record<number, readonly [string, string, string]>> = {
  27: ['last-witness', 'the-alternate-ending', 'the-unclaimed-ticket'],
  28: ['the-back-pew', 'an-open-landing', 'three-answers'],
  29: ['a-single-sheet', 'the-sleeping-house', 'wide-of-the-mark'],
  30: ['the-house-special', 'a-clear-invitation', 'room-for-another'],
  31: ['an-even-reckoning', 'gently-does-it', 'the-empty-hook'],
  32: ['last-orders', 'the-courtesy-seat', 'after-the-vote'],
  33: ['the-second-course', 'caught-in-the-middle', 'a-smaller-portion'],
  34: ['the-spare-change', 'an-open-shutter', 'the-modest-heir'],
  35: ['the-spare-key', 'a-long-exhale', 'one-extra-beat'],
  36: ['the-vacant-room', 'hold-my-place', 'in-its-place'],
  37: ['two-guest-rooms', 'the-late-arrival', 'the-last-courtesy'],
  38: ['one-step-aside', 'the-whole-company', 'the-empty-berth'],
  39: ['the-last-broadcast', 'the-supper-bill', 'two-signatures'],
  40: ['the-cover-charge', 'the-whole-file', 'the-heavy-lifting'],
  41: ['the-last-claim', 'ordinary-clothes', 'the-last-waltz'],

  42: ['three-in-a-row', 'the-wrong-table', 'an-extra-stair'],
  43: ['red-thread', 'without-a-pause', 'the-second-thought'],
  44: ['a-second-horizon', 'vanishing-act', 'a-change-of-post'],
  46: ['the-clockmaker', 'admission-paid', 'split-decision'],
  47: ['a-full-plate', 'a-familiar-hand', 'the-willing-guest'],
  48: ['crossed-letters', 'the-short-straw', 'registered-mail'],
  49: ['the-middle-mile', 'the-night-deposit', 'a-day-in-reserve'],
  50: ['one-pace-more', 'the-closing-bell', 'the-third-envelope'],
  51: ['a-paper-fence', 'baggage-claim', 'the-price-of-admission'],
  52: ['the-paper-seam', 'an-open-bid', 'separate-covers'],
  53: ['a-narrow-margin', 'the-night-watch', 'the-spare-inch'],
  54: ['a-short-inheritance', 'watch-your-back', 'reserved-seating'],
  55: ['under-glass', 'the-missing-receipt', 'almost-royal'],
  57: ['too-close', 'behind-the-scenes', 'the-night-mail'],
  58: ['past-the-post', 'hungry-guest', 'a-new-arrangement'],
  59: ['half-a-beat', 'both-on-the-bill', 'two-at-the-counter'],
  60: ['last-on-the-menu', 'two-roads-closed', 'a-double-fare'],
  61: ['the-better-side', 'an-open-letter', 'mixed-post'],
  62: ['all-quiet', 'a-paper-promise', 'the-last-visitor'],
  63: ['private-property', 'an-offered-place', 'return-address'],
  68: ['a-late-arrival', 'the-far-table', 'return-to-sender'],
  69: ['still-on-display', 'a-longer-journey', 'the-cabinet-maker'],
  70: ['the-other-witness', 'the-small-stage', 'either-occupant'],
  71: ['the-good-paper', 'nothing-to-spare', 'the-rough-bargain'],
  74: ['better-late', 'out-of-reach', 'the-ivory-button'],
  76: ['a-clear-passage', 'a-distant-escort', 'the-distant-relative'],
  81: ['a-small-favor', 'the-wild-card', 'nothing-left-behind'],
  82: ['time-in-hand', 'one-square-apart', 'the-second-verse'],
  83: ['the-letterbox', 'room-for-two', 'separate-rooms'],
};

export const LAUNCH_SETS: readonly (readonly [string, string, string])[] =
  SEASON_1_SETS.map((set, i) => REPLACED[i + 1] ?? set);

/** Each entry replaces one board in an unstarted set. Old saves still refer to their own trios. */
export const REVIEW_EXCHANGES: Readonly<Record<string, string>> = {
  'same-address': 'back-for-breakfast',
  'the-smallest-debt': 'starters-first',
  'the-better-host': 'on-tiptoe',
  'in-safe-hands': 'pushy-neighbours',
  'settlement-date': 'next-stop-checkmate',
  'one-more-course': 'all-you-can-eat',
  'next-door': 'the-right-door',
  'in-passing': 'change-of-guard',
  'the-sleeping-house': 'mind-the-draught',
  'wide-of-the-mark': 'a-firm-footing',
  'a-clear-invitation': 'behind-the-guard',
  'one-extra-beat': 'fresh-air',
  'the-late-arrival': 'the-great-giveaway',
  'the-whole-file': 'places-please',
  'the-wrong-table': 'bodyguards',
  'a-change-of-post': 'keep-the-change',
  'the-small-circle': 'nothing-in-my-hands',
  'the-closing-bell': 'a-kick-upstairs',
  'an-open-letter': 'team-lift',
  'the-green-room': 'both-hands-empty',
  'the-return-post': 'no-way-out',
  'the-far-table': 'a-light-starter',
  'a-longer-journey': 'tucked-in',
  'the-small-stage': 'not-today',
  'the-better-address': 'mutual-friends',
  'the-second-verse': 'the-small-appetite',
};

export const DAILY_SETS: typeof LAUNCH_SETS = LAUNCH_SETS.map(set => {
  if (!set.some(id => REVIEW_EXCHANGES[id])) return set;
  const [first, second, third] = set.map(id => REVIEW_EXCHANGES[id] ?? id);
  return [first, second, third];
});
