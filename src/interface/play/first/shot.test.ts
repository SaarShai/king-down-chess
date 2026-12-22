import { expect, it } from 'vitest';
import { parseSq } from '../../../rules/engine';
import { SealRound } from '../seals';
import { lessonLine } from './reading';
import { shots } from './shot';

it('shows both legal shots and lets the player undo either without moving the Archer', () => {
  const round = new SealRound(0), origin = round.cursor;
  expect(shots(round).sort()).toEqual(['d7', 'f7'].map(parseSq));
  round.tap(origin);
  expect(lessonLine(round, round.turn, origin)?.[1]).toBe('Dots are steps.');
  for (const square of ['f7', 'd7']) {
    const target = parseSq(square);
    expect(round.tap(target)).toBe('shot');
    expect(round.turn.position.board[origin]).toBe(round.game.pos.board[origin]);
    expect(round.turn.position.board[target]).toBe(0);
    expect(round.turn.position.board[parseSq('d6')]).toBe(round.game.pos.board[parseSq('d6')]);
    expect(lessonLine(round, round.turn, origin)?.[0]).toBe('The Archer stays put.');
    expect(shots(round)).toEqual([]);
    round.undo();
    expect(shots(round)).toHaveLength(2);
  }
  expect(round.game.history).toHaveLength(0);
});

it('counts staged bites consistently without revealing checkmate', () => {
  const round = new SealRound(1);
  round.tap(round.cursor);
  ['e5', 'f6', 'g7'].forEach((square, i) => {
    round.tap(parseSq(square));
    expect(lessonLine(round, round.turn, null)).toEqual(['Beast captures. ' + (i+1) + ' of 3.',
      i < 2 ? 'Again, or End turn.' : 'End turn or undo.']);
  });
  round.undo();
  expect(lessonLine(round, round.turn, null)?.[1]).toBe('Again, or End turn.');
});
