import type { Game } from '../../game';
import type { GameRules } from '../../game-rules';
import type { TacticPuzzle } from '../../puzzles';
import { K, LETTERS, colorOf, sqName, typeOf, type Move, type Position } from '../../rules/engine';
import { pieceName } from '../gauntlet/view-types';

/** The positions that one line may cost: a phone needs less than half a second. A search that reaches it names nothing. */
const WORK = 12_000;

/** The side to move has a complete turn that mates, or that forces mate within `n` turns. Out of work: say yes, so
 * that no line ever claims a safe answer that nobody checked. */
function mates(ctx: GameRules, pos: Position, n: number, work: { left: number }): boolean {
  return ctx.legalMoves(pos).some(m => {
    if (--work.left < 0) return true;
    const next = ctx.makeMove(pos, m), status = ctx.status(next);
    if (next.turn === pos.turn) return status === 'playing' && mates(ctx, next, n, work);
    return status === 'checkmate' || n > 1 && status === 'playing' && !safeAnswer(ctx, next, n - 1, work);
  });
}

/** An ordinary move after which the other side has no mate within `n` turns: a capture first, then the King. */
function safeAnswer(ctx: GameRules, pos: Position, n: number, work: { left: number }): Move | undefined {
  const rank = (m: Move) => m.captures.length ? 0 : typeOf(pos.board[m.from]) === K ? 1 : 2;
  return ctx.legalMoves(pos).filter(m => !m.power && !m.drop && !m.pass).sort((a, b) => rank(a) - rank(b)).find(m => {
    const next = ctx.makeMove(pos, m);
    return next.turn !== pos.turn && !mates(ctx, next, n, work) && work.left >= 0;
  });
}

/** Why the turn is wrong, as a fact of the played position. `left`: the turns that the goal still gave, with this one. */
export function wrongReason(game: Game, goal: TacticPuzzle['goal'], left: number): string {
  const mateGoal = goal.startsWith('mate-in-') || goal === 'card-mate';
  const plain = mateGoal ? `That does not force checkmate in ${left}.`
    : goal === 'only-save' ? 'That still loses. Look for the draw.' : 'Another move wins more.';
  if (game.pos.turn === game.history[0]?.pos.turn || game.status === 'checkmate') return plain;
  if (game.status === 'stalemate') {
    const otherPiece = game.pos.board.some(p => p !== 0 && colorOf(p) === game.pos.turn && typeOf(p) !== K);
    return otherPiece ? 'Stalemate: they have no move, so it is a draw.' : 'Stalemate: their King has no move, so it is a draw.';
  }
  if (game.status !== 'playing') return 'That move ends in a draw.';
  const nameAt = (square: number) => pieceName(LETTERS[typeOf(game.pos.board[square])]);
  const mateDue = mateGoal && left === 1, last = game.history.at(-1)?.move;
  if (!mateDue) {
    const mate = game.legal.find(m => {
      if (m.power || m.drop || m.pass) return false;
      const next = game.context.makeMove(game.pos, m);
      return next.turn !== game.pos.turn && game.context.status(next) === 'checkmate';
    });
    if (mate) return `After that move, their ${nameAt(mate.from)} can give checkmate.`;
  }
  if (mateGoal && left > 1) {
    const m = safeAnswer(game.context, game.pos, left - 1, { left: WORK });
    if (!m) return plain;
    const does = m.shove ? `push the ${nameAt(m.shove.from)}` : m.swap ? `swap with the ${nameAt(m.to)}`
      : m.captures.length ? `capture on ${sqName(m.captures[0])}` : `go to ${sqName(m.to)}`;
    // The loss of the piece that just moved needs no more words.
    if (last && m.captures.includes(last.to)) return `Their ${nameAt(m.from)} can ${does}.`;
    return `Their ${nameAt(m.from)} can ${does}. Then ${left > 2 ? `there is no checkmate in ${left - 1}` : 'no move gives checkmate'}.`;
  }
  const check = game.inCheck;
  if (mateDue && !check) return 'Their King is not in check.';

  // Where no mate is due, only name a direct recapture of the piece that just captured or gave check.
  if (!check && !last?.captures.length) return plain;
  const reply = game.legal.find(m => !m.power && !m.drop && !m.pass && !m.shove && m.captures.length <= 1
    && (mateDue || m.captures[0] === last?.to));
  if (!reply) return mateDue ? 'They can still answer the check.' : plain;
  const name = nameAt(reply.from);
  if (reply.swap) return `Their ${name} can swap with the ${nameAt(reply.to)}.`;
  if (reply.captures.length) return `Their ${name} can capture on ${sqName(reply.captures[0])}.`;
  if (typeOf(game.pos.board[reply.from]) === K) return `Their King can escape to ${sqName(reply.to)}.`;
  return `Their ${name} can block on ${sqName(reply.to)}.`;
}
