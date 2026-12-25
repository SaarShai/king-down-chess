import type { Position, Rules } from '../../rules/engine';
import type { Game } from '../../game';

/** The engine draws the game here (`status`, 'draw50'). quiet-count.test.ts checks the number against the engine. */
export const QUIET_LIMIT = 100;
/** The last ten actions, five for each side: time to act on the count, and no counter in an ordinary game. */
export const QUIET_SHOWN_FROM = QUIET_LIMIT - 10;

/** The count that can decide the game, only near its limit. */
export function quietCount(pos: Pick<Position, 'halfmove'>, rules: Pick<Rules, 'fiftyMove'>): string {
  return rules.fiftyMove && pos.halfmove >= QUIET_SHOWN_FROM ? `${pos.halfmove} actions without capture or pawn move. Draw at ${QUIET_LIMIT}.` : '';
}

let counted: { pos: Position; line: string } | undefined;
/** The board has stood like this before: one more time ends the match, also a won one. */
export function repeatLine(game: Pick<Game, 'pos' | 'history' | 'rules' | 'context'>): string {
  if (counted?.pos === game.pos) return counted.line;
  const key = (pos: Position) => game.context.repetitionIdentity(pos), now = key(game.pos);
  const line = game.rules.threefold && game.history.some(h => key(h.pos) === now) ? 'Same position twice. A third time is a draw.' : '';
  counted = { pos: game.pos, line };
  return line;
}
