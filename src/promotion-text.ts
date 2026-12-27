import { ONLINE_PROMOTION, TODAYS_PROMOTION } from './rules/readings';
import { isLineup, type PromotionSet } from './rules/rules';

/** General Guide pages follow new matches. In-game help follows the saved match instead. */
export const LINEUP_PROMOTION = 'On the last row a pawn becomes any piece from your lineup, except the king.';
export const FOUR_PROMOTION = 'On the last row a pawn becomes a Queen, Rook, Bishop or Knight.';
export const newPromotionText = TODAYS_PROMOTION === 'lineup' ? LINEUP_PROMOTION : FOUR_PROMOTION;
/** The plugin shows matches that the server deals. */
export const onlinePromotionText = (ONLINE_PROMOTION as string) === 'lineup' ? LINEUP_PROMOTION : FOUR_PROMOTION;
export function promotionText(set: PromotionSet): string {
  if (isLineup(set)) return LINEUP_PROMOTION;
  if (set === 'standard' || set === 'anyNonKingNoFairy') return FOUR_PROMOTION;
  return 'Promotes on the last rank.';
}
