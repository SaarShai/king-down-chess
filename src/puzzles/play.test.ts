import { describe, expect, it, vi } from 'vitest';
import { GameRules } from '../game-rules';
import { TEACHING_PACK } from './index';
import { countdownPrompt, judgeTurn, puzzleGame, turnsLeft } from './play';
import { seasonPuzzle } from './season-1';
import type { TacticPuzzle } from './types';

const season = (id: string): TacticPuzzle => seasonPuzzle(id)!;
const teaching = (id: string): TacticPuzzle => TEACHING_PACK.find(p => p.id === id)!;
/** The game after `lans` (each action legal), and the judge's verdict on it. */
function judged(p: TacticPuzzle, lans: readonly string[]) {
  const game = puzzleGame(p);
  expect(game.playLan(lans), lans.join(' ')).toBe(lans.length);
  return { game, verdict: judgeTurn(p, game) };
}

describe('the judge: both seats', () => {
  it('Black to move: the Black solver mates, and a White solver is never asked', () => {
    const p = season('glass-needle');
    expect(puzzleGame(p).pos.turn).toBe(1);
    const { game, verdict } = judged(p, ['Ae2-f3']);
    expect(game.status).toBe('checkmate');
    expect(verdict).toEqual({ kind: 'solved' });
  });

  it('Black to move over two turns: the Bot (White) replies, then Black mates', () => {
    const p = season('pocket-change');
    expect(puzzleGame(p).pos.turn).toBe(1);
    const first = p.solutionLans[0];
    const { game, verdict } = judged(p, [first]);
    expect(verdict).toMatchObject({ kind: 'reply', remainingTurns: 1 });
    if (verdict.kind !== 'reply') return;
    expect(game.playLan(verdict.lans)).toBe(verdict.lans.length);
    expect(game.pos.turn).toBe(1);
  });
});

describe('the judge: the tree of a mate in three', () => {
  const p = season('a-measured-reply');

  it('the Bot plays its longest defence, on a tie the written line, and the count goes 2, then 1', () => {
    const one = judged(p, ['Kf5-g4']);
    expect(one.verdict).toEqual({ kind: 'reply', lans: ['Af3-g2'], remainingTurns: 2 });
    const two = judged(p, ['Kf5-g4', 'Af3-g2', 'Kg4-h3']);
    expect(two.verdict).toEqual({ kind: 'reply', lans: ['Ag2-h2'], remainingTurns: 1 });
    const end = judged(p, ['Kf5-g4', 'Af3-g2', 'Kg4-h3', 'Ag2-h2', 'Kh3*h2']);
    expect(end.game.status).toBe('checkmate');
    expect(end.verdict).toEqual({ kind: 'solved' });
  });

  it('another defence of the tree: a faster mate on that branch solves in two turns', () => {
    const { game, verdict } = judged(p, ['Kf5-g4', 'Af3-e3', 'Kg4-h3']);
    expect(game.status).toBe('checkmate');
    expect(verdict).toEqual({ kind: 'solved' });
  });

  it('generates the legal moves once for all defences of the same position', () => {
    const game = puzzleGame(p);
    expect(game.playLan(['Kf5-g4'])).toBe(1);
    const lists = vi.spyOn(GameRules.prototype, 'legalMoves');
    try {
      expect(judgeTurn(p, game)).toEqual({ kind: 'reply', lans: ['Af3-g2'], remainingTurns: 2 });
      const positions = lists.mock.calls.map(([pos]) => pos);
      expect(positions).toContain(game.pos);
      expect(new Set(positions).size).toBe(positions.length);
    } finally { lists.mockRestore(); }
  });

  it('checks who can move even when the position is reused', () => {
    const game = puzzleGame(p), solver = game.pos.turn;
    expect(game.playLan(['Kf5-g4'])).toBe(1);
    const pos = { ...game.pos };
    const count = () => turnsLeft(game.context, pos, p.tree!.moves['Kf5-g4'], solver);
    expect(count()).toBe(2);
    // Same pieces, but none of White's defences is legal on Black's turn.
    pos.turn = solver;
    expect(count()).toBe(Infinity);
    pos.turn = game.pos.turn;
    expect(count()).toBe(2);
  });

  it('a third defence: the King walks, and the judge follows that branch', () => {
    expect(judged(p, ['Kf5-g4', 'Kh1-h2', 'Kg4*f3']).verdict).toEqual({ kind: 'reply', lans: ['Kh2-h1'], remainingTurns: 1 });
    expect(judged(p, ['Kf5-g4', 'Kh1-h2', 'Kg4*f3', 'Kh2-h1', 'Kg4-h3']).verdict).toEqual({ kind: 'solved' });
  });

  it('a move out of the tree is wrong at each turn; the trap gives its reason only on the first turn', () => {
    expect(judged(p, ['Kf5-e5']).verdict).toEqual({ kind: 'wrong' });
    expect(judged(p, [p.trap!.lan]).verdict).toEqual({ kind: 'wrong', trapWhy: p.trap!.why });
    expect(judged(p, ['Kf5-g4', 'Af3-g2', 'Kg4-g3']).verdict).toEqual({ kind: 'wrong' });
  });
});

describe('the judge: the full state', () => {
  it('a mate that skips the free Ice Wall is wrong, and its trap says why', () => {
    const p = season('a-personal-guarantee');
    expect(p.solutionLans).toEqual(['!W:d8', 'Rd8-h8']);
    expect(judged(p, ['!W:d8', 'Rd8-h8']).verdict).toEqual({ kind: 'solved' });
    expect(judged(p, ['Rd8-h8']).verdict).toEqual({ kind: 'wrong', trapWhy: p.trap!.why });
  });

  it('a free Freeze on another square, then the same move, is wrong: the pieces stand the same, the state does not', () => {
    const p = season('above-the-noise');
    expect(p.solutionLans.slice(0, 2)).toEqual(['!F:h5', 'Rf8-g8']);
    expect(judgeTurn(p, puzzleGame(p))).toEqual({ kind: 'wrong' });
    expect(judged(p, ['!F:h5']).verdict).toEqual({ kind: 'wrong' });
    expect(judged(p, ['!F:h5', 'Rf8-g8']).verdict.kind).not.toBe('wrong');
    const right = judged(p, ['!F:h5', 'Rf8-g8']).game, other = judged(p, ['!F:g4', 'Rf8-g8']);
    expect(other.game.pos.board).toEqual(right.pos.board);
    expect(other.game.context.positionKey(other.game.pos)).not.toBe(right.context.positionKey(right.pos));
    expect(other.verdict.kind).toBe('wrong');
  });

  it('a Learn puzzle with no tree: the rook move with no Freeze first is wrong (the state, not the board)', () => {
    const p = teaching('tc-c7-strike-freeze-strike-then-freeze');
    expect(p.tree).toBeUndefined();
    const [strike, reply] = p.solutionLans;
    expect(judged(p, [strike]).verdict).toEqual({ kind: 'reply', lans: [reply], remainingTurns: 1 });
    expect(judged(p, [strike, reply, 'Ra1-h1']).verdict).toEqual({ kind: 'wrong' });
    expect(judged(p, p.solutionLans).verdict).toEqual({ kind: 'solved' });
  });
});

describe('the judge: the other goals', () => {
  it.each([['two-empty-chairs', 'stalemate'], ['the-tender-spot', 'drawMaterial'], ['one-last-tick', 'draw50']])('only save (%s): the draw (%s) solves; the trap does not', (id, status) => {
    const p = season(id);
    expect(p.goal).toBe('only-save');
    const { game, verdict } = judged(p, p.solutionLans);
    expect(game.status).toBe(status);
    expect(game.context.positionKey(game.pos)).toBe(p.endKey);
    expect(verdict).toEqual({ kind: 'solved' });
    expect(judged(p, [p.trap!.lan]).verdict).toEqual({ kind: 'wrong', trapWhy: p.trap!.why });
  });

  it.each(['table-manners', 'settlement-date'])('material (%s): the winning capture solves; a shorter chain does not', id => {
    const p = season(id);
    expect(['chain-win', 'material-win']).toContain(p.goal);
    const { game, verdict } = judged(p, p.solutionLans);
    expect(game.status).toBe('playing');
    expect(verdict).toEqual({ kind: 'solved' });
    expect(judged(p, [p.trap!.lan]).verdict).toEqual({ kind: 'wrong', trapWhy: p.trap!.why });
  });

  it('a wrong move that is not the trap gives no reason', () => {
    const p = season('table-manners');
    expect(judged(p, ['Kf3-e3']).verdict).toEqual({ kind: 'wrong' });
  });

  it('a trap from outside (the Learn campaign) replaces the puzzle trap', () => {
    const p = teaching('tc-a1-archer-arrow-over-the-wall');
    const trap = { lan: 'Rh1xh6', why: 'The pawn on g7 captures the rook.' };
    const game = puzzleGame(p);
    game.playLan([trap.lan]);
    expect(judgeTurn(p, game)).toEqual({ kind: 'wrong' });
    expect(judgeTurn(p, game, trap)).toEqual({ kind: 'wrong', trapWhy: trap.why });
  });
});

describe('the countdown', () => {
  it('counts a mate goal down and keeps the rest of the prompt', () => {
    expect(countdownPrompt('Force mate within three turns.', 'mate-in-3', 2)).toBe('Now mate in 2.');
    expect(countdownPrompt('Force mate within three turns.', 'mate-in-3', 1)).toBe('Now mate in 1.');
    expect(countdownPrompt('Force mate within two turns.', 'mate-in-2', 1)).toBe('Now mate in 1.');
    expect(countdownPrompt('Mate in 2. Strike, then Freeze.', 'mate-in-2', 1)).toBe('Now mate in 1. Freeze, then move.');
    expect(countdownPrompt('Mate in 2. Turn 1: Flight. Turn 2: Firewall, then move.', 'mate-in-2', 1)).toBe('Now mate in 1. Firewall, then move.');
    expect(countdownPrompt('Mate in 2. Sacrifice uses your whole turn: one pawn becomes a piece you lost.', 'mate-in-2', 1)).toBe('Now mate in 1.');
  });

  it('keeps the prompt of the other goals', () => {
    for (const goal of ['only-save', 'material-win', 'chain-win'] as const) expect(countdownPrompt('Win decisive material in one turn.', goal, 1)).toBe('Win decisive material in one turn.');
  });
});
