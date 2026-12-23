import type { Game } from '../../game';
import { K, LETTERS, colorOf, sqName, typeOf } from '../../rules/engine';
import { pieceName } from '../gauntlet/view-types';

/**
 * Why a wrong turn does not win, in one sentence. Each line is a fact of the position on the board: how the game
 * ended, a checkmate that the other side has now, or, when this turn had to give mate, one reply to it. Undefined:
 * nothing of this is true, and the caller says only that the move does not win.
 */
export function wrongReason(game: Game, mateDue: boolean): string | undefined {
  if (game.pos.turn === game.history[0]?.pos.turn || game.status === 'checkmate') return;
  if (game.status === 'stalemate') {
    const otherPiece = game.pos.board.some(p => p !== 0 && colorOf(p) === game.pos.turn && typeOf(p) !== K);
    return otherPiece ? 'Stalemate: they have no move, so it is a draw.' : 'Stalemate: their King has no move, so it is a draw.';
  }
  if (game.status !== 'playing') return 'That move ends in a draw.';
  const nameAt = (square: number) => pieceName(LETTERS[typeOf(game.pos.board[square])]);
  if (!mateDue) {
    const mate = game.legal.find(m => {
      const next = game.context.makeMove(game.pos, m);
      return next.turn !== game.pos.turn && game.context.status(next) === 'checkmate';
    });
    return mate && !mate.power && !mate.drop && !mate.pass ? `After that move, their ${nameAt(mate.from)} can give checkmate.` : undefined;
  }
  if (!game.inCheck) return 'Their king is not in check.';

  // A single ordinary reply is enough. Do not guess at the effect of a power or a chain.
  const reply = game.legal.find(m => !m.power && !m.drop && !m.pass && !m.shove && m.captures.length <= 1);
  if (!reply) return 'They can still answer the check.';
  const name = nameAt(reply.from);
  if (reply.swap) return `Their ${name} can swap with the ${nameAt(reply.to)}.`;
  if (reply.captures.length) return `Their ${name} can capture on ${sqName(reply.captures[0])}.`;
  if (typeOf(game.pos.board[reply.from]) === K) return `Their king can escape to ${sqName(reply.to)}.`;
  return `Their ${name} can block on ${sqName(reply.to)}.`;
}
