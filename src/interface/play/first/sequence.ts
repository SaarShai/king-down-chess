import type { SealRound } from '../seals';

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
