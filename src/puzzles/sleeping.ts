/**
 * Puzzles in which the Bot sleeps: the solver makes every turn. A check before the goal is a wrong turn, because a sleeping
 * King cannot answer it. A checkmate puzzle says so in its task. No other board of the pack offers a check on a right road
 * (the test looks), so their tasks do not say it. There is no tree: the boards are small, and the judge looks at each turn that is left. No DOM, no storage.
 */
import { Game } from '../game';
import type { GameRules } from '../game-rules';
import type { Color, Move, Position } from '../rules/engine';
import { remaining } from './goal-reach';
import type { TacticPuzzle } from './types';

type Sleeper = Pick<TacticPuzzle, 'goal' | 'trap' | 'turns'>;

/** `woke`: the turn gave check. `late`: no turn is left, or the turns that are left cannot reach the goal. */
export type SleepVerdict =
  | { kind: 'solved' }
  | { kind: 'wrong'; why: 'woke' | 'late'; trapWhy?: string }
  | { kind: 'again'; game: Game; remainingTurns: number };

const reached = (ctx: GameRules, goal: TacticPuzzle['goal'], moves: readonly Move[], after: Position, bot: Color): boolean =>
  goal === 'crown-pawn' ? moves.some(m => !!m.promo)
    : goal === 'lone-king' ? !remaining(after, 'lone-king', bot).length
      : ctx.status({ ...after, turn: bot }) === 'checkmate';

/** The solver's own next turn: the same board, and the Bot has slept through his. */
const asleep = (after: Position, solver: Color): Position => ({ ...after, turn: solver });

/** The first turns after which `left` turns in all are still enough. */
export function rightTurns(ctx: GameRules, pos: Position, goal: TacticPuzzle['goal'], left: number): Move[] {
  const bot = (pos.turn ^ 1) as Color;
  // No piece captures more than three in one turn (`beastChainMax`).
  if (goal === 'lone-king' && remaining(pos, 'lone-king', bot).length > 3 * left) return [];
  return ctx.legalMoves(pos).filter(m => {
    const after = ctx.makeMove(pos, m);
    if (reached(ctx, goal, [m], after, bot)) return true;
    return left > 1 && after.turn !== pos.turn && !ctx.inCheck(after) && rightTurns(ctx, asleep(after, pos.turn), goal, left - 1).length > 0;
  });
}

/** The verdict on the one turn that `game` holds. `left`: the turns that the goal still gave, with this one. */
export function judgeSleeping(p: Sleeper, game: Game, left: number): SleepVerdict {
  const solver = game.history[0]?.pos.turn ?? game.pos.turn, bot = (solver ^ 1) as Color, { context: ctx, pos } = game;
  if (reached(ctx, p.goal, game.history.map(h => h.move), pos, bot)) return { kind: 'solved' };
  const trapWhy = left === (p.turns ?? 1) && game.history.length === 1 && game.history[0].lan === p.trap?.lan ? p.trap.why : undefined;
  if (ctx.inCheck({ ...pos, turn: bot })) return { kind: 'wrong', why: 'woke', trapWhy };
  const next = asleep(pos, solver);
  if (left < 2 || !rightTurns(ctx, next, p.goal, left - 1).length) return { kind: 'wrong', why: 'late', trapWhy };
  const again = new Game(undefined, game.rules);
  again.load(next);
  return { kind: 'again', game: again, remainingTurns: left - 1 };
}

/** One plain line for a wrong turn that the puzzle did not plan. */
export function sleepingReason(goal: TacticPuzzle['goal'], why: 'woke' | 'late', left: number, still: number): string {
  if (why === 'woke') return 'That check wakes their King.';
  const mate = goal !== 'crown-pawn' && goal !== 'lone-king';
  if (left === 1) return mate ? 'Their King is not in check.' : goal === 'crown-pawn' ? 'The pawn has not promoted yet.' : still === 1 ? 'One piece is still there.' : `${still} pieces are still there.`;
  const turns = left === 2 ? 'one turn' : `${left - 1} turns`;
  return mate ? `Then there is no checkmate in ${turns}.` : goal === 'crown-pawn' ? `The pawn cannot promote in ${turns}.` : `You cannot capture the rest in ${turns}.`;
}
