import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MATE, MATE_BOUND, evaluatorName, searchOwned, setEvaluator } from '../ai/search';
import { GameRules } from '../game-rules';
import { B, K, N, P, Q, R, WHITE, colorOf, typeOf, type Color, type Move, type Position } from '../rules/engine';
import type { Rules } from '../rules/rules';
import { CAMPAIGN } from './campaign';
import { ALL_PUZZLES, TEACHING_PACK, puzzleRules, type TacticPuzzle } from './index';

const CLASSIC = new Set<number>([P, N, B, R, Q, K]);
const PIECES = new Set(['archer', 'beast', 'ogre', 'paladin', 'guard', 'maester']);

/**
 * An exhaustive mate proof. A turn that the engine holds (a free mark, a Haste first move) stays one turn.
 * `classicOnly`: the solver may move only classic chess pieces, with no power, swap, push or pass.
 */
class Prover {
  constructor(readonly ctx: GameRules, readonly solver: Color, readonly classicOnly = false) {}
  moves(pos: Position): Move[] {
    const all = this.ctx.legalMoves(pos);
    if (!this.classicOnly || pos.turn !== this.solver) return all;
    return all.filter(m => !m.power && !m.swap && !m.shove && !m.pass && CLASSIC.has(typeOf(pos.board[m.from])));
  }
  solverWins(pos: Position, turns: number): boolean {
    return this.moves(pos).some(m => this.afterSolver(this.ctx.makeMove(pos, m), turns));
  }
  afterSolver(next: Position, turns: number): boolean {
    if (next.turn === this.solver) return this.solverWins(next, turns);
    if (turns <= 1 && !this.ctx.inCheck(next)) return false;
    const status = this.ctx.status(next);
    if (status === 'checkmate') return true;
    if (status !== 'playing' || turns <= 1) return false;
    return this.defenderLoses(next, turns - 1);
  }
  defenderLoses(pos: Position, turns: number): boolean {
    for (const m of this.ctx.legalMoves(pos)) {
      const next = this.ctx.makeMove(pos, m);
      if (next.turn !== this.solver) { if (!this.defenderLoses(next, turns)) return false; continue; }
      if (this.ctx.status(next) !== 'playing' || !this.solverWins(next, turns)) return false;
    }
    return true;
  }
  /** Each first action that forces mate. */
  winners(pos: Position, turns: number): string[] {
    return this.moves(pos).filter(m => this.afterSolver(this.ctx.makeMove(pos, m), turns)).map(m => this.ctx.toLan(pos, m));
  }
}

/** The necessity tests: without the featured piece, king power or card, no mate in the same turns. */
function ablations(p: TacticPuzzle): { name: string; rules: Partial<Rules>; classic: boolean }[] {
  if (PIECES.has(p.category)) return [{ name: 'classic pieces only', rules: puzzleRules(p), classic: true }];
  if (p.category === 'king') return [{ name: 'no king power', rules: { ...puzzleRules(p), kings: [null, null] }, classic: false }];
  const hand = p.rules.hands?.[0] ?? [];
  const out = [{ name: 'no cards', rules: { ...puzzleRules(p), hands: [[], []] } as Partial<Rules>, classic: false }];
  if (hand.length > 1) for (const card of hand) out.push({ name: `no ${card}`, rules: { ...puzzleRules(p), hands: [hand.filter(c => c !== card), []] } as Partial<Rules>, classic: false });
  return out;
}

const turnsOf = (p: TacticPuzzle): number => p.turns ?? 1;

describe('teaching pack: catalogue', () => {
  it('holds 20 puzzles: six new pieces, six king powers, eight cards', () => {
    expect(TEACHING_PACK).toHaveLength(20);
    expect(TEACHING_PACK.filter(p => PIECES.has(p.category))).toHaveLength(6);
    expect(TEACHING_PACK.filter(p => p.category === 'king')).toHaveLength(6);
    expect(TEACHING_PACK.filter(p => p.category === 'card')).toHaveLength(8);
    for (const p of TEACHING_PACK) expect(p.base, p.id).toBe('balanced');
  });

  it('with the tactics pack makes 70 puzzles with no duplicate id and no duplicate FEN', () => {
    expect(ALL_PUZZLES).toHaveLength(70);
    expect(new Set(ALL_PUZZLES.map(p => p.id)).size).toBe(70);
    expect(new Set(ALL_PUZZLES.map(p => p.fen)).size).toBe(70);
    for (const p of TEACHING_PACK) expect(p.id).toMatch(/^tc-[a-z][0-9]-[a-z0-9-]+$/);
  });

  it('keeps each prompt to 12 words and each explanation to 48 characters', () => {
    for (const p of TEACHING_PACK) {
      expect(p.prompt.trim().split(/\s+/).length, p.prompt).toBeLessThanOrEqual(12);
      expect(p.explanation.length, p.explanation).toBeLessThanOrEqual(48);
      expect(p.prompt, p.id).toMatch(new RegExp(`^Mate in ${turnsOf(p)}\\b|^Your King is in check`));
    }
  });

  it('uses the game vocabulary and no model name', async () => {
    const spec = '../../tools/lib/model-names.mjs';
    const { findModelNames } = await import(spec) as { findModelNames: (text: string) => { word: string }[] };
    for (const p of TEACHING_PACK) {
      const text = [p.id, p.title, p.prompt, p.explanation].join('\n');
      expect(findModelNames(text), p.id).toEqual([]);
      expect(text, p.id).not.toMatch(/\b(take|takes|taken|taking|took|fairy|fairies|stratus|vault|vaults|mud|computer|today)\b/i);
    }
  });
});

describe('teaching pack: engine proof', () => {
  it.each(TEACHING_PACK.map(p => [p.id, p] as const))('%s: legal start, the line mates, the first action is the only one, and the mechanic is needed', (_, p) => {
    const ctx = new GameRules(puzzleRules(p));
    const start = ctx.fromFen(p.fen);
    const kings = [0, 0];
    start.board.forEach(v => { if (v && typeOf(v) === K) kings[colorOf(v)]++; });
    expect(kings).toEqual([1, 1]);
    expect(ctx.status(start)).toBe('playing');
    expect(ctx.inCheck({ ...start, turn: (start.turn ^ 1) as Color }), 'the side that waits is in check').toBe(false);
    // The written line is legal action by action and ends in mate by the solver.
    let pos = start;
    for (const lan of p.solutionLans) {
      const move = ctx.legalMoves(pos).find(m => ctx.toLan(pos, m) === lan);
      expect(move, `${lan} is legal`).toBeDefined();
      pos = ctx.makeMove(pos, move!);
    }
    expect(ctx.status(pos)).toBe('checkmate');
    expect(pos.turn).not.toBe(start.turn);
    // The first action is the only first action that forces mate in the stated turns.
    expect(new Prover(ctx, start.turn).winners(start, turnsOf(p))).toEqual([p.solutionLans[0]]);
    for (const a of ablations(p)) expect(new Prover(new GameRules(a.rules), start.turn, a.classic).winners(start, turnsOf(p)), a.name).toEqual([]);
  }, 120_000);
});

/** Each legal Bot reply after the solver's first turn, and the solver's only answer to it (from the F1 design file). */
const REPLIES: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  'tc-c6-salvation-sacrifice-return-and-rise': { 'Kg8-h8': ['!S:f6=B'] },
  'tc-c7-strike-freeze-strike-then-freeze': { 'Kg8-h8': ['!F:b7', 'Ra1-h1'], 'Kg8-h7': ['!F:b7', 'Ra1-h1'] },
  'tc-c8-firewall-flight-wall-of-fire': { 'Kd8-e8': ['!P', 'Rf1-f8'] },
};

const play = (ctx: GameRules, pos: Position, lan: string): Position => {
  const move = ctx.legalMoves(pos).find(m => ctx.toLan(pos, m) === lan);
  if (!move) throw new Error(`${lan} is not legal`);
  return ctx.makeMove(pos, move);
};

describe('teaching pack: the full proof (exhaustive search, no Bot score)', () => {
  it('finds a quiet first move that forces mate in two turns', () => {
    const ctx = new GameRules();
    const pos = ctx.fromFen('k7/8/2KQ4/8/8/8/8/8 w - - 0 1');
    const prover = new Prover(ctx, pos.turn);
    expect(ctx.inCheck(play(ctx, pos, 'Kc6-c7'))).toBe(false);
    expect(prover.winners(pos, 1)).toEqual([]);
    expect(prover.winners(pos, 2)).toContain('Kc6-c7');
  });

  it.each(TEACHING_PACK.map(p => [p.id, p] as const))('%s: White moves, a legal board, each solver action is the only one, each Bot reply has one answer, the trap fails', (_, p) => {
    const ctx = new GameRules(puzzleRules(p));
    const start = ctx.fromFen(p.fen);
    const solver = start.turn;
    // (a) White moves; no pawn stands on rank 1 or 8; 12 pieces at most.
    expect(solver).toBe(WHITE);
    let pieces = 0;
    start.board.forEach((v, sq) => {
      if (!v) return;
      pieces++;
      if (typeOf(v) === P) expect(sq >= 8 && sq < 56, `pawn on ${sq}`).toBe(true);
    });
    expect(pieces).toBeLessThanOrEqual(12);
    const prover = new Prover(ctx, solver);
    // (c) Each solver action of the written line is the only action that still forces mate in the turns left.
    let cur = start, turns = turnsOf(p);
    for (const lan of p.solutionLans) {
      if (cur.turn === solver) expect(prover.winners(cur, turns), `at ${lan}`).toEqual([lan]);
      const next = play(ctx, cur, lan);
      if (cur.turn === solver && next.turn !== solver) {
        turns--;
        if (turns > 0) {
          // Each legal Bot reply, the written one and every other one, has exactly one answer line: the file's line.
          const found: Record<string, string[]> = {};
          for (const r of ctx.legalMoves(next)) {
            const reply = ctx.toLan(next, r), line: string[] = [];
            let at = ctx.makeMove(next, r);
            expect(ctx.status(at), `after ${reply}`).toBe('playing');
            while (at.turn === solver) {
              const win = prover.winners(at, turns);
              expect(win, `after ${reply} ${line.join(' ')}`).toHaveLength(1);
              line.push(win[0]);
              at = play(ctx, at, win[0]);
            }
            expect(ctx.status(at), `after ${reply} ${line.join(' ')}`).toBe('checkmate');
            found[reply] = line;
          }
          expect(found).toEqual(REPLIES[p.id]);
        }
      }
      cur = next;
    }
    expect(turns).toBe(0);
    // (d) The trap: a legal first action, not the solution, and it does not force mate in the stated turns.
    const trap = CAMPAIGN.find(s => s.puzzle.id === p.id)!.trap;
    expect(trap.lan).not.toBe(p.solutionLans[0]);
    expect(prover.afterSolver(play(ctx, start, trap.lan), turnsOf(p)), trap.lan).toBe(false);
  }, 60_000);

  it('lists the replies only for the puzzles of two turns', () => {
    expect(Object.keys(REPLIES).sort()).toEqual(TEACHING_PACK.filter(p => turnsOf(p) === 2).map(p => p.id).sort());
  });
});

/**
 * The Bot agrees (not a proof): the game's Bot evaluator at depth 6 finds the written first action with a
 * mate score, and its best other first action is no mate and 250 centipawns or more below.
 * Depth 8 needs about 2 minutes for the 20 puzzles, too slow for the unit tests.
 */
describe('teaching pack: the Bot agrees at depth 6', () => {
  const before = evaluatorName();
  beforeAll(() => setEvaluator('residual'));
  afterAll(() => setEvaluator(before));

  it('reads MATE_BOUND from the search as a number', () => {
    expect(typeof MATE_BOUND).toBe('number');
    expect(MATE_BOUND).toBe(MATE - 1000);
  });

  it.each(TEACHING_PACK.map(p => [p.id, p] as const))('%s', (_, p) => {
    const ctx = new GameRules(puzzleRules(p));
    const pos = ctx.fromFen(p.fen), first = p.solutionLans[0];
    const best = searchOwned({}, ctx.rules, pos, { maxDepth: 6, powerPlies: 4 });
    expect(best.move && ctx.toLan(pos, best.move)).toBe(first);
    expect(best.score).toBeGreaterThanOrEqual(MATE_BOUND);
    const rest = ctx.legalMoves(pos).filter(m => ctx.toLan(pos, m) !== first);
    const other = searchOwned({}, ctx.rules, pos, { maxDepth: 6, powerPlies: 4, rootMoves: rest });
    expect(other.score).toBeLessThan(MATE_BOUND);
    expect(best.score - other.score).toBeGreaterThanOrEqual(250);
  }, 60_000);
});
