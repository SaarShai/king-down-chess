import { describe, expect, it } from 'vitest';
import { GameRules } from '../game-rules';
import { A, G, K, L, M, O, S, colorOf, findKing, typeOf, type Color, type Move, type Position } from '../rules/engine';
import { toFen } from '../rules/setup';
import { dailyPuzzle, puzzleById, puzzleRules, puzzlesOf, TACTICS_PACK, type TacticPuzzle } from './index';

/** Material points for the proofs (a pawn is 1). The king counts 0: its loss is a checkmate. */
const POINTS: Readonly<Record<number, number>> = { 1: 1, 2: 3, 3: 3, 4: 5, 5: 9, 6: 0, 7: 3, 8: 4, 9: 1, 10: 3, 11: 4, 12: 3, 13: 4, 14: 4, 15: 4 };
const MATE = 1000;
/** The material win that `material-win` and `chain-win` need. */
const WIN = 3;

const material = (pos: Position, side: Color): number => {
  let sum = 0;
  for (const p of pos.board) if (p) sum += colorOf(p) === side ? POINTS[typeOf(p)] : -POINTS[typeOf(p)];
  return sum;
};

/** Material search (alpha-beta, fail-soft) for `side`: a checkmate is worth MATE, a draw 0. */
function search(ctx: GameRules, pos: Position, depth: number, side: Color, alpha: number, beta: number): number {
  const status = ctx.status(pos);
  if (status === 'checkmate') return pos.turn === side ? -MATE : MATE;
  if (status !== 'playing') return 0;
  if (depth === 0) return material(pos, side);
  const mine = pos.turn === side;
  let best = mine ? -Infinity : Infinity;
  for (const m of ctx.legalMoves(pos)) {
    const v = search(ctx, ctx.makeMove(pos, m), depth - 1, side, alpha, beta);
    if (mine) { best = Math.max(best, v); alpha = Math.max(alpha, v); } else { best = Math.min(best, v); beta = Math.min(beta, v); }
    if (alpha >= beta) break;
  }
  return best;
}

/** The defender moves, the solver answers, the defender moves again: a cautious score of a move. */
const DEPTH = 3;
const scoreAfter = (ctx: GameRules, after: Position, side: Color, alpha = -Infinity, beta = Infinity): number =>
  search(ctx, after, DEPTH, side, alpha, beta);

const boardOf = (pos: Position): string => toFen(pos).split(' ')[0];

interface Played { ctx: GameRules; start: Position; move: Move; after: Position }

function play(p: TacticPuzzle): Played {
  const ctx = new GameRules(puzzleRules(p));
  const start = ctx.fromFen(p.fen);
  const lan = p.solutionLans[0];
  const move = ctx.legalMoves(start).find(m => ctx.toLan(start, m) === lan);
  if (!move) throw new Error(`${p.id}: ${lan} is not a legal move`);
  return { ctx, start, move, after: ctx.makeMove(start, move) };
}

const mates = (ctx: GameRules, pos: Position): Move[] =>
  ctx.legalMoves(pos).filter(m => { const after = ctx.makeMove(pos, m); return after.turn !== pos.turn && ctx.status(after) === 'checkmate'; });

/** The move shows the piece, card or king power of its category. */
function signature(p: TacticPuzzle, start: Position, m: Move): boolean {
  const t = m.drop ?? typeOf(start.board[m.from]);
  switch (p.category) {
    case 'archer': return t === A;
    case 'beast': return t === S;
    case 'ogre': return t === O;
    case 'paladin': return t === L;
    case 'maester': return t === M && (!!m.swap || m.captures.length > 0);
    case 'guard': return t === G || m.captures.some(s => typeOf(start.board[s]) === G);
    case 'card': return !!m.power && (p.rules.hands?.[start.turn].length ?? 0) > 0;
    case 'king': return !!p.rules.kings?.[start.turn] && (!!m.power || t === K);
  }
}

describe('tactics pack: catalogue', () => {
  it('holds 50 puzzles in the planned mix', () => {
    const count = (...cs: TacticPuzzle['category'][]): number => TACTICS_PACK.filter(p => cs.includes(p.category)).length;
    expect(TACTICS_PACK).toHaveLength(50);
    expect([count('archer'), count('beast'), count('ogre'), count('paladin'), count('guard', 'maester'), count('card', 'king')]).toEqual([10, 10, 8, 6, 6, 10]);
  });

  it('has no duplicate id and no duplicate FEN', () => {
    expect(new Set(TACTICS_PACK.map(p => p.id)).size).toBe(50);
    expect(new Set(TACTICS_PACK.map(p => p.fen)).size).toBe(50);
    for (const p of TACTICS_PACK) expect(p.id).toMatch(/^[a-z]{2}-[a-z0-9-]+$/);
  });

  it('keeps every prompt to 10 words and every explanation to 14 words', () => {
    const words = (t: string): number => t.trim().split(/\s+/).length;
    for (const p of TACTICS_PACK) {
      expect(p.title.length, p.id).toBeGreaterThan(0);
      expect(words(p.prompt), `${p.id}: ${p.prompt}`).toBeLessThanOrEqual(10);
      expect(words(p.explanation), `${p.id}: ${p.explanation}`).toBeLessThanOrEqual(14);
    }
  });

  it('uses the game vocabulary and no model name', async () => {
    const spec = '../../tools/lib/model-names.mjs';
    const { findModelNames } = await import(spec) as { findModelNames: (text: string) => { word: string }[] };
    for (const p of TACTICS_PACK) {
      const text = [p.id, p.title, p.prompt, p.explanation].join('\n');
      expect(findModelNames(text), p.id).toEqual([]);
      // "capture", never its synonym; "Sky", "Hop" and "new pieces" for the engine names.
      expect(text, p.id).not.toMatch(/\b(take|takes|taken|taking|took|fairy|fairies|stratus|vault|vaults)\b/i);
    }
  });

  it('finds a puzzle by id, by category and by day', () => {
    expect(puzzleById('ar-smother')?.category).toBe('archer');
    expect(puzzleById('nothing')).toBeUndefined();
    expect(puzzlesOf('beast')).toHaveLength(10);
    const day = Date.UTC(2026, 10, 29);
    expect(dailyPuzzle(new Date(day + 86_400_000))).toBe(TACTICS_PACK[(TACTICS_PACK.indexOf(dailyPuzzle(new Date(day))) + 1) % 50]);
    expect(TACTICS_PACK).toContain(dailyPuzzle(new Date(0)));
  });
});

describe('tactics pack: engine proof', () => {
  it.each(TACTICS_PACK.map(p => [p.id, p] as const))('%s starts legal and not over', (_, p) => {
    const ctx = new GameRules(puzzleRules(p));
    const pos = ctx.fromFen(p.fen);
    expect(findKing(pos.board, 0)).toBeGreaterThanOrEqual(0);
    expect(findKing(pos.board, 1)).toBeGreaterThanOrEqual(0);
    expect(ctx.inCheck({ ...pos, turn: (pos.turn ^ 1) as Color }), 'the side not to move is in check').toBe(false);
    expect(ctx.status(pos)).toBe('playing');
    expect(p.solutionLans).toHaveLength(1);
  });

  it.each(TACTICS_PACK.map(p => [p.id, p] as const))('%s: the solution is legal and shows its category', (_, p) => {
    const { start, move } = play(p);
    expect(signature(p, start, move)).toBe(true);
  });

  const mateGoals = TACTICS_PACK.filter(p => p.goal === 'mate-in-1' || p.goal === 'card-mate');
  it.each(mateGoals.map(p => [p.id, p] as const))('%s: the solution gives checkmate, and no other move does', (_, p) => {
    const { ctx, start, move, after } = play(p);
    expect(ctx.status(after)).toBe('checkmate');
    const boards = new Set(mates(ctx, start).map(m => boardOf(ctx.makeMove(start, m))));
    expect([...boards]).toEqual([boardOf(after)]);
    if (p.goal === 'card-mate') {
      expect(move.power ?? (typeOf(start.board[move.from]) === K ? 'king' : ''), 'a card or a king power').not.toBe('');
      // The same board with no card and no king power has no mate in one: the power is the point.
      const plain = new GameRules({ ...puzzleRules(p), kings: [null, null], hands: [[], []] }), bare = plain.fromFen(p.fen);
      expect(mates(plain, bare).map(m => plain.toLan(bare, m))).toEqual([]);
    }
  });

  const winGoals = TACTICS_PACK.filter(p => p.goal === 'material-win' || p.goal === 'chain-win');
  it.each(winGoals.map(p => [p.id, p] as const))('%s: the solution wins 3 or more against every defence, and it is the best move', (_, p) => {
    const { ctx, start, move, after } = play(p);
    const side = start.turn;
    if (p.goal === 'chain-win') {
      expect(typeOf(start.board[move.from])).toBe(S);
      expect(move.captures.length).toBeGreaterThanOrEqual(2);
    }
    expect(mates(ctx, start), 'a mate in one would be the better answer').toEqual([]);
    const value = scoreAfter(ctx, after, side);
    expect(value - material(start, side)).toBeGreaterThanOrEqual(WIN);
    for (const m of ctx.legalMoves(start)) {
      if (ctx.toLan(start, m) === p.solutionLans[0]) continue;
      // A null window: is this other move worth as much as the solution?
      const other = scoreAfter(ctx, ctx.makeMove(start, m), side, value - 1, value);
      expect(other, `${p.id}: ${ctx.toLan(start, m)} is as good`).toBeLessThan(value);
    }
  }, 120_000);
});
