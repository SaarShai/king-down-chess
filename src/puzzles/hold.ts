/**
 * The goals that ask you to hold on: "keep your Queen", "survive" and "get stuck" (a draw saves you). Which answer of
 * the Bot breaks a wrong turn? These puzzles have no cards, so each action is one turn. No DOM, no storage.
 */
import type { GameRules } from '../game-rules';
import { Q, colorOf, typeOf, type Color, type Move, type Position } from '../rules/engine';
import type { PuzzleGoal } from './types';

export type HoldGoal = Extract<PuzzleGoal, 'save-queen' | 'stay-alive' | 'stuck'>;
export const isHoldGoal = (goal: PuzzleGoal): goal is HoldGoal => goal === 'save-queen' || goal === 'stay-alive' || goal === 'stuck';

const hasQueen = (pos: Position, side: Color): boolean => pos.board.some(p => p !== 0 && typeOf(p) === Q && colorOf(p) === side);

/** After a turn of either side: is the goal reached (true), lost (false), or is it still open? */
export function held(ctx: GameRules, goal: HoldGoal, pos: Position, solver: Color): boolean | undefined {
  const status = ctx.status(pos), mated = status === 'checkmate' && pos.turn === solver;
  if (goal === 'save-queen' && !hasQueen(pos, solver)) return false;
  if (status === 'playing') return undefined;
  // You give checkmate: that is always right. A draw is what "stuck" wants, and nothing else.
  return !mated && (status === 'checkmate' || goal === 'stuck');
}

/** The Bot's answer that breaks your turn: a capture first, then a check, because they break most turns and a phone
 * must answer at once. `left`: the turns that you still have after this one. */
export function breaker(ctx: GameRules, goal: HoldGoal, pos: Position, left: number): Move | undefined {
  const solver = (pos.turn ^ 1) as Color, later: { move: Move; next: Position }[] = [];
  for (const move of [...ctx.legalMoves(pos)].sort((a, b) => b.captures.length - a.captures.length)) {
    const next = ctx.makeMove(pos, move), done = held(ctx, goal, next, solver);
    if (done === false || done === undefined && !left && goal === 'stuck') return move;
    if (done === undefined && left) later.push({ move, next });
  }
  const checks = left ? later.filter(({ next }) => ctx.inCheck(next)) : [];
  return [...checks, ...later.filter(x => !checks.includes(x))].find(({ next }) => !ctx.legalMoves(next).some(m => holds(ctx, goal, next, m, left)))?.move;
}

/** Does your turn `m` still reach the goal? `left`: the turns that you have, with this one. */
function holds(ctx: GameRules, goal: HoldGoal, pos: Position, m: Move, left: number): boolean {
  const after = ctx.makeMove(pos, m);
  return held(ctx, goal, after, pos.turn) ?? !breaker(ctx, goal, after, left - 1);
}

/** Each turn that still reaches the goal. */
export const holding = (ctx: GameRules, goal: HoldGoal, pos: Position, left: number): Move[] =>
  ctx.legalMoves(pos).filter(m => holds(ctx, goal, pos, m, left));
