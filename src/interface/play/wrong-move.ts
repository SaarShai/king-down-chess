import { lessonWords } from '../lesson-words';
import type { Game } from '../../game';

/** The whole answer to a wrong move in Learn, in a puzzle or in the Daily. No reason and no clue: "shouldn't be given a clue" (the owner, 26 December 2026). */
export const NOT_THIS_MOVE = lessonWords.wrong;

/** Take back the turn that the player just ended, and nothing else: the right turns before it and the answers of the Bot stay. */
export function takeBack(game: Game) {
  const side = game.history.at(-1)?.pos.turn;
  while (game.history.length && game.history.at(-1)!.pos.turn === side) game.undo();
}
