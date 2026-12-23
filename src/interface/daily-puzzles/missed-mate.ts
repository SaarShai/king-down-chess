import type { Game } from '../../game';
import { K, LETTERS, sqName, typeOf } from '../../rules/engine';
import { pieceName } from '../gauntlet/view-types';

/** Only a turn that must give mate can be disproved by one immediate defence. */
export function missedMate(game: Game): string | undefined {
  if (game.pos.turn === game.history[0]?.pos.turn || game.status === 'checkmate') return;
  if (game.status === 'stalemate') return 'That move gives stalemate.';
  if (game.status !== 'playing') return 'That move ends in a draw.';
  if (!game.inCheck) return 'Their king is not in check.';

  // A single ordinary reply is enough. Do not guess at the effect of a power or a chain.
  const reply = game.legal.find(m => !m.power && !m.drop && !m.pass && !m.shove && m.captures.length <= 1);
  if (!reply) return 'They can still answer the check.';
  const nameAt = (square: number) => pieceName(LETTERS[typeOf(game.pos.board[square])]);
  const name = nameAt(reply.from);
  if (reply.swap) return `Their ${name} can swap with the ${nameAt(reply.to)}.`;
  if (reply.captures.length) return `Their ${name} can capture on ${sqName(reply.captures[0])}.`;
  if (typeOf(game.pos.board[reply.from]) === K) return `Their king can escape to ${sqName(reply.to)}.`;
  return `Their ${name} can block on ${sqName(reply.to)}.`;
}
