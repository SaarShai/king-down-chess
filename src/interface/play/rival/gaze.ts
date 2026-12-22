import type { DramaMove } from '../drama';

/** Look at the changed square, including the mark of an Archer who never leaves his square. */
export function gaze(move: DramaMove, flipped: boolean) {
  const square = move.captured.at(-1)?.square ?? move.to;
  const file = square % 8, rank = Math.floor(square / 8);
  return { across: ((flipped ? 7 - file : file) - 3.5) / 3.5, down: (flipped ? rank : 7 - rank) / 7 };
}
