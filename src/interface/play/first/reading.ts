import type { SealRound } from '../seals';
import type { DraftTurn } from '../turn';

/** The board is still a draft. Describe the action, never the verdict. */
export function sealLine(round: SealRound, turn: DraftTurn, square: number | null): [string, string] | undefined {
  if (!round.index) {
    if (turn.length) {
      const move = turn.steps[0]?.move;
      if (move?.from !== round.cursor) return;
      return move.captures.length ? ['The Archer stays put.', 'Shot ready. End turn to confirm.']
        : ['The Archer stepped.', 'End turn or undo.'];
    }
    if (square === round.cursor) return ['Shoot two squares away.', 'Dots are steps.'];
  }
  if (round.index === 1) {
    const n = turn.captures.length;
    if (n) return ['Beast captures. ' + n + ' of 3.', n < 3 ? 'Again, or End turn.' : 'End turn or undo.'];
    if (!turn.length && square === round.cursor) return ['Capture a piece next to the Beast.', 'Keep going in the same turn.'];
  }
  if (round.index === 2 && turn.length) {
    if (!turn.chain) return ['Step ready.', 'End turn or undo.'];
    const more = turn.targets(round.cursor).length > 0;
    return [turn.captures.length + ' captured.', more ? 'Capture again or End turn.' : 'End turn or undo.'];
  }
}
