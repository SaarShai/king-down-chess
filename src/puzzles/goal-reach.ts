/**
 * The goals that are no checkmate: "capture the queen" and "leave only the King". Has the solver reached one, and
 * which answer of the Bot stops a wrong turn? No DOM, no storage.
 */
import type { Game } from '../game';
import type { GameRules } from '../game-rules';
import { K, Q, colorOf, typeOf, type Color, type Move, type Position } from '../rules/engine';
import type { PuzzleGoal } from './types';

export type ReachGoal = Extract<PuzzleGoal, 'capture-queen' | 'lone-king'>;
export const isReachGoal = (goal: PuzzleGoal): goal is ReachGoal => goal === 'capture-queen' || goal === 'lone-king';

/** The squares of the Bot's pieces that the goal still has to remove. */
export const remaining = (pos: Position, goal: ReachGoal, bot: Color): number[] => [...pos.board].flatMap((piece, square) =>
  piece !== 0 && colorOf(piece) === bot && (goal === 'capture-queen' ? typeOf(piece) === Q : typeOf(piece) !== K) ? [square] : []);

/** The side to move has a complete turn that reaches the goal, or gives checkmate. */
function reaches(ctx: GameRules, pos: Position, goal: ReachGoal, bot: Color): boolean {
  return ctx.legalMoves(pos).some(m => {
    const next = ctx.makeMove(pos, m);
    return next.turn === pos.turn ? reaches(ctx, next, goal, bot) : !remaining(next, goal, bot).length || ctx.status(next) === 'checkmate';
  });
}

/**
 * The Bot's answer after which the goal is out of reach. `left`: the turns that the goal gave, with the wrong one.
 * A capture first, then a move of a piece that the goal wants. With one turn left the turn itself was the last: no answer.
 */
export function stoppingAnswer(game: Game, goal: ReachGoal, left: number): Move | undefined {
  if (left !== 2 || game.status !== 'playing') return;
  const { context: ctx, pos } = game, wanted = new Set(remaining(pos, goal, pos.turn));
  const rank = (m: Move) => (m.captures.length ? 0 : 2) + (wanted.has(m.from) ? 0 : 1);
  return game.legal.filter(m => !m.power && !m.drop && !m.pass).sort((a, b) => rank(a) - rank(b)).find(m => {
    const next = ctx.makeMove(pos, m);
    return next.turn !== pos.turn && !reaches(ctx, next, goal, pos.turn);
  });
}
