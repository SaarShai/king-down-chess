// The signature prior of a King (`CandidateRequest.prior`): the search proves, in its own tree, which
// moves with the King's signature cue lose less than the budget, and plays the best of them.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { workerResult } from '../../tools/lib/test-process';
import { POWERS_BALANCED, legalMoves, setRules } from '../rules/engine';
import type { KingName } from '../rules/rules';
import { fromFen, toLan } from '../rules/setup';
import { rootFeatures } from './bot-features';
import { Cue, KING_PRIOR_CP, KING_SIGNATURE, botSearchOptions, matchSearchOptions } from './bot-policy';
import { setEvaluator } from './eval';
import { probeImmediateMate, probeRootScore, resetSearchState, search, type CandidateRequest } from './search';

// One middlegame for each King: the search's own best move, and the signature move inside the budget.
const FIXTURES: readonly [KingName, string, number, string, number, string, number][] = [
  ['Spirit', 'kgr1q1bm/pp1p3p/3nspp1/4p3/4P3/2N3P1/PGPPSP1P/K2RQ1MB w - - 2 11', 6, 'Se2-d3', -20, 'Ka1-b1', -25],
  ['Shadow', '2qs1mkb/p1oppppp/1pap4/8/3P4/5P2/PPP3PP/AOQ1LMKB w - - 0 8', 25, 'b2-b4', -120, 'Qc1-g5', -144],
  ['Flame', 'rrbk1mob/p1pppm1p/1p4p1/5p2/7P/5PP1/PPPPPM2/RRBKM1OB w - - 0 5', 9, 'Og1>f2-e3', 4, 'f3-f4', 1],
  ['Frost', 'n1k2lro/1gbs1p2/2p1p1p1/p1p4p/2p1P3/5PO1/PPPPP2P/1GKBS2R w - - 3 14', 10, 'Se1-f2', -792, 'e2-e3', -800],
  ['Mud', 'rrbk1mob/p1pppm1p/1p4p1/5p2/7P/5PP1/PPPPPM2/RRBKM1OB w - - 0 5', 8, 'Og1>f2-e3', 4, 'd2-d3', 2],
  ['Stratus', 'nm1kn1rr/p1gpqp1p/4p3/1P4p1/1P5P/2NPQ1P1/2PP1P2/1MGKR2R w - - 3 14', 15, 'h4xg5', -81, 'Nc3-d5', -84],
];
const request = (king: KingName, prior?: number): CandidateRequest =>
  ({ k: 6, margin: 0, skill: 'club', seed: 1, king, ...(prior ? { prior } : {}) });
const ready = () => { setRules(); setEvaluator('residual'); resetSearchState(); };

/** The floor of a prior move: the cue, the bounded loss, no card or pass, and no mate in one for the opponent. */
function expectFloor(fen: string, king: KingName, budget: number, r: ReturnType<typeof search>): void {
  const pos = fromFen(fen), cue = Cue[KING_SIGNATURE[king]], features = rootFeatures(pos);
  const receipt = r.shortlist!;
  expect(receipt.proposedMove).toBe(r.move);
  expect(receipt.safety).toBe('safe');
  expect(features(r.move!) & cue).toBeTruthy();
  expect(features(receipt.principalMove!) & cue).toBe(0);
  expect(r.move!.power ?? r.move!.pass).toBeFalsy();
  const loss = receipt.principalScore! - r.score;
  expect(loss).toBeGreaterThanOrEqual(0);
  expect(loss).toBeLessThan(budget);
  expect(probeImmediateMate(pos, r.move!)).toBe('safe');
}

describe('the signature prior of a King', () => {
  it('plays a signature move that the search proves inside the budget', () => {
    for (const [king, fen, budget, principal, best, pick, score] of FIXTURES) {
      ready();
      const pos = fromFen(fen);
      const r = search(pos, { maxDepth: 4, candidates: request(king, budget) });
      const receipt = r.shortlist!;
      expect([king, toLan(pos, receipt.principalMove!), receipt.principalScore, toLan(pos, r.move!), r.score, receipt.reason])
        .toEqual([king, principal, best, pick, score, 'kingPrior']);
      expectFloor(fen, king, budget, r);
      // A cold search of each move alone, with the full window, agrees that the loss is inside the budget.
      const cold = probeRootScore(pos, receipt.principalMove!, 4) - probeRootScore(pos, r.move!, 4);
      expect(cold, king).toBeLessThan(budget);
    }
  }, 15_000);

  it('keeps the best move of the search, and that move is the same with and without the prior', () => {
    for (const [king, fen, , principal, best] of FIXTURES) {
      ready();
      const pos = fromFen(fen);
      const plain = search(pos, { maxDepth: 4, candidates: request(king) });
      expect([toLan(pos, plain.move!), plain.score, plain.shortlist!.prior]).toEqual([principal, best, undefined]);
      // A budget of 1 cp admits only a move that loses nothing: here there is none.
      resetSearchState();
      const tight = search(pos, { maxDepth: 4, candidates: request(king, 1) });
      expect([toLan(pos, tight.move!), tight.score, tight.shortlist!.reason]).toEqual([principal, best, 'principalOnly']);
      expect(tight.shortlist!.prior).toEqual({ inBudget: 0, unsafe: 0 });
    }
  }, 15_000);

  it('holds its floor for every King and budget, also when a node budget stops a pass', async () => {
    ready();
    let full = 0, cut = 0;
    const positions = [...new Set(FIXTURES.map(([, fen]) => fen))];
    const kings = Object.keys(KING_SIGNATURE) as KingName[];
    const cases = kings.flatMap(king => [5, 15, 40].flatMap(budget =>
      [{ maxDepth: 3 }, { nodeBudget: 6000 }, { nodeBudget: 14000 }].map(limit =>
        ({ king, budget, options: { ...limit, candidates: request(king, budget) } }))));
    // Two kings use the same board. Search each distinct input once, with a cold table for every case.
    await Promise.all(positions.map(async fen => {
      const results = await workerResult<ReturnType<typeof search>[]>(new URL('../../tools/lib/search-fixture-worker.ts', import.meta.url), {
        fen, searches: cases.map(test => test.options),
      });
      expect(results).toHaveLength(cases.length);
      for (const [index, r] of results.entries()) {
        const { king, budget, options } = cases[index];
        if ('nodeBudget' in options) expect(r.move).not.toBeNull();
        if (r.shortlist!.reason !== 'kingPrior') continue;
        if ('maxDepth' in options) full++;
        else if (r.incomplete) cut++;
        expectFloor(fen, king, budget, r);
      }
    }));
    expect(full).toBeGreaterThan(10);
    expect(cut).toBeGreaterThan(5);
  }, 120_000);

  it('stays off in a match: the match search gets no prior and no card takes', () => {
    // The match worker (`match/search-worker.ts`) and the study tool's match surface play `linear`,
    // which no prior fit measured. `matchSearchOptions` drops `candidates.prior` and `cardTakes`.
    for (const king of Object.keys(KING_PRIOR_CP) as KingName[]) {
      const live = botSearchOptions('club', 3, { timeMs: 800, ply: 20 }, undefined, king);
      expect([live.candidates?.prior, live.cardTakes]).toEqual([KING_PRIOR_CP[king], true]);
      const match = matchSearchOptions(live);
      expect(match.cardTakes).toBe(false);
      expect(match.candidates && 'prior' in match.candidates).toBe(false);
      expect(Object.isFrozen(match.candidates)).toBe(true);
      const { prior: _prior, ...rest } = live.candidates!;
      expect({ ...match, candidates: { ...match.candidates } }).toEqual({ ...live, cardTakes: false, candidates: rest });
    }
    expect(matchSearchOptions({ timeMs: 250, maxDepth: 4 })).toEqual({ timeMs: 250, maxDepth: 4, cardTakes: false });
    // The same plan, through the match options, plays the search's own move, not the signature move.
    const [king, fen, budget, principal, best] = FIXTURES[0];
    ready();
    const pos = fromFen(fen);
    const r = search(pos, { ...matchSearchOptions({ maxDepth: 4, candidates: request(king, budget) }) });
    expect([toLan(pos, r.move!), r.score, r.shortlist!.reason, r.shortlist!.prior]).toEqual([principal, best, 'principalOnly', undefined]);
    // A source check: the match worker answers with a move only, so a test cannot read its options.
    for (const file of ['src/match/search-worker.ts', 'src/sim/study-decision.ts']) expect(readFileSync(file, 'utf8'), file).toMatch(/matchSearchOptions\(plan\)/);
  });

  it('lets the candidate stage go first: its cash-in is played, not the signature move', () => {
    // White can take a piece with Vault (a cash-in) a little below its best move. Three pawn-march
    // moves sit inside a wide budget; the Bot still cashes in, as a Bot with no prior does.
    setRules({ ...POWERS_BALANCED, kings: [null, null], hands: [['Burn', 'Salvation', 'Vault', 'Strike'], ['Burn', 'Salvation', 'Vault', 'Strike']] } as Parameters<typeof setRules>[0]);
    setEvaluator('residual');
    const pos = fromFen('kg4ma/ppp2p1p/3a2p1/8/3PP3/6P1/PP3P2/nGRN2KA w - - 2 17 u10.14/lPPALMpprl');
    const wide: CandidateRequest = { k: 6, margin: 40, skill: 'club', seed: 5, king: 'Mud', prior: 40 };
    resetSearchState();
    // Live Fierce with a hand searches the card takes (`botSearchOptions`); without them the search's
    // own best move here is a pawn march, which leaves the prior nothing to do.
    const armed = search(pos, { maxDepth: 3, cardTakes: true, candidates: wide });
    expect([toLan(pos, armed.move!), armed.shortlist!.reason]).toEqual(['Rc1xa1!V', 'cashIn']);
    expect(armed.shortlist!.prior).toEqual({ inBudget: 3, unsafe: 0 });
    const { prior: _none, ...plain } = wide;
    resetSearchState();
    const unarmed = search(pos, { maxDepth: 3, cardTakes: true, candidates: plain });
    expect([toLan(pos, unarmed.move!), unarmed.shortlist!.reason]).toEqual(['Rc1xa1!V', 'cashIn']);
  });

  it('never overrides a mate, and plays the mate as found', () => {
    ready();
    const pos = fromFen('7k/8/6K1/8/8/8/8/1Q6 w - - 0 1');
    for (const king of Object.keys(KING_SIGNATURE) as KingName[]) {
      resetSearchState();
      const r = search(pos, { maxDepth: 4, candidates: request(king, 40) });
      expect([toLan(pos, r.move!), r.shortlist!.reason]).toEqual(['Qb1-b8', 'forcedMate']);
    }
  });

  it('acts only for a Fierce Bot Brain with a King and no depth cap', () => {
    const prior = (...args: Parameters<typeof botSearchOptions>) => botSearchOptions(...args).candidates!.prior;
    for (const king of Object.keys(KING_SIGNATURE) as KingName[]) {
      expect(prior('club', 1, { timeMs: 800, ply: 10 }, undefined, king)).toBe(KING_PRIOR_CP[king]);
      expect(prior('club', 1, { maxDepth: 3, ply: 10 }, undefined, king)).toBeUndefined();
      expect(prior('club', 1, { timeMs: 800, ply: 10 }, 'archer-volley', king)).toBeUndefined();
      for (const skill of ['beginner', 'casual', 'strong']) expect(prior(skill, 1, { timeMs: 800, ply: 10 }, undefined, king)).toBeUndefined();
    }
    expect(prior('club', 1, { timeMs: 800, ply: 10 }, undefined, null)).toBeUndefined();
  });

  it('rejects a prior with no King or with a bad budget', () => {
    ready();
    const pos = fromFen(FIXTURES[0][1]);
    expect(legalMoves(pos).length).toBeGreaterThan(1);
    const base = { k: 6, margin: 0, skill: 'club', seed: 1 } as const;
    for (const candidates of [{ ...base, prior: 6 }, { ...base, king: 'Frost', prior: 0 }, { ...base, king: 'Frost', prior: 1.5 }, { ...base, king: 'Frost', prior: 201 }]) {
      expect(() => search(pos, { maxDepth: 2, candidates: candidates as CandidateRequest })).toThrow(RangeError);
    }
  });
});
