import { describe, expect, it } from 'vitest';
import { TEACHING_PACK } from './index';
import { isReachGoal, remaining, stoppingAnswer } from './goal-reach';
import { breaker, holding, isHoldGoal, type HoldGoal } from './hold';
import { finishLine } from './finish-line';
import { NEW_PACK as WAITING } from './new-pack';
import { TRIAL_PACK } from './trial/pack';
import { judgeTurn, puzzleGame, solutionTurns } from './play';
import { judgeSleeping, rightTurns } from './sleeping';
import { DAILY_NEW, SEASON_1 } from './season-1';
import { K, colorOf, piece, typeOf, type Move, type Position } from '../rules/engine';
import type { PuzzleTreeNode, TacticPuzzle } from './types';

/** The new puzzles in no set yet, and those that a Daily set holds already. */
const NEW_PACK = [...WAITING, ...DAILY_NEW];
const board = (fen: string) => fen.split(' ')[0];
const paths = (node: PuzzleTreeNode, line: string[] = []): string[][] => {
  const lans = Object.keys(node.moves);
  return lans.length ? lans.flatMap(lan => paths(node.moves[lan], [...line, lan])) : [line];
};

describe('the new puzzles', () => {
  it('repeat no id, title or board of the Daily, of Learn or of each other', () => {
    const old = [...SEASON_1, ...TEACHING_PACK];
    for (const of of [(p: TacticPuzzle) => p.id, (p: TacticPuzzle) => p.title, (p: TacticPuzzle) => board(p.fen)]) {
      const all = NEW_PACK.map(of), known = new Set(old.map(of));
      expect(all.filter((value, i) => known.has(value) || all.indexOf(value) !== i)).toEqual([]);
    }
  });
});

describe('the last line of a puzzle', () => {
  it('says the draw when another capture than the written one leaves you stuck', () => {
    const p = NEW_PACK.find(x => x.id === 'down-to-nothing')!, game = puzzleGame(p);
    expect(game.playLan(['Oc4-b5', 'Sc6xb5', 'Ob4>b5-b6', 'Sb6xb5'])).toBe(4);
    expect(game.status).toBe('stalemate');
    expect(finishLine(p, game)).toBe('You have no move left: a draw.');
  });
});

describe('a build for players', () => {
  const bundle = async (env: Record<string, string>) => {
    const { build } = await import('vite');
    const define = Object.fromEntries(Object.entries(env).map(([key, value]) => [`import.meta.env.${key}`, JSON.stringify(value)]));
    const out = await build({ configFile: false, envFile: false, logLevel: 'silent', define, build: { write: false, minify: false, lib: { entry: 'src/puzzles/season-1.ts', formats: ['es'] } } });
    return [out].flat().flatMap(x => 'output' in x ? x.output : []).map(x => x.type === 'chunk' ? x.code : '').join('');
  };

  it('holds the season and no new puzzle; a playtest build holds both', async () => {
    const normal = await bundle({}), playtest = await bundle({ VITE_NEW_PUZZLES: '1' });
    for (const code of [normal, playtest]) expect(code).toContain(SEASON_1[0].id);
    const hidden = [...WAITING, ...TRIAL_PACK];
    expect(hidden.filter(p => normal.includes(p.id) || normal.includes(p.title)).map(p => p.id)).toEqual([]);
    expect(hidden.filter(p => !playtest.includes(p.id))).toEqual([]);
  }, 60_000);
});

describe.each(NEW_PACK.filter(p => !p.sleeps).map(p => [p.id, p] as const))('new puzzle: %s', (_, p) => {
  it('has two or three turns, and the written line solves it', () => {
    expect(['mate-in-2', 'mate-in-3', 'capture-queen', 'lone-king', 'save-queen', 'stay-alive', 'stuck']).toContain(p.goal);
    expect(p.base).toBe('balanced');
    const game = puzzleGame(p), turns = solutionTurns(p);
    expect(game.status).toBe('playing');
    expect(turns.filter(t => t.solver)).toHaveLength(p.turns!);
    for (const turn of turns) {
      expect(game.playLan(turn.lans)).toBe(turn.lans.length);
      if (turn.solver) expect(judgeTurn(p, game).kind).toBe(turn === turns.at(-1) ? 'solved' : 'reply');
      // You are stuck only after the Bot's answer.
      if (turn.solver && p.goal === 'stuck' && turn === turns.at(-2)) expect(judgeTurn(p, game)).toEqual({ kind: 'reply', lans: turns.at(-1)!.lans, remainingTurns: 0 });
    }
    if (p.endKey !== undefined) expect(game.context.positionKey(game.pos)).toBe(p.endKey);
  });

  it('each defence of the tree still loses in time', () => {
    for (const line of paths(p.tree!)) {
      const game = puzzleGame(p), solver = game.pos.turn;
      for (const lan of line) {
        const mover = game.pos.turn;
        expect(game.playLan([lan]), `${line.join(' ')}: ${lan}`).toBe(1);
        if (mover === solver && game.pos.turn !== solver) expect(judgeTurn(p, game).kind, line.join(' ')).not.toBe('wrong');
      }
      if (p.goal === 'stuck' && game.pos.turn === solver) expect(game.status, line.join(' ')).toBe('stalemate');
      else expect(judgeTurn(p, game).kind, line.join(' ')).toBe('solved');
    }
  }, p.id === 'have-my-seat' || p.id === 'wall-in-between' ? 120_000 : 60_000);

  it('the tree holds each legal defence', () => {
    const solver = puzzleGame(p).pos.turn;
    const walk = (node: PuzzleTreeNode, line: string[]) => {
      if (!Object.keys(node.moves).length) return;
      const game = puzzleGame(p);
      game.playLan(line);
      if (game.pos.turn !== solver) expect(Object.keys(node.moves).sort(), line.join(' ')).toEqual([...new Set(game.legal.map(m => game.context.toLan(game.pos, m)))].sort());
      for (const [lan, child] of Object.entries(node.moves)) walk(child, [...line, lan]);
    };
    walk(p.tree!, []);
  }, 60_000);

  // The generator built the tree. This walks every turn again with the goal's own test.
  it.runIf(isReachGoal(p.goal))('one first action reaches the goal, and the tree holds each right last action', () => {
    const goal = p.goal as 'capture-queen' | 'lone-king', start = puzzleGame(p), ctx = start.context, bot = (start.pos.turn ^ 1) as 0 | 1;
    expect(p.turns).toBe(2);
    expect(Object.keys(p.tree!.moves)).toHaveLength(1);
    for (const m of start.legal) {
      const lan = ctx.toLan(start.pos, m), game = puzzleGame(p);
      expect(game.playLan([lan])).toBe(1);
      expect(remaining(game.pos, goal, bot).length, lan).toBeGreaterThan(0);
      const right = p.tree!.moves[lan];
      if (!right) { expect(stoppingAnswer(game, goal, 2), lan).toBeDefined(); expect(judgeTurn(p, game).kind, lan).toBe('wrong'); continue; }
      expect(stoppingAnswer(game, goal, 2)).toBeUndefined();
      for (const reply of game.legal) {
        const next = ctx.makeMove(game.pos, reply), ends = ctx.legalMoves(next).filter(x => {
          const end = ctx.makeMove(next, x);
          return !remaining(end, goal, bot).length || ctx.status(end) === 'checkmate';
        }).map(x => ctx.toLan(next, x));
        expect(Object.keys(right.moves[ctx.toLan(game.pos, reply)].moves).sort()).toEqual(ends.sort());
      }
    }
  });

  // The tree comes from another search. The game's own judge of these goals must agree with it at each turn.
  it.runIf(isHoldGoal(p.goal))('one first turn holds, and the tree has each right turn', () => {
    const goal = p.goal as HoldGoal, start = puzzleGame(p), ctx = start.context, solver = start.pos.turn;
    expect(Object.keys(p.tree!.moves)).toHaveLength(1);
    const walk = (node: PuzzleTreeNode, line: string[], left: number) => {
      const game = puzzleGame(p);
      game.playLan(line);
      if (game.status !== 'playing' || !Object.keys(node.moves).length) return;
      if (game.pos.turn === solver) expect(Object.keys(node.moves).sort(), line.join(' ')).toEqual(holding(ctx, goal, game.pos, left).map(m => ctx.toLan(game.pos, m)).sort());
      for (const [lan, child] of Object.entries(node.moves)) walk(child, [...line, lan], game.pos.turn === solver ? left - 1 : left);
    };
    walk(p.tree!, [], p.turns!);
    for (const m of start.legal) if (!p.tree!.moves[ctx.toLan(start.pos, m)]) {
      const after = ctx.makeMove(start.pos, m);
      if (ctx.status(after) === 'playing') expect(breaker(ctx, goal, after, p.turns! - 1), ctx.toLan(start.pos, m)).toBeDefined();
    }
  }, 60_000);

  it('the natural wrong move is wrong, and says why', () => {
    const game = puzzleGame(p), solver = game.pos.turn;
    expect(game.playLan([p.trap!.lan])).toBe(1);
    if (game.pos.turn === solver) expect(game.playLan(['--'])).toBe(1);
    expect(judgeTurn(p, game)).toEqual({ kind: 'wrong', trapWhy: p.trap!.why });
  });
});

describe.each(NEW_PACK.filter(p => p.sleeps).map(p => [p.id, p] as const))('new puzzle, the Bot sleeps: %s', (_, p) => {
  const start = puzzleGame(p), ctx = start.context, turns = p.turns!, lan = (m: (typeof start.legal)[number]) => ctx.toLan(start.pos, m);

  it('has one right first turn, and fewer turns are not enough', () => {
    expect(['lone-king', 'crown-pawn', 'mate-in-2', 'mate-in-3']).toContain(p.goal);
    expect(start.status).toBe('playing');
    expect(rightTurns(ctx, start.pos, p.goal, turns).map(lan)).toEqual([p.solutionLans[0]]);
    expect(rightTurns(ctx, start.pos, p.goal, turns - 1)).toEqual([]);
  });

  const mate = p.goal.startsWith('mate-in-');
  /** Each board of the written line, with the turns that are left there. */
  const road = () => { const out: [Position, number][] = []; let pos = start.pos;
    for (const [i, move] of p.solutionLans.entries()) { out.push([pos, turns - i]); pos = { ...ctx.makeMove(pos, ctx.legalMoves(pos).find(m => ctx.toLan(pos, m) === move)!), turn: start.pos.turn }; }
    return out; };

  it.skipIf(mate)('offers no check that is not the end, so the task needs no rule about it', () => {
    for (const [pos, left] of road()) { const ends = rightTurns(ctx, pos, p.goal, 1).map(m => ctx.toLan(pos, m));
      for (const m of ctx.legalMoves(pos)) if (left > 1 || !ends.includes(ctx.toLan(pos, m))) expect(!m.promo && ctx.inCheck(ctx.makeMove(pos, m)), ctx.toLan(pos, m)).toBe(false); }
  });

  it.runIf(mate)('says that a check wakes the King, and a check on the way finds no second answer', () => {
    expect(p.prompt).toBe(`Mate in ${turns}. The Shadow King sleeps: you make every turn. A check wakes him.`);
    const mates = (pos: Position, left: number): Move[] => ctx.legalMoves(pos).filter(m => {
      if (m.captures.some(s => pos.board[s] === piece(K, 1 - pos.turn as 0 | 1))) return false;
      const after = ctx.makeMove(pos, m);
      return left === 1 ? ctx.status(after) === 'checkmate' : after.turn !== pos.turn && mates({ ...after, turn: pos.turn }, left - 1).length > 0;
    });
    expect(mates(start.pos, turns).map(lan)).toEqual([p.solutionLans[0]]);
  });

  it('holds no piece of yours down: a sleeping piece does not pin', () => {
    for (const [pos] of road()) pos.board.forEach((x, s) => {
      if (!x || colorOf(x) !== pos.turn || typeOf(x) === K) return;
      const board = pos.board.slice(); board[s] = 0;
      expect(ctx.inCheck({ ...pos, board }), `square ${s}`).toBe(false);
    });
  });

  it('is solved by the written turns, and each other first turn is wrong', () => {
    expect(p.solutionLans).toHaveLength(turns);
    let game = puzzleGame(p);
    for (const [i, move] of p.solutionLans.entries()) {
      expect(game.playLan([move]), move).toBe(1);
      const verdict = judgeSleeping(p, game, turns - i);
      expect(verdict.kind, move).toBe(i === turns - 1 ? 'solved' : 'again');
      if (verdict.kind === 'again') { expect(verdict.remainingTurns).toBe(turns - i - 1); game = verdict.game; }
    }
    for (const m of start.legal) {
      if (lan(m) === p.solutionLans[0]) continue;
      const other = puzzleGame(p);
      other.playLan([lan(m)]);
      expect(other.status, lan(m)).not.toBe('checkmate');
      expect(judgeSleeping(p, other, turns), lan(m)).toEqual(expect.objectContaining({ kind: 'wrong', trapWhy: lan(m) === p.trap!.lan ? p.trap!.why : undefined }));
    }
  });
});
