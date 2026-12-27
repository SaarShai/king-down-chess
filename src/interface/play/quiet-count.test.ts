import { expect, it } from 'vitest';
import { GameRules } from '../../game-rules';
import { sqName, status } from '../../rules/engine';
import { setPuzzles } from '../../puzzles/daily';
import { puzzleGame } from '../../puzzles/play';
import { Game } from '../../game';
import { quietCount, repeatLine, QUIET_LIMIT, QUIET_SHOWN_FROM } from './quiet-count';

const { rules } = new GameRules({});

it('uses the limit at which the engine draws the game', () => {
  const { pos } = puzzleGame(setPuzzles(1)[0]);
  expect(status({ ...pos, halfmove: QUIET_LIMIT - 1 })).toBe('playing');
  expect(status({ ...pos, halfmove: QUIET_LIMIT })).toBe('draw50');
});

it('shows only near the limit, and never in a game without that draw', () => {
  expect(quietCount({ halfmove: 0 }, rules)).toBe('');
  expect(quietCount({ halfmove: QUIET_SHOWN_FROM - 1 }, rules)).toBe('');
  expect(quietCount({ halfmove: QUIET_SHOWN_FROM }, rules)).toBe('No capture and no pawn move: 90 of 100. At 100, it is a draw.');
  expect(quietCount({ halfmove: 99 }, { ...rules, fiftyMove: false })).toBe('');
});

it('in a puzzle speaks only where the draw is the goal and the next quiet turn is that draw', () => {
  expect(quietCount({ halfmove: 99 }, rules, 'Get a draw this turn.')).toBe('A turn without a capture or pawn move is a draw.');
  expect(quietCount({ halfmove: 100 }, rules, 'Get a draw this turn.'), 'the staged turn does not give the answer away').toBe('');
  expect(quietCount({ halfmove: 0 }, rules, 'Get a draw this turn.')).toBe('');
  for (const halfmove of [97, 98, 99]) expect(quietCount({ halfmove }, rules, 'Force mate within two turns.')).toBe('');
});

it('reads the count of the live puzzle: a quiet action adds one, a capture hides the line', () => {
  const game = puzzleGame(setPuzzles(1)[1]);
  expect(quietCount(game.pos, game.context.rules)).toBe('No capture and no pawn move: 99 of 100. At 100, it is a draw.');
  const after = (capture: boolean) => game.context.makeMove(game.pos, game.context.legalMoves(game.pos).find(m => !!m.captures.length === capture && (capture || !m.power))!);
  expect(quietCount(after(false), game.context.rules)).toBe('No capture and no pawn move: 100 of 100. At 100, it is a draw.');
  const captures = game.context.legalMoves(game.pos).some(m => m.captures.length);
  if (captures) expect(quietCount(after(true), game.context.rules)).toBe('');
});

it('warns when the board stands as it did before, and the engine draws at the third time', () => {
  const game = new Game(); game.load(game.context.fromFen('6k1/5ppp/8/8/8/8/5PPP/3Q2K1 w - - 0 1'));
  const seen = ['g1h1', 'g8h8', 'h1g1', 'h8g8', 'g1h1', 'g8h8', 'h1g1', 'h8g8'].map(way => {
    game.play(game.legal.find(m => sqName(m.from) + sqName(m.to) === way && !m.power)!); return [repeatLine(game) !== '', game.status];
  });
  expect(seen.slice(0, 3)).toEqual(Array(3).fill([false, 'playing']));
  expect(seen.slice(3, 7)).toEqual(Array(4).fill([true, 'playing']));
  expect(seen[7][1]).toBe('drawRepetition');
});
