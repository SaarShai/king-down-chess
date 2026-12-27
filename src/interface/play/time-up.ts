import { Q, type Move } from '../../rules/engine';
import { SHIPPED_VALUES } from '../../ai/piece-values';
import type { DraftTurn } from './turn';

/**
 * Quick turns (`SoloClock.eachTurn`): what the page does when the time of a turn is over. The move that stands on the
 * board is played, as if the player had pressed End turn. The page takes one step at a time, so the board shows each:
 * - `stage`: the player has chosen a piece and its square, and a choice is open. The strongest piece comes (a promotion
 *   becomes a Queen when available), and a capture goes before a push. This is also so after a free card or the first move of a Haste.
 * - `end`: a finished step stands (also the first move of a Haste, or a chain that can stop): the turn ends.
 * - `bite`: a Beast chain cannot stop yet, because the king would be in danger: its shortest legal end goes on.
 * - null: nothing stands on the board. The match is lost on time.
 */
export type AtZero = { do: 'end' } | { do: 'bite'; source: number; square: number } | { do: 'stage'; move: Move } | null;

const worth = (move: Move) => move.promo === Q && move.to !== move.from
  ? Number.MAX_SAFE_INTEGER : SHIPPED_VALUES[move.promo ?? move.drop ?? 0] ?? 0;
/** The kindest of the actions that wait for a choice. Equal ones keep the order of the engine. */
export const kindest = (open: readonly Move[]): Move | undefined =>
  [...open].sort((a, b) => worth(b) - worth(a) || Number(!!a.shove) - Number(!!b.shove))[0];

export function atZero(draft: DraftTurn, open: readonly Move[]): AtZero {
  const move = draft.chain ? undefined : kindest(open);
  if (move) return { do: 'stage', move };
  if (draft.canFinish) return { do: 'end' };
  if (draft.chain) {
    const source = draft.previewMove!.from, held = draft.captures.length;
    const next = draft.options(source).sort((a, b) => a.captures.length - b.captures.length)[0];
    return next ? { do: 'bite', source, square: next.captures[held] } : null;
  }
  return null;
}
