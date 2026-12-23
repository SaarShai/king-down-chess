import type { DramaEvents, DramaMove } from '../drama';

/** The portrait follows the same side and king as the public piece on the board. */
export function costume({ kings, you }: Pick<DramaEvents['matchStart'], 'kings' | 'you'>) {
  const side = you ? 0 : 1, king = kings[side];
  const team = side ? '-b' : '-w', suit = king.toLowerCase() + team;
  if (king === 'Shadow') return { king, side, pose: 'shadow', body: side ? 'guard' : 'guard-w', head: side ? 'helm' : suit,
    desk: side ? 'point' : 'point-w', phone: side ? 'reach' : 'reach-w', deal: side ? 'deal-b' : 'deal-shadow-w' } as const;
  if (king === 'Spirit') return { king, side, pose: 'ivory', body: side ? 'mantle-b' : 'mantle', head: side ? suit : 'beard',
    desk: side ? 'summon-b' : 'summon', phone: side ? 'beckon-b' : 'beckon', deal: side ? 'deal-spirit-b' : 'deal-w' } as const;
  if (king === 'Mud') return { king, side, body: 'earth' + team, head: suit, pose: 'earth',
    release: 'hammer' + team, guard: 'brace' + team, charge: null, deal: 'deal-earth' + team } as const;
  if (king === 'Frost') return { king, side, body: 'glacier' + team, head: suit, pose: 'frost',
    release: 'bind' + team, guard: 'salute' + team, charge: 'shard' } as const;
  if (king === 'Flame') return { king, side, body: 'embers' + team, head: suit, pose: 'flame',
    release: 'flare' + team, guard: 'parry' + team, charge: 'fire' } as const;
  return { king, side, body: 'horizon' + team, head: suit, pose: 'sky',
    release: 'soar' + team, guard: 'shelter' + team, charge: 'wings' } as const;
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
