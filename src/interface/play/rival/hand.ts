import type { Position } from '../../board-api';
import type { Color } from '../../../rules/engine';

interface Slot { side: Color; card: number | null; control: { dataset: { spent?: string } } }

export const cardUsed = (used: Position['used'], side: Color, card: number) => !!((used?.[side] ?? 0) >> card & 1);

/** Only a card leaving or returning to an existing hand can move its neighbours. */
export function handShifts(slots: readonly Slot[], used: Position['used']) {
  return slots.some(({ side, card, control }) => card != null && card >= 0 && control.dataset.spent !== undefined
    && control.dataset.spent !== String(cardUsed(used, side, card)));
}
