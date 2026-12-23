import { expect, it, vi } from 'vitest';
import { Game } from '../game';
import { DraftTurn } from '../interface/play/turn';
import { boardPressure, musicHeat, opening, type PublicTurn } from './music-heat';

const quiet: PublicTurn = { contacts: 0, pieces: 32, captures: 0, cast: false, check: false };
const heat = (...turns: Partial<PublicTurn>[]) => turns.reduce<ReturnType<typeof musicHeat>>(
  (state, change) => musicHeat(state, { ...quiet, ...change }), opening,
);

it('rises on visible pressure, checks, completed casts and captures within three turns', () => {
  expect(heat({}).heat).toBe('calm');
  expect(heat({ contacts: 4 }).heat).toBe('tense');
  expect(heat({ contacts: 8 }).heat).toBe('battle');
  expect(heat({ check: true }).heat).toBe('battle');
  expect(heat({ cast: true }).heat).toBe('battle');
  expect(heat({ captures: 1 }, {}, { captures: 1 }).heat).toBe('battle');
  expect(heat({ captures: 1 }, {}, {}, { captures: 1 }).heat).toBe('tense');
  expect(heat({ contacts: 5, captures: 1 }).heat).toBe('battle');
  expect(heat({ pieces: 8 }).heat).toBe('last');
  expect(heat({ pieces: 14, check: true }).heat).toBe('last');
  expect(heat({ check: true }, {}, {}, {}, { check: true }).heat).toBe('last');
  expect(heat({ check: true }, {}, {}, {}, {}, { check: true }).heat).toBe('battle');
});

it('rests for a turn before each fall, forgets a solitary dip and keeps only five turns', () => {
  const hot = { cast: true };
  expect(heat(hot, {}).heat).toBe('battle');
  expect(heat(hot, {}, {}).heat).toBe('tense');
  expect(heat(hot, {}, {}, {}).heat).toBe('tense');
  expect(heat(hot, {}, {}, {}, {}).heat).toBe('calm');
  expect(heat(hot, {}, hot, {}).heat).toBe('battle');
  expect(heat(hot, {}, hot, {}, {}, {}).recent).toHaveLength(5);
  expect(opening).toEqual({ heat: 'calm', quieter: false, recent: [] });
});

it('counts the same contacts from both seats and never reads a draft or a hidden hand', () => {
  const game = new Game();
  game.load(game.context.fromFen('4k3/pp3ppp/8/8/3b4/8/PP1Q1PPP/4K3 w - - 0 9'));
  const draft = new DraftTurn(game);
  const before = boardPressure(game.context, game.pos);
  draft.stage(game.legal.find(move => move.captures.length)!);
  expect(boardPressure(game.context, game.pos)).toEqual(before);
  expect(boardPressure(game.context, draft.position)).not.toEqual(before);
  const swapped = game.pos.board.slice().reverse().map(p => p ? p ^ 16 : 0);
  expect(boardPressure(game.context, { board: swapped })).toEqual(before);
  const changed = { ...game.pos, turn: 1, used: [7, 1], drawn: [2, 3], last: ['Freeze', 'Mirror'] };
  expect(boardPressure(game.context, changed)).toEqual(before);
  draft.commit();
  expect(boardPressure(game.context, game.pos).pieces).toBe(before.pieces - 1);
});

it('counts a direct target once for all its promotion choices and chain continuations', () => {
  const pseudoMoves = vi.fn().mockReturnValueOnce([
    { from: 1, captures: [8, 17] }, { from: 1, captures: [8, 9] },
    { from: 49, captures: [56], promo: 4 }, { from: 49, captures: [56], promo: 5 },
  ]).mockReturnValueOnce([{ from: 56, captures: [49] }]);
  expect(boardPressure({ pseudoMoves }, { board: new Uint8Array(64) }).contacts).toBe(3);
  expect(pseudoMoves.mock.calls.map(([pos, mode]) => [pos.turn, mode])).toEqual([[0, 'captures'], [1, 'captures']]);
});
