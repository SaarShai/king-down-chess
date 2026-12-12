import { describe, expect, it } from 'vitest';
import { balance, pairedBalance } from './balance';
import { discoveryAha, holderValue, skillLift, skillTrace } from './discovery';
import { ahaPosition, candidate, control, holderCandidate, holderControl, ladderCandidate, ladderControl, measureFixtures, observed } from './fixtures';
import { agony, choiceMetrics, funMetrics } from './fun';

describe('balance measurements', () => {
  it('scores draws as half points and bounds caps without scoring them as draws', () => {
    expect(balance(candidate)).toMatchObject({
      seedBlocks: 2, finished: 3, draws: 1, capped: 1, seatScorePct: 50, seatWins: 1,
      firstScorePct: 83.33, firstScoreBoundsPct: [62.5, 87.5], firstScore95Pct: [0, 100],
    });
    expect(balance(control)).toMatchObject({ finished: 4, draws: 2, capped: 0, firstScorePct: 75 });
  });

  it('pairs the same seed and leg, then gives each finished seed block equal weight', () => {
    const comparison = pairedBalance(candidate, [...control].reverse());
    expect(comparison).toMatchObject({
      pairs: 4, finishedPairs: 3, deltaPp: 16.67, boundsPp: [-12.5, 12.5],
      test: { blocks: 2, singleLegBlocks: 1, deltaPp: 0, sePp: 50, ci95Pp: [-98, 98] },
    });
    expect(comparison.rows[2]).toMatchObject({ candidate: null, control: 1, delta: null, lower: -1, upper: 0 });
    expect(pairedBalance(candidate, control.slice(0, 2))).toMatchObject({
      unmatchedCandidate: 2, unmatchedControl: 0, test: { blocks: 1, ci95Pp: null },
    });
  });

  it('rejects malformed inputs and reports absent comparisons as null', () => {
    expect(() => balance([candidate[0], candidate[0]])).toThrow('Duplicate seed/leg');
    expect(() => balance([candidate[0], { ...candidate[1], seat: 0 }])).toThrow('swap seats');
    expect(() => balance([{ ...candidate[0], winner: null }])).toThrow('Winner does not match');
    expect(() => pairedBalance([candidate[0]], [{ ...control[0], startGroup: 'other' }])).toThrow('share seat and start group');
    expect(pairedBalance([], control)).toMatchObject({ boundsPp: null, deltaPp: null, unmatchedControl: 4 });
    expect(balance([])).toMatchObject({ firstScorePct: null, firstScoreBoundsPct: null, seatScorePct: null });
  });
});

describe('fun measurements', () => {
  it('deduplicates equivalent successors and excludes mates from open-choice metrics', () => {
    const grades = [100, 50, 0, 95].map((cp, i) => ({ cp, successor: ['a', 'b', 'c', 'a'][i] }));
    expect(choiceMetrics(grades)).toEqual({
      legal: 4, distinct: 3, viable: 2, bestCp: 100, worstCp: 0, agency: 1 / 3, nontrivial: true,
    });
    expect(choiceMetrics([{ ...grades[0], cp: 99_000 }, { ...grades[1], cp: 98_950 }, grades[2]])).toMatchObject({
      agency: 0, nontrivial: false, viable: 2,
    });
    expect(() => choiceMetrics([{ ...grades[0], cp: NaN }])).toThrow('finite score');
  });

  it('measures comeback, sustained winning belief, turn handover and item use separately', () => {
    expect(funMetrics(observed)).toMatchObject({
      completion: { games: 3, counts: { naturalDecisive: 1, naturalDraw: 1, capped: 1 } },
      decisions: 7, meanHandovers: 1.67, leadChanges: 1, tensionPct: 57.14,
      funScore: 36, meanMaterialSwingCp: 42.86, maxMaterialSwingCp: 200,
      comeback: { wins: 1, exposed: 2, rate: 0.5 }, agony: { games: 1, actions: [2], meanActions: 2 },
      features: { opportunities: 1, activations: 1, byFeature: { boost: { offers: 1, uses: 1 } } },
      deadItems: { dead: 2, held: 5, rate: 0.4 },
      itemUsage: [
        { item: 'token', mirrored: true, holdings: 2, used: 1, scored: 1, usage: 0.5, score: 0 },
        { item: 'boost', mirrored: false, holdings: 1, used: 1, scored: 1, usage: 1, score: 1 },
        { item: 'token', mirrored: false, holdings: 2, used: 0, scored: 1, usage: 0, score: 0.5 },
      ],
    });
    expect(agony([-500, -100, -500], 1)).toEqual({ decidedAt: 2, agonyActions: 1, decidedShare: 1 / 3 });
  });

  it('keeps adjudicated completions visible and does not turn missing observations into rates', () => {
    expect(funMetrics(control.map(g => ({ ...g, startMaterialCp: 0, moves: [] })))).toMatchObject({
      completion: { counts: { adjudicatedDecisive: 1, adjudicatedDraw: 1, naturalDecisive: 1, naturalDraw: 1, capped: 0 } },
      agony: { games: 2, actions: [0, 0] },
    });
    expect(funMetrics([])).toMatchObject({ funScore: null, tensionPct: null, deadItems: { rate: null } });
  });
});

describe('Discovery measurements', () => {
  it('requires two contributing blocks at the same step for trace and lift intervals', () => {
    const wins = ladderCandidate.slice(0, 2);
    const caps = ladderCandidate.slice(2).map(g => ({ ...g, reason: 'plyCap' as const, winner: null }));
    const higher = ladderCandidate.map(g => ({ ...g, lo: 2, hi: 3 }));
    const games = [...wins, ...caps, ...higher];
    const trace = skillTrace(games);
    expect(trace.steps[0]).toMatchObject({ games: 4, unfinished: 2, score: 1, ci: null, eloCi: null });
    expect(trace.steps[1].ci).toEqual([1, 1]);
    expect(skillTrace([...wins, ...higher]).steps[0].ci).toBeNull();
    const lift = skillLift(games, [...ladderControl, ...higher]);
    expect(lift).toMatchObject({ pairedSeeds: 1, ci: null, steps: [{ pairedSeeds: 1, ci: null }, { pairedSeeds: 2, ci: [0, 0] }] });
  });

  it('reports paired skill and holder differences without using capped results as draws', () => {
    expect(skillTrace(ladderCandidate)).toMatchObject({
      steps: [{ lo: 1, hi: 2, games: 4, score: 1, ci: [1, 1], elo: 381.7 }], curve: [0, 381.7], auc: 381.7,
    });
    expect(skillLift(ladderCandidate, ladderControl)).toMatchObject({ pairedSeeds: 2, aucDelta: 381.7, ci: [381.7, 381.7] });
    expect(holderValue(holderCandidate, holderControl, 1)).toMatchObject({
      pairedSeeds: 2, games: 4, unfinished: 1, score: 0.5, controlScore: 0.5, deltaPp: 0,
    });
    expect(holderValue(holderCandidate, holderControl, 4)).toMatchObject({ pairedSeeds: 0, score: null, ciPp: null });
    expect(holderValue(holderCandidate, holderControl, 2)).toMatchObject({
      pairedSeeds: 2, games: 4, unfinished: 0, score: 1, controlScore: 0.5, deltaPp: 50,
    });
    expect(() => skillLift(ladderCandidate, [])).toThrow('ladders differ');
  });

  it('finds judged improvements, drops forced/decided roots, and conditions piece lift on piece use', () => {
    const at = (seed: string, cp: number) => ahaPosition(seed, cp);
    const decided = at('decided', 800);
    const variant = [at('shared-1', 140), at('shared-2', 900), at('variant-only', 100), { ...at('forced', 100), legal: 1 },
      { ...decided, naive: { ...decided.naive, cp: 600 }, deep: { ...decided.deep, cp: 650 } }];
    const plain = [at('shared-1', 125), ahaPosition('shared-2', 125, false)];
    const result = discoveryAha(variant, plain);
    expect(result).toMatchObject({
      variant: { positions: 3, aha: 2, midRate: 0, misuse: 2, pieceMoves: 3, pieceGivenRate: 0.6667 },
      dropped: { variant: { forced: 1, decided: 1 }, control: { forced: 0, decided: 0 } },
      lift: { pairedSeeds: 2, droppedSeeds: 1, base: [2, 2], delta: 1, ci: [1, 1] },
      pieceAhaLift: { givenSeeds: 1, base: [2, 1], delta: 1, ci: null },
      control: { pieceGivenCi: null },
    });
    expect(discoveryAha(variant, plain, { gainCp: 501, kind: 'rule' })).toMatchObject({
      variant: { aha: 0 }, pieceAhaLift: null, pieceRawLift: null,
    });
    expect(() => discoveryAha([{ ...at('unjudged', 140), judge: {} }], [])).toThrow('grade every compared move');
    expect(discoveryAha([], [])).toMatchObject({ lift: { delta: null, ci: null } });
  });

  it('repeats the published synthetic measurement exactly', () => {
    const report = measureFixtures();
    expect(report.discovery.holder.learningGapPp).toBe(50);
    expect(report).toEqual(measureFixtures());
  });
});
