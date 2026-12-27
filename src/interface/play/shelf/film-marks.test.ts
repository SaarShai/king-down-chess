import { expect, test } from 'vitest';
import { puzzleGame, solutionTurns } from '../../../puzzles/play';
import { setPuzzles } from '../../../puzzles/daily';
import { filmMarks } from './film-marks';

const at = (name: string) => name.charCodeAt(0) - 97 + 8 * (Number(name[1]) - 1);
test('A clip marks nothing before the check, then the King and the piece that gives it, and at a mate each piece that shuts a way out', () => {
  const puzzle = setPuzzles(27)[2], game = puzzleGame(puzzle); expect(filmMarks(game.context, game.pos)).toMatchObject({ gold: [], guard: [] });
  for (const { lans } of solutionTurns(puzzle)) game.playLan(lans); expect(game.status).toBe('checkmate');
  expect(filmMarks(game.context, game.pos, true)).toMatchObject({ king: at('e8'), gold: [at('f7')], guard: [] });
  const end = filmMarks(game.context, game.pos); expect([end.king, end.gold]).toEqual([at('e8'), [at('f7')]]); expect([...end.guard].sort()).toEqual([at('e6'), at('f8')].sort());
});

test('shared match clips mark the Rook guarding g7 even when the King can still go to h7', () => {
  const { context } = puzzleGame(setPuzzles(27)[2]);
  const position = context.fromFen('R6k/8/8/8/8/8/8/K5R1 b - - 0 9');
  expect(context.legalMoves(position).map(move => move.to)).toEqual([at('h7')]);
  const match = filmMarks(context, position), daily = filmMarks(context, position, true);
  expect(match.board.watch).toEqual([at('g1')]);
  expect(daily.board.watch).toBeUndefined();
  expect(daily.guard).toEqual([]);
  expect(match).toMatchObject({ king: at('h8'), gold: [at('a8')], guard: [at('g1')] });
});
