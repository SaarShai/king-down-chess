import { expect, it } from 'vitest';
import { parseSq } from '../../rules/engine';
import { SEASON_1, seasonPuzzle } from '../../puzzles/season-1';
import { judgeTurn, puzzleGame } from '../../puzzles/play';
import { trapReply } from './spring';

it('shows the actual answer in Glass Needle without adding a move or changing the replay', () => {
  const puzzle = seasonPuzzle('glass-needle')!, game = puzzleGame(puzzle);
  const start = game.pos;
  expect(trapReply(game, puzzle.trap?.reply)).toBeUndefined();
  game.playLan(['Ae2-f2']);
  expect(judgeTurn(puzzle, game)).toEqual({ kind: 'wrong', trapWhy: puzzle.trap?.why });
  const played = game.pos, show = trapReply(game, puzzle.trap?.reply)!;
  expect(show.first.pos).toBe(start);
  expect(show.answer.before).toBe(played);
  expect(show.answer.move.captures).toEqual([parseSq('f2')]);
  expect(show.answer.after.board[parseSq('f2')]).toBe(0);
  expect(show.answer.after.board[parseSq('h2')]).toBe(start.board[parseSq('h2')]);
  expect(game.pos).toBe(played);
  expect(game.history).toHaveLength(1);
  expect(trapReply(game)).toBeUndefined();
  expect(trapReply(game, 'Ah2*g2')).toBeUndefined();
});

it('only shows a legal response to a completed planted mistake throughout the season', () => {
  const missed: string[] = [], shown: string[] = [];
  for (const puzzle of SEASON_1) {
    const game = puzzleGame(puzzle), trap = puzzle.trap!;
    expect(game.playLan([trap.lan]), puzzle.id).toBe(1);
    expect(trap.why.trim(), puzzle.id).not.toBe('');
    expect(judgeTurn(puzzle, game), puzzle.id).toEqual({ kind: 'wrong', trapWhy: trap.why });
    const response = trapReply(game, trap.reply);
    if (!trap.reply || game.pos.turn === game.history[0].pos.turn) {
      expect(response, puzzle.id).toBeUndefined();
      continue;
    }
    if (!response) { missed.push(puzzle.id); continue; }
    shown.push(puzzle.id);
    expect(game.playLan([trap.reply]), puzzle.id).toBe(1);
    expect(response.answer.after.board, puzzle.id).toEqual(game.pos.board);
    expect(response.answer.after.turn, puzzle.id).toBe(game.pos.turn);
  }
  expect(missed).toEqual([]);
  expect(shown).toHaveLength(242);
});
