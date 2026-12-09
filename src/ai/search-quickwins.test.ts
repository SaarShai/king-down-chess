import { afterEach, describe, expect, it, vi } from 'vitest';
import { workerResult } from '../../tools/lib/test-process';
import { Game } from '../game';
import {
  POWERS_BALANCED, genPiece, legalMoves, makeMove, parseKings, parseSq, setRules,
} from '../rules/engine';
import { ALWAYS_ON } from '../match/setup';
import { fromFen, startPosition, toLan } from '../rules/setup';
import { positionKey } from '../rules/position-key';
import { evaluate, setEvaluator, withEvaluatorTrace } from './eval';
import { NET_POWERS } from './nnue/net';
import { HOLD_DEFAULT, MATE, horizonScore, leafPowers, probeRootScore, quiesceScore, resetSearchState, search, searchLegal, setFastLegality } from './search';

const MID = '1sakg1l1/1p1pppq1/3b4/r1p3p1/p1PPB1Pp/4P2P/PP1GQP2/RSAKL3 w - - 0 13';

afterEach(() => {
  vi.restoreAllMocks();
  setRules();
  setEvaluator('linear');
  setFastLegality(true);
  resetSearchState();
});

describe('S1 / S7 — stopped iteration, soft-stop forecast, forced move', () => {
  it('keeps the best finished move from a stopped deeper iteration instead of discarding it', () => {
    setRules();
    const pos = fromFen(MID);
    resetSearchState();
    const d2 = search(pos, { maxDepth: 2 });
    resetSearchState();
    const d3 = search(pos, { maxDepth: 3 });
    expect(toLan(pos, d2.move!)).toBe('d4-d5');
    expect(toLan(pos, d3.move!)).toBe('Ac1-c2');

    // Find when Ac1-c2 finishes during depth 3 by running depth 3 with a controlled clock:
    // keep time below timeMs while depth 1, depth 2, and the first part of depth 3 run,
    // then expire after Ac1-c2 is scored so the rest of depth 3 stops mid-iteration.
    resetSearchState();
    const fullNodesD2 = d2.nodes;
    let calls = 0;
    const now = vi.spyOn(performance, 'now').mockImplementation(() => {
      calls++;
      // Return 0 until well past depth 2 and past Ac1-c2 in depth 3, then jump past deadline.
      // search checks time every 128 nodes; d2 is ~1012 nodes (~8 checks), d3 is ~6012 nodes (~47 checks).
      // Ac1-c2 is among the early root moves in d3, so expiring around check 35 stops depth 3 mid-pass.
      return calls > Math.floor(fullNodesD2 / 128) + 32 ? 500 : 1;
    });
    try {
      const res = search(pos, { timeMs: 100 });
      expect(res.incomplete).toBe(true);
      expect(res.depth).toBe(2);
      expect(toLan(pos, res.move!)).toBe('Ac1-c2');
      expect(res.score).toBe(d3.score);
    } finally {
      now.mockRestore();
    }
  });

  it('exits immediately on a single forced legal move under a clock', () => {
    setRules();
    const pos = fromFen('7k/8/8/8/8/8/5PPP/6rK w - - 0 1');
    expect(legalMoves(pos).map(m => toLan(pos, m))).toEqual(['Kh1xg1']);

    resetSearchState();
    const t0 = performance.now();
    const res = search(pos, { timeMs: 2500 });
    const elapsed = performance.now() - t0;
    expect(toLan(pos, res.move!)).toBe('Kh1xg1');
    expect(res.depth).toBe(1);
    expect(res.incomplete).toBe(false);
    expect(res.score).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(100);

    // Casual/beginner band levels also answer immediately on a forced move.
    resetSearchState();
    const t1 = performance.now();
    const band = search(pos, { timeMs: 2500, temperature: 80 });
    expect(toLan(pos, band.move!)).toBe('Kh1xg1');
    expect(band.depth).toBe(1);
    expect(performance.now() - t1).toBeLessThan(100);

    // Fixed-depth searches (no clock) still search to the requested maxDepth.
    resetSearchState();
    const fixed = search(pos, { maxDepth: 4 });
    expect(fixed.depth).toBe(4);
  });

  it('uses the ~3.5x growth forecast to stop multi-line iterations that cannot finish', () => {
    setRules();
    // At timeMs=100: depth 1 ends at t=5 (iter=5), depth 2 ends at t=30 (iter=25).
    // 1.4x predicted 30 + 35 = 65 <= 100 and started depth 3; 3.5x predicts 30 + 87.5 = 117.5 > 100 and stops at depth 2.
    // Use a tiny board where each depth completes in < 128 nodes (so performance.now is called once at start and once per depth).
    const tiny = fromFen('4k3/8/8/8/8/8/7P/4K3 w - - 0 1');
    let reads = 0;
    const timeline = [0, 5, 30];
    vi.spyOn(performance, 'now').mockImplementation(() => timeline[Math.min(reads++, timeline.length - 1)]);
    resetSearchState();
    const res = search(tiny, { timeMs: 100, multiPv: 2 });
    expect(res.depth).toBe(2);
    expect(res.incomplete).toBe(true);
  });
});

describe('S2 / E01 — quiescence stand-pat legality proof', () => {
  it('distinguishes true stalemate from a waiting-guard-only escape in quiescence', () => {
    setRules({ guardReserve: 'any' });
    const stale = fromFen('7k/8/8/8/8/6q1/5p2/7K w - - 0 1');
    expect(legalMoves(stale)).toHaveLength(0);
    expect(quiesceScore(stale)).toBe(0);

    const withGuard = { ...stale, waiting: [1, 0] as [number, number] };
    expect(legalMoves(withGuard).length).toBeGreaterThan(0);
    expect(quiesceScore(withGuard)).toBeLessThan(-500);
  });

  it('matches full legality across seeded middlegames', () => {
    setRules();
    const fens = [
      MID,
      'r1bq1rk1/pp2ppbp/2np1np1/8/2BNP3/2N1B3/PPP2PPP/R2Q1RK1 w - - 0 1',
      '4k3/2p2p2/8/3pP3/8/8/8/4K3 w - d6 0 1',
    ];
    for (const fen of fens) {
      const pos = fromFen(fen);
      setFastLegality(true); resetSearchState();
      const fast = search(pos, { maxDepth: 3 });
      setFastLegality(false); resetSearchState();
      const slow = search(pos, { maxDepth: 3 });
      expect([toLan(pos, fast.move!), fast.score, fast.nodes], fen).toEqual([toLan(pos, slow.move!), slow.score, slow.nodes]);
    }
  });
});

describe('F10 / E03 / E02 — capture-search bug fixes', () => {
  it('includes quiet pawn promotions in quiescence (ordinary, Black, March and Darkness)', () => {
    setRules();
    const white = fromFen('4k3/P7/8/8/8/8/7p/4K3 w - - 0 1');
    expect(Math.abs(evaluate(white))).toBeLessThan(50);
    expect(quiesceScore(white)).toBeGreaterThan(600);

    const black = fromFen('4k3/7P/8/8/8/8/p7/4K3 b - - 0 1');
    expect(Math.abs(evaluate(black))).toBeLessThan(50);
    expect(quiesceScore(black)).toBeGreaterThan(600);

    // Always-on March double-step quiet promotion from the 6th rank.
    setRules({ ...POWERS_BALANCED, kings: parseKings('mud:march,none') });
    const march = fromFen('4k3/8/P7/8/8/8/7p/4K3 w - - 0 1');
    expect(quiesceScore(march)).toBeGreaterThan(600);

    // Darkness diagonal quiet promotion.
    setRules({ ...POWERS_BALANCED, kings: parseKings('shadow:darkness,none') });
    const dark = fromFen('4k3/1P6/8/8/8/8/7p/4K3 w - - 0 1');
    expect(quiesceScore(dark)).toBeGreaterThan(600);

    // Pinned pawn on 7th rank cannot illegally promote in quiescence.
    setRules();
    const pinned = fromFen('r3k3/P7/8/8/8/8/8/K7 w - - 0 1');
    expect(quiesceScore(pinned)).toBeLessThan(0);
  });

  it('preserves Reaver capture-and-step-away moves in captures mode with or without a friendly Beast', () => {
    setRules();
    const alone = fromFen('4k3/8/2p5/3q4/8/4V3/8/4K3 w - - 0 1');
    const withBeast = fromFen('4k3/8/2p5/3q4/8/4V3/8/S3K3 w - - 0 1');
    const capsAlone: ReturnType<typeof legalMoves> = [];
    genPiece(alone.board, parseSq('e3'), 'captures', capsAlone);
    expect(capsAlone).toHaveLength(5); // plain capture + 4 orthogonal escape steps

    const qAlone = quiesceScore(alone);
    const qBeast = quiesceScore(withBeast);
    // Both must see the safe queen capture + step-away (~+912 cp over static eval), not only the recapturable landing.
    expect(qAlone - evaluate(alone)).toBeGreaterThan(800);
    expect(qBeast - evaluate(withBeast)).toBeGreaterThan(800);
  });

  it('bounds quiescence when a check evasion crosses qdepth 0', () => {
    setRules();
    // Repeated check/capture skirmish near horizon: quiescence must terminate cleanly and within normal node count.
    const pos = fromFen('6k1/5ppp/8/4q3/4Q3/8/5PPP/6K1 w - - 0 1');
    const score = quiesceScore(pos);
    expect(Number.isFinite(score)).toBe(true);
    resetSearchState();
    const r = search(pos, { maxDepth: 2 });
    expect(r.nodes).toBeLessThan(5000);
  });

  it('runs wide-board Beast search under live clocks and obeys workClock bounds', () => {
    const game = new Game('SOABBRNK', {
      ...POWERS_BALANCED,
      bishopsOppositeColours: true,
      kings: [{ king: 'Spirit', power: 'Mercy' }, { king: 'Spirit', power: 'Mercy' }],
      hands: [['Salvation', 'SkyLift', 'Burn', 'Mimic'], ['Salvation', 'SkyLift', 'Burn', 'Mimic']],
    });
    const prefix = [
      'b2-b3', 'Ng8-f6', 'Ng1-f3', 'b7-b6', 'Sa1-b2', 'Sa8-b7', 'Sb2-c3', 'Sb7-c6',
      'Sc3-c4', 'Ac8-b7', 'Sc4-a6!X', 'Sc6-b4!X',
    ];
    expect(game.playLan(prefix)).toBe(prefix.length);
    setRules(game.rules);
    setEvaluator('residual');
    const history = [...game.history.map(e => positionKey(e.pos)), positionKey(game.pos)];

    // Short budget with workClock must stop promptly without massive overrun.
    resetSearchState();
    const tShort = performance.now();
    const shortRes = search(game.pos, { timeMs: 60, workClock: true, history });
    expect(performance.now() - tShort).toBeLessThan(500);
    expect(shortRes.move).not.toBeNull();

    // Live clock reaches beyond depth 1 (unlike stock which disabled broadRoot under timeMs/workClock).
    // The clock here counts the search's own clock reads, not the speed of a shared CI core: each read
    // takes STEP_MS. Depth 2 ends after 8,337 reads (155,719 nodes): 1,667 ms at this step. The stock search,
    // with no broad-root bound, needs 16,078 reads (370,684 nodes) for depth 2: 3,216 ms, so it stays at depth 1.
    resetSearchState();
    const STEP_MS = 0.2;
    let virtualMs = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => (virtualMs += STEP_MS));
    let live: ReturnType<typeof search>;
    try {
      live = search(game.pos, { timeMs: 2500, workClock: true, history });
    } finally {
      clock.mockRestore();
    }
    expect(live.depth).toBeGreaterThanOrEqual(2);
    expect(live.move).not.toBeNull();
  }, 120_000);
});

describe('leaf trace with the leaf cache', () => {
  it('counts every leaf, as before the cache', () => {
    // 14,544 and 110,712 are the counts of the search with no leaf cache (the release candidate).
    setEvaluator('residual');
    const pos = fromFen(MID);
    setRules();
    resetSearchState();
    expect(withEvaluatorTrace(() => search(pos, { maxDepth: 4 })).leafCalls).toBe(14_544);
    setRules({ ...POWERS_BALANCED, kings: parseKings('frost:freeze,flame:strike') });
    resetSearchState();
    expect(withEvaluatorTrace(() => search(pos, { maxDepth: 4 })).leafCalls).toBe(110_712);
  }, 15_000);
});

describe('S6 / F11 — transposition table carry-over and power-gate TT key', () => {
  it('carries transposition tables across timed moves inside one game and resets for a new game', () => {
    setRules();
    const pos0 = startPosition('RALSKMOG');
    const k0 = positionKey(pos0);

    // A timed search; its completed entries survive for the next move of the game. The depth cap makes the
    // seed the same on a slow and on a fast machine: a depth-4 seed cuts the depth-3 reply to a fraction,
    // while a depth-3 seed (what 40 ms gave) left a margin of 11 nodes in 2576, which any change of the
    // evaluation turns over (the Ogre of this back rank now reads a Day-0 table).
    resetSearchState();
    const r0 = search(pos0, { timeMs: 5000, maxDepth: 4, history: [k0] });
    expect(r0.depth).toBe(4);
    expect(r0.move).not.toBeNull();
    const pos1 = makeMove(pos0, r0.move!);
    const k1 = positionKey(pos1);
    const warm = search(pos1, { maxDepth: 3, history: [k0, k1] });

    resetSearchState();
    const cold = search(pos1, { maxDepth: 3, history: [k0, k1] });
    expect(warm.nodes).toBeLessThan(cold.nodes / 2);

    // Starting a fresh game (ply 0) must not inherit the previous game's warm tables.
    const fresh = search(pos0, { maxDepth: 3, history: [k0] });
    resetSearchState();
    const baseline = search(pos0, { maxDepth: 3, history: [k0] });
    expect(fresh).toEqual(baseline);
  });

  it('separates open-gate and closed-gate TT entries so ply-3 entries never poison ply-1 power tactics', () => {
    setRules({ ...POWERS_BALANCED, kings: parseKings('flame:strike,none') });
    // After Ka2-a1 then Kg8-h8, White has Strike mate-in-1 (Rc6-e8!).
    // With powerPlies=1: from pos0, target is at ply 2 (gate CLOSED -> non-mate stored in TT).
    // From pos1 (after Ka2-a1), Kg8-h8 reaches target at ply 1 (gate OPEN -> Strike mate-in-1!).
    const pos0 = fromFen('2b3k1/2P3pp/2R5/8/8/8/K7/8 w - - 0 1');
    const ka1 = legalMoves(pos0).find(m => toLan(pos0, m) === 'Ka2-a1')!;
    const pos1 = makeMove(pos0, ka1);
    const h0 = [positionKey(pos0)];
    const h1 = [positionKey(pos0), positionKey(pos1)];

    resetSearchState();
    search(pos0, { maxDepth: 4, powerPlies: 1, history: h0 });

    // Without resetSearchState(), pos1 carries over the TT; Black must still see that Kg8-h8 walks into Strike mate.
    const warm = search(pos1, { maxDepth: 2, powerPlies: 1, history: h1 });
    expect(toLan(pos1, warm.move!)).not.toBe('Kg8-h8');

    // Verify directly on the target move: Kg8-h8 from pos1 scores as mate against Black even with warm TT.
    const kh8 = legalMoves(pos1).find(m => toLan(pos1, m) === 'Kg8-h8')!;
    const blunder = search(pos1, { maxDepth: 2, powerPlies: 1, history: h1, rootMoves: [kh8] });
    expect(blunder.score).toBeLessThanOrEqual(-MATE + 4);
  });
});

describe('E05 / Beast forward target — evaluation fixes', () => {
  it('keeps passive King NNUE rows live in combined card+power mode across all hand states', () => {
    const hand = ['Freeze', 'Burn', 'Control', 'Vault'] as const;
    const basePos = fromFen('4k3/7p/8/8/8/8/7P/4K3 w - - 0 1');

    for (const power of ALWAYS_ON) {
      const king = power === 'HolyLight' || power === 'Mercy' ? 'Spirit'
        : power === 'DeathTouch' || power === 'Darkness' ? 'Shadow' : 'Mud';
      setRules({
        ...POWERS_BALANCED,
        kings: [{ king, power }, { king, power }],
        hands: [[...hand], [...hand]],
      });
      const expected = NET_POWERS.indexOf(power);
      expect(expected).toBeGreaterThanOrEqual(0);
      for (const used of [[0, 0], [0b0101, 0b1010], [0b1111, 0b1111]] as [number, number][]) {
        expect(leafPowers({ ...basePos, used }).rows, `${power} used=${used}`).toEqual([expected, expected]);
      }
    }

    // No King with a hand stays [-1, -1].
    setRules({ ...POWERS_BALANCED, kings: [null, null], hands: [[...hand], [...hand]] });
    expect(leafPowers(basePos).rows).toEqual([-1, -1]);

    // Powers-only counted powers still expire to -1 once spent.
    setRules({ ...POWERS_BALANCED, kings: parseKings('flame:strike,frost:freeze'), hands: [[], []] });
    expect(leafPowers({ ...basePos, used: [0, 0] }).rows).toEqual([NET_POWERS.indexOf('Strike'), NET_POWERS.indexOf('Freeze')]);
    expect(leafPowers({ ...basePos, used: [1, 2] }).rows).toEqual([-1, -1]);
  });

  it('scores forward Beast capture targets according to active rules', () => {
    setRules(); // default: beastCapture='adjacent', beastCaptureForward=true
    const delta = (withBeast: string, withoutBeast: string) => evaluate(fromFen(withBeast)) - evaluate(fromFen(withoutBeast));
    const aheadW = delta('4k3/8/8/3p4/3S4/8/8/4K3 w - - 0 1', '4k3/8/8/3p4/8/8/8/4K3 w - - 0 1');
    const besideW = delta('4k3/8/8/8/3Sp3/8/8/4K3 w - - 0 1', '4k3/8/8/8/4p3/8/8/4K3 w - - 0 1');
    expect(aheadW).toBe(besideW);

    // Symmetric for Black.
    const aheadB = delta('4k3/8/8/3s4/3P4/8/8/4K3 b - - 0 1', '4k3/8/8/8/3P4/8/8/4K3 b - - 0 1');
    const besideB = delta('4k3/8/8/3sP3/8/8/8/4K3 b - - 0 1', '4k3/8/8/4P3/8/8/8/4K3 b - - 0 1');
    expect(aheadB).toBe(besideB);

    // Retired blind-spot reading excludes straight ahead (-10 cp vs beside).
    setRules({ beastCapture: 'adjacent', beastCaptureForward: false });
    const retiredAhead = delta('4k3/8/8/3p4/3S4/8/8/4K3 w - - 0 1', '4k3/8/8/3p4/8/8/8/4K3 w - - 0 1');
    const retiredBeside = delta('4k3/8/8/8/3Sp3/8/8/4K3 w - - 0 1', '4k3/8/8/8/4p3/8/8/4K3 w - - 0 1');
    expect(retiredBeside - retiredAhead).toBe(10);

    // Diagonal readings score only diagonal targets.
    setRules({ beastCapture: 'diagonal' });
    const diagTarget = delta('4k3/8/8/2p5/3S4/8/8/4K3 w - - 0 1', '4k3/8/8/2p5/8/8/8/4K3 w - - 0 1');
    const orthoTarget = delta('4k3/8/8/3p4/3S4/8/8/4K3 w - - 0 1', '4k3/8/8/3p4/8/8/8/4K3 w - - 0 1');
    expect(diagTarget - orthoTarget).toBe(10);
  });
});

describe('S3 / S4 — late-move reductions and reverse futility pruning', () => {
  it('preserves forced mates, checking moves and discovered checks at deep plies', () => {
    setRules();
    // Mate in two at depth 5: exact shortest mate score must survive LMR and RFP.
    const mate2 = fromFen('7k/8/6K1/8/8/8/8/6Q1 w - - 0 1');
    resetSearchState();
    const rMate = search(mate2, { maxDepth: 5 });
    expect(rMate.score).toBe(MATE - 3);

    // Discovered check + fork by quiet Ogre repel shove: checking moves are never reduced by LMR.
    setRules({ ogreMode: 'repel' });
    const fork = fromFen('4k3/8/8/6r1/3OP3/8/8/4R2K w - - 0 1');
    resetSearchState();
    const rFork = search(fork, { maxDepth: 5 });
    expect(toLan(fork, rFork.move!)).toBe('Od4>e4-f4');
    expect(rFork.score).toBeGreaterThan(300);
  });

  it('preserves held turns, double first turns, pending Haste, free marks and active marks', () => {
    // Double first turn below the root at depth 4.
    setRules({ secondPlayerDoubleFirstTurn: true });
    const dft = fromFen('8/8/8/8/8/2k5/7r/K7 w - - 0 1');
    resetSearchState();
    const rDft = search(dft, { maxDepth: 4 });
    expect(toLan(dft, rDft.move!)).toBe('Ka1-b1');
    expect(rDft.score).toBe(-MATE + 3);

    // Pending Haste two-action mate at depth 4 (never reduced or pruned).
    setRules({ ...POWERS_BALANCED, kings: parseKings('flame:haste,none') });
    const haste = fromFen('7k/6pp/8/1P6/8/8/8/1R4K1 w - - 0 1');
    resetSearchState();
    const rHaste = search(haste, { maxDepth: 4 });
    expect(rHaste.score).toBe(MATE - 2);
    expect(rHaste.move?.power).toBe('haste');

    // Free-mark Freeze mate (!F:b7 then Ra1-a8#) and active Freeze mark on b7.
    setRules({ ...POWERS_BALANCED, kings: parseKings('frost:freeze,none') });
    const baseFreeze = fromFen('7k/1r4pp/8/8/8/8/8/R5K1 w - - 0 1');
    resetSearchState();
    const rFree = search(baseFreeze, { maxDepth: 4 });
    expect(toLan(baseFreeze, rFree.move!)).toBe('!F:b7');
    expect(rFree.score).toBe(MATE - 2);

    const frozen = { ...baseFreeze, marks: [{ sq: parseSq('b7'), left: 1 }, undefined] as [{ sq: number; left: number }, undefined] };
    resetSearchState();
    const rFrozen = search(frozen, { maxDepth: 4 });
    expect(toLan(frozen, rFrozen.move!)).toBe('Ra1-a8');
    expect(rFrozen.score).toBe(MATE - 1);
  });

  it('preserves power and card tactics at depth 4 and 5', () => {
    // Strike mate-in-1 at depth 5.
    setRules({ ...POWERS_BALANCED, kings: parseKings('flame:strike,none') });
    const strikeMate = fromFen('2b4k/2P3pp/2R5/8/8/8/8/K7 w - - 0 1');
    resetSearchState();
    const rStrike = search(strikeMate, { maxDepth: 5 });
    expect(toLan(strikeMate, rStrike.move!)).toBe('Rc6-e8!');
    expect(rStrike.score).toBe(MATE - 1);

    // Enemy Strike refutes smothered-mate sacrifice at depth 4 and 5 (default rules, matching terminal.test.ts).
    setRules({ kings: parseKings('none,flame:strike') });
    const refute = fromFen('5r1k/6pp/7N/8/8/1Q6/8/4K3 w - - 0 1');
    for (const depth of [4, 5]) {
      resetSearchState();
      const rRefute = search(refute, { maxDepth: depth });
      expect(toLan(refute, rRefute.move!), `depth ${depth}`).not.toBe('Qb3-g8');
      expect(Math.abs(rRefute.score)).toBeLessThan(MATE - 1000);
    }

    // Card Vault checkmate at depth 4 (card moves are never reduced by LMR).
    setRules({ ...POWERS_BALANCED, kings: [null, null], hands: [['Vault'], []] });
    const vault = fromFen('7k/6pp/8/8/8/8/P7/R5K1 w - - 0 1');
    resetSearchState();
    const rVault = search(vault, { maxDepth: 4 });
    expect(toLan(vault, rVault.move!)).toBe('Ra1-a8!V');
    expect(rVault.score).toBe(MATE - 1);
  });

  it('cuts tree size across all four rule fixtures while keeping exact best moves', async () => {
    setEvaluator('residual');
    const pos = fromFen(MID);

    // Pieces depth 5: full-width Week-1 visits 100,688 nodes; LMR+RFP keeps exact move/score under 60k nodes.
    setRules();
    resetSearchState();
    const pieces = search(pos, { maxDepth: 5 });
    expect(toLan(pos, pieces.move!)).toBe('d4xc5');
    expect(pieces.score).toBe(41);
    expect(pieces.nodes).toBeLessThan(60_000);

    // Powers, cards, and combined fixtures at depth 4 keep exact moves and legal results with selective search active.
    // Cards: with the card takes on, the search lists card takes past the power gate, and plays Ac1-c2
    // (an open-gate depth-4 search scores it 54) where the gated search played !F:c5 (35; 33 with the gate open).
    const cardHands = { ...POWERS_BALANCED, kings: [null, null] as [null, null], hands: [['Freeze', 'Burn', 'Control', 'Vault'], ['Freeze', 'Burn', 'Control', 'Vault']] as [string[], string[]] };
    const fixtures = [
      [{ ...POWERS_BALANCED, kings: parseKings('frost:freeze,flame:strike') }, '!F:c5', -4, false],
      [{ ...POWERS_BALANCED, kings: parseKings('frost:freeze,flame:strike') }, '!F:c5', -4, true],
      [cardHands, '!F:c5', 35, false],
      [cardHands, 'Ac1-c2', 28, true],
      [{ ...POWERS_BALANCED, kings: parseKings('spirit:mercy,shadow:darkness'), hands: [['Freeze', 'Burn', 'Control', 'Vault'], ['Freeze', 'Burn', 'Control', 'Vault']] as [string[], string[]] }, 'Le1xh4', 89, true],
    ] as const;
    await Promise.all(fixtures.map(async ([rules, move, score, cardTakes]) => {
      const [result] = await workerResult<ReturnType<typeof search>[]>(new URL('../../tools/lib/search-fixture-worker.ts', import.meta.url), {
        fen: MID, rules, searches: [{ maxDepth: 4, cardTakes }],
      });
      expect([toLan(pos, result.move!), result.score, result.depth]).toEqual([move, score, 4]);
    }));

    // Hold values stay locked to the measured power defaults and the card holds of the clean gate (2026-12-07).
    expect(HOLD_DEFAULT).toMatchObject({
      SkyLift: 60, Control: 100, Firewall: 90, IceWall: 30, Freeze: 40, Leap: 20,
      Haste: 150, Strike: 120, Flight: 60, March: 15, Vault: 30, Burn: 30, Mimic: 60, Curse: 40,
    });
    // Fixed depths, no clock: the limit is only the time a shared CI core may take (42.7 s there).
  }, 120_000);
});

describe('card takes past the power gate', () => {
  const cards = (hand: string[]) => ({ ...POWERS_BALANCED, kings: [null, null], hands: [hand, [...hand]] }) as Parameters<typeof setRules>[0];

  it('opens the gate when the pieces have no legal move, also when a card take is listed', () => {
    // Black's king and pawn cannot move, and its knight is pinned by the bishop on d5. Burn takes that
    // bishop; Freeze is the other legal action. A node past the gate lists both, as the rules do.
    setRules({ ...POWERS_BALANCED, kings: [null, null], hands: [[], ['Burn', 'Freeze']] } as Parameters<typeof setRules>[0]);
    const pos = fromFen('k7/pnK5/P7/3B4/8/8/8/8 b - - 0 1');
    const rule = legalMoves(pos).map(m => toLan(pos, m)).sort();
    expect(rule).toEqual(['!F:a6', '!F:d5', 'Nb7xd5!N']);
    for (const takes of [false, true]) {
      for (const ply of [1, 3, 6]) expect(searchLegal(pos, ply, takes).map(m => toLan(pos, m)).sort(), `ply ${ply}, card takes ${takes}`).toEqual(rule);
    }
  });

  it('the capture search at the horizon lists a sound card take', () => {
    // White's queen can vault its own pawn on d2 and take the ogre on d5 (Qd1xd5!V).
    const fen = 'rqm1kbm1/1p1pppp1/pp4np/3o4/8/PPM2PNP/2PPOPP1/R2QKBM1 w - - 1 11';
    setRules(cards(['Burn', 'Mimic', 'Strike', 'Vault']));
    const pos = fromFen(fen);
    expect(legalMoves(pos).filter(m => m.power && m.captures.length).map(m => toLan(pos, m))).toContain('Qd1xd5!V');
    expect(horizonScore(pos) - quiesceScore(pos)).toBeGreaterThan(200);
    // No card of this hand takes a piece under these rules (Strike moves to empty squares): the step adds nothing.
    setRules(cards(['Flight', 'Mimic', 'Strike', 'Freeze']));
    expect(horizonScore(fromFen(fen))).toBe(quiesceScore(fromFen(fen)));
  });

  it('the full search lists card takes at every ply', () => {
    // After Ad6-e5 White wins material with a Burn three plies on. A search that lists no card move
    // past ply 2 scored the move 144; with the power gate open at every ply it scores 19.
    setRules(cards(['Firewall', 'Salvation', 'Strike', 'Burn']));
    setEvaluator('residual');
    const pos = fromFen('1kb2b1s/ppnp1app/2papo2/6p1/4A3/1N1BP1O1/1PPPA1PP/1KB4S b - - 1 13 u0.3/mb8ba/f/lPP');
    const move = legalMoves(pos).find(m => toLan(pos, m) === 'Ad6-e5')!;
    resetSearchState();
    const gated = probeRootScore(pos, move, 4, { cardTakes: true });
    resetSearchState();
    const open = probeRootScore(pos, move, 4, { powerPlies: 99 });
    expect(open).toBeLessThan(60);
    expect(Math.abs(gated - open)).toBeLessThanOrEqual(30);
    // With the card takes off, the gated search does not see the Burn.
    resetSearchState();
    expect(probeRootScore(pos, move, 4) - open).toBeGreaterThan(60);
  });
});
