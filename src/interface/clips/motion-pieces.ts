/** What follows a plain move of a chess piece: a pawn that becomes a new piece, and the rook of a castling king. */
import { typeOf, type Move, type Position } from '../../rules/engine';
import type { Actor, Cell, Line, Scene } from './motion';

type Point = { x: number; y: number };
interface Kit { line: Line; me(s: Scene): Actor; on(s: Scene, sq: number): Actor; go(at: number, who: (s: Scene) => Actor, a: Point, b: Point, leap: boolean): number; cell: Cell; to: Point }

export function afterMove(move: Move, after: Position, { line, me, on, go, cell, to }: Kit): void {
  if (move.castle) { const { from, to: goal } = move.castle; go(line.end - 120, s => on(s, from), cell(from), cell(goal), true); line.at(line.end, 160, () => {}); }
  if (move.promo) { // it glows, and stands there as the new piece in a ring of sparks
    const at = line.end + 60, code = after.board[move.to];
    line.at(at, 420, (_k, u, s) => { const f = me(s); f.look = u < 60 || u > 120 && u < 180 || u > 240 && u < 300 ? 'white' : u < 300 ? 'gold' : 'plain'; if (u > 120 && typeOf(f.code) !== typeOf(code)) f.code = code; f.crouch = u < 120; });
    line.at(at + 60, 420, (k, _u, s) => s.sparks.push(pen => { const [x, y] = pen.foot(to.x, to.y); for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283, r = 12 + 26 * k; pen.block(x + Math.cos(a) * r, y - 26 + Math.sin(a) * r, k < .5 ? 4 : 2, i % 2 ? '#ffd768' : '#fff6e2'); } }), true);
    line.at(at + 480, 120, () => {});
  }
}
