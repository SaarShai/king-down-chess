import assert from 'node:assert/strict';
import { afterEach, describe, expect, it } from 'vitest';
import type { Game } from '../game';
import { SCENES } from '../interface/finish/scenes';
import { verdict } from '../interface/finish/run';
import { oneHop } from '../interface/play/first/hop';
import { judgeSeal } from '../interface/play/first/sequence';
import { wall } from '../interface/play/first/wall';
import { SealRound } from '../interface/play/seals';
import { tryGame } from '../interface/play/try-piece';
import { Q, colorOf, inCheck, legalMoves, makeMove, status, typeOf, type Color, type Position } from '../rules/engine';
import { RULES } from '../rules/rules';
import { toLan } from '../rules/setup';
import { CAMPAIGN } from './campaign';
import { judgeTurn, puzzleGame, solutionTurns, turnsLeft } from './play';
import { SEASON_1, seasonPuzzle } from './season-1';
import type { PuzzleTrap, PuzzleTreeNode, TacticPuzzle } from './types';

/**
 * A right answer is never called wrong. The other tests prove that the written answer works. These ask the rules of
 * the game, never the tree: which complete turns reach the goal that the player reads, in the turns that he reads?
 * The judge must accept exactly those. The search is full: every turn, every defence, no score and no depth limit.
 * A new puzzle with a second answer fails here. Then add the answer to its tree, or change its board.
 */

const before = { ...RULES };
afterEach(() => { Object.assign(RULES, before); });
/** The rules stay in place for the whole search: GameRules copies them again for each call. */
const use = (game: Game) => { Object.assign(RULES, game.rules); return game; };

/** One complete turn: a free mark and a move, both moves of a Haste, a Beast chain, or a mark and End turn. */
interface Turn { lans: string[]; end: Position; status: ReturnType<typeof status>; passed: boolean }
// A passed turn cannot continue. Only build notation for the turns we replay.
function* complete(pos: Position, line?: string[]): Generator<{ end: Position; lans?: string[] }> {
  for (const m of legalMoves(pos)) {
    const end = makeMove(pos, m), lans = line && [...line, toLan(pos, m)];
    if (end.turn === pos.turn && status(end) === 'playing') yield* complete(end, lans);
    else yield { end, lans };
  }
}

function turnsOf(pos: Position): Turn[] {
  return Array.from(complete(pos, []), ({ end, lans }) => ({ lans: lans!, end, status: status(end), passed: end.turn !== pos.turn }));
}

/** The turn gives checkmate, or every defence loses within `n - 1` more turns. */
const wins = (t: Turn, n: number): boolean => t.passed && (t.status === 'checkmate' || n > 1 && t.status === 'playing' && loses(t.end, n - 1));
/** The side to move is mated within `n` turns of the other side, whatever it plays. */
function loses(pos: Position, n: number): boolean {
  for (const { end } of complete(pos)) {
    if (end.turn === pos.turn || status(end) !== 'playing' || !mates(end, n)) return false;
  }
  return true;
}
/** The side to move mates within `n` of its turns. */
function mates(pos: Position, n: number): boolean {
  const later: Position[] = [];
  for (const { end } of complete(pos)) {
    if (end.turn === pos.turn || (n <= 1 && !inCheck(end))) continue;
    const s = status(end);
    if (s === 'checkmate') return true;
    if (n > 1 && s === 'playing') later.push(end);
  }
  return later.some(end => loses(end, n - 1));
}

const POINTS = [0, 1, 3, 3, 5, 9, 0, 3, 4, 1, 3, 4, 3, 4, 4, 4];
const material = (pos: Position, side: Color) => pos.board.reduce((sum, p) => sum + (p ? (colorOf(p) === side ? 1 : -1) * POINTS[typeOf(p)] : 0), 0);
/** The material that `side` keeps against the best answer, `depth` complete turns later. */
function kept(pos: Position, side: Color, depth: number, alpha = -Infinity, beta = Infinity, points?: number): number {
  const now = status(pos), mine = pos.turn === side;
  if (now === 'checkmate') return mine ? -1000 : 1000;
  if (now !== 'playing') return 0;
  if (!depth) return points ?? material(pos, side);
  let best = mine ? -Infinity : Infinity;
  // Score each board once. A cutoff needs neither the status nor the notation of the remaining replies.
  const replies = Array.from(complete(pos), ({ end }) => ({ end, points: material(end, side) }));
  replies.sort((a, b) => mine ? b.points - a.points : a.points - b.points);
  for (const { end, points } of replies) {
    const v = end.turn !== pos.turn ? kept(end, side, depth - 1, alpha, beta, points) : 0;
    if (mine) { best = Math.max(best, v); alpha = Math.max(alpha, v); } else { best = Math.min(best, v); beta = Math.min(beta, v); }
    if (alpha >= beta) break;
  }
  return best;
}

const mateGoal = (p: TacticPuzzle) => p.goal.startsWith('mate-in-') || p.goal === 'card-mate';
const after = (p: TacticPuzzle, lans: readonly string[]) => { const game = puzzleGame(p); expect(game.playLan(lans), `${p.id}: ${lans.join(' ')}`).toBe(lans.length); return game; };

/** Each turn of the solver after `line` that the judge and the rules see differently. `shown`: the turns on the screen. */
function disputes(p: TacticPuzzle, line: string[], shown: number, trap?: PuzzleTrap): string[] {
  const base = use(after(p, line)), start = base.pos;
  return turnsOf(start).flatMap(t => {
    const right = mateGoal(p) ? wins(t, shown) : t.passed && t.status === 'checkmate' || p.goal === 'only-save' && t.status !== 'playing' && t.status !== 'checkmate';
    assert.equal(base.playLan(t.lans), t.lans.length, `${p.id}: ${[...line, ...t.lans].join(' ')}`);
    const accepted = judgeTurn(p, base, trap).kind !== 'wrong';
    for (let i = 0; i < t.lans.length; i++) assert(base.undo());
    assert.equal(base.pos, start);
    assert.equal(base.history.length, line.length);
    // A won-material turn has no exact end. Its own test compares the values.
    if (right === accepted || accepted && !mateGoal(p) && p.goal !== 'only-save') return [];
    return [`${p.id}: ${[...line, ...t.lans].join(' ')} ${right ? 'reaches the goal and is called wrong' : 'is accepted and does not reach the goal'}`];
  });
}

/** Every position of the tree where a turn of the solver starts, with the turns that the screen shows there. */
function starts(p: TacticPuzzle): { line: string[]; shown: number }[] {
  const solver = puzzleGame(p).pos.turn, out: { line: string[]; shown: number }[] = [];
  const walk = (node: PuzzleTreeNode, line: string[], begun: boolean) => {
    if (!Object.keys(node.moves).length) return;
    const game = after(p, line), mine = game.pos.turn === solver;
    if (mine && !begun) out.push({ line, shown: line.length ? turnsLeft(game.context, game.pos, node, solver) : p.turns ?? 1 });
    for (const lan of Object.keys(node.moves)) walk(node.moves[lan], [...line, lan], mine);
  };
  walk(p.tree!, [], false);
  return out;
}

describe('a right answer is never called wrong', () => {
  it('the Daily: at every position of all 250 puzzles', () => {
    expect(SEASON_1.flatMap(p => starts(p).flatMap(s => disputes(p, s.line, s.shown, p.trap)))).toEqual([]);
  }, 60_000);

  it('Learn: all 20 puzzles, also after the reply', () => {
    expect(CAMPAIGN.flatMap(({ puzzle: p, trap }) => {
      const turns = solutionTurns(p), total = turns.filter(t => t.solver).length;
      return turns.flatMap((t, i) => t.solver ? disputes(p, turns.slice(0, i).flatMap(x => x.lans), total - i / 2, trap) : []);
    })).toEqual([]);
  }, 30_000);

  it('hold the draw: every other turn loses by force', () => {
    const saves = SEASON_1.filter(p => p.goal === 'only-save');
    expect(saves).toHaveLength(12);
    for (const p of saves) {
      for (const t of turnsOf(use(puzzleGame(p)).pos)) if (t.status === 'playing') expect(mates(t.end, 2), `${p.id}: ${t.lans.join(' ')}`).toBe(true);
    }
  }, 30_000);

  // To a depth, not to the end of the game: his answer, yours, his. In two puzzles the gain comes a turn later.
  const LATER: Readonly<Record<string, number>> = { 'the-night-deposit': 5, 'the-better-side': 5 };
  it('win material: no other turn keeps as much', () => {
    const rivals: string[] = [];
    for (const p of SEASON_1.filter(p => p.goal === 'chain-win' || p.goal === 'material-win')) {
      const { pos } = use(puzzleGame(p)), side = pos.turn, depth = LATER[p.id] ?? 3, written = p.solutionLans.join(' ');
      const value = kept(after(p, p.solutionLans).pos, side, depth);
      for (const t of turnsOf(pos)) if (t.status === 'playing' && t.lans.join(' ') !== written && kept(t.end, side, depth, value - 1, value) >= value) rivals.push(`${p.id}: ${t.lans.join(' ')}`);
    }
    expect(rivals).toEqual([]);
  }, 60_000);

  it('the first visit: the Queen, the three captures, the trap, the card, the second shot and the seven piece links', () => {
    const wrong: string[] = [];
    const check = (name: string, right: boolean, accepted: boolean, t: Turn) => { if (right !== accepted) wrong.push(`${name}: ${t.lans.join(' ')}`); };
    for (const [index, line, shown] of [[0, [], 1], [1, [], 1], [2, [], 2], [2, ['Sc8-b8', 'Ka7-a6'], 1]] as const) {
      const round = () => { const r = new SealRound(index); expect(r.game.playLan(line)).toBe(line.length); return r; };
      const { pos } = use(round().game);
      for (const t of turnsOf(pos)) {
        const r = round(), queen = t.passed && !t.end.board.some(p => p && typeOf(p) === Q && colorOf(p) !== pos.turn);
        r.game.playLan(t.lans);
        check(`seal ${index + 1}`, index ? wins(t, shown) : queen, judgeSeal(r).kind !== 'miss', t);
      }
    }
    for (const [name, make] of [['hop', oneHop], ['wall', wall]] as const) for (const t of turnsOf(use(make().game).pos)) {
      const r = make(); r.game.playLan(t.lans); check(name, wins(t, 1), r.finish() === '', t);
    }
    for (const [name, { fen }] of Object.entries(SCENES)) for (const t of turnsOf(use(tryGame({ fen })).pos)) {
      const game = tryGame({ fen }); game.playLan(t.lans); check(name, wins(t, 1), verdict(game) === 'mate', t);
    }
    expect(wrong).toEqual([]);
  });

  it('finds an answer that is missing from a tree, and one that a new piece gives', () => {
    const known2 = structuredClone(seasonPuzzle('a-single-vacancy')!);
    delete (known2.tree!.moves as Record<string, PuzzleTreeNode>)['Gg5-c1!'];
    expect(disputes(known2, [], 2)).toEqual(['a-single-vacancy: Gg5-c1! reaches the goal and is called wrong']);
  });

  it('a checkmate always solves the puzzle, also one that nobody wrote down', () => {
    const p = { ...seasonPuzzle('glass-needle')!, fen: '8/8/8/8/8/8/4aq1A/5k1K b - - 0 1' }; // the same board and one more queen
    const game = after(p, ['Qf2-g2']);
    expect(game.status).toBe('checkmate');
    expect(judgeTurn(p, game)).toEqual({ kind: 'solved' });
  });
});
