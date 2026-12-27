import type { Side } from './game';
import { A, TAG_POWER, typeOf, type Move, type Position, type Color, type Status, type PieceType } from './rules/engine';

/** D8: your win, or either person's win on one device. */
export function shouldPlayCeremony(status: Status, turn: Color, sides: readonly [Side, Side], linkSide: Color | null, resigned: Color | null): boolean {
  if (status !== 'checkmate' || resigned != null) return false;
  const winner = (1 - turn) as Color;
  return linkSide != null ? winner === linkSide : sides[winner] === 'human';
}

/** A short act for a review tile. */
export function ceremonyMoveLabel(pos: Position, move: Move, pieceName: (type: PieceType) => string): string {
  const name = pieceName(typeOf(pos.board[move.from]));
  const piece = name[0].toUpperCase() + name.slice(1);
  if (move.power) {
    if (move.power === 'flight') return `${piece} flies`;
    if (move.power === 'sacrifice') return `Sacrifice restores ${pieceName(move.promo!)}`;
    const power = move.power === 'skylift' ? 'Lift' : TAG_POWER[move.power].replace(/([a-z])([A-Z])/g, '$1 $2').replace('Earth Quake', 'Earthquake');
    return move.from === move.to
      ? `${power} on ${pieceName(typeOf(pos.board[move.to]))}`
      : `${piece} moves with ${power}`;
  }
  if (move.swap) return `${piece} swaps`;
  if (move.shove) return `${piece} pushes ${pieceName(typeOf(pos.board[move.shove.from]))}`;
  if (move.captures.length) return `${piece} ${typeOf(pos.board[move.from]) === A && move.from === move.to ? 'shoots' : 'captures'} ${pieceName(typeOf(pos.board[move.captures[0]]))}`;
  if (move.promo) return `${piece} becomes ${pieceName(move.promo)}`;
  return `${piece} moves`;
}
