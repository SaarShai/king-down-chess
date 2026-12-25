import { CAMPAIGN } from '../../../puzzles/campaign';
import { A, colorOf, typeOf } from '../../../rules/engine';
import { judgeTurn, puzzleGame } from '../../../puzzles/play';
import { ownerWords } from '../../gauntlet/view-types';
import { wrongReason } from '../../daily-puzzles/missed-mate';

/** Practice offers the campaign's diagonal shot without requiring another seal.
 * Only the campaign itself awards a campaign win. */
export function wall() {
  const { puzzle, trap } = CAMPAIGN.find(s => s.puzzle.id === 'tc-a1-archer-arrow-over-the-wall')!;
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
    finish() {
      const verdict = judgeTurn(puzzle, game, trap);
      if (verdict.kind === 'solved') return '';
      const why = wrongReason(game, puzzle.goal, puzzle.turns ?? 1);
      game.undo();
      return verdict.kind === 'wrong' && verdict.trapWhy ? ownerWords(verdict.trapWhy) : why;
    },
  };
}
