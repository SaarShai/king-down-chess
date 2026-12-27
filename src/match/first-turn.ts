/**
 * A deal that White wins on his first turn is no match: Black never moves. Control does it about once in 6,000 card
 * deals, when a Knight stands beside a Paladin and the black king is shut in by his own pieces. The dealer then deals again.
 * Pure and outside `src/rules/`: no rule changes, and the engine hash of saved matches stays.
 */
import { GameRules } from '../game-rules';
import type { Position } from '../rules/engine';
import type { Rules } from '../rules/rules';

/** White can give checkmate on his first turn: with a move, or with a card and then a move. */
export function wonAtOnce(army: string | Position, rules: Partial<Rules>): boolean {
  const context = new GameRules(rules);
  const wins = (pos: Position, more: boolean): boolean => context.legalMoves(pos).some(move => {
    const after = context.makeMove(pos, move);
    return after.turn !== pos.turn ? context.inCheck(after) && context.status(after) === 'checkmate' : more && wins(after, false);
  });
  return wins(typeof army === 'string' ? context.startPosition(army) : army, true);
}

/** The first deal that White does not win at once. A narrow choice of pieces and cards can have none, so the dealer stops after 20. */
export function dealAgain<T>(deal: () => T, won: (dealt: T) => boolean): T {
  let dealt = deal();
  for (let left = 20; left && won(dealt); left--) dealt = deal();
  return dealt;
}
