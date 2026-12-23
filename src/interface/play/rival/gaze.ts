import type { DramaEvents, DramaMove } from '../drama';

/** The portrait follows the same side and king as the public piece on the board. */
export function costume({ kings, you }: Pick<DramaEvents['matchStart'], 'kings' | 'you'>) {
  const side = you ? 0 : 1, king = kings[side];
  const suit = king.toLowerCase() + (side ? '-b' : '-w');
  if (suit === 'shadow-b') return { king, side, body: 'guard', head: 'helm', pose: 'shadow' } as const;
  if (suit === 'spirit-w') return { king, side, body: 'mantle', head: 'beard', pose: 'ivory' } as const;
  return { king, side, body: null, head: suit, pose: 'bust' } as const;
}

/** Look at the changed square, including the mark of an Archer who never leaves his square. */
export function gaze(move: DramaMove, flipped: boolean, wide = false) {
  const square = move.captured.at(-1)?.square ?? move.to;
  const file = square % 8, rank = Math.floor(square / 8);
  const x = ((flipped ? 7 - file : file) - 3.5) / 3.5;
  // On a desk even the nearest file is to his left.
  return { across: wide ? -.69 + .31 * x : x, down: (flipped ? rank : 7 - rank) / 7 };
}

/** The first quarter second belongs to the piece that fell. A skipped hit has no second beat. */
export function recoil({ animated, yours, captured, by }: DramaEvents['contact']) {
  if (!yours || !animated || captured.side === by) return null;
  return { delay: 250, heavy: captured.piece !== 'pawn' };
}
