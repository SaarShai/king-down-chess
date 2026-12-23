import { CAMPAIGN } from '../../../puzzles/campaign';
import { judgeTurn, puzzleGame } from '../../../puzzles/play';
import { ownerWords } from '../../gauntlet/view-types';

/** Practice offers the campaign's diagonal shot without requiring another seal.
 * Only the campaign itself awards a campaign win. */
export function wall() {
  const { puzzle, trap } = CAMPAIGN.find(s => s.puzzle.id === 'tc-a1-archer-arrow-over-the-wall')!;
  const game = puzzleGame(puzzle);
  return {
    puzzle, game,
    finish() {
      const verdict = judgeTurn(puzzle, game, trap);
      if (verdict.kind === 'solved') return '';
      game.undo();
      return verdict.kind === 'wrong' && verdict.trapWhy ? ownerWords(verdict.trapWhy) : 'Not the winning move — try again';
    },
  };
}
