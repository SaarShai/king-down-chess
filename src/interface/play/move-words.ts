import { K, sqName, typeOf, type Move, type Position } from '../../rules/engine';
import { pieces, spentName } from './texts';

const nameOf = (code: number) => pieces[typeOf(code)]?.name ?? 'Piece';
/** One action in the fewest plain words, for the scrolls: "Bishop to a5", "Pawn captures d4", "Archer shoots e1". */
export function moveWords(before: Position, move: Move): string {
  const piece = nameOf(before.board[move.from]), to = sqName(move.to), from = sqName(move.from);
  if (move.power) {
    const name = spentName(move);
    switch (move.power) {
      case 'freeze': case 'ward': case 'quake': case 'quakeb': return `${name} on ${from}`;
      case 'firewall': return name;
      case 'sacrifice': return `${name}: ${pieces[move.promo!].name} back on ${to}`;
      case 'salvation': return `${name}: ${pieces[move.drop!].name} back on ${to}`;
      case 'morphp': case 'morph': case 'morphb': return `${name}: ${piece} becomes ${pieces[move.promo!].name}`;
    }
    return `${name}: ${moveWords(before, { ...move, power: undefined, via: undefined })}`;
  }
  if (move.shove) return `${piece} pushes ${nameOf(before.board[move.shove.from])} to ${sqName(move.shove.to)}`;
  if (move.swap) return `${piece} swaps with ${nameOf(before.board[move.to])}`;
  const promo = move.promo ? `, now a ${pieces[move.promo].name}` : '';
  if (move.captures.length) return `${piece} ${move.from === move.to && typeOf(before.board[move.from]) !== K ? 'shoots' : 'captures'} ${move.captures.map(sqName).join(', ')}${promo}`;
  return `${piece} to ${to}${promo}`;
}
