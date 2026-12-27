import { S, typeOf, type Move, type Position } from '../rules/engine';

/** A Beast chain so far: the Beast's code and square, the ply its turn started on, and its bites. */
export interface BeastChain { value: number; at: number; ply: number; bites: number }
/**
 * The combo index of a move's first Beast bite, and the chain after the move. A bot chain is one multi-capture move. A
 * human chain is one move for each bite (main.ts stages them): each starts on the square of the bite before, and its
 * position is the turn's start (ply p) or the turn's start with the bites so far (ply p + 1). Any other move ends it.
 */
export function nextBeastChain(last: BeastChain | null, before: Position, move: Move): { combo: number; chain: BeastChain | null } {
  const value = before.board[move.from];
  if (!value || typeOf(value) !== S || !move.captures.length || move.shove || move.drop !== undefined) return { combo: 0, chain: null };
  const goesOn = !!last && last.value === value && last.at === move.from && (before.ply === last.ply || before.ply === last.ply + 1);
  const combo = goesOn ? last!.bites : 0;
  return { combo, chain: { value, at: move.to, ply: goesOn ? last!.ply : before.ply, bites: combo + move.captures.length } };
}
