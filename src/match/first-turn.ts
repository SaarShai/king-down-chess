/**
 * A deal that White wins on his first turn is no match: Black never moves. Control does it about once in 6,000 card
 * deals, when a Knight stands beside a Paladin and the black king is shut in by his own pieces. The dealer then deals again.
 * Pure and outside `src/rules/`: no rule changes, and the engine hash of saved matches stays.
 */
import { GameRules } from '../game-rules';
import type { Position } from '../rules/engine';
import type { Rules } from '../rules/rules';

/** White can give checkmate on his first turn: with a move, or with a card and then a move. A start is a back rank, a FEN or a position. */
export function wonAtOnce(army: string | Position, rules: Partial<Rules>): boolean {
  const context = new GameRules(rules);
  const wins = (pos: Position, more: boolean): boolean => context.legalMoves(pos).some(move => {
    const after = context.makeMove(pos, move);
    return after.turn !== pos.turn ? context.inCheck(after) && context.status(after) === 'checkmate' : more && wins(after, false);
  });
  return wins(typeof army !== 'string' ? army : army.includes('/') ? context.fromFen(army) : context.startPosition(army), true);
}

/**
 * The first deal that White does not win at once. A deal with the same `key` is not looked at twice, so a small choice of cards is
 * tried to its end. A narrow choice can have no fair deal at all: the dealer stops after 20 different ones.
 */
export function dealAgain<T>(deal: () => T, won: (dealt: T) => boolean, key: (dealt: T) => string = dealt => JSON.stringify(dealt)): T {
  const lost = new Set<string>();
  let dealt = deal();
  for (let left = 200; left && lost.size < 20; left--) {
    const name = key(dealt);
    if (!lost.has(name)) { if (!won(dealt)) return dealt; lost.add(name); }
    dealt = deal();
  }
  return dealt;
}
/** The same cards in another order are the same deal. */
export const handKey = (hand: readonly string[] = []): string => [...hand].sort().join();
