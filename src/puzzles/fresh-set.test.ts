import { describe, expect, it } from 'vitest';
import type { Game } from '../game';
import { ALL_PUZZLES } from './index';
import { judgeTurn, puzzleGame, solutionTurns } from './play';
import { FRESH_SET } from './fresh-set';
import { SEASON_1 } from './season-1';
import type { PuzzleTreeNode, TacticPuzzle } from './types';

const board = (fen: string) => fen.split(' ')[0];

/** End the open turn of the solver with the first legal action that ends it (after a free first action). */
function endTurn(game: Game) {
  const mover = game.pos.turn;
  while (game.pos.turn === mover && game.status === 'playing') {
    const move = game.legal.find(m => game.context.makeMove(game.pos, m).turn !== mover) ?? game.legal[0];
    game.play(move);
  }
}

/** Each path from the root to an end of the tree, as its actions. */
function paths(node: PuzzleTreeNode, line: string[] = []): string[][] {
  const lans = Object.keys(node.moves);
  return lans.length ? lans.flatMap(lan => paths(node.moves[lan], [...line, lan])) : [line];
}

describe('fresh set: the pack', () => {
  const words = (text: string): number => text.trim().split(/\s+/).length;

  it('has 25 puzzles or more, each id once', () => {
    expect(FRESH_SET.length).toBeGreaterThanOrEqual(25);
    expect(new Set(FRESH_SET.map(p => p.id)).size).toBe(FRESH_SET.length);
  });

  it('holds no puzzle of the bank: no id and no board of Season 1, the tactics pack or the teaching pack', () => {
    const bank = [...SEASON_1, ...ALL_PUZZLES];
    const ids = new Set(bank.map(p => p.id)), boards = new Set(bank.map(p => board(p.fen)));
    expect(FRESH_SET.filter(p => ids.has(p.id) || boards.has(board(p.fen))).map(p => p.id)).toEqual([]);
    expect(new Set(FRESH_SET.map(p => board(p.fen))).size).toBe(FRESH_SET.length);
  });

  it('each puzzle is a mate in two or three turns, with a short prompt and reason', () => {
    for (const p of FRESH_SET) {
      expect(['mate-in-2', 'mate-in-3'], p.id).toContain(p.goal);
      expect(p.turns, p.id).toBe(p.goal === 'mate-in-2' ? 2 : 3);
      expect([1, 2, 3], p.id).toContain(p.difficulty);
      expect(words(p.prompt), `${p.id}: ${p.prompt}`).toBeLessThanOrEqual(10);
      expect(words(p.explanation), `${p.id}: ${p.explanation}`).toBeLessThanOrEqual(20);
    }
  });

  it('shows each new piece, a king power and a card', () => {
    const categories = new Set(FRESH_SET.map(p => p.category));
    for (const category of ['archer', 'beast', 'guard', 'maester', 'paladin', 'king', 'card']) expect(categories, category).toContain(category);
  });

  it('has both seats: White and Black to move', () => {
    const seats = FRESH_SET.map(p => p.fen.split(' ')[1]);
    expect(seats).toContain('w');
    expect(seats).toContain('b');
  });
});

describe.each(FRESH_SET.map(p => [p.id, p] as const))('fresh set: %s', (_, p: TacticPuzzle) => {
  it('starts legal under the balanced powers, with a tree and a trap', () => {
    expect(p.base).toBe('balanced');
    expect(Object.keys(p.rules).every(k => k === 'kings' || k === 'hands')).toBe(true);
    const game = puzzleGame(p);
    expect(game.status).toBe('playing');
    expect(game.pos.turn).toBe(p.fen.split(' ')[1] === 'w' ? 0 : 1);
    expect(p.tree && p.trap && p.endKey).toBeTruthy();
    expect(solutionTurns(p).filter(t => t.solver)).toHaveLength(p.turns ?? 1);
  });

  it('the written line replays and the judge solves it', () => {
    const game = puzzleGame(p), turns = solutionTurns(p);
    for (const turn of turns) {
      expect(game.playLan(turn.lans)).toBe(turn.lans.length);
      if (!turn.solver) continue;
      expect(judgeTurn(p, game).kind).toBe(turn === turns.filter(t => t.solver).at(-1) ? 'solved' : 'reply');
    }
    expect(game.context.positionKey(game.pos)).toBe(p.endKey);
  });

  it('each defence of the tree: the judge plays on and solves within the turns', () => {
    for (const line of paths(p.tree!)) {
      const game = puzzleGame(p), solver = game.pos.turn;
      let turns = 0;
      for (const lan of line) {
        const mover = game.pos.turn;
        expect(game.playLan([lan]), `${line.join(' ')}: ${lan}`).toBe(1);
        if (mover !== solver || game.pos.turn === solver) continue;
        turns++;
        const verdict = judgeTurn(p, game);
        if (verdict.kind === 'reply') {
          expect(verdict.remainingTurns).toBeGreaterThanOrEqual(1);
          expect(verdict.remainingTurns).toBeLessThanOrEqual((p.turns ?? 1) - turns);
        } else expect(verdict.kind, line.join(' ')).toBe('solved');
      }
      expect(turns).toBeLessThanOrEqual(p.turns ?? 1);
      expect(judgeTurn(p, game).kind, line.join(' ')).toBe('solved');
    }
  }, 60_000); // the largest tree has about 300 actions: each path replays and judges each turn

  it('the Bot replies with an action of the tree until the end', () => {
    const game = puzzleGame(p), solver = game.pos.turn;
    let node = p.tree!;
    for (let turn = 0; turn < (p.turns ?? 1); turn++) {
      // The solver plays the first action of the tree until the turn ends.
      while (game.pos.turn === solver) { const lan = Object.keys(node.moves)[0]; game.playLan([lan]); node = node.moves[lan]; }
      const verdict = judgeTurn(p, game);
      if (verdict.kind === 'solved') return;
      expect(verdict.kind).toBe('reply');
      if (verdict.kind !== 'reply') return;
      for (const lan of verdict.lans) { expect(node.moves[lan]).toBeDefined(); node = node.moves[lan]; }
      expect(game.playLan(verdict.lans)).toBe(verdict.lans.length);
    }
    throw new Error('no solve within the turns');
  });

  it.runIf(p.goal.startsWith('mate'))('the tree holds each mate of the solver: no mate in one or two actions is out of it', () => {
    const solver = puzzleGame(p).pos.turn, missing: string[] = [];
    const walk = (node: PuzzleTreeNode, line: string[]) => {
      if (!Object.keys(node.moves).length) return;
      const game = puzzleGame(p);
      game.playLan(line);
      if (game.pos.turn === solver) {
        const ctx = game.context;
        for (const m of game.legal) {
          const lan = ctx.toLan(game.pos, m), next = ctx.makeMove(game.pos, m);
          if (next.turn !== solver) { if (!node.moves[lan] && ctx.status(next) === 'checkmate') missing.push([...line, lan].join(' ')); continue; }
          for (const m2 of ctx.legalMoves(next)) {
            const lan2 = ctx.toLan(next, m2), end = ctx.makeMove(next, m2);
            if (end.turn !== solver && !node.moves[lan]?.moves[lan2] && ctx.status(end) === 'checkmate') missing.push([...line, lan, lan2].join(' '));
          }
        }
      }
      for (const [lan, child] of Object.entries(node.moves)) walk(child, [...line, lan]);
    };
    walk(p.tree!, []);
    expect(missing).toEqual([]);
  });

  it('the trap is wrong and the judge gives its reason', () => {
    const game = puzzleGame(p);
    expect(game.playLan([p.trap!.lan])).toBe(1);
    endTurn(game);
    expect(judgeTurn(p, game)).toEqual({ kind: 'wrong', trapWhy: p.trap!.why });
  });
});
