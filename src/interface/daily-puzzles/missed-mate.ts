import type { Game } from '../../game';
import type { GameRules } from '../../game-rules';
import type { TacticPuzzle } from '../../puzzles';
import { cardName } from '../../powers-ui';
import { K, LETTERS, TAG_POWER, colorOf, sqName, typeOf, type Color, type Move, type Position } from '../../rules/engine';
import { isReachGoal, remaining, stoppingAnswer } from '../../puzzles/goal-reach';
import { breaker, held, isHoldGoal, type HoldGoal } from '../../puzzles/hold';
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
export const wrongReason = (game: Game, goal: TacticPuzzle['goal'], left: number): string => wrongTurn(game, goal, left).line;

/** The reason, and the Bot's answer that it names, so that the board can show it. */
export function wrongTurn(game: Game, goal: TacticPuzzle['goal'], left: number): { line: string; answer?: Move } {
  let answer: Move | undefined;
  const line = reason(game, goal, left, move => { answer = move; });
  return { line, answer };
}

/** The line of a goal that asks you to hold on. */
function holdReason(game: Game, goal: HoldGoal, left: number, show: (answer: Move) => void): string {
  const { context: ctx, pos } = game, solver = (pos.turn ^ 1) as Color, m = breaker(ctx, goal, pos, left - 1);
  if (!m) return goal === 'save-queen' ? 'Your Queen is gone.' : 'That is not enough.';
  show(m);
  const nameAt = (square: number) => pieceName(LETTERS[typeOf(pos.board[square])]), next = ctx.makeMove(pos, m), now = held(ctx, goal, next, solver) === false;
  const who = `Their ${nameAt(m.from)}`, does = m.shove ? `pushes the ${nameAt(m.shove.from)}` : m.swap ? `trades places with the ${nameAt(m.to)}` : m.captures.length ? `captures your ${nameAt(m.captures[0])}` : `goes to ${sqName(m.to)}`;
  if (now && ctx.status(next) === 'checkmate') return `${who} gives checkmate.`;
  if (now && ctx.status(next) !== 'playing') return 'Then the game is a draw.';
  if (now && goal === 'save-queen') return `${who} gets your Queen.`;
  return `${who} ${does}${ctx.inCheck(next) ? ' with check' : ''}. ${goal === 'stuck' ? left === 1 ? 'You can still move.' : 'Then you do not get stuck.' : goal === 'save-queen' ? 'Then your Queen is lost.' : 'Then checkmate comes.'}`;
}

/** The line of a goal that is no checkmate. */
function reachReason(game: Game, goal: 'capture-queen' | 'lone-king', left: number, show: (answer: Move) => void): string {
  const still = remaining(game.pos, goal, game.pos.turn).length, nameAt = (square: number) => pieceName(LETTERS[typeOf(game.pos.board[square])]);
  if (left === 1) return goal === 'capture-queen' ? 'Their Queen is still there.' : still === 1 ? 'One piece is still there.' : `${still} pieces are still there.`;
  const m = stoppingAnswer(game, goal, left);
  if (!m) return goal === 'capture-queen' ? 'Then their Queen gets away.' : 'Then one of them gets away.';
  show(m);
  const last = game.history.at(-1)?.move, own = last && m.captures.includes(last.to);
  const does = m.shove ? `pushes the ${nameAt(m.shove.from)}` : m.captures.length ? `captures your ${nameAt(m.captures[0])}` : `goes to ${sqName(m.to)}`;
  return `Their ${nameAt(m.from)} ${does}${own || goal === 'lone-king' && m.captures.length ? '.' : goal === 'capture-queen' ? '. Then you cannot catch her.' : '. Then you cannot reach them all.'}`;
}

function reason(game: Game, goal: TacticPuzzle['goal'], left: number, show: (answer: Move) => void): string {
  const mateGoal = goal.startsWith('mate-in-') || goal === 'card-mate';
  const plain = mateGoal ? `They can still avoid checkmate in ${left}.`
    : goal === 'only-save' ? 'That still loses. Look for the draw.' : 'Another move is stronger.';
  if (game.pos.turn === game.history[0]?.pos.turn || game.status === 'checkmate') return plain;
  if (game.status === 'stalemate') {
    const otherPiece = game.pos.board.some(p => p !== 0 && colorOf(p) === game.pos.turn && typeOf(p) !== K);
    return otherPiece ? 'Stalemate: they have no move, so it is a draw.' : 'Stalemate: their King has no move, so it is a draw.';
  }
  // The count of quiet turns is not on the screen of a checkmate puzzle: name their escape, not that draw.
  if (game.status !== 'playing' && !(mateGoal && game.status === 'draw50')) return 'That move ends in a draw.';
  if (isReachGoal(goal)) return reachReason(game, goal, left, show);
  if (isHoldGoal(goal)) return holdReason(game, goal, left, show);
  const nameAt = (square: number) => pieceName(LETTERS[typeOf(game.pos.board[square])]);
  const mateDue = mateGoal && left === 1, last = game.history.at(-1)?.move;
  if (!mateDue) {
    const mate = game.legal.find(m => {
      if (m.power || m.drop || m.pass) return false;
      const next = game.context.makeMove(game.pos, m);
      return next.turn !== game.pos.turn && game.context.status(next) === 'checkmate';
    });
    if (mate) show(mate);
    if (mate) return `After that move, their ${nameAt(mate.from)} can give checkmate.`;
  }
  if (mateGoal && left > 1) {
    const m = safeAnswer(game.context, game.pos, left - 1, { left: WORK });
    if (!m) return plain;
    show(m);
    const does = m.shove ? `push the ${nameAt(m.shove.from)}` : m.swap ? `swap with the ${nameAt(m.to)}`
      : m.captures.length ? `capture on ${sqName(last && m.captures.includes(last.to) ? last.to : m.captures[0])}` : `go to ${sqName(m.to)}`;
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
  if (!reply) {
    // Only a card of theirs answers this check: name it, and what it does.
    const card = mateDue && game.legal.find(m => m.power && TAG_POWER[m.power] && !m.pass);
    if (!card) return mateDue ? 'They can still answer the check.' : plain;
    show(card);
    const does = card.drop ? `a ${pieceName(LETTERS[card.drop])} returns on ${sqName(card.to)}`
      : card.captures.length ? `their ${nameAt(card.from)} captures on ${sqName(card.captures[0])}` : `their ${nameAt(card.from)} goes to ${sqName(card.to)}`;
    return `${cardName(TAG_POWER[card.power!])} saves them: ${does}.`;
  }
  show(reply);
  const name = nameAt(reply.from);
  if (reply.swap) return `Their ${name} can swap with the ${nameAt(reply.to)}.`;
  if (reply.captures.length) return `Their ${name} can capture on ${sqName(reply.captures[0])}.`;
  if (typeOf(game.pos.board[reply.from]) === K) return `Their King can escape to ${sqName(reply.to)}.`;
  return `Their ${name} can block on ${sqName(reply.to)}.`;
}
