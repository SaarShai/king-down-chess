import { expect, it } from 'vitest';
import { GameRules } from '../../game-rules';
import { status } from '../../rules/engine';
import { setPuzzles } from '../../puzzles/daily';
import { puzzleGame } from '../../puzzles/play';
import { quietCount, QUIET_LIMIT, QUIET_SHOWN_FROM } from './quiet-count';

const { rules } = new GameRules({});

it('uses the limit at which the engine draws the game', () => {
  const { pos } = puzzleGame(setPuzzles(1)[0]);
  expect(status({ ...pos, halfmove: QUIET_LIMIT - 1 })).toBe('playing');
  expect(status({ ...pos, halfmove: QUIET_LIMIT })).toBe('draw50');
});

it('shows only near the limit, and never in a game without that draw', () => {
  expect(quietCount({ halfmove: 0 }, rules)).toBe('');
  expect(quietCount({ halfmove: QUIET_SHOWN_FROM - 1 }, rules)).toBe('');
  expect(quietCount({ halfmove: QUIET_SHOWN_FROM }, rules)).toBe('90 actions without capture or pawn move. Draw at 100.');
  expect(quietCount({ halfmove: 99 }, { ...rules, fiftyMove: false })).toBe('');
});

it('reads the count of the live puzzle: a quiet action adds one, a capture hides the line', () => {
  const game = puzzleGame(setPuzzles(1)[1]);
  expect(quietCount(game.pos, game.context.rules)).toBe('99 actions without capture or pawn move. Draw at 100.');
  const after = (capture: boolean) => game.context.makeMove(game.pos, game.context.legalMoves(game.pos).find(m => !!m.captures.length === capture && (capture || !m.power))!);
  expect(quietCount(after(false), game.context.rules)).toBe('100 actions without capture or pawn move. Draw at 100.');
  const captures = game.context.legalMoves(game.pos).some(m => m.captures.length);
  if (captures) expect(quietCount(after(true), game.context.rules)).toBe('');
});
