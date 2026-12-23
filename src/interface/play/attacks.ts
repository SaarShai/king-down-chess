import type { GameRules } from '../../game-rules';
import { N, colorOf, piece, type Move } from '../../rules/engine';

/** The inspected piece's first attacks, including defended squares. No move search, cards or future Beast bites. */
export function attackSquares(rules: GameRules, board: Uint8Array, from: number) {
  const squares = new Set<number>();
  if (!board[from]) return squares;
  const side = colorOf(board[from]), target = piece(N, side ? 0 : 1);
  const probe = board.slice(), moves: Move[] = [];
  // genPiece reports captures only. Put an ordinary target on one empty or friendly square at a time.
  // Keep actual opposing pieces in place so a Guard or King retains its capture restrictions.
  for (let to = 0; to < board.length; to++) {
    if (to === from) continue;
    if (!board[to] || colorOf(board[to]) === side) probe[to] = target;
    moves.length = 0;
    rules.genPiece(probe, from, 'attacks', moves);
    if (moves.some(m => m.captures.includes(to))) squares.add(to);
    probe[to] = board[to];
  }
  return squares;
}
