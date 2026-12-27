import type { Game } from '../../../game';
import { puzzleGame } from '../../../puzzles/play';
import type { TacticPuzzle } from '../../../puzzles/types';
import type { Move, Position } from '../../../rules/engine';

/** THE FILM OF THE DAILY, as Saar marked it Right on 26 December (approved film sc23-daily): the tempting wrong move and the reply that punishes it, and then both go back. It never shows the answer.
 * The two moves are written with the puzzle (puzzles/types.ts, `trap`). They stand in a record of their own, so the run of the player stays as it is. */
export function temptation(puzzle: TacticPuzzle): Game | undefined {
  const { trap } = puzzle, game = puzzleGame(puzzle), solver = game.pos.turn; if (!trap || !game.playLan([trap.lan])) return undefined;
  if (game.pos.turn === solver) game.playLan(['--']); // a mark that costs no move: the turn ends all the same
  if (trap.reply && game.pos.turn !== solver) game.playLan([trap.reply]); return game;
}
/** The way back of a move that only took one piece to a free square. After every other move the board changes at once. */
export function walkBack(before: Position, move: Move, after: Position): Move | undefined {
  const { from, to } = move, plain = !move.pass && from !== to && before.board.every((code, square) => square === from ? code !== 0 && after.board[to] === code && !after.board[from] : square === to ? !code : after.board[square] === code);
  return plain ? { from: to, to: from, captures: [] } : undefined;
}
