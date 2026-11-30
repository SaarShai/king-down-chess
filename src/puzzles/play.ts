/**
 * One puzzle on a game: the start game, and the judge of each turn that the solver ends.
 * No DOM, no storage. The Daily Puzzles controller (src/interface/daily-puzzles/controller.ts) uses it.
 */
import { Game } from '../game';
import { toFen } from '../rules/setup';
import type { Position } from '../rules/engine';
import { puzzleRules } from './index';
import type { TacticPuzzle } from './types';

/** A new game on the puzzle's start position, under the puzzle's rules. */
export function puzzleGame(p: TacticPuzzle): Game {
  const game = new Game(undefined, puzzleRules(p));
  game.load(game.context.fromFen(p.fen));
  return game;
}

const boardOf = (pos: Position): string => toFen(pos).split(' ')[0];

/** The written line, cut into turns: each turn's actions and the board after it. */
export function solutionTurns(p: TacticPuzzle): { solver: boolean; lans: string[]; board: string }[] {
  const game = puzzleGame(p), solver = game.pos.turn, turns: { solver: boolean; lans: string[]; board: string }[] = [];
  for (const lan of p.solutionLans) {
    const mover = game.pos.turn;
    if (game.playLan([lan]) !== 1) throw new Error(`${p.id}: ${lan} is not legal`);
    const last = turns.at(-1);
    if (last && last.solver === (mover === solver) && last.board === '') last.lans.push(lan);
    else turns.push({ solver: mover === solver, lans: [lan], board: '' });
    if (game.pos.turn !== mover) turns.at(-1)!.board = boardOf(game.pos);
  }
  return turns;
}

/**
 * The judge of a turn that the solver ended on `game` (a game from `puzzleGame`, with the moves played).
 * - `solved`: the turn gives the checkmate, or it is the solution's turn and the puzzle has no more turns.
 * - `reply`: the turn is the solution's first turn of two; the Bot plays `lans`, then the solver plays again.
 * - `wrong`: any other turn.
 * Each puzzle has one winning first action (the pack tests prove it), so a checkmate is always the solution.
 */
export type TurnVerdict = { kind: 'solved' } | { kind: 'wrong' } | { kind: 'reply'; lans: readonly string[] };

export function judgeTurn(p: TacticPuzzle, game: Game): TurnVerdict {
  const solver = game.history[0]?.pos.turn ?? game.pos.turn;
  if (game.pos.turn === solver) return { kind: 'wrong' };
  if (game.status === 'checkmate') return { kind: 'solved' };
  // The solver turns played so far: a new turn starts at each solver action after a Bot action.
  let done = 0;
  game.history.forEach((h, i) => { if (h.pos.turn === solver && (i === 0 || game.history[i - 1].pos.turn !== solver)) done++; });
  const turns = solutionTurns(p), mine = turns.filter(t => t.solver);
  const expected = mine[done - 1];
  if (!expected || expected.board !== boardOf(game.pos)) return { kind: 'wrong' };
  const at = turns.indexOf(expected), reply = turns[at + 1];
  if (p.goal === 'mate-in-1' || p.goal === 'card-mate' || p.goal === 'mate-in-2') {
    return reply && !reply.solver ? { kind: 'reply', lans: reply.lans } : { kind: 'wrong' };
  }
  return reply ? { kind: 'reply', lans: reply.lans } : { kind: 'solved' };
}
