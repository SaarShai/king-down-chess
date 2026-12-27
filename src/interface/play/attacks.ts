import type { GameRules } from '../../game-rules';
import { A, K, N, colorOf, piece, typeOf, type Color, type Move, type Position } from '../../rules/engine';
import { pieces } from './texts';
import { armKey } from './turn';

/** The inspected piece's first attacks, including defended squares. No move search, cards or future Beast bites. */
export function attackSquares(rules: GameRules, board: Uint8Array, from: number) {
  const squares = new Set<number>();
  if (!board[from]) return squares;
  const side = colorOf(board[from]), target = piece(N, side ? 0 : 1);
  const probe = board.slice(), moves: Move[] = [], king = board.indexOf(piece(K, side ? 0 : 1));
  const captured = (to: number) => { moves.length = 0; rules.genPiece(probe, from, 'attacks', moves); return moves.some(m => m.captures.includes(to)); };
  // genPiece reports captures only. Put an ordinary target on one empty or friendly square at a time.
  // Keep actual opposing pieces in place so a Guard or King retains its capture restrictions.
  for (let to = 0; to < board.length; to++) {
    if (to === from) continue;
    const free = !board[to] || colorOf(board[to]) === side;
    if (free) probe[to] = target;
    if (captured(to)) squares.add(to);
    // Beside a Mercy or Holy Light King an ordinary piece is safe, but the King himself is not: ask for him on that square.
    else if (free && king >= 0 && Math.max(Math.abs((to & 7) - (king & 7)), Math.abs((to >> 3) - (king >> 3))) === 1) {
      probe[to] = board[king]; probe[king] = target;
      if (captured(to)) squares.add(to);
      probe[king] = board[king];
    }
    probe[to] = board[to];
  }
  return squares;
}

/** What one enemy piece can capture in one turn: every victim of its legal moves, and the most that one of them captures. */
export interface Reach { victims: ReadonlySet<number>; most: number }
let last: { rules: GameRules; pos: Position; from: number; reach: Reach } | undefined;

/** The engine's legal moves for the side of that piece, as if its turn began on this board. When that side already moves, the
 * position stays as it is. A King is never a victim, so a check on the player changes nothing else. A card or a counted power
 * is a choice of its own, as in the marks of the player's own pieces: it does not count here. */
export function captureReach(rules: GameRules, pos: Position, from: number): Reach {
  if (last?.pos === pos && last.from === from && last.rules === rules) return last.reach;
  const victims = new Set<number>(), side = colorOf(pos.board[from]) as Color;
  let most = 0;
  if (pos.board[from]) {
    // The rest of a turn that has begun (Haste, a free mark, a Beast's count, en passant) belongs to the other side.
    const turn = pos.turn === side ? pos
      : { ...pos, turn: side, haste: undefined, rage: undefined, free: undefined, beastRun: undefined, ep: undefined };
    for (const move of rules.legalMoves(turn)) {
      if (move.from !== from || armKey(move) || move.captures.some(sq => typeOf(pos.board[sq]) === K)) continue;
      for (const sq of move.captures) victims.add(sq);
      most = Math.max(most, move.captures.length);
    }
  }
  const reach = { victims, most };
  last = { rules, pos, from, reach };
  return reach;
}

/** The marks of an inspected enemy: `capture` on each piece that it can capture in one turn, a whole Beast chain included,
 * and the small `attack` mark on the squares that its first attack covers. A piece that is safe now has no mark. */
export function reachMarks(rules: GameRules, pos: Position, from: number): Map<number, 'capture' | 'attack'> {
  const marks = new Map<number, 'capture' | 'attack'>(), side = colorOf(pos.board[from]);
  for (const sq of captureReach(rules, pos, from).victims) marks.set(sq, 'capture');
  for (const sq of attackSquares(rules, pos.board, from)) {
    const code = pos.board[sq];
    if (!marks.has(sq) && (!code || colorOf(code) === side || typeOf(code) === K)) marks.set(sq, 'attack');
  }
  return marks;
}

/** The Archer guards these empty squares. They are never landing squares or selectable shots. */
export function emptyShots(rules: GameRules, pos: Position, from: number) {
  if (!pos.board[from] || typeOf(pos.board[from]) !== A) return [];
  return [...attackSquares(rules, pos.board, from)].filter(sq => !pos.board[sq]);
}

/** One line for a chain: a piece that captures once needs no count. "Up to" when more pieces are marked than one chain can reach. */
export function reachLine(rules: GameRules, pos: Position, from: number): string {
  const { victims, most } = captureReach(rules, pos, from);
  if (most < 2) return '';
  const upTo = victims.size > most ? 'up to ' : '';
  return `Their ${pieces[typeOf(pos.board[from])].name} can capture ${upTo}${most} of your pieces in 1 turn.`;
}
