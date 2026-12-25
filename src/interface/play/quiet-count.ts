import type { Position, Rules } from '../../rules/engine';

/** The engine draws the game here (`status`, 'draw50'). quiet-count.test.ts checks the number against the engine. */
export const QUIET_LIMIT = 100;
/** The last ten actions, five for each side: time to act on the count, and no counter in an ordinary game. */
export const QUIET_SHOWN_FROM = QUIET_LIMIT - 10;

/** The count that can decide the game, only near its limit. */
export function quietCount(pos: Pick<Position, 'halfmove'>, rules: Pick<Rules, 'fiftyMove'>): string {
  return rules.fiftyMove && pos.halfmove >= QUIET_SHOWN_FROM ? `${pos.halfmove} quiet actions · Draw at ${QUIET_LIMIT}.` : '';
}
export const quietReset = 'A capture or a pawn move resets the count.';
