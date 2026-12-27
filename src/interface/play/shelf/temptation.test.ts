import { expect, test } from 'vitest';
import { setPuzzles } from '../../../puzzles/daily';
import { DAILY_SETS } from '../../../puzzles/daily-sets';
import { judgeTurn, puzzleGame, solutionTurns } from '../../../puzzles/play';
import { filmMarks } from './film-marks';
import { temptation, walkBack } from './temptation';

test('The film of each Daily shows its wrong move and never the answer, and most of them the reply too', () => {
  let replies = 0; const all = DAILY_SETS.map((_, i) => setPuzzles(i + 1)[2]);
  for (const puzzle of all) {
    const record = temptation(puzzle)!; expect(record, puzzle.id).toBeDefined(); const solver = record.history[0].pos.turn, first = record.history.filter(({ pos }) => pos.turn === solver);
    const turn = puzzleGame(puzzle); turn.playLan(first.map(({ lan }) => lan)); expect(judgeTurn(puzzle, turn).kind, puzzle.id).toBe('wrong'); expect(first.map(({ lan }) => lan).join(' '), puzzle.id).not.toBe(solutionTurns(puzzle)[0].lans.join(' '));
    if (record.history.length > first.length) replies++; expect(record.history.length).toBeLessThanOrEqual(3); expect(filmMarks(record.context, record.pos)).toBeDefined();
  }
  expect(replies / all.length).toBeGreaterThan(.9);
});
test('A plain move walks back; a capture does not', () => {
  const board = (pieces: Record<number, number>) => ({ board: Array.from({ length: 64 }, (_, square) => pieces[square] ?? 0) }) as never;
  expect(walkBack(board({ 4: 6, 60: -6 }), { from: 4, to: 12, captures: [] }, board({ 12: 6, 60: -6 }))).toEqual({ from: 12, to: 4, captures: [] });
  expect(walkBack(board({ 4: 6, 12: -1 }), { from: 4, to: 12, captures: [12] }, board({ 12: 6 }))).toBeUndefined();
  expect(walkBack(board({ 4: 6, 20: -1 }), { from: 4, to: 4, captures: [20] }, board({ 4: 6 }))).toBeUndefined();
  expect(walkBack(board({ 8: 1 }), { from: 8, to: 16, captures: [] }, board({ 16: 5 }))).toBeUndefined(); // it became another piece
});
