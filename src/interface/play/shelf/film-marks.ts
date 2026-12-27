import { colorOf, file, findKing, rank, type Position } from '../../../rules/engine';
import type { GameRules } from '../../../game-rules';
import type { FilmMarks } from '../../../render/lands/stone';
import { checkersOf } from '../../../move-text';

/** What a clip marks on the board: the King in check and each piece that gives it. At the end of a match also each piece that shuts one of his ways out. */
export function filmMarks(rules: GameRules, pos: Position, mate = false): FilmMarks {
  const king = findKing(pos.board, pos.turn), gold = king < 0 || !rules.inCheck(pos) ? [] : [...new Set(checkersOf(rules, pos).map(({ sq }) => sq))]; if (!gold.length) return { gold, guard: [] };
  const guard = new Set<number>();
  if (mate) for (let square = 0; square < 64; square++) {
    const code = pos.board[square]; if (square === king || Math.max(Math.abs(file(square) - file(king)), Math.abs(rank(square) - rank(king))) > 1 || code && colorOf(code) === pos.turn) continue;
    const board = pos.board.slice(); board[square] = board[king]; board[king] = 0;
    for (const { sq } of checkersOf(rules, { ...pos, board })) if (!gold.includes(sq)) guard.add(sq);
  }
  return { king, gold, guard: [...guard] };
}

