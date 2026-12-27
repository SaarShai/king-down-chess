import { expect, it } from 'vitest';
import type { Game } from '../../game';
import { DAILY_SETS } from '../../puzzles/daily-sets';
import { judgeTurn, puzzleGame } from '../../puzzles/play';
import { NEW_PACK } from '../../puzzles/new-pack';
import { DAILY_NEW, SEASON_1, seasonPuzzle } from '../../puzzles/season-1';
import { SCENES } from '../finish/scenes';
import { oneHop } from '../play/first/hop';
import { tryGame } from '../play/try-piece';
import { findKing, sqName, type Move, type Position } from '../../rules/engine';
import { wrongReason } from './missed-mate';

/** Every complete turn from the position. */
function turnsOf(game: Game, pos: Position, line: string[] = [], side = pos.turn): { lans: string[]; end: Position; move: Move; moves: number }[] {
  return game.context.legalMoves(pos).flatMap(move => {
    const end = game.context.makeMove(pos, move), lans = [...line, game.context.toLan(pos, move)];
    return end.turn === side && game.context.status(end) === 'playing' ? turnsOf(game, end, lans, side) : [{ lans, end, move, moves: lans.length }];
  });
}

/** The side to move cannot mate within `n` turns, by a plain full search. */
const noMate = (game: Game, pos: Position, n: number): boolean => turnsOf(game, pos).every(t => {
  const now = game.context.status(t.end);
  return now !== 'checkmate' && (n === 1 || now !== 'playing' || turnsOf(game, t.end).some(d => game.context.status(d.end) !== 'playing' || noMate(game, d.end, n - 1)));
});

it('a trap text never speaks for another turn that starts with the same free mark', () => {
  let marks = 0;
  for (const p of SEASON_1) {
    const start = puzzleGame(p);
    if (start.context.makeMove(start.pos, start.legal.find(m => start.context.toLan(start.pos, m) === p.trap!.lan)!).turn !== start.pos.turn) continue;
    marks++;
    for (const { lans, move } of turnsOf(start, start.pos)) {
      if (lans[0] !== p.trap!.lan || move.pass) continue;
      const game = puzzleGame(p);
      game.playLan(lans);
      expect(judgeTurn(p, game), `${p.id} ${lans.join(' ')}`).not.toHaveProperty('trapWhy');
    }
  }
  expect(marks).toBe(8);
});

it('a checkmate puzzle names the escape where the count of quiet turns ends the game', () => {
  let counted = 0;
  for (const p of SEASON_1) {
    if (!p.goal.startsWith('mate-in-')) continue;
    const start = puzzleGame(p);
    if (start.pos.halfmove < 98) continue;
    for (const { lans } of turnsOf(start, start.pos)) {
      const game = puzzleGame(p);
      game.playLan(lans);
      if (game.status !== 'draw50') continue;
      counted++;
      expect(wrongReason(game, p.goal, p.turns ?? 1), `${p.id} ${lans.join(' ')}`).not.toMatch(/draw/);
    }
  }
  expect(counted).toBeGreaterThan(0);
});

it('the first visit says that the King gets away only when he does', () => {
  let away = 0;
  for (const make of [() => oneHop().game, ...Object.values(SCENES).map(scene => () => tryGame(scene))]) {
    for (const { lans } of turnsOf(make(), make().pos)) {
      const game = make();
      game.playLan(lans);
      if (game.status === 'checkmate') continue;
      const why = wrongReason(game, 'mate-in-1', 1), at = `${lans.join(' ')}: ${why}`;
      const square = /^Their King can escape to (\w+)\.$/.exec(why)?.[1];
      expect(why === 'Their King is not in check.', at).toBe(game.status === 'playing' && !game.inCheck);
      if (square) { away++; expect(game.legal.some(m => sqName(m.to) === square && m.from === findKing(game.pos.board, game.pos.turn)), at).toBe(true); }
    }
  }
  expect(away).toBeGreaterThan(0);
});

it('each wrong first turn of the launch days gets a true reason: the answer that it names is legal and stops the mate', () => {
  let named = 0;
  for (const id of DAILY_SETS.slice(27, 41).flat()) {
    const p = seasonPuzzle(id)!, left = p.turns ?? 1, start = puzzleGame(p);
    for (const { lans } of turnsOf(start, start.pos)) {
      const game = puzzleGame(p);
      game.playLan(lans);
      const verdict = judgeTurn(p, game);
      if (verdict.kind !== 'wrong' || verdict.trapWhy) continue;
      const why = wrongReason(game, p.goal, left), at = `${id} ${lans.join(' ')}: ${why}`;
      expect(why, at).toMatch(/^[A-Z][^—]{10,69}\.$/);
      const answer = left > 1 && /^Their \w+ can (?:capture on|go to) (\w+)\./.exec(why);
      if (!answer) continue;
      named++;
      expect(turnsOf(game, game.pos).some(d => d.moves === 1 && [d.move.to, ...d.move.captures].map(sqName).includes(answer[1])
        && (game.context.status(d.end) !== 'playing' || noMate(game, d.end, left - 1))), at).toBe(true);
    }
  }
  expect(named).toBeGreaterThan(300);
});

it('says that the answer gives check: that is why your Queen cannot run', () => {
  const p = [...NEW_PACK, ...DAILY_NEW].find(x => x.id === 'bodyguards')!, game = puzzleGame(p);
  expect(game.playLan(['Qh5-h8'])).toBe(1);
  expect(wrongReason(game, 'save-queen', 2)).toBe('Their Archer goes to g2 with check. Then your Queen is lost.');
});
