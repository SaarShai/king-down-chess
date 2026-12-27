import { lessonLine } from '../../lesson-words';
import { CAMPAIGN } from '../../../puzzles/campaign';
import { A, colorOf, typeOf } from '../../../rules/engine';
import { judgeTurn, puzzleGame } from '../../../puzzles/play';
import { NOT_THIS_MOVE, takeBack } from '../wrong-move';

/** Practice offers the campaign's diagonal shot without requiring another seal.
 * Only the campaign itself awards a campaign win. */
export function wall() {
  const { puzzle, goal } = CAMPAIGN.find(s => s.puzzle.id === 'tc-a1-archer-arrow-over-the-wall')!;
  const game = puzzleGame(puzzle);
  const archer = game.pos.board.findIndex(p => typeOf(p) === A && colorOf(p) === game.pos.turn);
  // Catch the light on the two helmets a stationary shot passes. Never read the solution.
  const helmets = game.legal.flatMap(move => {
    if (move.from !== archer || move.to !== archer || !move.captures.length) return [];
    const end = move.captures[0], middle = (archer + end) / 2;
    return game.pos.board[middle] ? [middle, end] : [];
  });
  return {
    puzzle, game, archer, helmets,
    get prompt() { return lessonLine(puzzle.id, goal); },
    finish() {
      if (judgeTurn(puzzle, game).kind === 'solved') return '';
      takeBack(game);
      return NOT_THIS_MOVE;
    },
  };
}
