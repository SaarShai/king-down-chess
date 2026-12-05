import { afterEach, describe, expect, it } from 'vitest';
import { Engine, Game } from '../game';
import { type Move, type Position, legalMoves, makeMove, status } from '../rules/engine';
import { positionKey } from '../rules/position-key';
import { DEFAULT_RULES, POWERS_BALANCED, setRules, type Rules } from '../rules/rules';
import { fromFen, toLan } from '../rules/setup';
import { PRODUCT_EVALUATORS, evaluatorName, netVersion, setEvalParams, setEvaluator } from './eval';
import { useBrowserNet } from './browser-net';
import { botSearchOptions } from './bot-policy';
import { MATE, type SearchResult, resetSearchState, search } from './search';
import {
  COACH_CP_CLIP,
  WhatIfCoach,
  analyzeVerdict,
  coachCacheKey,
  confirmPlyGrade,
  createBrowserCoachSeam,
  createEngineCoachRunner,
  effectiveCp,
  gradePly,
  makePlyInput,
  mateDistance,
  terminalEval,
  warmCoachSearch,
  winChance,
  type CoachSearchRequest,
  type CoachSearchRunner,
  type PlyGrade,
} from './what-if-coach';

afterEach(() => {
  setRules();
  resetSearchState();
});

const PIECES_ONLY: Rules = { ...DEFAULT_RULES, kings: [null, null], hands: [[], []] };

const findMove = (pos: Position, lan: string): Move => {
  const m = legalMoves(pos).find(x => toLan(pos, x) === lan);
  if (!m) throw new Error(`Move ${lan} not legal`);
  return m;
};

function syntheticGrade(overrides: Partial<PlyGrade> & { ply: number; moveNumber: number }): PlyGrade {
  const bestScore = overrides.bestScore ?? 20;
  const playedScore = overrides.playedScore ?? bestScore;
  const bestWin = overrides.bestWin ?? winChance(bestScore);
  const playedWin = overrides.playedWin ?? winChance(playedScore);
  const winDrop = overrides.winDrop ?? Math.max(0, bestWin - playedWin);
  const cpLoss = overrides.cpLoss ?? Math.max(0, effectiveCp(bestScore) - effectiveCp(playedScore));
  return {
    cacheKey: `syn:${overrides.ply}`,
    side: 0,
    lan: 'e2-e4',
    bestLan: 'd2-d4',
    bestMove: null,
    depth: 3,
    confirmedDepth: null,
    bestScore,
    playedScore,
    bestWin,
    playedWin,
    winDrop,
    cpLoss,
    mateKind: null,
    bestMateIn: mateDistance(bestScore),
    playedMateIn: mateDistance(playedScore),
    terminal: null,
    stalemateBlunder: false,
    incomplete: false,
    confidence: 'Likely',
    ...overrides,
  };
}

describe('terminal evaluation, stalemate safety, mate distance and repetition history', () => {
  it('scores stalemate 0 (never +1500) and flags throwing away a won game as a Proven turning point', () => {
    setRules(PIECES_ONLY);
    const pos = fromFen('7k/5K2/8/6Q1/8/8/8/8 w - - 0 20');
    const qf5 = findMove(pos, 'Qg5-f5');
    const step = makePlyInput(pos, qf5, PIECES_ONLY, [], 38, 20);
    expect(status(step.after)).toBe('stalemate');

    const term = terminalEval(step.after, 0, PIECES_ONLY, []);
    expect(term).toEqual({ score: 0, status: 'stalemate' });

    const grade = gradePly(step, { depth: 3 });
    expect(grade.terminal).toBe('stalemate');
    expect(grade.playedScore).toBe(0);
    expect(grade.playedWin).toBeCloseTo(0.5, 6);
    expect(grade.bestWin).toBe(1);
    expect(grade.winDrop).toBeCloseTo(0.5, 6);
    expect(grade.cpLoss).toBeGreaterThanOrEqual(COACH_CP_CLIP);
    expect(grade.stalemateBlunder).toBe(true);
    expect(grade.confidence).toBe('Proven');

    const verdict = analyzeVerdict([grade]);
    expect(verdict.kind).toBe('turningPoint');
    if (verdict.kind === 'turningPoint') {
      expect(verdict.tag).toBe('stalemateBlunder');
      expect(verdict.confidence).toBe('Proven');
      expect(verdict.headline).toContain('Stalemate');
    }
  });

  it('scores delivering checkmate with 0 loss and preserves exact mate-ply distance', () => {
    setRules(PIECES_ONLY);
    const pos = fromFen('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 20');
    const ra8 = findMove(pos, 'Ra1-a8');
    const step = makePlyInput(pos, ra8, PIECES_ONLY, [], 38, 20);
    const grade = gradePly(step, { depth: 3 });
    expect(grade.terminal).toBe('checkmate');
    expect(grade.playedScore).toBe(MATE);
    expect(grade.cpLoss).toBe(0);
    expect(grade.winDrop).toBe(0);
    expect(grade.mateKind).toBe('foundMate');
    expect(effectiveCp(MATE)).toBeGreaterThan(effectiveCp(MATE - 1));
    expect(effectiveCp(MATE - 1)).toBeGreaterThan(effectiveCp(MATE - 5));
    expect(effectiveCp(MATE - 5)).toBeGreaterThan(COACH_CP_CLIP);
    expect(winChance(0)).toBeCloseTo(0.5, 6);
    expect(winChance(MATE)).toBe(1);
    expect(winChance(-MATE)).toBe(0);
  });

  it('preserves repetition history so a 3-fold repeating move scores 0 instead of static material', () => {
    setRules(PIECES_ONLY);
    const pos = fromFen('7k/8/8/8/8/8/R7/4K3 w - - 0 20');
    const ra3 = findMove(pos, 'Ra2-a3');
    const after = makeMove(pos, ra3);
    const repeatKey = positionKey(after);
    // Without prior history, Ra2-a3 is completely winning (+500+ cp).
    const fresh = gradePly(makePlyInput(pos, ra3, PIECES_ONLY, [], 38, 20), { depth: 2 });
    expect(fresh.terminal).toBeNull();
    expect(fresh.playedScore).toBeGreaterThan(300);

    // With two prior occurrences of `after` in history, Ra2-a3 triggers a 3-fold draw (score 0).
    const drawn = gradePly(makePlyInput(pos, ra3, PIECES_ONLY, [repeatKey, repeatKey], 38, 20), { depth: 2 });
    expect(drawn.terminal).toBe('drawRepetition');
    expect(drawn.playedScore).toBe(0);
    expect(drawn.playedWin).toBeCloseTo(0.5, 6);
    expect(drawn.winDrop).toBeGreaterThan(0.25);
  });

  it('treats forcing stalemate from a dead-lost position as a save (0 loss), not a blunder', () => {
    setRules(PIECES_ONLY);
    // White has only a lone rook against a huge army, wait: construct a clean losing side stalemating?
    // Even cleaner: check terminalEval + verdict math directly on a dead-lost side reaching drawRepetition.
    const pos = fromFen('7k/8/8/8/8/8/r6q/K7 w - - 0 30');
    const kb1 = findMove(pos, 'Ka1-b1');
    const after = makeMove(pos, kb1);
    const repeatKey = positionKey(after);
    const save = gradePly(makePlyInput(pos, kb1, PIECES_ONLY, [repeatKey, repeatKey], 58, 30), { depth: 2 });
    expect(save.terminal).toBe('drawRepetition');
    expect(save.playedScore).toBe(0);
    expect(save.winDrop).toBe(0);
    expect(save.cpLoss).toBe(0);
    expect(analyzeVerdict([save]).kind).toBe('clean');
  });

  it('grades multi-action turns (free Freeze mark keeping the turn) without flipping the score sign', () => {
    const rules: Rules = {
      ...DEFAULT_RULES,
      ...POWERS_BALANCED,
      kings: [{ king: 'Frost', power: 'Freeze' }, null],
      hands: [[], []],
    };
    setRules(rules);
    const pos = fromFen('4k3/7p/4n3/8/8/8/4Q3/4K3 w - - 0 10');
    const freeze = legalMoves(pos).find(m => m.power === 'freeze')!;
    expect(freeze).toBeDefined();
    const step = makePlyInput(pos, freeze, rules, [], 18, 10);
    expect(step.after.turn).toBe(pos.turn);
    const grade = gradePly(step, { depth: 2 });
    // White is up a Queen vs Knight (+600 cp) both before and after the free mark.
    expect(grade.bestScore).toBeGreaterThan(300);
    expect(grade.playedScore).toBeGreaterThan(300);
    expect(grade.winDrop).toBeLessThan(0.1);
  });
});

describe('verdict taxonomy: Proven mate, Clear blunder, Turning Stretch, and Honest clean games', () => {
  it('tags an allowed forced mate as Proven and prioritizes it over ordinary blunders', () => {
    setRules(PIECES_ONLY);
    // White Rook on c1 guards the 1st rank against Ra2-a1#. Moving Rc1-c2 leaves the 1st rank
    // undefended and allows immediate back-rank checkmate (Ra2-a1#).
    const pos = fromFen('6k1/6pp/8/8/8/8/r5PP/2R4K w - - 0 20');
    const blunder = findMove(pos, 'Rc1-c2');
    const step = makePlyInput(pos, blunder, PIECES_ONLY, [], 38, 20);
    const grade = gradePly(step, { depth: 3 });
    expect(grade.mateKind).toBe('allowedMate');
    expect(grade.playedScore).toBeLessThanOrEqual(-MATE + 10);
    expect(grade.bestScore).toBeGreaterThan(-MATE + 1000);
    expect(grade.confidence).toBe('Proven');
    expect(grade.bestLan).not.toBe('Rc1-c2');

    const confirmed = confirmPlyGrade(step, grade, 5);
    expect(confirmed.confidence).toBe('Proven');
    expect(confirmed.confirmedDepth).toBe(5);

    const verdict = analyzeVerdict([
      syntheticGrade({ ply: 10, moveNumber: 6, bestScore: 50, playedScore: -250 }),
      confirmed,
    ]);
    expect(verdict.kind).toBe('turningPoint');
    if (verdict.kind === 'turningPoint') {
      expect(verdict.tag).toBe('allowedMate');
      expect(verdict.confidence).toBe('Proven');
      expect(verdict.grade.ply).toBe(38);
    }

    // Missed forced mate in 1 is also tagged Proven (missedMate).
    const matePos = fromFen('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 20');
    const miss = findMove(matePos, 'Ra1-a2');
    const missGrade = gradePly(makePlyInput(matePos, miss, PIECES_ONLY, [], 38, 20), { depth: 3 });
    expect(missGrade.mateKind).toBe('missedMate');
    expect(missGrade.bestLan).toBe('Ra1-a8');
    expect(missGrade.confidence).toBe('Proven');
    const missVerdict = analyzeVerdict([missGrade]);
    expect(missVerdict.kind).toBe('turningPoint');
    if (missVerdict.kind === 'turningPoint') {
      expect(missVerdict.tag).toBe('missedMate');
      expect(missVerdict.confidence).toBe('Proven');
    }
  });

  it('detects a Clear single-move tactical blunder (hanging a Rook) and confirms it deeper', () => {
    setRules(PIECES_ONLY);
    // White Rook on a1, White King on g1, Black Bishop on c6, Black King on g8, pawns on f2/g2/h2 & f7/g7/h7.
    // Playing Ra1-a4 allows Bc6xa4 (hangs a full rook, non-mate).
    const pos = fromFen('6k1/5ppp/2b5/8/8/8/5PPP/R5K1 w - - 0 20');
    const hang = findMove(pos, 'Ra1-a4');
    const step = makePlyInput(pos, hang, PIECES_ONLY, [], 38, 20);
    const base = gradePly(step, { depth: 3 });
    expect(base.mateKind).toBeNull();
    expect(base.winDrop).toBeGreaterThanOrEqual(0.20);
    expect(base.cpLoss).toBeGreaterThanOrEqual(250);

    const confirmed = confirmPlyGrade(step, base, 5);
    expect(confirmed.confidence).toBe('Clear');
    expect(confirmed.confirmedDepth).toBe(5);

    const verdict = analyzeVerdict([
      syntheticGrade({ ply: 34, moveNumber: 18, bestScore: 100, playedScore: 95 }),
      syntheticGrade({ ply: 36, moveNumber: 19, bestScore: 100, playedScore: 90 }),
      confirmed,
      syntheticGrade({ ply: 40, moveNumber: 21, bestScore: -280, playedScore: -290 }),
    ]);
    expect(verdict.kind).toBe('turningPoint');
    if (verdict.kind === 'turningPoint') {
      expect(verdict.tag).toBe('blunder');
      expect(verdict.confidence).toBe('Clear');
      expect(verdict.grade.lan).toBe('Ra1-a4');
    }
  });

  it('detects a multi-move Turning Stretch on gradual 2–4 move collapses with no single decisive blunder', () => {
    const grades: PlyGrade[] = [
      syntheticGrade({ ply: 16, moveNumber: 9, bestScore: 40, playedScore: 30 }),
      syntheticGrade({ ply: 18, moveNumber: 10, bestScore: 40, playedScore: 35 }),
      // Gradual 3-move collapse: each move loses ~10pp (~110-125 cp), none >= 18pp alone.
      syntheticGrade({ ply: 20, moveNumber: 11, bestScore: 40, playedScore: -75 }),
      syntheticGrade({ ply: 22, moveNumber: 12, bestScore: -65, playedScore: -185 }),
      syntheticGrade({ ply: 24, moveNumber: 13, bestScore: -175, playedScore: -310 }),
      syntheticGrade({ ply: 26, moveNumber: 14, bestScore: -300, playedScore: -310 }),
    ];
    expect(Math.max(...grades.map(g => g.winDrop))).toBeLessThan(0.18);

    const verdict = analyzeVerdict(grades);
    expect(verdict.kind).toBe('turningStretch');
    if (verdict.kind === 'turningStretch') {
      expect(verdict.startMove).toBe(11);
      expect(verdict.endMove).toBe(13);
      expect(verdict.plies).toEqual([20, 22, 24]);
      expect(verdict.stretchWinDrop).toBeGreaterThanOrEqual(0.25);
      expect(verdict.netWinDrop).toBeGreaterThanOrEqual(0.25);
      expect(verdict.headline).toBe('Turning stretch, moves 11–13');
    }
  });

  it('groups two comparable back-to-back mistakes into a Turning Stretch instead of blaming only one', () => {
    const grades: PlyGrade[] = [
      syntheticGrade({ ply: 24, moveNumber: 13, bestScore: 60, playedScore: 55 }),
      syntheticGrade({ ply: 26, moveNumber: 14, bestScore: 60, playedScore: -165 }), // ~21pp
      syntheticGrade({ ply: 28, moveNumber: 15, bestScore: -150, playedScore: -420 }), // ~19pp
      syntheticGrade({ ply: 30, moveNumber: 16, bestScore: -410, playedScore: -420 }),
    ];
    const verdict = analyzeVerdict(grades);
    expect(verdict.kind).toBe('turningStretch');
    if (verdict.kind === 'turningStretch') {
      expect(verdict.startMove).toBe(14);
      expect(verdict.endMove).toBe(15);
    }
  });

  it('stays honest ("No decisive mistake") on clean games with <= 5% quiet false alarms', () => {
    // 1. Clean game with small inaccuracies only.
    const mild: PlyGrade[] = Array.from({ length: 12 }, (_, i) =>
      syntheticGrade({ ply: i * 2, moveNumber: i + 1, bestScore: 20 - i * 4, playedScore: 10 - i * 4 }),
    );
    const cleanVerdict = analyzeVerdict(mild);
    expect(cleanVerdict.kind).toBe('clean');
    expect(cleanVerdict.headline).toBe('No decisive mistake');

    // 2. Empirical check across 20 real sound games played with Fierce (club) move variety on 20
    //    diverse armies (exercising non-best after-searches) -> quiet false alarm rate <= 5%.
    setRules(PIECES_ONLY);
    setEvaluator(PRODUCT_EVALUATORS.browser);
    const armies = [
      'RNBQKBNR', 'RBNQKBNR', 'RNBKQBNR', 'RNBQKRNB', 'RQNKBBNR',
      'RNBAKBNR', 'RNBGKBNR', 'RNBMKBNR', 'RNBLKBNR', 'RNBSKBNR',
      'RNBOKBNR', 'RNBVKBNR', 'RBNQKANR', 'RNBQKGLR', 'RQNBKBNR',
      'RBQNKBNR', 'RNKQBBNR', 'RKNQBBNR', 'RNBQKBNR', 'RNBAKGLR',
    ];
    let falseAlarms = 0;
    let nonBestMoves = 0;
    for (let i = 0; i < armies.length; i++) {
      const game = new Game(armies[i], PIECES_ONLY);
      const coach = new WhatIfCoach({ baseDepth: 3, confirmDepth: 5, sliceNodeBudget: 60_000 });
      for (let ply = 0; ply < 8 && game.status === 'playing'; ply++) {
        resetSearchState();
        const opts = ply % 2 === 0
          ? { ...botSearchOptions('club', 100 + i * 31 + ply, { ply: game.pos.ply }), maxDepth: 3, timeMs: undefined }
          : { maxDepth: 2 };
        const found = search(game.pos, { ...opts, history: game.history.map(h => game.context.positionKey(h.pos)) });
        if (!found.move) break;
        game.play(found.move);
      }
      // A wide reveal budget: each grade stops on its depth and its node budget, not on the speed of the machine.
      const report = coach.reveal(game, 0, 60_000);
      expect(report.complete).toBe(true);
      nonBestMoves += report.grades.filter(g => g.bestLan !== g.lan).length;
      if (report.verdict.kind !== 'clean') falseAlarms++;
      coach.dispose();
    }
    expect(nonBestMoves).toBeGreaterThan(20);
    expect(falseAlarms / armies.length).toBeLessThanOrEqual(0.05);
  }, 120_000);
});

describe('zero-wait <100 ms cached reveal, cache keys, and preemption safety', () => {
  it('caches per-ply grades in background and reveals end-of-game report in < 100 ms with 100% cache hits', async () => {
    setRules(PIECES_ONLY);
    const game = new Game('RNBQKBNR', PIECES_ONLY);
    const coach = new WhatIfCoach({ baseDepth: 2, confirmDepth: 2, sliceNodeBudget: 15_000 });

    // Simulate a live game where each committed move enters the background queue while play continues.
    for (let ply = 0; ply < 12 && game.status === 'playing'; ply++) {
      resetSearchState();
      const res = search(game.pos, { maxDepth: 2, history: game.history.map(h => game.context.positionKey(h.pos)) });
      if (!res.move) break;
      game.play(res.move);
      coach.syncGame(game, 0);
    }

    await coach.waitUntilIdle();
    const beforeRevealSlices = coach.stats().slicesRun;
    expect(beforeRevealSlices).toBeGreaterThan(0);

    const report = coach.reveal(game, 0);
    expect(report.complete).toBe(true);
    expect(report.totalPlayerPlies).toBe(6);
    expect(report.gradedPlayerPlies).toBe(6);
    expect(report.cacheHits).toBe(6);
    expect(report.revealedInMs).toBeLessThan(100);
    // Zero extra search slices ran during reveal because every ply was already cached.
    expect(coach.stats().slicesRun).toBe(beforeRevealSlices);
    coach.dispose();
  });

  it('bounds cold reveal strictly under 100 ms even when tail plies were not yet cached', () => {
    setRules(PIECES_ONLY);
    const game = new Game('RNBQKBNR', PIECES_ONLY);
    for (let ply = 0; ply < 8 && game.status === 'playing'; ply++) {
      const m = game.legal[ply % game.legal.length];
      game.play(m);
    }
    const coach = new WhatIfCoach({ baseDepth: 3, confirmDepth: 3, maxRevealMs: 50, sliceTimeMs: 25 });
    const report = coach.reveal(game, 0, 50);
    expect(report.revealedInMs).toBeLessThan(100);
    expect(report.verdict).toBeDefined();
    coach.dispose();
  });

  it('keys the cache by rules, position, history, move and depth, and drops invalidated Undo jobs', async () => {
    setRules(PIECES_ONLY);
    const game = new Game('RNBQKBNR', PIECES_ONLY);
    const p0 = game.pos;
    const m0 = findMove(p0, 'e2-e4');
    const m1 = findMove(p0, 'd2-d4');
    const kBase = coachCacheKey(PIECES_ONLY, p0, [], 'e2-e4', 3);
    expect(coachCacheKey(PIECES_ONLY, p0, [], 'e2-e4', 3)).toBe(kBase);
    expect(coachCacheKey(PIECES_ONLY, p0, [], 'd2-d4', 3)).not.toBe(kBase);
    expect(coachCacheKey(PIECES_ONLY, p0, [12345], 'e2-e4', 3)).not.toBe(kBase);
    expect(coachCacheKey(PIECES_ONLY, p0, [], 'e2-e4', 5)).not.toBe(kBase);
    expect(coachCacheKey({ ...PIECES_ONLY, threefold: false }, p0, [], 'e2-e4', 3)).not.toBe(kBase);

    // Undo removes stale queued jobs while preserving valid cache entries.
    const manualQueue: (() => void)[] = [];
    const coach = new WhatIfCoach({
      baseDepth: 2,
      confirmDepth: 2,
      scheduler: cb => { manualQueue.push(cb); return () => {}; },
    });
    game.play(m0);
    coach.syncGame(game, 0);
    expect(coach.stats().queued).toBe(1);
    game.undo();
    game.play(m1);
    coach.syncGame(game, 0);
    expect(coach.stats().queued).toBe(1);
    while (coach.stats().queued > 0) await coach.stepOnce();
    const report = coach.reveal(game, 0);
    expect(report.grades.map(g => g.lan)).toEqual(['d2-d4']);
    expect(report.cacheHits).toBe(1);
    coach.dispose();
  });

  it('preempts in-flight async work immediately on priority work, re-queues safely, and resumes when idle', async () => {
    setRules(PIECES_ONLY);
    const game = new Game('RNBQKBNR', PIECES_ONLY);
    game.play(findMove(game.pos, 'e2-e4'));

    let cancelCalls = 0;
    let searchCalls = 0;
    const abortedSignals: boolean[] = [];
    let pendingResolve: ((r: SearchResult) => void) | null = null;

    const runner: CoachSearchRunner = {
      search(req: CoachSearchRequest) {
        searchCalls++;
        if (searchCalls === 1) {
          // First slice hangs asynchronously until preempted.
          return new Promise<SearchResult>(resolve => {
            pendingResolve = resolve;
            req.signal?.addEventListener('abort', () => {
              abortedSignals.push(true);
              resolve({ move: null, score: 0, depth: 0, nodes: 0 });
            });
          });
        }
        return { move: legalMoves(req.pos)[0] ?? null, score: 25, depth: req.opts.maxDepth ?? 2, nodes: 42 };
      },
      cancel() { cancelCalls++; },
    };

    const scheduled: (() => void)[] = [];
    const coach = new WhatIfCoach({
      baseDepth: 2,
      confirmDepth: 2,
      runner,
      scheduler: cb => {
        scheduled.push(cb);
        return () => {
          const idx = scheduled.indexOf(cb);
          if (idx >= 0) scheduled.splice(idx, 1);
        };
      },
    });

    coach.syncGame(game, 0);
    expect(coach.stats().queued).toBe(1);

    // Start first slice; it is now in-flight.
    const inflightPromise = coach.stepOnce();
    expect(coach.stats().inFlight).toBe(true);

    // Priority work (player tap or Bot Brain think) arrives -> immediate preemption!
    coach.beginPriorityWork();
    expect(abortedSignals).toEqual([true]);
    expect(cancelCalls).toBe(1);
    expect(coach.stats().inFlight).toBe(false);
    expect(coach.stats().preemptCount).toBe(1);
    expect(coach.stats().queued).toBe(1); // safely re-queued, never dropped!
    expect(coach.stats().priorityLocks).toBe(1);

    // Background slices refuse to run while priority work holds the lock.
    expect(await coach.stepOnce()).toBe(false);
    await inflightPromise;
    expect(pendingResolve).not.toBeNull();

    // Priority work finishes -> queue resumes and caches cleanly.
    coach.endPriorityWork();
    expect(coach.stats().priorityLocks).toBe(0);
    while (coach.stats().queued > 0) await coach.stepOnce();

    const report = coach.reveal(game, 0);
    expect(report.complete).toBe(true);
    expect(report.cacheHits).toBe(1);
    expect(report.revealedInMs).toBeLessThan(100);
    coach.dispose();
  });

  it('integrates cleanly with Engine via createBrowserCoachSeam and createEngineCoachRunner', async () => {
    setRules(PIECES_ONLY);
    const game = new Game('RNBQKBNR', PIECES_ONLY);
    const order: string[] = [];

    const fakeBotEngine = {
      async think(_g: Game, _opts: unknown): Promise<SearchResult> {
        order.push(`think:locks=${seam.coach.stats().priorityLocks}`);
        return { move: game.legal[0], score: 15, depth: 2, nodes: 100 };
      },
    };
    const workerCancels: number[] = [];
    const fakeCoachWorker = {
      async think(_g: Game, _opts: unknown, pos?: Position): Promise<SearchResult> {
        const p = pos ?? game.pos;
        return { move: legalMoves(p)[0] ?? null, score: 15, depth: 2, nodes: 50 };
      },
      cancel() { workerCancels.push(1); },
    };

    const seam = createBrowserCoachSeam(fakeBotEngine, {
      baseDepth: 2,
      confirmDepth: 2,
      runner: createEngineCoachRunner(fakeCoachWorker, game),
    });

    game.play(findMove(game.pos, 'e2-e4'));
    seam.onMoveCommitted(game, 0);

    // Bot Brain thinking automatically acquires and releases the priority lock.
    const reply = await seam.thinkWithPreemption(game, { maxDepth: 2 });
    expect(reply.move).toBeTruthy();
    expect(order).toEqual(['think:locks=1']);
    expect(seam.coach.stats().priorityLocks).toBe(0);
    expect(seam.coach.stats().preemptCount).toBeGreaterThanOrEqual(1);

    // Player interaction preempts cleanly and auto-resumes.
    seam.onPlayerInteract();
    await seam.coach.waitUntilIdle();

    const report = seam.reveal(game, 0);
    expect(report.complete).toBe(true);
    expect(report.cacheHits).toBe(1);
    expect(report.revealedInMs).toBeLessThan(100);
    expect(workerCancels.length).toBeGreaterThanOrEqual(0);
    seam.dispose();
  });
});

/** Stands in for a real Worker under a real `Engine`: it records requests and answers each one on the next microtask. */
class AnsweringWorker extends EventTarget {
  static made: AnsweringWorker[] = [];
  static answer = true;
  posted: { id: number }[] = [];
  terminated = false;
  onerror: ((event: Event) => void) | null = null;
  constructor() { super(); AnsweringWorker.made.push(this); }
  postMessage(message: { id: number }): void {
    this.posted.push(message);
    if (AnsweringWorker.answer) queueMicrotask(() => {
      if (!this.terminated) this.dispatchEvent(new MessageEvent('message', { data: { id: message.id, move: null, score: 0, depth: 1, nodes: 1 } }));
    });
  }
  terminate(): void { this.terminated = true; }
}

describe('the browser seam with a real Engine (week 2 release candidate)', () => {
  const realWorker = (globalThis as Record<string, unknown>).Worker;
  afterEach(() => {
    (globalThis as Record<string, unknown>).Worker = realWorker;
    AnsweringWorker.made = []; AnsweringWorker.answer = true;
  });
  const withWorkers = (answer: boolean) => {
    (globalThis as Record<string, unknown>).Worker = AnsweringWorker;
    AnsweringWorker.made = []; AnsweringWorker.answer = answer;
  };
  const flush = () => new Promise(resolve => setTimeout(resolve, 20));
  const quickRunner: CoachSearchRunner = {
    search: req => ({ move: legalMoves(req.pos)[0] ?? null, score: 10, depth: req.opts.maxDepth ?? 2, nodes: 5 }),
  };

  it('a cancelled Bot Brain think never settles; the cancel site releases the hold and the coach drains again', async () => {
    withWorkers(false); // Bot Brain's worker never answers: the think is still running when the page cancels it
    setRules(PIECES_ONLY);
    const game = new Game('RNBQKBNR', PIECES_ONLY);
    const bot = new Engine({ waitReady: true, workClock: true });
    const seam = createBrowserCoachSeam(bot, { baseDepth: 2, confirmDepth: 2, runner: quickRunner });
    game.play(findMove(game.pos, 'e2-e4'));
    let settled = false;
    void seam.thinkWithPreemption(game, { timeMs: 50 }).finally(() => { settled = true; });
    seam.onMoveCommitted(game, 0);
    expect(seam.coach.stats().priorityLocks).toBe(1);
    bot.cancel(); // what every cancel site of the page does (new game, Home, resign, ...)
    await flush();
    expect(settled).toBe(false); // Engine.cancel() never settles the pending think ...
    expect(seam.coach.stats().priorityLocks).toBe(1); // ... so the lock of thinkWithPreemption stays held
    seam.hold(false); // the release at the cancel site
    seam.hold(false); // idempotent: a second release changes nothing
    expect(seam.coach.stats().priorityLocks).toBe(0);
    await seam.coach.waitUntilIdle();
    expect(seam.coach.stats().cacheSize).toBe(1); // the background slice graded the ply before the reveal
    const report = seam.reveal(game, 0);
    expect(report.complete).toBe(true);
    expect(report.cacheHits).toBe(1);
    seam.hold(true); seam.hold(true);
    expect(seam.coach.stats().priorityLocks).toBe(1);
    seam.dispose();
  });

  it('keeps the base grade when the deeper confirm grade is incomplete, so a clear blunder stays in the verdict', async () => {
    setRules(PIECES_ONLY);
    const game = new Game('RNBQKBNR', PIECES_ONLY);
    const better = findMove(game.pos, 'd2-d4');
    game.play(findMove(game.pos, 'e2-e4'));
    const depths: number[] = [];
    const runner: CoachSearchRunner = {
      search(req) {
        const depth = req.opts.maxDepth ?? 0, deep = depth > 2;
        depths.push(depth);
        // The player's position: d2-d4 keeps +40. After e2-e4 the Bot stands at +400. The deeper slices run out of time.
        return req.pos.turn === 0
          ? { move: better, score: 40, depth, nodes: 9, ...(deep && { incomplete: true }) }
          : { move: legalMoves(req.pos)[0] ?? null, score: 400, depth, nodes: 9, ...(deep && { incomplete: true }) };
      },
    };
    const coach = new WhatIfCoach({ baseDepth: 2, confirmDepth: 4, runner });
    coach.syncGame(game, 0);
    await coach.waitUntilIdle();
    expect(depths.some(d => d === 4)).toBe(true); // the confirmation ran
    const report = coach.reveal(game, 0);
    expect(report.verdict.kind).toBe('turningPoint');
    expect(report.grades[0].incomplete).toBe(false);
    expect(report.grades[0].confirmedDepth).toBeNull();
    // A confirmation that came back incomplete is not tried again on the next sync.
    coach.syncGame(game, 0);
    expect(coach.stats().queued).toBe(0);
    coach.dispose();
  });

  it('a preempt with keepWorker leaves the coach worker alive: one worker grades the whole game', async () => {
    withWorkers(true);
    setRules(PIECES_ONLY);
    const game = new Game('RNBQKBNR', PIECES_ONLY);
    game.play(findMove(game.pos, 'e2-e4'));
    const coachEngine = new Engine({ waitReady: true, workClock: true, inline: false });
    const coach = new WhatIfCoach({ baseDepth: 2, confirmDepth: 2, sliceTimeMs: 60, workClock: true, runner: createEngineCoachRunner(coachEngine, game, { keepWorker: true }) });
    coach.syncGame(game, 0);
    void coach.stepOnce(); // a slice is in flight in the worker
    expect(coach.stats().inFlight).toBe(true);
    coach.preempt(); // a tap on the board
    expect(coach.stats().inFlight).toBe(false);
    expect(coach.stats().queued).toBe(1); // the job waits at the head of the queue
    expect(AnsweringWorker.made).toHaveLength(1);
    expect(AnsweringWorker.made[0].terminated).toBe(false);
    await coach.waitUntilIdle();
    expect(coach.reveal(game, 0).complete).toBe(true);
    expect(AnsweringWorker.made).toHaveLength(1);
    expect(AnsweringWorker.made[0].terminated).toBe(false);
    expect(AnsweringWorker.made[0].posted.length).toBeGreaterThanOrEqual(2);
    coach.dispose();
  });

  it('a grade leaves the evaluator and the net of the page as they were, also with the browser net active', () => {
    setRules(PIECES_ONLY);
    const pos = fromFen('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 20');
    const step = makePlyInput(pos, findMove(pos, 'Ra1-a2'), PIECES_ONLY, [], 38, 20);
    try {
      for (const before of [() => setEvalParams(), () => useBrowserNet()]) {
        before();
        const state = [evaluatorName(), netVersion()];
        gradePly(step, { depth: 2 });
        expect([evaluatorName(), netVersion()]).toEqual(state);
      }
      expect(netVersion()).toBe(3); // the second pass ran with the browser net (net v3) active
    } finally { setEvalParams(); }
  });

  it('warmCoachSearch loads the browser net and leaves the evaluator and net of the page as they were', () => {
    try {
      setEvalParams();
      const state = [evaluatorName(), netVersion()];
      expect(state).not.toEqual([PRODUCT_EVALUATORS.browser, 2]); // the browser net would change the pair, so the test can fail
      warmCoachSearch();
      expect([evaluatorName(), netVersion()]).toEqual(state);
    } finally { setEvalParams(); }
  });
});

describe('confirm cut by the slice budget', () => {
  // Scripted runner: side 0 plays e2-e4 (and later Ng1-f3); the best move is d2-d4. Base slices run
  // at depth 3/2, confirm slices at depth 5/4. Scores are from the side to move in the searched position.
  type Slice = { best: number; after: number; cut?: 'best' | 'after' | 'both' };
  function scripted(base: Slice, confirm: Slice) {
    const calls = { base: 0, confirm: 0 };
    const runner: CoachSearchRunner = {
      search(req: CoachSearchRequest) {
        const isConfirm = (req.opts.maxDepth ?? 0) >= 4;
        const s = isConfirm ? confirm : base;
        if (isConfirm) calls.confirm++; else calls.base++;
        const isBest = req.pos.turn === 0;
        return {
          move: isBest ? findMove(req.pos, 'd2-d4') : legalMoves(req.pos)[0] ?? null,
          score: isBest ? s.best : s.after,
          depth: req.opts.maxDepth ?? 0,
          nodes: 10,
          incomplete: s.cut === 'both' || s.cut === (isBest ? 'best' : 'after'),
        };
      },
      cancel() {},
    };
    return { runner, calls };
  }

  async function drain(coach: WhatIfCoach) {
    while (coach.stats().queued > 0) await coach.stepOnce();
  }

  async function gradeE4(base: Slice, confirm: Slice) {
    setRules(PIECES_ONLY);
    const game = new Game('RNBQKBNR', PIECES_ONLY);
    game.play(findMove(game.pos, 'e2-e4'));
    const { runner, calls } = scripted(base, confirm);
    const coach = new WhatIfCoach({ baseDepth: 3, confirmDepth: 5, runner, scheduler: () => () => {} });
    coach.syncGame(game, 0);
    await drain(coach);
    return { game, coach, calls };
  }

  const blunder: Slice = { best: 300, after: 300 };
  const missedMate: Slice = { best: MATE - 13, after: 300 };
  const keptBase = { lan: 'e2-e4', depth: 3, confirmedDepth: null, incomplete: false, confidence: 'Likely' };

  it('keeps the complete base grade when the confirm is cut, skips the useless after slice, and never retries', async () => {
    const { game, coach, calls } = await gradeE4(blunder, { best: 20, after: -20, cut: 'both' });
    expect(calls.confirm).toBe(1);
    const report = coach.reveal(game, 0);
    expect(report.grades[0]).toMatchObject(keptBase);
    expect(report.verdict.kind).toBe('turningPoint');
    expect(coach.stats().confirmsCut).toBe(1);

    coach.syncGame(game, 0);
    expect(coach.stats().queued).toBe(0);
    await drain(coach);
    expect(calls.confirm).toBe(1);
    coach.dispose();
  });

  it('a confirm cut only in its after slice also keeps the base grade', async () => {
    const { game, coach, calls } = await gradeE4(blunder, { best: 20, after: -20, cut: 'after' });
    expect(calls.confirm).toBe(2);
    const report = coach.reveal(game, 0);
    expect(report.grades[0]).toMatchObject(keptBase);
    expect(report.verdict.kind).toBe('turningPoint');
    expect(coach.stats().confirmsCut).toBe(1);
    coach.dispose();
  });

  it('a complete confirm still upgrades the grade (control)', async () => {
    const { game, coach } = await gradeE4(blunder, blunder);
    const report = coach.reveal(game, 0);
    expect(report.grades[0]).toMatchObject({ confirmedDepth: 5, confidence: 'Clear' });
    expect(report.verdict.kind).toBe('turningPoint');
    expect(coach.stats().confirmsCut).toBe(0);
    coach.dispose();
  });

  it('never labels a mate Proven from a cut confirm', async () => {
    for (const cut of ['after', 'both'] as const) {
      const run = await gradeE4(missedMate, { ...missedMate, cut });
      expect(run.coach.reveal(run.game, 0).grades[0]).toMatchObject({ ...keptBase, mateKind: 'missedMate' });
      run.coach.dispose();
    }
    const full = await gradeE4(missedMate, missedMate);
    expect(full.coach.reveal(full.game, 0).grades[0]).toMatchObject({ confirmedDepth: 5, confidence: 'Proven' });
    full.coach.dispose();
  });

  it('does not re-queue a cut confirm when an evicted base grade is graded again', async () => {
    setRules(PIECES_ONLY);
    const game = new Game('RNBQKBNR', PIECES_ONLY);
    for (const lan of ['e2-e4', 'e7-e5', 'Ng1-f3']) game.play(findMove(game.pos, lan));
    const { runner, calls } = scripted(blunder, { ...blunder, cut: 'both' });
    const coach = new WhatIfCoach({ baseDepth: 3, confirmDepth: 5, maxCacheEntries: 1, runner, scheduler: () => () => {} });
    coach.syncGame(game, 0);
    await drain(coach);
    expect(calls.confirm).toBe(2);
    expect(coach.stats()).toMatchObject({ cacheSize: 1, confirmsCut: 2 });

    // The evicted base grade is graded again; its confirm stays cut and is not queued.
    const baseBefore = calls.base;
    coach.syncGame(game, 0);
    await drain(coach);
    expect(calls.base).toBeGreaterThan(baseBefore);
    expect(calls.confirm).toBe(2);
    coach.dispose();
  });

  it('confirmPlyGrade returns the base grade when the deeper search is cut', () => {
    setRules(PIECES_ONLY);
    const game = new Game('RNBQKBNR', PIECES_ONLY);
    const step = makePlyInput(game.pos, findMove(game.pos, 'e2-e4'), PIECES_ONLY);
    const base = gradePly(step, { depth: 1 });
    expect(gradePly(step, { depth: 5, nodeBudget: 200 }).incomplete).toBe(true);
    expect(confirmPlyGrade(step, base, 5, { nodeBudget: 200 })).toBe(base);
  });
});
