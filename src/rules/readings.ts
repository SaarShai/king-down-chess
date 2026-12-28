import { isLineupRank, POWERS_BALANCED, POWERS_OCTOBER, type Rules } from './rules';

/**
 * Each set of official power rules that a match can have begun with, by name, oldest first. A match, a save, a link and a
 * Gauntlet run keep their set to their end. The last set is today's. When a power changes, write out the set of before here,
 * then give the new one a name, and give the change an edition (editions.ts).
 */
export const POWER_READINGS = {
  october: POWERS_OCTOBER, // until 25 December 2026
  wall: Object.freeze({ ...POWERS_OCTOBER, iceWallUses: 1 }), // the launch: Ice Wall once a match (KD-2026-12-25-ICE-WALL)
  near: POWERS_BALANCED, // Death Touch only on the squares next to the king (KD-2026-12-27-NEAR)
} satisfies Record<string, Readonly<Partial<Rules>>>;
export type PowerReading = keyof typeof POWER_READINGS;
export const TODAYS_READING: PowerReading = 'near';

/** The name of the set that these rules play, or undefined for a match with no powers or with an older `?rules=` preset. */
export const readingOf = (rules: Rules): PowerReading | undefined => (Object.keys(POWER_READINGS) as PowerReading[])
  .find(name => (Object.entries(POWER_READINGS[name]) as [keyof Rules, unknown][]).every(([key, value]) => rules[key] === value));

/** Independent of king powers. Games without a recorded reading keep the September four. */
export type PromotionReading = 'standard' | 'lineup';
export const TODAYS_PROMOTION: PromotionReading = 'lineup';
/** An offer for new matches only. The server must confirm support from both seats. */
export const ONLINE_PROMOTION: PromotionReading = 'lineup';

/** Only a deal, or the full starting FEN of two separately arranged sides. Never derive rights from a later board. */
export function matchPromotions(start: { backRank?: string; fen?: string; preset?: string },
  reading: PromotionReading = TODAYS_PROMOTION): Partial<Rules> {
  if (reading !== 'lineup' || start.preset && start.preset !== 'current') return {};
  const arranged = start.fen?.match(/^([a-z]{8})\/pppppppp\/8\/8\/8\/8\/PPPPPPPP\/([A-Z]{8}) w (?:-|[KQkq]{1,4}) - 0 1$/);
  const white = start.backRank || arranged?.[2], black = arranged?.[1].toUpperCase() ?? white;
  if (!white || !black || !isLineupRank(white) || !isLineupRank(black)) return {};
  return { promotionSet: `lineup:${white}:${black}` };
}
