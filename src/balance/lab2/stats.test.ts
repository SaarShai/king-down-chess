import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => { process.env.KING_DOWN_RESULTS_DIR = `${process.env.TMPDIR ?? '/tmp'}/kingdown-lab2-test-${process.pid}`; });

import { matchesTarget } from '../context';
import { unknownContext } from '../measurements';
import { agreement, bootstrapMean, bradleyTerry, cardUse, certification, renderReport, scoreElo, summarize, summarizeArm, wilson, MIN_PAIRS } from './stats';
import type { LabRecord } from './types';

/** A synthetic record: enough fields for the statistics. */
function rec(over: Partial<LabRecord>): LabRecord {
  return {
    mode: 'pairs55', arm: 'card:Freeze+Strike', gameId: 0, pairId: 0, pair: 0, subjectWhite: true,
    white: 'card:Freeze+Strike', black: 'none', seed: 1, backRank: 'RNBQKBNR', kings: ['none', 'none'],
    hands: [['Freeze', 'Strike'], []], evaluators: ['linear', 'linear'], result: 0.5, subjectScore: 0.5,
    reason: 'adjudicatedDraw', plies: 80, turns: 40, ms: 1,
    lead: { killerMove: 0.2, leadChange: 0.1, uncertaintyLate: 0.6, permanence: 0.9, drama: 0.3, decisionCost: [4, 6], decisionAsymmetry: 2 },
    cardPlays: [], moves: [], src: 'abc123', specKey: 'def456', ...over,
  };
}

/** n colour-swapped pairs in which the subject scores `s` in each game. */
function arm(n: number, s: 1 | 0.5 | 0, over: Partial<LabRecord> = {}): LabRecord[] {
  return Array.from({ length: 2 * n }, (_, i) => {
    const white = i % 2 === 0;
    return rec({ gameId: i, pairId: i >> 1, pair: i >> 1, subjectWhite: white, white: white ? 'card:Freeze+Strike' : 'none', black: white ? 'none' : 'card:Freeze+Strike', result: (white ? s : 1 - s) as 1 | 0.5 | 0, subjectScore: s, ...over });
  });
}

describe('intervals', () => {
  it('matches the published Wilson values', () => {
    const w = wilson(5, 10);
    expect(w.lo).toBeCloseTo(0.2366, 3);
    expect(w.hi).toBeCloseTo(0.7634, 3);
    expect(wilson(0, 10).hi).toBeCloseTo(0.2775, 3);
    expect(wilson(0, 0)).toMatchObject({ lo: 0, hi: 1 });
  });

  it('bootstraps over pairs, repeatably, and refuses a single pair', () => {
    const pairs = Array.from({ length: 50 }, (_, i) => [i % 3 === 0 ? 1 : 0.5, i % 5 === 0 ? 0 : 0.5]);
    const a = bootstrapMean(pairs, 500, 3), b = bootstrapMean(pairs, 500, 3);
    expect(a).toEqual(b);
    expect(a.lo).toBeLessThanOrEqual(a.mean);
    expect(a.hi).toBeGreaterThanOrEqual(a.mean);
    expect(bootstrapMean([[1, 1]])).toMatchObject({ lo: 0, hi: 1 });
  });

  it('turns scores into Elo and flags a clamped score', () => {
    expect(scoreElo(0.5).elo).toBeCloseTo(0, 9);
    expect(scoreElo(0.75).elo).toBeCloseTo(190.85, 1);
    expect(scoreElo(1).clamped).toBe(true);
  });
});

describe('Bradley-Terry', () => {
  it('recovers a 75% edge as about 191 Elo and the first-move term', () => {
    const games: { white: string; black: string; result: number }[] = [];
    for (let i = 0; i < 400; i++) games.push({ white: 'A', black: 'B', result: i % 4 === 0 ? 0 : 1 }, { white: 'B', black: 'A', result: i % 4 === 0 ? 1 : 0 });
    const bt = bradleyTerry(games, 1e-6);
    const [a, b] = bt.ratings;
    expect(a.elo - b.elo).toBeCloseTo(190.85, 0);
    expect(Math.abs(bt.white)).toBeLessThan(1);
    expect(a.se).toBeGreaterThan(0);
  });

  it('stays finite on a perfect score and centres each separate field on 0', () => {
    const bt = bradleyTerry([
      { white: 'A', black: 'B', result: 1 }, { white: 'B', black: 'A', result: 0 },
      { white: 'C', black: 'D', result: 0.5 }, { white: 'D', black: 'C', result: 0.5 },
    ]);
    for (const r of bt.ratings) expect(Number.isFinite(r.elo)).toBe(true);
    const by = Object.fromEntries(bt.ratings.map(r => [r.entrant, r.elo]));
    expect(by.A + by.B).toBeCloseTo(0, 6);
    expect(by.C).toBeCloseTo(0, 6);
    expect(by.A).toBeGreaterThan(0);
  });
});

describe('summaries and verdicts', () => {
  it('passes an arm whose whole worth interval is inside the band, with enough pairs', () => {
    // A 2-card hand band is 1.4-6 pawns at 64 Elo a pawn: 90-384 Elo, scores 0.63-0.90.
    const recs = arm(200, 1).map((r, i) => (i % 4 < 1 ? { ...r, subjectScore: 0 as const, result: (r.subjectWhite ? 0 : 1) as 0 | 1 } : i % 4 < 2 ? { ...r, subjectScore: 0.5 as const, result: 0.5 as const } : r));
    const s = summarizeArm(recs, { min: 1.4, max: 6, basis: 'test' });
    expect(s.score).toBeCloseTo(0.625, 3);
    expect(s.verdict).toBe('no-data'); // 0.625 is just below the band's 0.63: the interval crosses it
    const strong = summarizeArm(arm(200, 1).map((r, i) => (i % 5 === 0 ? { ...r, subjectScore: 0.5 as const, result: 0.5 as const } : i % 5 === 1 ? { ...r, subjectScore: 0 as const, result: (r.subjectWhite ? 0 : 1) as 0 | 1 } : r)), { min: 1.4, max: 6, basis: 'test' });
    expect(strong.score).toBeCloseTo(0.7, 3);
    expect(strong.verdict).toBe('pass');
  });

  it('fails an arm wholly outside the band and gives no verdict below the pair minimum', () => {
    expect(summarizeArm(arm(100, 0.5), { min: 1.4, max: 6, basis: 'test' }).verdict).toBe('fail');
    const few = summarizeArm(arm(MIN_PAIRS - 1, 1), { min: 1.4, max: 6, basis: 'test' });
    expect(few.verdict).toBe('no-data');
    expect(few.verdictReason).toMatch(/pairs/);
  });

  it('reports a mirror arm without a worth verdict', () => {
    const recs = Array.from({ length: 4 }, (_, i) => rec({ gameId: i, pairId: i >> 1, arm: 'cards4-mirror', white: 'cards4', black: 'cards4', result: i ? 1 : 0.5, subjectScore: i ? 1 : 0.5, mode: 'cards4' }));
    const s = summarizeArm(recs);
    expect(s.mirror).toBe(true);
    expect(s.verdict).toBe('report-only');
    expect(s.whiteScore).toBeCloseTo(0.875, 6);
  });

  it('counts held, played and dead cards per card and per side', () => {
    const r = rec({ hands: [['Freeze', 'Strike'], ['Freeze']], cardPlays: [{ side: 0, card: 'Freeze', ply: 10 }, { side: 1, card: 'Freeze', ply: 21 }] });
    const use = Object.fromEntries(cardUse([r]).map(c => [c.card, c]));
    expect(use.Freeze).toMatchObject({ held: 2, played: 2, playRate: 1, firstPly: 15.5 });
    expect(use.Strike).toMatchObject({ held: 1, played: 0, deadRate: 1 });
    const s = summarizeArm([r]);
    expect(s.subjectPlayRate).toBe(0.5);
    expect(s.deadRate).toBeCloseTo(1 / 3, 9);
    expect(s.browne.decisionCost).toBe(5);
  });

  it('measures evaluator agreement on adjacent plies of different evaluators', () => {
    // Score pairs (residual, linear): (100,100) (200,100) (200,200) (-300,200) (-300,-300).
    const moves = [100, 100, 200, 200, -300, -300].map((cp, i) => ({ lan: 'x', cp, legal: 20, ms: 1, by: (i % 2) as 0 | 1 }));
    const a = agreement([rec({ evaluators: ['residual', 'linear'], moves })]);
    expect(a.n).toBe(5);
    expect(a.pearson).toBeCloseTo(106000 / Math.sqrt(268000 * 172000), 9);
    expect(a.meanAbsCp).toBeCloseTo(120, 9);
    expect(a.signAgree).toBeCloseTo(4 / 5, 9);
    expect(agreement([rec({ moves })]).n).toBe(0); // one evaluator: nothing to compare
  });
});

describe('certification artifact', () => {
  it('has the target-contexts.json shape, and a passing arm is a context matchesTarget accepts', () => {
    const pass = arm(200, 1).map((r, i) => (i % 5 === 0 ? { ...r, subjectScore: 0.5 as const, result: 0.5 as const } : i % 5 === 1 ? { ...r, subjectScore: 0 as const, result: (r.subjectWhite ? 0 : 1) as 0 | 1 } : r));
    const art = certification(summarize(pass), '2026-11-29T00:00:00Z');
    expect(Object.keys(art).slice(0, 2)).toEqual(['reason', 'contexts']);
    expect(art.contexts).toHaveLength(1);
    expect(Object.keys(art.contexts[0]).sort()).toEqual(['reason', 'sourceHash', 'specKey']);
    const ctx = { ...unknownContext(), flagsKind: 'full' as const, sourceHash: 'abc123', specKey: 'def456' };
    expect(matchesTarget(ctx, art.contexts)).toBe(true);
    const none = certification(summarize(arm(3, 1)), 'x');
    expect(none.contexts).toEqual([]);
    expect(none.reason).toMatch(/No arm passes/);
  });

  it('renders a report with the arm table, the ratings and the card table', () => {
    const md = renderReport(summarize(arm(2, 1, { cardPlays: [{ side: 0, card: 'Freeze', ply: 9 }] })));
    expect(md).toContain('### pairs55');
    expect(md).toContain('| card:Freeze+Strike | 4 | 4-0-0 |');
    expect(md).toContain('Bradley-Terry');
    expect(md).toContain('| Freeze |');
    const power = renderReport(summarize(arm(1, 1, { mode: 'powers-x-cards', arm: 'Spirit:Mercy|Burn', white: 'Spirit:Mercy|Burn' })));
    expect(power).toContain('| Spirit:Mercy\\|Burn |');
  });
});
