import { describe, expect, it } from 'vitest';
import studies from './daily-studies.json';
import { DAILY_SETS } from './daily-sets';
import { NEW_PACK } from './new-pack';
import { DAILY_NEW, SEASON_1 } from './season-1';
import { TEACHING_PACK } from './index';
import { judgeTurn, puzzleGame, solutionTurns } from './play';
import { TRIAL_PACK } from './trial/pack';
import type { PuzzleTreeNode, TacticPuzzle } from './types';

const pack = studies.puzzles as unknown as TacticPuzzle[];

it('keeps the 20 triples distinct from the 83 scheduled sets and the other packs', () => {
  expect(studies.sets).toHaveLength(20);
  expect(studies.sets.flat().sort()).toEqual(pack.map(p => p.id).sort());
  const other = [...SEASON_1, ...DAILY_NEW, ...NEW_PACK, ...TEACHING_PACK, ...TRIAL_PACK];
  for (const field of [(p: TacticPuzzle) => p.id, (p: TacticPuzzle) => p.title, (p: TacticPuzzle) => p.fen.split(' ')[0]]) {
    const earlier = new Set(other.map(field));
    expect(pack.map(field).filter(f => earlier.has(f))).toEqual([]);
    expect(new Set(pack.map(field)).size).toBe(60);
  }
  expect(DAILY_SETS).toHaveLength(83);
  for (const ids of studies.sets) {
    const row = ids.map(id => pack.find(p => p.id === id)!);
    expect(new Set(row.map(p => p.category)).size).toBe(3);
    expect(new Set(row.map(p => p.fen.split(' ')[1])).size).toBe(2);
  }
});

describe.each(pack.map(p => [p.id, p] as const))('study %s', (_, p) => {
  it('gives every defender turn to the player and accepts every finish', () => {
    const turns = solutionTurns(p);
    expect(turns.map(t => t.solver)).toEqual([true, false, true]);
    const start = puzzleGame(p), me = start.pos.turn;
    expect(start.status).toBe('playing');
    const walk = (node: PuzzleTreeNode, line: string[]) => {
      const game = puzzleGame(p);
      expect(game.playLan(line)).toBe(line.length);
      if (node.key !== undefined) expect(game.context.positionKey(game.pos)).toBe(node.key);
      const keys = Object.keys(node.moves);
      if (!keys.length) {
        expect(game.status).toBe('checkmate');
        expect(judgeTurn(p, game).kind).toBe('solved');
        return;
      }
      if (game.pos.turn !== me) {
        expect(judgeTurn(p, game).kind).toBe('reply');
        expect(keys.sort()).toEqual([...new Set(game.legal.map(m => game.context.toLan(game.pos, m)))].sort());
      } else expect(keys).toHaveLength(1);
      for (const key of keys) walk(node.moves[key], [...line, key]);
    };
    walk(p.tree!, []);
  });
});

describe('the replies shown in the revised studies', () => {
  const study = (id: string) => NEW_PACK.find(p => p.id === id)!;

  it('allows the Maester to save the King even after a check on a1', () => {
    const p = study('open-the-window'), game = puzzleGame(p);
    expect(game.playLan([...p.solutionLans, 'Qa4-a1'])).toBe(4);
    expect(game.context.inCheck(game.pos)).toBe(true);
    expect(game.playLan(['Mc2<>b1'])).toBe(1);
  });

  it('gives the Archer reply that leaves one safe square', () => {
    const p = study('step-closer'), game = puzzleGame(p);
    expect(game.playLan(['Kf1-f2'])).toBe(1);
    expect(judgeTurn(p, game)).toEqual({ kind: 'reply', lans: ['Ag2-g3'], remainingTurns: 1 });
    expect(Object.keys(p.tree!.moves['Kf1-f2'].moves['Ag2-g3'].moves)).toEqual(['Kf2-g2']);
  });

  it('proves the trap after the retreat to g1 against every legal second turn', () => {
    const game = puzzleGame(study('step-closer')), ctx = game.context;
    expect(game.playLan(['Kf1-g1', 'Qg4-g3'])).toBe(2);
    expect(game.legal.length).toBeGreaterThan(0);
    for (const answer of game.legal) {
      const pos = ctx.makeMove(game.pos, answer);
      const shot = ctx.legalMoves(pos).find(m => ctx.toLan(pos, m) === 'Ag2-h3');
      expect(shot).toBeDefined();
      expect(ctx.status(ctx.makeMove(pos, shot!))).toBe('checkmate');
    }
  });

  it('accepts both steps along the diagonal when the Queen goes to e2', () => {
    const p = study('cut-the-line');
    for (const step of ['Gf5-e4', 'Gf5-g6']) {
      const game = puzzleGame(p);
      expect(game.playLan(['Ge6-f5', 'Qg2-e2', step])).toBe(3);
      expect(judgeTurn(p, game).kind).toBe('solved');
    }
  });

  it('shows the strongest defence and preserves both mates after the pawn capture', () => {
    const p = study('nobody-panic'), game = puzzleGame(p);
    expect(game.playLan(['Se8-f7'])).toBe(1);
    expect(judgeTurn(p, game)).toEqual({ kind: 'reply', lans: ['Mg8-f8'], remainingTurns: 1 });
    for (const finish of ['Sf7xg8', 'Qd8xg8']) {
      const other = puzzleGame(p);
      expect(other.playLan(['Se8-f7', 'h6xg5', finish])).toBe(3);
      expect(judgeTurn(p, other).kind).toBe('solved');
    }
  });
});
