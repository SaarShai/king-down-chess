import words from './interface/lesson-words.json';
import { TODAYS_PROMOTION } from './rules/readings';
import { isLineup, type PromotionSet } from './rules/rules';

/** General Guide pages follow new matches. In-game help follows the saved match instead. */
export const LINEUP_PROMOTION = words['rule/last-row'].line;
export const FOUR_PROMOTION = 'On the last row, your pawn can become a queen, rook, bishop or knight.';
export const newPromotionText = TODAYS_PROMOTION === 'lineup' ? LINEUP_PROMOTION : FOUR_PROMOTION;
/** The general Guide mentions puzzles. A match has its own rule and example. */
export function guidePromotion(set?: PromotionSet) {
  return set ? { line: promotionText(set), standard: !isLineup(set) }
    : { line: newPromotionText + ' In Learn and Daily, choose a queen, rook, bishop or knight.', standard: TODAYS_PROMOTION === 'standard' };
}
/** The plugin does not offer the lineup reading when it joins a match. */
export const onlinePromotionText = FOUR_PROMOTION;
export function promotionText(set: PromotionSet): string {
  if (isLineup(set)) return LINEUP_PROMOTION;
  if (set === 'standard' || set === 'anyNonKingNoFairy') return FOUR_PROMOTION;
  // Historical positions use the lab pool that preceded the Ogre.
  return set === 'anyNonKing' ? 'A pawn can become any piece except a king or Ogre.'
    : 'A pawn can become any piece except a king, Guard or Ogre.';
}
