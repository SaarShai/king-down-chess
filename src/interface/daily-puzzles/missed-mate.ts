import type { Game } from '../../game';
import { K, LETTERS, colorOf, sqName, typeOf } from '../../rules/engine';
import { pieceName } from '../gauntlet/view-types';

/** Describe only the played position. A legal defence to check need not be a forced win. */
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
      if (m.power || m.drop || m.pass) return false;
      const next = game.context.makeMove(game.pos, m);
      return next.turn !== game.pos.turn && game.context.status(next) === 'checkmate';
    });
    if (mate) return `After that move, their ${nameAt(mate.from)} can give checkmate.`;
  }
  const check = game.inCheck;
  if (mateDue && !check) return 'Their king is not in check.';

  // Outside check, only name a direct recapture of the piece that just captured.
  const last = game.history.at(-1)?.move;
  if (!check && !last?.captures.length) return;
  const reply = game.legal.find(m => !m.power && !m.drop && !m.pass && !m.shove && m.captures.length <= 1
    && (check || m.captures[0] === last?.to));
  if (!reply) return check ? 'They can still answer the check.' : undefined;
  const name = nameAt(reply.from);
  if (reply.swap) return `Their ${name} can swap with the ${nameAt(reply.to)}.`;
  if (reply.captures.length) return `Their ${name} can capture on ${sqName(reply.captures[0])}.`;
  if (typeOf(game.pos.board[reply.from]) === K) return `Their king can escape to ${sqName(reply.to)}.`;
  return `Their ${name} can block on ${sqName(reply.to)}.`;
}
