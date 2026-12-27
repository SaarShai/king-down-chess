import type { Position, Rules } from '../../rules/engine';
import type { Game } from '../../game';

/** The engine draws the game here (`status`, 'draw50'). quiet-count.test.ts checks the number against the engine. */
export const QUIET_LIMIT = 100;
/** The last ten actions, five for each side: time to act on the count, and no counter in an ordinary game. */
export const QUIET_SHOWN_FROM = QUIET_LIMIT - 10;

/** The count that can decide the game, only near its limit. A puzzle (`prompt`) speaks of it only where the draw is the
 * goal and the next quiet turn is that draw: in every other one the count never changes which turn is right. */
export function quietCount(pos: Pick<Position, 'halfmove'>, rules: Pick<Rules, 'fiftyMove'>, prompt?: string | null): string {
  if (prompt) return rules.fiftyMove && pos.halfmove === QUIET_LIMIT - 1 && /\bdraw\b/i.test(prompt) ? 'A turn without a capture or pawn move is a draw.' : '';
  return rules.fiftyMove && pos.halfmove >= QUIET_SHOWN_FROM ? `No capture and no pawn move: ${pos.halfmove} of ${QUIET_LIMIT}. At ${QUIET_LIMIT}, it is a draw.` : '';
}

let counted: { pos: Position; line: string } | undefined;
/** The board has stood like this before: one more time ends the match, also a won one. */
export function repeatLine(game: Pick<Game, 'pos' | 'history' | 'rules' | 'context'>): string {
  if (counted?.pos === game.pos) return counted.line;
  const key = (pos: Position) => game.context.repetitionIdentity(pos), now = key(game.pos);
  const line = game.rules.threefold && game.history.some(h => key(h.pos) === now) ? 'This position came twice. The third time, it is a draw.' : '';
  counted = { pos: game.pos, line };
  return line;
}
