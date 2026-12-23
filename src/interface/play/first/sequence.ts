import type { SealRound } from '../seals';

// Practice moves the pieces for its second shot while the first sentence is
// still on screen. Each checkmate belongs to the player until Next puzzle.
export const readShot = 2200, changeFormation = 560;
export function afterWin(index: number, extra: boolean, practice: boolean) {
  if (index || extra) return;
  return practice ? changeFormation : readShot;
}

/** Only End turn can reach this point. On a miss keep the last accepted position,
 * including the King's written reply, so the player can try the same turn again. */
export function judgeSeal(round: SealRound) {
  const { game, seal } = round;
  const played = game.history.at(-1);
  if (!played || round.solved) return { kind: 'idle' } as const;
  if (played.lan !== seal.turns[game.history.length - 1]) {
    game.undo();
    return { kind: 'miss', line: round.miss(played.move) } as const;
  }
  const reply = seal.turns[game.history.length];
  if (reply) {
    game.playLan([reply]);
    return { kind: 'reply' } as const;
  }
  round.solved = true;
  return { kind: 'solved' } as const;
}
