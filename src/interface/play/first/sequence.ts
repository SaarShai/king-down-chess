import type { SealRound } from '../seals';
import { K, typeOf } from '../../../rules/engine';

// Practice moves the pieces for its second shot while the first sentence is
// still on screen. Each checkmate belongs to the player until Next puzzle.
export const readShot = 2200, changeFormation = 560;
export function afterWin(index: number, extra: boolean, practice: boolean) {
  if (index || extra) return;
  return practice ? changeFormation : readShot;
}

/** Show White's way out only after End turn. On c8xb7 the King cannot move.
 * The Knight capturing the Beast is White's only legal answer. */
function wayOut({ game, index }: SealRound) {
  if (index !== 2 || game.status !== 'playing') return;
  const before = game.pos, legal = game.legal;
  const move = legal.find(m => !m.captures.length && typeOf(before.board[m.from]) === K)
    ?? (legal.length === 1 ? legal[0] : undefined);
  if (move) return { before, move, after: game.context.makeMove(before, move) };
}

/** Only End turn can reach this point. On a miss keep the last accepted position,
 * including the King's written reply, so the player can try the same turn again. */
export function judgeSeal(round: SealRound) {
  const { game, seal } = round;
  const played = game.history.at(-1);
  if (!played || round.solved) return { kind: 'idle' } as const;
  if (played.lan !== seal.turns[game.history.length - 1]) {
    const answer = wayOut(round);
    game.undo();
    return { kind: 'miss', line: round.miss(played.move, answer), escape: answer && { first: played, answer } } as const;
  }
  const reply = seal.turns[game.history.length];
  if (reply) {
    game.playLan([reply]);
    return { kind: 'reply' } as const;
  }
  round.solved = true;
  return { kind: 'solved' } as const;
}
