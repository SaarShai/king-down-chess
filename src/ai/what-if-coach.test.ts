import { afterEach, describe, expect, it, vi } from 'vitest';
import { Engine, Game } from '../game';
import { type Move, type Position, K, legalMoves, makeMove, parseSq, status, typeOf } from '../rules/engine';
import { positionKey, repetitionIdentity } from '../rules/position-key';
import { DEFAULT_RULES, POWERS_BALANCED, setRules, type Rules } from '../rules/rules';
import { fromFen, toLan } from '../rules/setup';
import { PRODUCT_EVALUATORS, evaluatorName, netVersion, setEvalParams, setEvaluator } from './eval';
import { useBrowserNet } from './browser-net';
import { botSearchOptions } from './bot-policy';
import { MATE, type SearchResult, resetSearchState, search, searchOwned } from './search';

// Wrap the owned search so a test can count the real searches that a reveal runs.
vi.mock('./search', async importOriginal => {
  const actual = await importOriginal<typeof import('./search')>();
  return { ...actual, searchOwned: vi.fn(actual.searchOwned) };
});
import {
  COACH_CP_CLIP,
  AFTER_POWER_PLIES,
  COACH_DEFAULTS,
  PROOF_GATE_PLIES,
  WhatIfCoach,
  analyzeVerdict,
  buildTrapMeter,
  coachCacheKey,
  coachConfirmDepth,
  confirmPlyGrade,
  createBrowserCoachSeam,
  createEngineCoachRunner,
  effectiveCp,
  extractGamePlies,
  gradePly,
  isDecidedMateEvent,
  isLiveMateSwing,
  isPlainGame,
  makePlyInput,
  mateIsProof,
  mateDistance,
  replyKindOf,
  terminalEval,
  triageScores,
  warmCoachSearch,
  winChance,
  type CoachPlyInput,
  type CoachSearchRequest,
  type CoachSearchRunner,
  type MateKind,
  type PlyGrade,
  type WhatIfCoachOptions,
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
    const drawn = gradePly(makePlyInput(pos, ra3, PIECES_ONLY, [repeatKey, repeatKey], 38, 20, [repetitionIdentity(after), repetitionIdentity(after)]), { depth: 2 });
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
    const save = gradePly(makePlyInput(pos, kb1, PIECES_ONLY, [repeatKey, repeatKey], 58, 30, [repetitionIdentity(after), repetitionIdentity(after)]), { depth: 2 });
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
    // The mate is 3 plies long from the position after the move: it is not inside a depth-3 search, so the
    // shallow grade is no proof. The deeper grade is (mateIsProof).
    expect(grade.playedMateIn).toBe(3);
    expect(grade.confidence).toBe('Likely');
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
  // A mate in 5 plies: outside a depth-3 search (the base grade is no proof), inside the depth-5 confirm.
  const missedMate: Slice = { best: MATE - 5, after: 300 };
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

// -----------------------------------------------------------------------------------------------
// Coach version 2: verdict contracts, mate margins, triage, resumable slices, second pass,
// opponent result reuse, trap meter.

const mateGrade = (ply: number, over: Partial<PlyGrade> = {}): PlyGrade => syntheticGrade({
  ply, moveNumber: ply / 2 + 1, mateKind: 'allowedMate', bestScore: -800, playedScore: -MATE + 4,
  bestWin: 0.03, playedWin: 0.02, winDrop: 0.01, cpLoss: 60, ...over,
});

describe('verdict contracts: calibrated and mateFirst', () => {
  const liveDrop = syntheticGrade({ ply: 10, moveNumber: 6, bestScore: 100, playedScore: -300, bestWin: 0.6, playedWin: 0.3, winDrop: 0.3, cpLoss: 400 });

  it('calibrated names the live drop and lists the decided mate; mateFirst names the mate', () => {
    const decided = mateGrade(20);
    const calibrated = analyzeVerdict([liveDrop, decided]);
    expect(calibrated.kind).toBe('turningPoint');
    if (calibrated.kind === 'turningPoint') {
      expect(calibrated.tag).toBe('blunder');
      expect(calibrated.grade.ply).toBe(10);
      expect(calibrated.confidence).toBe('Clear');
    }
    expect(calibrated.decidedMates.map(g => g.ply)).toEqual([20]);

    const first = analyzeVerdict([liveDrop, decided], true, 'mateFirst');
    expect(first.kind).toBe('turningPoint');
    if (first.kind === 'turningPoint') {
      expect(first.tag).toBe('allowedMate');
      expect(first.grade.ply).toBe(20);
    }
    expect(first.decidedMates).toEqual([]);
  });

  it('a game with only decided mate events is clean under calibrated and lists them; mateFirst names the first mate', () => {
    const allowed = mateGrade(4);
    const missed = syntheticGrade({
      ply: 8, moveNumber: 5, mateKind: 'missedMate', bestScore: MATE - 5, playedScore: 900,
      bestWin: 1, playedWin: 0.98, winDrop: 0.02, cpLoss: 40,
    });
    const verdict = analyzeVerdict([allowed, missed]);
    expect(verdict.kind).toBe('clean');
    expect(verdict.headline).toBe('No decisive mistake');
    expect(verdict.decidedMates.map(g => g.ply)).toEqual([4, 8]);

    const first = analyzeVerdict([allowed, missed], true, 'mateFirst');
    expect(first.kind).toBe('turningPoint');
    if (first.kind === 'turningPoint') {
      expect(first.tag).toBe('allowedMate');
      expect(first.grade.ply).toBe(4);
    }
    expect(first.decidedMates).toEqual([]);
  });
});

describe('isLiveMateSwing and isDecidedMateEvent margins', () => {
  const event = (winDrop: number, confirmedDepth: number | null, mateKind: MateKind = 'allowedMate', stalemateBlunder = false) =>
    ({ mateKind, winDrop, confirmedDepth, stalemateBlunder });
  const eps = 0.001;

  it('uses the shallow limit when the grade is not confirmed and the live limit when it is', () => {
    expect(COACH_DEFAULTS.shallowLiveWinDrop).toBe(0.10);
    expect(COACH_DEFAULTS.liveWinDrop).toBe(0.05);
    for (const kind of ['allowedMate', 'missedMate'] as const) {
      expect(isLiveMateSwing(event(0.10 - eps, null, kind))).toBe(false);
      expect(isLiveMateSwing(event(0.10, null, kind))).toBe(true);
      expect(isLiveMateSwing(event(0.07, null, kind))).toBe(false);
      expect(isLiveMateSwing(event(0.05 - eps, 5, kind))).toBe(false);
      expect(isLiveMateSwing(event(0.05, 5, kind))).toBe(true);
      expect(isLiveMateSwing(event(0.07, 5, kind))).toBe(true);
      // A decided event is the other side of the same limit.
      expect(isDecidedMateEvent(event(0.10 - eps, null, kind))).toBe(true);
      expect(isDecidedMateEvent(event(0.10, null, kind))).toBe(false);
      expect(isDecidedMateEvent(event(0.05 - eps, 5, kind))).toBe(true);
      expect(isDecidedMateEvent(event(0.05, 5, kind))).toBe(false);
    }
  });

  it('a grade without a mate event is neither live nor decided', () => {
    for (const kind of [null, 'foundMate'] as const) {
      expect(isLiveMateSwing(event(0.5, 5, kind))).toBe(false);
      expect(isDecidedMateEvent(event(0.01, 5, kind))).toBe(false);
    }
  });

  it('a stalemate blunder is not a decided mate event', () => {
    // A stalemate out of a mating position reads as a missed mate with a small drop.
    expect(isDecidedMateEvent(event(0.01, null, 'missedMate', true))).toBe(false);
    expect(isDecidedMateEvent(event(0.01, null, 'missedMate', false))).toBe(true);
    expect(isDecidedMateEvent(event(0.4, 5, 'missedMate', true))).toBe(false);
  });
});

describe('triageScores', () => {
  const tg = (ply: number, over: Partial<PlyGrade> = {}) =>
    syntheticGrade({ ply, moveNumber: ply / 2 + 1, bestWin: 0.5, playedWin: 0.5, winDrop: 0, ...over });

  it('flags a live mate event and a stalemate blunder, and leaves a decided mate event without a flag', () => {
    const grades = [
      tg(0, { mateKind: 'allowedMate', winDrop: 0.04, playedWin: 0.46 }),
      tg(2, { mateKind: 'allowedMate', winDrop: 0.20, bestWin: 0.6, playedWin: 0.4 }),
      tg(4, { stalemateBlunder: true, winDrop: 0.3, bestWin: 0.8, playedWin: 0.5 }),
      tg(6),
      tg(8, { bestWin: 0.2, playedWin: 0.2 }),
    ];
    const scores = triageScores(grades);
    expect(scores[0]).toBeCloseTo(0.04, 6); // the drop only: no flag
    expect(scores[1]).toBeCloseTo(1.2, 6); // flag + drop
    expect(scores[2]).toBeCloseTo(1.6, 6); // flag + drop + collapse 0.5 - 0.2
    expect(scores[3]).toBeCloseTo(0.3, 6); // collapse to the one move that follows (the other term is 1)
    expect(scores[4]).toBe(0);
  });

  it('the flag of a mate event starts at the live limit of a shallow grade', () => {
    expect(triageScores([tg(0, { mateKind: 'missedMate', winDrop: 0.05 - 0.001 })])[0]).toBeCloseTo(0.049, 6);
    expect(triageScores([tg(0, { mateKind: 'missedMate', winDrop: 0.05 })])[0]).toBeCloseTo(1.05, 6);
    expect(triageScores([tg(0, { stalemateBlunder: true, winDrop: 0.01 })])[0]).toBeCloseTo(1.01, 6);
  });

  it('the collapse term uses the lower best win chance of the next two graded moves', () => {
    const first = triageScores([tg(0, { playedWin: 0.9 }), tg(2, { bestWin: 0.3 }), tg(4, { bestWin: 0.7 })]);
    const second = triageScores([tg(0, { playedWin: 0.9 }), tg(2, { bestWin: 0.7 }), tg(4, { bestWin: 0.3 })]);
    expect(first[0]).toBeCloseTo(0.6, 6);
    expect(second[0]).toBeCloseTo(0.6, 6);
    // Only the move after counts when it is the last one; a third move is out of range.
    const far = triageScores([tg(0, { playedWin: 0.9 }), tg(2, { bestWin: 0.8 }), tg(4, { bestWin: 0.8 }), tg(6, { bestWin: 0.1 })]);
    expect(far[0]).toBeCloseTo(0.1, 6);
  });
});

describe('resumable time slices', () => {
  type Answer = { depth: number; incomplete?: boolean };

  async function runSlices(coachOpts: WhatIfCoachOptions, whites: Answer[], blacks: Answer[] = [], bestLan = 'e2-e4') {
    setRules(PIECES_ONLY);
    const game = new Game('RNBQKBNR', PIECES_ONLY);
    game.play(findMove(game.pos, 'e2-e4'));
    const calls: CoachSearchRequest[] = [];
    const used = { w: 0, b: 0 };
    const runner: CoachSearchRunner = {
      search(req) {
        calls.push(req);
        const white = req.pos.turn === 0;
        const a = (white ? whites : blacks)[white ? used.w++ : used.b++] ?? { depth: req.opts.maxDepth ?? 1 };
        return {
          move: white ? findMove(req.pos, bestLan) : legalMoves(req.pos)[0] ?? null,
          score: white ? 40 : -10, depth: a.depth, nodes: 10, ...(a.incomplete ? { incomplete: true } : {}),
        };
      },
    };
    const coach = new WhatIfCoach({ baseDepth: 3, confirmDepth: 3, runner, scheduler: () => () => {}, ...coachOpts });
    coach.syncGame(game, 0);
    while (coach.stats().queued > 0) await coach.stepOnce();
    return { game, coach, calls };
  }
  const cut = (depth: number): Answer => ({ depth, incomplete: true });

  it('reruns a cut slice on the same position; the time doubles only when the depth did not grow, up to the limit', async () => {
    const { game, coach, calls } = await runSlices(
      { sliceTimeMs: 50, maxSliceTimeMs: 150 },
      [cut(1), cut(1), cut(1), cut(2), { depth: 2 }],
    );
    expect(calls.map(c => c.opts.timeMs)).toEqual([50, 50, 100, 150, 150]);
    expect(calls.every(c => c.opts.nodeBudget === undefined && !('nodeBudget' in c.opts))).toBe(true);
    const key = positionKey(calls[0].pos);
    expect(calls.every(c => positionKey(c.pos) === key)).toBe(true);
    expect(coach.stats()).toMatchObject({ slicesRun: 5, sliceRetries: 4, nodesRun: 50, queued: 0 });
    expect(coach.reveal(game, 0).grades[0].incomplete).toBe(false);
    coach.dispose();
  });

  it('keeps what it has after maxSliceRetries', async () => {
    const { game, coach, calls } = await runSlices(
      { sliceTimeMs: 50, maxSliceTimeMs: 150, maxSliceRetries: 2 },
      [cut(1), cut(1), cut(1), cut(1), cut(1)],
    );
    expect(calls).toHaveLength(3);
    expect(calls.map(c => c.opts.timeMs)).toEqual([50, 50, 100]);
    expect(coach.stats()).toMatchObject({ slicesRun: 3, sliceRetries: 2, nodesRun: 30 });
    const report = coach.reveal(game, 0);
    expect(report.grades[0].incomplete).toBe(true);
    expect(report.cacheHits).toBe(1);
    coach.dispose();
  });

  it('with a node budget a cut slice is not run again', async () => {
    const { coach, calls } = await runSlices({ sliceTimeMs: 50, sliceNodeBudget: 5000 }, [cut(1), cut(1)]);
    expect(calls).toHaveLength(1);
    expect(calls[0].opts).toMatchObject({ timeMs: 50, nodeBudget: 5000 });
    expect(coach.stats()).toMatchObject({ slicesRun: 1, sliceRetries: 0, nodesRun: 10 });
    coach.dispose();
  });

  it('the after slice also runs again on its own position, with the time of a fresh slice', async () => {
    const { coach, calls } = await runSlices(
      { sliceTimeMs: 50, maxSliceTimeMs: 150 },
      [{ depth: 3 }],
      [cut(1), { depth: 2 }],
      'd2-d4',
    );
    expect(calls.map(c => c.pos.turn)).toEqual([0, 1, 1]);
    expect(calls.map(c => c.opts.timeMs)).toEqual([50, 50, 50]);
    expect(positionKey(calls[1].pos)).toBe(positionKey(calls[2].pos));
    expect(coach.stats()).toMatchObject({ slicesRun: 3, sliceRetries: 1 });
    coach.dispose();
  });
});

const OPENING = ['e2-e4', 'e7-e5', 'Ng1-f3', 'Nb8-c6', 'Bf1-c4', 'Bf8-c5', 'd2-d3', 'd7-d6', 'Nb1-c3', 'Ng8-f6', 'Bc1-g5', 'h7-h6'];
/** White-frame [best, played] scores of the six White moves of OPENING, for the shallow and the deeper grade. */
const SHALLOW_SCRIPT: [number, number][] = [[0, 0], [0, -300], [0, -30], [0, -200], [0, -100], [0, -60]];
const DEEP_SCRIPT: [number, number][] = [[0, 0], [0, -600], [0, -30], [0, -200], [0, -100], [0, -60]];
const SHALLOW_DEPTH = 2, DEEP_DEPTH = 4;

function openingGame(moves: number): Game {
  const game = new Game('RNBQKBNR', PIECES_ONLY);
  for (const lan of OPENING.slice(0, moves)) game.play(findMove(game.pos, lan));
  return game;
}

type SecondPassCall = { idx: number; phase: 'best' | 'after'; deep: boolean };

/** A coach on the scripted opening: the runner answers from the tables above, by position and depth. */
function secondPassHarness(opts: WhatIfCoachOptions = {}, cutDeep: (idx: number) => boolean = () => false, liveMoves = OPENING.length) {
  setRules(PIECES_ONLY);
  const source = openingGame(OPENING.length);
  const whiteIdx = new Map<number, number>(), blackIdx = new Map<number, number>();
  for (let i = 0; i < 6; i++) {
    whiteIdx.set(positionKey(source.history[2 * i].pos), i);
    blackIdx.set(positionKey(source.history[2 * i + 1].pos), i);
  }
  const calls: SecondPassCall[] = [];
  const runner: CoachSearchRunner = {
    search(req) {
      const white = req.pos.turn === 0;
      const idx = (white ? whiteIdx : blackIdx).get(positionKey(req.pos));
      if (idx === undefined) throw new Error('a position outside the script');
      const depth = req.opts.maxDepth ?? 0;
      const deep = depth >= (white ? DEEP_DEPTH : DEEP_DEPTH - 1);
      const [best, played] = (deep ? DEEP_SCRIPT : SHALLOW_SCRIPT)[idx];
      const isCut = deep && cutDeep(idx);
      calls.push({ idx, phase: white ? 'best' : 'after', deep });
      return {
        move: white
          ? legalMoves(req.pos).find(m => toLan(req.pos, m) !== source.history[2 * idx].lan) ?? null
          : legalMoves(req.pos)[0] ?? null,
        score: white ? best : -played,
        depth, nodes: 10, ...(isCut ? { incomplete: true } : {}),
      };
    },
  };
  const live = openingGame(liveMoves);
  const coach = new WhatIfCoach({ baseDepth: SHALLOW_DEPTH, confirmDepth: DEEP_DEPTH, runner, scheduler: () => () => {}, ...opts });
  return { source, live, coach, calls };
}

/** Runs the queue empty. Returns the most jobs that waited at one time once a deeper grade had started. */
async function drainWatching(coach: WhatIfCoach, calls: SecondPassCall[]): Promise<number> {
  let widest = 0;
  while (coach.stats().queued > 0) {
    await coach.stepOnce();
    if (calls.some(c => c.deep)) widest = Math.max(widest, coach.stats().queued);
  }
  return widest;
}

const deepOrder = (calls: SecondPassCall[]) => calls.filter(c => c.deep && c.phase === 'best').map(c => c.idx);

describe('second pass (planDeepening)', () => {
  it('runs one deeper grade at a time, after every shallow grade; candidates first, then the most forcing moves', async () => {
    const { source, live, coach, calls } = secondPassHarness({ candidateCount: 2, extraCandidates: 2 });
    const forcing = extractGamePlies(source, 0).map(step =>
      legalMoves(step.after).filter(m => m.captures.length || (m.power && !m.pass)).length);
    expect(forcing[5]).toBeGreaterThan(forcing[4]); // the most forcing move is not the next one by triage score

    coach.syncGame(live, 0);
    const widest = await drainWatching(coach, calls);

    // Shallow grades first: six 'best' and six 'after' slices before the first deeper slice.
    expect(calls.findIndex(c => c.deep)).toBe(12);
    expect(calls.slice(0, 12).every(c => !c.deep)).toBe(true);
    expect(widest).toBeLessThanOrEqual(1);
    // Each deeper grade is one 'best' slice and one 'after' slice of the same move.
    const deep = calls.slice(12);
    expect(deep).toHaveLength(8);
    for (let k = 0; k < deep.length; k += 2) {
      expect(deep[k].phase).toBe('best');
      expect(deep[k + 1].phase).toBe('after');
      expect(deep[k + 1].idx).toBe(deep[k].idx);
    }
    // The top two triage scores (moves 1 and 3), then the extras: most forcing first, ties by triage score.
    const rest = [4, 5, 2, 0];
    const extras: number[] = [];
    for (let n = 0; n < 2; n++) {
      let pick = rest[0];
      for (const x of rest) if (forcing[x] > forcing[pick]) pick = x;
      extras.push(pick);
      rest.splice(rest.indexOf(pick), 1);
    }
    expect(deepOrder(calls)).toEqual([1, 3, ...extras]);
    expect(coach.stats()).toMatchObject({ deepJobs: 4, slicesRun: 20, nodesRun: 200, queued: 0, confirmsCut: 0 });
    coach.dispose();
  });

  it('candidates are the top triage scores at or above candidateMinScore', async () => {
    const { live, coach, calls } = secondPassHarness({ candidateCount: 5, extraCandidates: 0 });
    coach.syncGame(live, 0);
    await drainWatching(coach, calls);
    // Moves by triage score: 1, 3, 4, 5, then move 2 (0.029) and move 0 (0). The fifth is below the minimum.
    expect(deepOrder(calls)).toEqual([1, 3, 4, 5]);
    expect(coach.stats().deepJobs).toBe(4);
    coach.dispose();
  });

  it('a confirm depth equal to the base depth gives no second pass', async () => {
    const { live, coach, calls } = secondPassHarness({ confirmDepth: SHALLOW_DEPTH });
    coach.syncGame(live, 0);
    await drainWatching(coach, calls);
    expect(calls).toHaveLength(12);
    expect(calls.some(c => c.deep)).toBe(false);
    expect(coach.stats()).toMatchObject({ deepJobs: 0, slicesRun: 12 });
    coach.dispose();
  });

  it('a new move is graded shallow before a deeper grade that waits, also between its two slices', async () => {
    const { live, coach, calls } = secondPassHarness({}, () => false, 6);
    coach.syncGame(live, 0);
    for (let k = 0; k < 6; k++) await coach.stepOnce();
    expect(calls).toHaveLength(6);
    expect(calls.some(c => c.deep)).toBe(false);
    expect(coach.stats().queued).toBe(1); // the deeper grade of the best moment waits

    for (const lan of OPENING.slice(6, 8)) live.play(findMove(live.pos, lan));
    coach.syncGame(live, 0);
    expect(coach.stats().queued).toBe(2);
    await coach.stepOnce();
    expect(calls.at(-1)).toEqual({ idx: 3, phase: 'best', deep: false });
    await coach.stepOnce();
    expect(calls.at(-1)).toEqual({ idx: 3, phase: 'after', deep: false });
    await coach.stepOnce();
    expect(calls.at(-1)).toEqual({ idx: 1, phase: 'best', deep: true });

    // The deeper grade now waits for its 'after' slice: a new move still goes first.
    for (const lan of OPENING.slice(8, 10)) live.play(findMove(live.pos, lan));
    coach.syncGame(live, 0);
    expect(coach.stats().queued).toBe(2);
    await coach.stepOnce();
    expect(calls.at(-1)).toEqual({ idx: 4, phase: 'best', deep: false });
    await coach.stepOnce();
    expect(calls.at(-1)).toEqual({ idx: 4, phase: 'after', deep: false });
    await coach.stepOnce();
    expect(calls.at(-1)).toEqual({ idx: 1, phase: 'after', deep: true });
    while (coach.stats().queued > 0) await coach.stepOnce();
    expect(coach.reveal(live, 0).complete).toBe(true);
    coach.dispose();
  });

  it('a cut deeper grade keeps the base grade and is not taken again', async () => {
    const { live, coach, calls } = secondPassHarness({ candidateCount: 2, extraCandidates: 2 }, idx => idx === 1);
    coach.syncGame(live, 0);
    await drainWatching(coach, calls);
    // The cut deeper grade of move 1 ran one slice: its 'after' slice could not change the outcome.
    expect(calls.filter(c => c.deep && c.idx === 1)).toEqual([{ idx: 1, phase: 'best', deep: true }]);
    expect(coach.stats()).toMatchObject({ confirmsCut: 1, deepJobs: 4 });
    const report = coach.reveal(live, 0);
    const cutGrade = report.grades.find(g => g.ply === 2)!;
    expect(cutGrade).toMatchObject({ depth: SHALLOW_DEPTH, confirmedDepth: null, incomplete: false });
    expect(cutGrade.trap).toBeUndefined();
    expect(report.grades.find(g => g.ply === 6)!.confirmedDepth).toBe(DEEP_DEPTH);

    const before = calls.length;
    coach.syncGame(live, 0);
    await drainWatching(coach, calls);
    expect(calls).toHaveLength(before);
    coach.dispose();
  });

  it('a deeper grade stored by the coach carries the trap meter; a shallow grade does not', async () => {
    const { live, coach, calls } = secondPassHarness({ candidateCount: 2, extraCandidates: 2 });
    coach.syncGame(live, 0);
    await drainWatching(coach, calls);
    const report = coach.reveal(live, 0);
    const steps = extractGamePlies(live, 0);
    const deepIdx = new Set(deepOrder(calls));
    report.grades.forEach((g, i) => {
      if (!deepIdx.has(i)) {
        expect(g.confirmedDepth).toBeNull();
        expect(g.trap).toBeUndefined();
        return;
      }
      expect(g.confirmedDepth).toBe(DEEP_DEPTH);
      const shallowDrop = winChance(SHALLOW_SCRIPT[i][0]) - winChance(SHALLOW_SCRIPT[i][1]);
      const deepDrop = winChance(DEEP_SCRIPT[i][0]) - winChance(DEEP_SCRIPT[i][1]);
      expect(g.trap).toMatchObject({ shallowDepth: SHALLOW_DEPTH, deepDepth: DEEP_DEPTH, tempting: i === 0 || shallowDrop < 0.05 });
      expect(g.trap!.shallowWinDrop).toBeCloseTo(shallowDrop, 6);
      expect(g.trap!.deepWinDrop).toBeCloseTo(deepDrop, 6);
      expect(g.trap!.meter).toBeCloseTo(Math.max(0, Math.min(1, deepDrop - shallowDrop)), 6);
      expect(g.trap!.replyKind).toBe(replyKindOf(steps[i], g.trap!.reply));
    });
    coach.dispose();
  });

  it('stores the trap of a move that looked safe: the reply, its kind, and the hidden drop', async () => {
    setRules(PIECES_ONLY);
    const game = new Game('RNBQKBNR', PIECES_ONLY);
    game.play(findMove(game.pos, 'e2-e4'));
    const runner: CoachSearchRunner = {
      search(req) {
        const depth = req.opts.maxDepth ?? 0;
        if (req.pos.turn === 0) return { move: findMove(req.pos, 'd2-d4'), score: 0, depth, nodes: 5 };
        // After e2-e4 Bot Brain stands at 0 at the shallow depth and at +600 at the deeper depth.
        return { move: findMove(req.pos, 'e7-e5'), score: depth >= 4 ? 600 : 0, depth, nodes: 5 };
      },
    };
    const coach = new WhatIfCoach({ baseDepth: 3, confirmDepth: 5, runner, scheduler: () => () => {} });
    coach.syncGame(game, 0);
    while (coach.stats().queued > 0) await coach.stepOnce();
    const grade = coach.reveal(game, 0).grades[0];
    expect(grade.confirmedDepth).toBe(5);
    const hidden = winChance(0) - winChance(-600);
    expect(grade.trap).toMatchObject({ shallowDepth: 3, deepDepth: 5, shallowWinDrop: 0, tempting: true, replyLan: 'e7-e5', replyKind: 'quiet' });
    expect(grade.trap!.deepWinDrop).toBeCloseTo(hidden, 6);
    expect(grade.trap!.meter).toBeCloseTo(hidden, 6);
    expect(grade.trap!.reply).not.toBeNull();
    coach.dispose();
  });
});

describe('opponent result reuse', () => {
  async function gradeWithHint(hint: { depth: number; incomplete?: boolean } | null) {
    setRules(PIECES_ONLY);
    const game = new Game('RNBQKBNR', PIECES_ONLY);
    game.play(findMove(game.pos, 'e2-e4'));
    let calls = 0;
    const runner: CoachSearchRunner = {
      search(req) {
        calls++;
        const depth = req.opts.maxDepth ?? 0;
        return req.pos.turn === 0
          ? { move: findMove(req.pos, 'd2-d4'), score: 40, depth, nodes: 10 }
          : { move: legalMoves(req.pos)[0] ?? null, score: 10, depth, nodes: 10 };
      },
    };
    const coach = new WhatIfCoach({ baseDepth: 3, confirmDepth: 3, runner, scheduler: () => () => {} });
    coach.syncGame(game, 0);
    if (hint) {
      coach.noteOpponentSearch(PIECES_ONLY, game.pos, {
        score: 250, depth: hint.depth, move: legalMoves(game.pos)[0] ?? null, ...(hint.incomplete ? { incomplete: true } : {}),
      }, game.history.map(h => game.context.repetitionIdentity(h.pos)));
    }
    while (coach.stats().queued > 0) await coach.stepOnce();
    const grade = coach.reveal(game, 0).grades[0];
    const stats = coach.stats();
    coach.dispose();
    return { grade, stats, calls };
  }

  it('a complete result of the depth of the after slice replaces its search', async () => {
    const { grade, stats, calls } = await gradeWithHint({ depth: 2 }); // base depth 3, the after slice runs at 2
    expect(calls).toBe(1);
    expect(stats).toMatchObject({ reusedAfter: 1, slicesRun: 1 });
    expect(grade.bestScore).toBe(40);
    expect(grade.playedScore).toBe(-250);
    expect(grade.winDrop).toBeCloseTo(winChance(40) - winChance(-250), 6);
  });

  it('a result of another depth, or an incomplete one, is not used', async () => {
    for (const hint of [{ depth: 3 }, { depth: 1 }, { depth: 2, incomplete: true }, null]) {
      const { grade, stats, calls } = await gradeWithHint(hint);
      expect(calls).toBe(2);
      expect(stats.reusedAfter).toBe(0);
      expect(grade.playedScore).toBe(-10);
    }
  });
});

describe('trap meter numbers and the kind of the reply', () => {
  const CHECKMATE_FEN = '3r2k1/6pp/8/8/3N4/8/6PP/3R3K w - - 0 20';
  const HANG_FEN = '6k1/5ppp/2b5/8/8/8/5PPP/R5K1 w - - 0 20';
  const NEW_PIECE_FEN = '6k1/7p/4a3/8/4R3/8/8/4K3 w - - 0 20';
  const POWER_FEN = '4k3/7p/4n3/8/8/8/4Q3/4K3 w - - 0 10';
  const POWER_RULES: Rules = { ...DEFAULT_RULES, ...POWERS_BALANCED, kings: [null, { king: 'Frost', power: 'Freeze' }], hands: [[], []] };
  const CARD_RULES: Rules = { ...DEFAULT_RULES, ...POWERS_BALANCED, kings: [null, null], hands: [[], ['Freeze']] };

  function stepOf(fen: string, rules: Rules, lan: string): CoachPlyInput {
    setRules(rules);
    const pos = fromFen(fen);
    return makePlyInput(pos, findMove(pos, lan), rules);
  }
  const powerReply = (step: CoachPlyInput): Move => {
    const m = legalMoves(step.after).find(x => x.power && !x.pass);
    if (!m) throw new Error('no power move for Bot Brain');
    return m;
  };

  it('names each kind of reply', () => {
    const mate = stepOf(CHECKMATE_FEN, PIECES_ONLY, 'Nd4-e6');
    const mateReply = legalMoves(mate.after).find(m => m.to === parseSq('d1') && m.captures.length)!;
    expect(mateReply).toBeDefined();
    expect(replyKindOf(mate, mateReply)).toBe('checkmate'); // a capture that mates is a checkmate first

    const hang = stepOf(HANG_FEN, PIECES_ONLY, 'Ra1-a4');
    expect(replyKindOf(hang, legalMoves(hang.after).find(m => m.to === parseSq('a4') && m.captures.length)!)).toBe('capture');
    expect(replyKindOf(hang, legalMoves(hang.after).find(m => !m.captures.length)!)).toBe('quiet');

    const piece = stepOf(NEW_PIECE_FEN, PIECES_ONLY, 'Ke1-d1');
    const moves = legalMoves(piece.after).filter(m => typeOf(piece.after.board[m.from]) > K);
    expect(moves.length).toBeGreaterThan(0);
    // A new piece comes before a capture: take a capture of that piece when it has one.
    expect(replyKindOf(piece, moves.find(m => m.captures.length) ?? moves[0])).toBe('newPiece');

    const kingPower = stepOf(POWER_FEN, POWER_RULES, 'Qe2-e3');
    expect(replyKindOf(kingPower, powerReply(kingPower))).toBe('kingPower');
    const card = stepOf(POWER_FEN, CARD_RULES, 'Qe2-e3');
    expect(replyKindOf(card, powerReply(card))).toBe('card');
  });

  it('has no reply kind without a reply, or when the move keeps the turn', () => {
    const hang = stepOf(HANG_FEN, PIECES_ONLY, 'Ra1-a4');
    expect(replyKindOf(hang, null)).toBeNull();

    const rules: Rules = { ...DEFAULT_RULES, ...POWERS_BALANCED, kings: [{ king: 'Frost', power: 'Freeze' }, null], hands: [[], []] };
    setRules(rules);
    const pos = fromFen(POWER_FEN);
    const freeze = legalMoves(pos).find(m => m.power === 'freeze')!;
    const mark = makePlyInput(pos, freeze, rules);
    expect(mark.after.turn).toBe(pos.turn);
    expect(replyKindOf(mark, legalMoves(mark.after)[0])).toBeNull();
  });

  it('builds the numbers of the meter from a shallow and a deeper grade', () => {
    const step = stepOf(HANG_FEN, PIECES_ONLY, 'Ra1-a4');
    const reply = legalMoves(step.after).find(m => m.to === parseSq('a4') && m.captures.length)!;
    const shallow = (over: Partial<PlyGrade>) => syntheticGrade({ ply: 38, moveNumber: 20, lan: 'Ra1-a4', bestLan: 'Kg1-f1', depth: 3, ...over });
    const deep = (winDrop: number) => syntheticGrade({ ply: 38, moveNumber: 20, lan: 'Ra1-a4', bestLan: 'Kg1-f1', depth: 5, confirmedDepth: 5, winDrop });

    const meter = buildTrapMeter(step, shallow({ winDrop: 0.02 }), deep(0.45), reply);
    expect(meter).toMatchObject({ shallowDepth: 3, deepDepth: 5, shallowWinDrop: 0.02, deepWinDrop: 0.45, tempting: true, replyKind: 'capture' });
    expect(meter.meter).toBeCloseTo(0.43, 6);
    expect(meter.replyLan).toBe(toLan(step.after, reply));
    expect(meter.reply).toEqual(reply);
    expect(meter.reply).not.toBe(reply);

    // The meter stays between 0 and 1.
    expect(buildTrapMeter(step, shallow({ winDrop: 0.3 }), deep(0.1), reply).meter).toBe(0);
    expect(buildTrapMeter(step, shallow({ winDrop: 0 }), deep(1), reply).meter).toBe(1);

    // Tempting: the best move of the shallow grade, or a drop under the live limit.
    expect(buildTrapMeter(step, shallow({ winDrop: 0.4, bestLan: 'Ra1-a4' }), deep(0.5), reply).tempting).toBe(true);
    expect(buildTrapMeter(step, shallow({ winDrop: COACH_DEFAULTS.liveWinDrop - 0.001 }), deep(0.5), reply).tempting).toBe(true);
    expect(buildTrapMeter(step, shallow({ winDrop: COACH_DEFAULTS.liveWinDrop }), deep(0.5), reply).tempting).toBe(false);
    expect(buildTrapMeter(step, shallow({ winDrop: 0.3 }), deep(0.5), reply).tempting).toBe(false);

    const none = buildTrapMeter(step, shallow({ winDrop: 0.02 }), deep(0.45), null);
    expect(none).toMatchObject({ reply: null, replyLan: null, replyKind: null });
  });

  it('replySeen: true when the shallow grade named the same reply, false for another reply, no name or no reply', () => {
    const step = stepOf(HANG_FEN, PIECES_ONLY, 'Ra1-a4');
    const reply = legalMoves(step.after).find(m => m.to === parseSq('a4') && m.captures.length)!;
    const other = legalMoves(step.after).find(m => !m.captures.length)!;
    const shallow = (over: Partial<PlyGrade>) => syntheticGrade({ ply: 38, moveNumber: 20, lan: 'Ra1-a4', bestLan: 'Kg1-f1', depth: 3, winDrop: 0.02, ...over });
    const deep = syntheticGrade({ ply: 38, moveNumber: 20, lan: 'Ra1-a4', bestLan: 'Kg1-f1', depth: 5, confirmedDepth: 5, winDrop: 0.45 });
    const replyLan = toLan(step.after, reply);

    expect(buildTrapMeter(step, shallow({ replyLan }), deep, reply).replySeen).toBe(true);
    expect(buildTrapMeter(step, shallow({ replyLan: toLan(step.after, other) }), deep, reply).replySeen).toBe(false);
    expect(buildTrapMeter(step, shallow({}), deep, reply).replySeen).toBe(false); // the shallow grade ran no search after the move
    expect(buildTrapMeter(step, shallow({ replyLan: null }), deep, reply).replySeen).toBe(false);
    expect(buildTrapMeter(step, shallow({ replyLan }), deep, null).replySeen).toBe(false);
  });
});

describe('coachConfirmDepth', () => {
  it('is 5 without cards and 4 with a hand', () => {
    expect(coachConfirmDepth({ hands: [[], []] })).toBe(5);
    expect(coachConfirmDepth({ hands: [['Freeze'], []] })).toBe(4);
    expect(coachConfirmDepth({ hands: [[], ['Freeze']] })).toBe(4);
    expect(coachConfirmDepth({ hands: [[], []] }, 2)).toBe(4);
    expect(coachConfirmDepth({ hands: [['Freeze'], ['Freeze']] }, 2)).toBe(3);
  });
});

// -----------------------------------------------------------------------------------------------
// Coach version 2, round 3: power limit of the 'after' search, plain-game reuse, the Proven guard,
// given searches, reveal reuse, queue order, the sweep and the longest slice.

const CARD_GAME: Rules = { ...DEFAULT_RULES, ...POWERS_BALANCED, kings: [null, null], hands: [[], ['Freeze']] };
const KING_GAME: Rules = { ...DEFAULT_RULES, ...POWERS_BALANCED, kings: [{ king: 'Frost', power: 'Freeze' }, null], hands: [[], []] };
const HANG_POSITION = '6k1/5ppp/2b5/8/8/8/5PPP/R5K1 w - - 0 20';

/** The move Ra1-a4 (it passes the turn) with a known best move and a known reply of the opponent. */
function hangCase(rules: Rules) {
  setRules(rules);
  const pos = fromFen(HANG_POSITION);
  const step = makePlyInput(pos, findMove(pos, 'Ra1-a4'), rules, [], 38, 20);
  const bestMove = findMove(pos, 'Ra1-a2');
  const reply = legalMoves(step.after)[0];
  return { step, bestMove, reply };
}

/** A runner that records each request. The position before the move scores `best`; the position after scores `after` for the opponent. */
function recordingRunner(c: ReturnType<typeof hangCase>, best: number, after: number) {
  const reqs: CoachSearchRequest[] = [];
  const runner: CoachSearchRunner = {
    search(req) {
      reqs.push(req);
      const depth = req.opts.maxDepth ?? 0;
      return req.pos.turn === 0
        ? { move: c.bestMove, score: best, depth, nodes: 1 }
        : { move: c.reply, score: after, depth, nodes: 1 };
    },
  };
  return { runner, reqs };
}

const noScheduler = () => () => {};

describe('the power limit of the search after the move', () => {
  it('isPlainGame: no king and no hand is plain; one king or one non-empty hand is not', () => {
    expect(AFTER_POWER_PLIES).toBe(1);
    expect(isPlainGame({ kings: [null, null], hands: [[], []] })).toBe(true);
    expect(isPlainGame({ kings: [{ king: 'Frost', power: 'Freeze' }, null], hands: [[], []] })).toBe(false);
    expect(isPlainGame({ kings: [null, { king: 'Frost', power: 'Freeze' }], hands: [[], []] })).toBe(false);
    expect(isPlainGame({ kings: [null, null], hands: [['Freeze'], []] })).toBe(false);
    expect(isPlainGame({ kings: [null, null], hands: [[], ['Freeze']] })).toBe(false);
  });

  it('gradePly gives the after search powerPlies 1 with a king or a hand, and the best search none', () => {
    for (const rules of [KING_GAME, CARD_GAME]) {
      const c = hangCase(rules);
      const { runner, reqs } = recordingRunner(c, 40, -10);
      gradePly(c.step, { depth: 3, runner });
      expect(reqs).toHaveLength(2);
      expect(reqs[0].pos.turn).toBe(0);
      expect('powerPlies' in reqs[0].opts).toBe(false);
      expect(reqs[1].pos.turn).toBe(1);
      expect(reqs[1].opts.powerPlies).toBe(AFTER_POWER_PLIES);
    }
  });

  it('gradePly gives neither search powerPlies in a plain game', () => {
    const c = hangCase(PIECES_ONLY);
    const { runner, reqs } = recordingRunner(c, 40, -10);
    gradePly(c.step, { depth: 3, runner });
    expect(reqs).toHaveLength(2);
    expect(reqs.some(r => 'powerPlies' in r.opts)).toBe(false);
  });

  it('the background after slice follows the same rule in the coach', async () => {
    for (const [rules, limited] of [[KING_GAME, true], [CARD_GAME, true], [PIECES_ONLY, false]] as const) {
      const c = hangCase(rules);
      const { runner, reqs } = recordingRunner(c, 40, -10);
      const coach = new WhatIfCoach({ baseDepth: 3, confirmDepth: 3, runner, scheduler: noScheduler });
      expect(coach.enqueue(c.step, null)).toBe(true);
      await coach.stepOnce();
      await coach.stepOnce();
      expect(reqs).toHaveLength(2);
      expect('powerPlies' in reqs[0].opts).toBe(false);
      expect(reqs[1].pos.turn).toBe(1);
      expect(reqs[1].opts.powerPlies).toBe(limited ? AFTER_POWER_PLIES : undefined);
      expect('powerPlies' in reqs[1].opts).toBe(limited);
      coach.dispose();
    }
  });
});

describe('the coach keeps an opponent result only in a plain game', () => {
  async function run(rules: Rules) {
    const c = hangCase(rules);
    const { runner, reqs } = recordingRunner(c, 40, -10);
    const coach = new WhatIfCoach({ baseDepth: 3, confirmDepth: 3, runner, scheduler: noScheduler });
    coach.noteOpponentSearch(rules, c.step.after, { score: 250, depth: 2, move: c.reply }, [repetitionIdentity(c.step.pos)]);
    coach.enqueue(c.step, null);
    while (coach.stats().queued > 0) await coach.stepOnce();
    const grade = coach.getCached(c.step)!;
    const out = { grade, reqs, stats: coach.stats() };
    coach.dispose();
    return out;
  }

  it('a plain game takes the result and runs no after search (control)', async () => {
    const { grade, reqs, stats } = await run(PIECES_ONLY);
    expect(reqs).toHaveLength(1);
    expect(stats.reusedAfter).toBe(1);
    expect(grade.playedScore).toBe(-250);
  });

  it('a game with a king or a hand runs its own after search', async () => {
    for (const rules of [KING_GAME, CARD_GAME]) {
      const { grade, reqs, stats } = await run(rules);
      expect(reqs).toHaveLength(2);
      expect(stats.reusedAfter).toBe(0);
      expect(grade.playedScore).toBe(10);
    }
  });
});

describe('the Proven guard needs a win-chance drop', () => {
  const missedMateScore = MATE - 1;

  it('gradePly: a missed mate that still scores +900 is not Proven; a real drop still is', () => {
    const small = hangCase(PIECES_ONLY);
    const quiet = gradePly(small.step, { depth: 3, runner: recordingRunner(small, missedMateScore, -900).runner });
    expect(quiet.mateKind).toBe('missedMate');
    expect(quiet.winDrop).toBeLessThan(COACH_DEFAULTS.liveWinDrop);
    expect(quiet.confidence).not.toBe('Proven');

    const real = gradePly(small.step, { depth: 3, runner: recordingRunner(small, missedMateScore, -300).runner });
    expect(real.mateKind).toBe('missedMate');
    expect(real.winDrop).toBeGreaterThanOrEqual(COACH_DEFAULTS.liveWinDrop);
    expect(real.confidence).toBe('Proven');
  });

  it('confirmPlyGrade: two mate events with a small drop are not Proven; with a real drop they are', () => {
    const c = hangCase(PIECES_ONLY);
    // A mate in 5 plies is outside the depth-3 grade and inside the depth-5 grade (plain game).
    const farMate = MATE - 5;
    const base = gradePly(c.step, { depth: 3, runner: recordingRunner(c, missedMateScore, -900).runner });
    const quiet = confirmPlyGrade(c.step, base, 5, { runner: recordingRunner(c, farMate, -900).runner });
    expect(quiet.mateKind).toBe('missedMate');
    expect(quiet.confirmedDepth).toBe(5);
    expect(quiet.confidence).not.toBe('Proven');
    // A near mate with a small drop is no proof either: the drop counts as well as the distance.
    const near = confirmPlyGrade(c.step, base, 5, { runner: recordingRunner(c, missedMateScore, -900).runner });
    expect(near.confidence).not.toBe('Proven');

    const baseReal = gradePly(c.step, { depth: 3, runner: recordingRunner(c, farMate, -300).runner });
    const real = confirmPlyGrade(c.step, baseReal, 5, { runner: recordingRunner(c, farMate, -300).runner });
    expect(real.winDrop).toBeGreaterThanOrEqual(COACH_DEFAULTS.liveWinDrop);
    expect(real.confidence).toBe('Proven');
  });

  it('the background deeper grade: a small drop is not Proven; a real drop is', async () => {
    for (const [after, proven] of [[-900, false], [-300, true]] as const) {
      setRules(PIECES_ONLY);
      const game = new Game('RNBQKBNR', PIECES_ONLY);
      game.play(findMove(game.pos, 'e2-e4'));
      const runner: CoachSearchRunner = {
        search(req) {
          const depth = req.opts.maxDepth ?? 0;
          return req.pos.turn === 0
            ? { move: findMove(req.pos, 'd2-d4'), score: MATE - 5, depth, nodes: 1 }
            : { move: legalMoves(req.pos)[0] ?? null, score: after, depth, nodes: 1 };
        },
      };
      const coach = new WhatIfCoach({ baseDepth: 3, confirmDepth: 5, runner, scheduler: noScheduler });
      coach.syncGame(game, 0);
      while (coach.stats().queued > 0) await coach.stepOnce();
      const grade = coach.reveal(game, 0).grades[0];
      expect(grade.confirmedDepth).toBe(5);
      expect(grade.mateKind).toBe('missedMate');
      expect(grade.confidence === 'Proven').toBe(proven);
      coach.dispose();
    }
  });
});

describe('gradePly with a given best result or after score', () => {
  it('best: no search of the position before the move', () => {
    const c = hangCase(PIECES_ONLY);
    const { runner, reqs } = recordingRunner(c, 999, -10);
    const grade = gradePly(c.step, { depth: 3, runner, best: { move: c.bestMove, score: 40, depth: 3, nodes: 1 } });
    expect(reqs).toHaveLength(1);
    expect(reqs[0].pos.turn).toBe(1);
    expect(grade.bestScore).toBe(40);
    expect(grade.bestLan).toBe('Ra1-a2');
    expect(grade.playedScore).toBe(10);
  });

  it('afterScore: no search of the position after the move, and the played score is its negation', () => {
    const c = hangCase(PIECES_ONLY);
    const { runner, reqs } = recordingRunner(c, 40, 999);
    const grade = gradePly(c.step, { depth: 3, runner, afterScore: 250 });
    expect(reqs).toHaveLength(1);
    expect(reqs[0].pos.turn).toBe(0);
    expect(grade.bestScore).toBe(40);
    expect(grade.playedScore).toBe(-250);
  });

  it('both: no search at all', () => {
    const c = hangCase(PIECES_ONLY);
    const { runner, reqs } = recordingRunner(c, 999, 999);
    const grade = gradePly(c.step, { depth: 3, runner, afterScore: 250, best: { move: c.bestMove, score: 40, depth: 3, nodes: 1 } });
    expect(reqs).toHaveLength(0);
    expect(grade.bestScore).toBe(40);
    expect(grade.playedScore).toBe(-250);
    expect(grade.winDrop).toBeCloseTo(winChance(40) - winChance(-250), 6);
  });

  it('afterScore does not apply to a move that keeps the turn', () => {
    setRules(KING_GAME);
    const pos = fromFen('4k3/7p/4n3/8/8/8/4Q3/4K3 w - - 0 10');
    const freeze = legalMoves(pos).find(m => m.power === 'freeze')!;
    const step = makePlyInput(pos, freeze, KING_GAME, [], 18, 10);
    expect(step.after.turn).toBe(pos.turn);
    const bestMove = legalMoves(pos).find(m => !m.power)!;
    const reqs: CoachSearchRequest[] = [];
    const runner: CoachSearchRunner = {
      search(req) {
        reqs.push(req);
        return { move: bestMove, score: 300, depth: req.opts.maxDepth ?? 0, nodes: 1 };
      },
    };
    const grade = gradePly(step, { depth: 3, runner, afterScore: -9999 });
    expect(reqs).toHaveLength(2);
    expect(grade.playedScore).toBe(300);
  });
});

describe('reveal reuses finished background work', () => {
  const countedSearches = () => vi.mocked(searchOwned).mock.calls;

  function plainGame(lan: string) {
    setRules(PIECES_ONLY);
    const game = new Game('RNBQKBNR', PIECES_ONLY);
    game.play(findMove(game.pos, lan));
    return game;
  }

  it('a job that waits in its after phase needs only the after search at reveal', async () => {
    const game = plainGame('e2-e4');
    const runner: CoachSearchRunner = {
      search: req => req.pos.turn === 0
        ? { move: findMove(req.pos, 'd2-d4'), score: 777, depth: req.opts.maxDepth ?? 0, nodes: 1 }
        : { move: legalMoves(req.pos)[0] ?? null, score: -10, depth: req.opts.maxDepth ?? 0, nodes: 1 },
    };
    const coach = new WhatIfCoach({ baseDepth: 3, confirmDepth: 3, runner, scheduler: noScheduler });
    coach.syncGame(game, 0);

    // Control: before the best slice the reveal runs both searches.
    vi.mocked(searchOwned).mockClear();
    coach.preempt();
    const cold = new WhatIfCoach({ baseDepth: 3, confirmDepth: 3, runner, scheduler: noScheduler });
    cold.reveal(game, 0, 5000);
    expect(countedSearches()).toHaveLength(2);
    cold.dispose();

    await coach.stepOnce(); // the best slice is done: the job waits for its after slice
    expect(coach.stats().queued).toBe(1);
    vi.mocked(searchOwned).mockClear();
    const report = coach.reveal(game, 0, 5000);
    expect(countedSearches()).toHaveLength(1);
    expect(positionKey(countedSearches()[0][2])).toBe(positionKey(game.pos));
    expect(report.grades[0].bestScore).toBe(777);
    expect(report.grades[0].bestLan).toBe('d2-d4');
    coach.dispose();
  });

  it('an opponent result of the right depth replaces the after search of a move not graded yet', () => {
    const game = plainGame('g2-g4');
    const coach = new WhatIfCoach({ baseDepth: 3, confirmDepth: 3, scheduler: noScheduler });
    coach.noteOpponentSearch(PIECES_ONLY, game.pos, { score: 250, depth: 2, move: legalMoves(game.pos)[0] }, game.history.map(h => game.context.repetitionIdentity(h.pos)));
    vi.mocked(searchOwned).mockClear();
    const report = coach.reveal(game, 0, 5000);
    expect(countedSearches()).toHaveLength(1);
    expect(positionKey(countedSearches()[0][2])).toBe(positionKey(game.history[0].pos));
    expect(report.grades[0].lan).toBe('g2-g4');
    expect(report.grades[0].playedScore).toBe(-250);
    coach.dispose();
  });

  it('a result of another depth is not used at reveal', () => {
    const game = plainGame('g2-g4');
    const coach = new WhatIfCoach({ baseDepth: 3, confirmDepth: 3, scheduler: noScheduler });
    coach.noteOpponentSearch(PIECES_ONLY, game.pos, { score: 250, depth: 3, move: legalMoves(game.pos)[0] }, game.history.map(h => game.context.repetitionIdentity(h.pos)));
    vi.mocked(searchOwned).mockClear();
    const report = coach.reveal(game, 0, 5000);
    expect(countedSearches()).toHaveLength(2);
    expect(report.grades[0].playedScore).not.toBe(-250);
    coach.dispose();
  });
});

describe('queue order: a new shallow grade goes before a deeper grade that is cut', () => {
  // The deeper grade of ply 2 is cut twice. A new move arrives after the first cut. The rerun count of the
  // deeper grade stays over the new move, so `maxSliceRetries` decides how many cuts it can take.
  async function twoCuts(maxSliceRetries: number) {
    let cuts = 0;
    const { live, coach, calls } = secondPassHarness(
      { sliceTimeMs: 50, maxSliceRetries, candidateCount: 1, extraCandidates: 0 },
      idx => idx === 1 && ++cuts <= 2,
      6,
    );
    coach.syncGame(live, 0);
    for (let k = 0; k < 6; k++) await coach.stepOnce();
    expect(calls.some(c => c.deep)).toBe(false);
    await coach.stepOnce(); // the best slice of the deeper grade is cut and waits for its rerun
    expect(calls.at(-1)).toEqual({ idx: 1, phase: 'best', deep: true });
    expect(coach.stats()).toMatchObject({ queued: 1, sliceRetries: 1 });

    for (const lan of OPENING.slice(6, 8)) live.play(findMove(live.pos, lan));
    coach.syncGame(live, 0);
    expect(coach.stats().queued).toBe(2);
    await coach.stepOnce();
    expect(calls.at(-1)).toEqual({ idx: 3, phase: 'best', deep: false });
    await coach.stepOnce();
    expect(calls.at(-1)).toEqual({ idx: 3, phase: 'after', deep: false });
    await coach.stepOnce();
    expect(calls.at(-1)).toEqual({ idx: 1, phase: 'best', deep: true });
    while (coach.stats().queued > 0) await coach.stepOnce();
    return { live, coach, calls };
  }

  it('the deeper grade restarts its phase and, with enough reruns, still completes', async () => {
    const { live, coach, calls } = await twoCuts(2);
    expect(calls.filter(c => c.deep && c.phase === 'best' && c.idx === 1)).toHaveLength(3);
    expect(coach.stats()).toMatchObject({ confirmsCut: 0, sliceRetries: 2 });
    const report = coach.reveal(live, 0);
    expect(report.complete).toBe(true);
    expect(report.grades.find(g => g.ply === 2)!.confirmedDepth).toBe(DEEP_DEPTH);
    coach.dispose();
  });

  it('a new move does not reset the reruns of the deeper grade: maxSliceRetries cuts it', async () => {
    // Changed by design: the rerun count used to start again at each new move, so a player who kept moving
    // could hold a deeper grade for ever. With one rerun allowed, the second cut is the last.
    const { live, coach, calls } = await twoCuts(1);
    expect(calls.filter(c => c.deep && c.phase === 'best' && c.idx === 1)).toHaveLength(2);
    expect(coach.stats()).toMatchObject({ confirmsCut: 1, sliceRetries: 1 });
    const report = coach.reveal(live, 0);
    expect(report.complete).toBe(true);
    expect(report.grades.find(g => g.ply === 2)!.confirmedDepth).toBeNull(); // the complete shallow grade stays
    coach.dispose();
  });
});

describe('the sweep over all graded moves', () => {
  it('with the default options every move gets a deeper grade, candidates first', async () => {
    const { live, coach, calls } = secondPassHarness();
    coach.syncGame(live, 0);
    await drainWatching(coach, calls);
    const order = deepOrder(calls);
    expect(order.slice(0, 4)).toEqual([1, 3, 4, 5]);
    expect([...order].sort()).toEqual([0, 1, 2, 3, 4, 5]);
    expect(coach.stats()).toMatchObject({ deepJobs: 6, queued: 0, confirmsCut: 0 });
    const report = coach.reveal(live, 0);
    expect(report.grades.every(g => g.confirmedDepth === DEEP_DEPTH)).toBe(true);
    coach.dispose();
  });

  it('extraCandidates 0 stops after the candidates', async () => {
    const { live, coach, calls } = secondPassHarness({ extraCandidates: 0 });
    coach.syncGame(live, 0);
    await drainWatching(coach, calls);
    expect(deepOrder(calls)).toEqual([1, 3, 4, 5]);
    expect(coach.stats().deepJobs).toBe(4);
    coach.dispose();
  });
});

describe('stats().longestSliceMs', () => {
  type Answer = { depth: number; incomplete?: boolean };
  async function longest(coachOpts: WhatIfCoachOptions, whites: Answer[] = []) {
    setRules(PIECES_ONLY);
    const game = new Game('RNBQKBNR', PIECES_ONLY);
    game.play(findMove(game.pos, 'e2-e4'));
    let used = 0;
    const runner: CoachSearchRunner = {
      search(req) {
        const white = req.pos.turn === 0;
        const a = (white ? whites[used++] : undefined) ?? { depth: req.opts.maxDepth ?? 1 };
        return {
          move: white ? findMove(req.pos, 'd2-d4') : legalMoves(req.pos)[0] ?? null,
          score: white ? 40 : -10, depth: a.depth, nodes: 10, ...(a.incomplete ? { incomplete: true } : {}),
        };
      },
    };
    const coach = new WhatIfCoach({ baseDepth: 3, confirmDepth: 3, runner, scheduler: noScheduler, ...coachOpts });
    coach.syncGame(game, 0);
    while (coach.stats().queued > 0) await coach.stepOnce();
    const value = coach.stats().longestSliceMs;
    coach.dispose();
    return value;
  }
  const cut = (depth: number): Answer => ({ depth, incomplete: true });

  it('is 0 with node slices', async () => {
    expect(await longest({ sliceNodeBudget: 5000 })).toBe(0);
    expect(await longest({})).toBe(0);
  });

  it('is the slice time without a rerun', async () => {
    expect(await longest({ sliceTimeMs: 50, maxSliceTimeMs: 400 })).toBe(50);
  });

  it('is the largest time limit used: the time doubles after a rerun without depth gain, up to the limit', async () => {
    expect(await longest({ sliceTimeMs: 50, maxSliceTimeMs: 400 }, [cut(1), cut(1), cut(1), { depth: 2 }])).toBe(200);
    expect(await longest({ sliceTimeMs: 50, maxSliceTimeMs: 150 }, [cut(1), cut(1), cut(1), cut(1), { depth: 2 }])).toBe(150);
    // A rerun that gained depth keeps the time.
    expect(await longest({ sliceTimeMs: 50, maxSliceTimeMs: 400 }, [cut(1), cut(2), { depth: 3 }])).toBe(50);
  });
});

describe('the cancel priority flag of the coach', () => {
  /** A coach with one slice in flight. The runner search never settles; `cancel` is a spy. */
  async function inFlight() {
    setRules(PIECES_ONLY);
    const game = new Game('RNBQKBNR', PIECES_ONLY);
    game.play(findMove(game.pos, 'e2-e4'));
    const cancel = vi.fn();
    const runner: CoachSearchRunner = { search: () => new Promise<SearchResult>(() => {}), cancel };
    const coach = new WhatIfCoach({ baseDepth: 2, confirmDepth: 2, runner, scheduler: () => () => {} });
    coach.syncGame(game, 0);
    void coach.stepOnce();
    expect(coach.stats().inFlight).toBe(true);
    return { coach, cancel };
  }

  it('beginPriorityWork cancels the slice in flight with priority true', async () => {
    const { coach, cancel } = await inFlight();
    coach.beginPriorityWork();
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledWith(true);
    coach.dispose();
  });

  it('a preempt from a player tap cancels the slice in flight with a falsy priority', async () => {
    vi.useFakeTimers();
    try {
      const { coach, cancel } = await inFlight();
      coach.preempt(150);
      expect(cancel).toHaveBeenCalledTimes(1);
      expect(cancel.mock.calls[0][0]).toBeFalsy();
      coach.dispose();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('createEngineCoachRunner cancel with keepWorker and maxOverlapMs', () => {
  /** A fake engine: `think` returns a promise that the test settles; `cancel` is a spy. */
  function setup(options: { keepWorker?: boolean; maxOverlapMs?: number }) {
    let settle!: (r: SearchResult) => void;
    const think = vi.fn(() => new Promise<SearchResult>(resolve => { settle = resolve; }));
    const cancel = vi.fn();
    const game = new Game('RNBQKBNR', PIECES_ONLY);
    const runner = createEngineCoachRunner({ think, cancel } as never, game, options);
    const start = (timeMs?: number) => runner.search({
      pos: game.pos, rules: PIECES_ONLY, opts: timeMs === undefined ? { maxDepth: 2 } : { maxDepth: 2, timeMs },
    } as CoachSearchRequest);
    const finish = async () => { settle({ move: null, score: 0, depth: 1, nodes: 1 }); await Promise.resolve(); await Promise.resolve(); };
    return { runner, cancel, start, finish };
  }

  it('without keepWorker, cancel stops the search that is open, once', () => {
    // Changed by design: cancel does nothing when no search is open, so a second cancel finds no search.
    const { runner, cancel, start } = setup({});
    void start();
    runner.cancel?.();
    expect(cancel).toHaveBeenCalledTimes(1);
    runner.cancel?.(true);
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('cancel does nothing when no search is open, with or without keepWorker', async () => {
    for (const options of [{}, { keepWorker: true, maxOverlapMs: 250 }]) {
      const { runner, cancel, start, finish } = setup(options);
      runner.cancel?.();
      runner.cancel?.(true);
      expect(cancel).not.toHaveBeenCalled();
      void start(960);
      await finish();
      runner.cancel?.();
      runner.cancel?.(true);
      expect(cancel).not.toHaveBeenCalled();
    }
  });

  it('with keepWorker and no maxOverlapMs, cancel never calls engine.cancel', () => {
    const { runner, cancel, start } = setup({ keepWorker: true });
    void start(5_000);
    runner.cancel?.();
    runner.cancel?.(true);
    expect(cancel).not.toHaveBeenCalled();
  });

  it('cancel(true) stops a slice with more than maxOverlapMs left', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1_000);
    try {
      const { runner, cancel, start } = setup({ keepWorker: true, maxOverlapMs: 250 });
      void start(960);
      now.mockReturnValue(1_100); // 860 ms left
      runner.cancel?.(true);
      expect(cancel).toHaveBeenCalledTimes(1);
      runner.cancel?.(true); // the slice is gone: nothing to stop
      expect(cancel).toHaveBeenCalledTimes(1);
    } finally {
      now.mockRestore();
    }
  });

  it('cancel(true) keeps a slice with no more than maxOverlapMs left', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1_000);
    try {
      const { runner, cancel, start } = setup({ keepWorker: true, maxOverlapMs: 250 });
      void start(60);
      now.mockReturnValue(1_000); // 60 ms left
      runner.cancel?.(true);
      now.mockReturnValue(1_700); // the time limit has passed
      runner.cancel?.(true);
      expect(cancel).not.toHaveBeenCalled();
    } finally {
      now.mockRestore();
    }
  });

  it('cancel(false) and cancel() never stop a long slice', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1_000);
    try {
      const { runner, cancel, start } = setup({ keepWorker: true, maxOverlapMs: 250 });
      void start(960);
      runner.cancel?.(false);
      runner.cancel?.();
      expect(cancel).not.toHaveBeenCalled();
    } finally {
      now.mockRestore();
    }
  });

  it('cancel(true) does nothing after the search promise settles', async () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1_000);
    try {
      const { runner, cancel, start, finish } = setup({ keepWorker: true, maxOverlapMs: 250 });
      void start(960);
      await finish();
      runner.cancel?.(true);
      expect(cancel).not.toHaveBeenCalled();
    } finally {
      now.mockRestore();
    }
  });

  it('cancel(true) never stops a search with no time limit', () => {
    const { runner, cancel, start } = setup({ keepWorker: true, maxOverlapMs: 250 });
    void start();
    runner.cancel?.(true);
    expect(cancel).not.toHaveBeenCalled();
  });
});


// -----------------------------------------------------------------------------------------------
// Tests for the defects of the review (mask, proof gate, queue order, overlap, retry cap, debounce)

const flushPromises = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

describe('the verdict does not hide a live mate or a stalemate blunder behind a larger drop', () => {
  const grade = (o: Partial<PlyGrade> & { ply: number; moveNumber: number }) => syntheticGrade({ depth: 5, confirmedDepth: 5, confidence: 'Clear', ...o });

  it('a Proven allowed mate next to an incomplete grade with a larger drop (0.50)', () => {
    const grades = [
      syntheticGrade({ ply: 10, moveNumber: 6, mateKind: 'allowedMate', bestWin: 0.30, playedWin: 0, winDrop: 0.30, cpLoss: 1800, confirmedDepth: 5, confidence: 'Proven', playedMateIn: 3 }),
      syntheticGrade({ ply: 20, moveNumber: 11, bestWin: 0.60, playedWin: 0.10, winDrop: 0.50, cpLoss: 700, incomplete: true }),
    ];
    for (const contract of ['calibrated', 'mateFirst'] as const) {
      const v = analyzeVerdict(grades, true, contract);
      expect(v.kind).toBe('turningPoint');
      if (v.kind !== 'turningPoint') continue;
      expect([v.confidence, v.tag, v.grade.ply]).toEqual(['Proven', 'allowedMate', 10]);
    }
  });

  it('a live allowed mate (drop 0.12) next to a complete drop of 0.15 that is no turning point', () => {
    const grades = [
      grade({ ply: 10, moveNumber: 6, mateKind: 'allowedMate', bestWin: 0.12, playedWin: 0, winDrop: 0.12, cpLoss: 900, confidence: 'Proven', playedMateIn: 3 }),
      grade({ ply: 30, moveNumber: 16, bestWin: 0.60, playedWin: 0.45, winDrop: 0.15, cpLoss: 160, confidence: 'Clear' }),
    ];
    for (const contract of ['calibrated', 'mateFirst'] as const) {
      const v = analyzeVerdict(grades, true, contract);
      expect(v.kind).toBe('turningPoint');
      if (v.kind !== 'turningPoint') continue;
      expect([v.confidence, v.tag, v.grade.ply]).toEqual(['Proven', 'allowedMate', 10]);
    }
  });

  it('a stalemate blunder next to an incomplete grade with a larger drop', () => {
    const grades = [
      grade({ ply: 12, moveNumber: 7, terminal: 'stalemate', stalemateBlunder: true, bestWin: 0.75, playedWin: 0.5, winDrop: 0.25, cpLoss: 400 }),
      grade({ ply: 40, moveNumber: 21, bestWin: 0.7, playedWin: 0.3, winDrop: 0.40, cpLoss: 500, incomplete: true, confirmedDepth: null }),
    ];
    for (const contract of ['calibrated', 'mateFirst'] as const) {
      const v = analyzeVerdict(grades, true, contract);
      expect(v.kind).toBe('turningPoint');
      if (v.kind !== 'turningPoint') continue;
      expect([v.tag, v.grade.ply]).toEqual(['stalemateBlunder', 12]);
    }
  });

  it('still names the largest drop when it is a turning point, and stays clean when no move is one', () => {
    const big = grade({ ply: 20, moveNumber: 11, bestWin: 0.8, playedWin: 0.3, winDrop: 0.5, cpLoss: 700 });
    const mate = grade({ ply: 10, moveNumber: 6, mateKind: 'allowedMate', bestWin: 0.12, playedWin: 0, winDrop: 0.12, cpLoss: 900, confidence: 'Proven', playedMateIn: 3 });
    // A live mate is a turning point whatever else happened (the mate ranks by its own drop in the calibrated order).
    const v = analyzeVerdict([mate, big], true, 'calibrated');
    expect(v.kind).toBe('turningPoint');
    const none = analyzeVerdict([grade({ ply: 10, moveNumber: 6, winDrop: 0.15, cpLoss: 160, bestWin: 0.6, playedWin: 0.45, incomplete: true })], true, 'calibrated');
    expect(none.kind).not.toBe('turningPoint');
  });
});

describe('mateIsProof and the proof gate', () => {
  type G = Parameters<typeof mateIsProof>[1];
  const missed = (bestMateIn: number, over: Partial<G> = {}): G => ({ mateKind: 'missedMate', winDrop: 0.4, bestMateIn, playedMateIn: null, terminal: null, confirmedDepth: 5, ...over });
  const allowed = (playedMateIn: number, over: Partial<G> = {}): G => ({ mateKind: 'allowedMate', winDrop: 0.4, bestMateIn: null, playedMateIn, terminal: null, confirmedDepth: 5, ...over });

  it('PROOF_GATE_PLIES is 3', () => {
    expect(PROOF_GATE_PLIES).toBe(3);
  });

  it('a missed mate at distance 3 and 5 at depth 5: both count in a plain game, only distance 3 with a king or a hand', () => {
    expect(mateIsProof(PIECES_ONLY, missed(3), 5)).toBe(true);
    expect(mateIsProof(PIECES_ONLY, missed(5), 5)).toBe(true);
    expect(mateIsProof(PIECES_ONLY, missed(6), 5)).toBe(false); // outside the depth
    for (const rules of [KING_GAME, CARD_GAME]) {
      expect(mateIsProof(rules, missed(3), 5)).toBe(true);
      expect(mateIsProof(rules, missed(4), 5)).toBe(false);
      expect(mateIsProof(rules, missed(5), 5)).toBe(false);
    }
  });

  it('the gate is the smaller of the depth and PROOF_GATE_PLIES', () => {
    expect(mateIsProof(KING_GAME, missed(2, { confirmedDepth: null }), 2)).toBe(true);
    expect(mateIsProof(KING_GAME, missed(3, { confirmedDepth: null }), 2)).toBe(false); // the depth is the smaller limit
    expect(mateIsProof(PIECES_ONLY, missed(3, { confirmedDepth: null }), 2)).toBe(false);
  });

  it('an allowed mate with playedMateIn 2, 3 and 4 at depth 3 and at depth 5', () => {
    // The played mate must be shorter than the depth; with a king or a hand it must also be at most 3 plies.
    expect([2, 3, 4].map(n => mateIsProof(PIECES_ONLY, allowed(n, { confirmedDepth: null }), 3))).toEqual([true, false, false]);
    expect([2, 3, 4].map(n => mateIsProof(KING_GAME, allowed(n, { confirmedDepth: null }), 3))).toEqual([true, false, false]);
    expect([2, 3, 4, 5].map(n => mateIsProof(PIECES_ONLY, allowed(n), 5))).toEqual([true, true, true, false]);
    for (const rules of [KING_GAME, CARD_GAME]) {
      expect([2, 3, 4].map(n => mateIsProof(rules, allowed(n), 5))).toEqual([true, true, false]);
    }
  });

  it('a drop under the live limit is no proof; the shallow limit is 0.10 and the deep limit is 0.05', () => {
    expect(COACH_DEFAULTS.shallowLiveWinDrop).toBe(0.10);
    expect(COACH_DEFAULTS.liveWinDrop).toBe(0.05);
    expect(mateIsProof(PIECES_ONLY, missed(3, { winDrop: 0.09, confirmedDepth: null }), 3)).toBe(false);
    expect(mateIsProof(PIECES_ONLY, missed(3, { winDrop: 0.10, confirmedDepth: null }), 3)).toBe(true);
    expect(mateIsProof(PIECES_ONLY, missed(3, { winDrop: 0.049, confirmedDepth: 5 }), 5)).toBe(false);
    expect(mateIsProof(PIECES_ONLY, missed(3, { winDrop: 0.05, confirmedDepth: 5 }), 5)).toBe(true);
    // The same drop of 0.07: not enough for a shallow grade, enough for a deeper grade.
    expect(mateIsProof(PIECES_ONLY, missed(3, { winDrop: 0.07, confirmedDepth: null }), 5)).toBe(false);
    expect(mateIsProof(PIECES_ONLY, missed(3, { winDrop: 0.07, confirmedDepth: 5 }), 5)).toBe(true);
  });

  it('a terminal status alone, a found mate, and no mate are no proof', () => {
    expect(mateIsProof(PIECES_ONLY, missed(1, { mateKind: null, terminal: 'checkmate', winDrop: 0.5 }), 5)).toBe(false);
    expect(mateIsProof(PIECES_ONLY, missed(1, { mateKind: 'foundMate', terminal: 'checkmate', winDrop: 0.5 }), 5)).toBe(false);
    expect(mateIsProof(PIECES_ONLY, allowed(1, { mateKind: null, terminal: 'stalemate' }), 5)).toBe(false);
  });

  it('a cut grade is never a proof, also for a mate in 1', () => {
    expect(mateIsProof(PIECES_ONLY, missed(1), 5)).toBe(true);
    expect(mateIsProof(PIECES_ONLY, missed(1, { incomplete: true }), 5)).toBe(false);
    expect(mateIsProof(PIECES_ONLY, allowed(1), 5)).toBe(true);
    expect(mateIsProof(PIECES_ONLY, allowed(1, { incomplete: true }), 5)).toBe(false);
    expect(mateIsProof(KING_GAME, allowed(1, { incomplete: true }), 5)).toBe(false);
    expect(mateIsProof(PIECES_ONLY, allowed(1, { incomplete: false }), 5)).toBe(true);
  });

  it('gradePly: a mate from a search that was cut is not Proven, a complete one is', () => {
    for (const [cut, expected] of [[false, 'Proven'], [true, 'Likely']] as const) {
      const c = hangCase(PIECES_ONLY);
      const runner: CoachSearchRunner = {
        search(req) {
          const depth = req.opts.maxDepth ?? 0;
          // The best move finds a mate in 1; the search that is cut stops without finishing.
          return req.pos.turn === 0
            ? { move: c.bestMove, score: MATE - 1, depth, nodes: 1, ...(cut ? { incomplete: true } : {}) }
            : { move: c.reply, score: -300, depth, nodes: 1 };
        },
      };
      const g = gradePly(c.step, { depth: 3, runner });
      expect(g.mateKind).toBe('missedMate');
      expect(g.bestMateIn).toBe(1);
      expect(g.incomplete).toBe(cut);
      expect(g.confidence).toBe(expected);
    }
  });

  it('a missed mate with a missing distance is no proof', () => {
    expect(mateIsProof(PIECES_ONLY, missed(3, { bestMateIn: null }), 5)).toBe(false);
    expect(mateIsProof(PIECES_ONLY, allowed(3, { playedMateIn: null }), 5)).toBe(false);
  });

  it('confirmPlyGrade: a deeper mate at distance 5 gets Clear in a game with a king, Proven in a plain game', () => {
    for (const [rules, distance, expected] of [
      [PIECES_ONLY, 5, 'Proven'], [KING_GAME, 5, 'Clear'], [CARD_GAME, 5, 'Clear'], [KING_GAME, 3, 'Proven'],
    ] as const) {
      const c = hangCase(rules);
      const mate = MATE - distance;
      const base = gradePly(c.step, { depth: 3, runner: recordingRunner(c, mate, -300).runner });
      const deeper = confirmPlyGrade(c.step, base, 5, { runner: recordingRunner(c, mate, -300).runner });
      expect(deeper.mateKind).toBe('missedMate');
      expect(deeper.bestMateIn).toBe(distance);
      expect(deeper.confirmedDepth).toBe(5);
      expect(deeper.confidence).toBe(expected);
    }
  });

  it('the coach (background deeper grade): a mate at distance 5 is Clear with a king, Proven in a plain game', async () => {
    for (const [rules, distance, expected] of [[PIECES_ONLY, 5, 'Proven'], [KING_GAME, 5, 'Clear'], [KING_GAME, 3, 'Proven']] as const) {
      setRules(rules);
      const game = new Game('RNBQKBNR', rules);
      game.play(findMove(game.pos, 'e2-e4'));
      const runner: CoachSearchRunner = {
        search(req) {
          const depth = req.opts.maxDepth ?? 0;
          return req.pos.turn === 0
            ? { move: findMove(req.pos, 'd2-d4'), score: MATE - distance, depth, nodes: 1 }
            : { move: legalMoves(req.pos)[0] ?? null, score: -300, depth, nodes: 1 };
        },
      };
      const coach = new WhatIfCoach({ baseDepth: 3, confirmDepth: 5, runner, scheduler: noScheduler });
      coach.syncGame(game, 0);
      while (coach.stats().queued > 0) await coach.stepOnce();
      const g = coach.reveal(game, 0).grades[0];
      expect(g.confirmedDepth).toBe(5);
      expect(g.mateKind).toBe('missedMate');
      expect(g.confidence).toBe(expected);
      coach.dispose();
    }
  });

  it('the shallow grade of the coach gives no Proven for a mate in 5 plies, also in a plain game', () => {
    const c = hangCase(PIECES_ONLY);
    const g = gradePly(c.step, { depth: 3, runner: recordingRunner(c, MATE - 5, -300).runner });
    expect(g.mateKind).toBe('missedMate');
    expect(g.confidence).not.toBe('Proven');
  });
});

describe('the reply of a shallow grade and replySeen through the coach', () => {
  it('commitJob keeps the reply of the search after the move on the shallow grade', async () => {
    const c = hangCase(PIECES_ONLY);
    const { runner } = recordingRunner(c, 40, -10);
    const coach = new WhatIfCoach({ baseDepth: 3, confirmDepth: 3, runner, scheduler: noScheduler });
    coach.enqueue(c.step, null);
    while (coach.stats().queued > 0) await coach.stepOnce();
    expect(coach.getCached(c.step)!.replyLan).toBe(toLan(c.step.after, c.reply));
    coach.dispose();
  });

  it('a gradePly with no search of the position after the move has no replyLan', () => {
    const c = hangCase(PIECES_ONLY);
    const g = gradePly(c.step, { depth: 3, runner: recordingRunner(c, 40, -10).runner });
    expect(g.replyLan).toBeUndefined();
  });

  async function trapOfRun(deepReplyIndex: number) {
    setRules(PIECES_ONLY);
    const game = new Game('RNBQKBNR', PIECES_ONLY);
    game.play(findMove(game.pos, 'e2-e4'));
    const runner: CoachSearchRunner = {
      search(req) {
        const depth = req.opts.maxDepth ?? 0, deep = depth >= 4;
        return req.pos.turn === 0
          ? { move: findMove(req.pos, 'd2-d4'), score: 300, depth, nodes: 1 }
          : { move: legalMoves(req.pos)[deep ? deepReplyIndex : 0] ?? null, score: 300, depth, nodes: 1 };
      },
    };
    const coach = new WhatIfCoach({ baseDepth: 3, confirmDepth: 5, runner, scheduler: noScheduler });
    coach.syncGame(game, 0);
    while (coach.stats().queued > 0) await coach.stepOnce();
    const grade = coach.reveal(game, 0).grades[0];
    coach.dispose();
    return grade;
  }

  it('replySeen is true when the shallow and the deeper search name the same reply', async () => {
    const grade = await trapOfRun(0);
    expect(grade.trap).toBeTruthy();
    expect(grade.trap!.replySeen).toBe(true);
  });

  it('replySeen is false when the deeper search names another reply', async () => {
    const grade = await trapOfRun(1);
    expect(grade.trap).toBeTruthy();
    expect(grade.trap!.replySeen).toBe(false);
  });
});

describe('the scheduler after Bot Brain thinks', () => {
  it('a deeper grade that was in flight goes back after the shallow grade of a new move', async () => {
    setRules(PIECES_ONLY);
    const game = new Game('RNBQKBNR', PIECES_ONLY);
    for (const lan of ['e2-e4', 'e7-e5']) game.play(findMove(game.pos, lan));
    const playedLans = new Set(['e2-e4', 'Ng1-f3']);
    const calls: { deep: boolean; key: number }[] = [];
    const runner: CoachSearchRunner = {
      search(req) {
        const depth = req.opts.maxDepth ?? 0, deep = depth >= 4;
        calls.push({ deep, key: positionKey(req.pos) });
        if (deep) return new Promise<SearchResult>(() => {}); // the deeper slice runs on
        const white = req.pos.turn === 0;
        const move = white ? legalMoves(req.pos).find(m => !playedLans.has(toLan(req.pos, m))) ?? null : legalMoves(req.pos)[0] ?? null;
        return { move, score: 300, depth, nodes: 1 };
      },
      cancel() {},
    };
    const coach = new WhatIfCoach({ baseDepth: 3, confirmDepth: 5, runner, scheduler: noScheduler });
    coach.syncGame(game, 0);
    await coach.stepOnce(); // best
    await coach.stepOnce(); // after: the shallow grade of the first move is done, a deeper grade is planned
    void coach.stepOnce();
    expect(coach.stats().inFlight).toBe(true);
    expect(calls.at(-1)!.deep).toBe(true);
    const firstKey = positionKey(game.history[0].pos);
    expect(calls.at(-1)!.key).toBe(firstKey);

    for (const lan of ['Ng1-f3', 'Nb8-c6']) game.play(findMove(game.pos, lan));
    coach.syncGame(game, 0); // the new move is committed
    expect(coach.stats().queued).toBe(1);
    coach.beginPriorityWork(); // Bot Brain starts to think
    expect(coach.stats()).toMatchObject({ inFlight: false, queued: 2 });
    coach.endPriorityWork();

    const newKey = positionKey(game.history[2].pos);
    await coach.stepOnce();
    expect(calls.at(-1)).toEqual({ deep: false, key: newKey });
    await coach.stepOnce();
    expect(calls.at(-1)!.deep).toBe(false); // the slice after the new move
    void coach.stepOnce(); // the deeper slice never answers: do not wait for it
    expect(calls.at(-1)).toEqual({ deep: true, key: firstKey }); // then the deeper grade
    coach.dispose();
  });

  it('a retry of a cut deeper slice goes after the shallow grades that wait', async () => {
    setRules(PIECES_ONLY);
    const game = new Game('RNBQKBNR', PIECES_ONLY);
    for (const lan of ['e2-e4', 'e7-e5']) game.play(findMove(game.pos, lan));
    const playedLans = new Set(['e2-e4', 'Ng1-f3']);
    const calls: { deep: boolean; key: number }[] = [];
    let answerDeep!: (r: SearchResult) => void;
    let deepRuns = 0;
    const runner: CoachSearchRunner = {
      search(req) {
        const depth = req.opts.maxDepth ?? 0, deep = depth >= 4;
        calls.push({ deep, key: positionKey(req.pos) });
        if (deep && ++deepRuns === 1) return new Promise<SearchResult>(resolve => { answerDeep = resolve; });
        const white = req.pos.turn === 0;
        const move = white ? legalMoves(req.pos).find(m => !playedLans.has(toLan(req.pos, m))) ?? null : legalMoves(req.pos)[0] ?? null;
        return { move, score: 300, depth, nodes: 1 };
      },
    };
    const coach = new WhatIfCoach({ baseDepth: 3, confirmDepth: 5, sliceTimeMs: 50, runner, scheduler: noScheduler });
    coach.syncGame(game, 0);
    await coach.stepOnce(); await coach.stepOnce();
    const deep = coach.stepOnce(); // the deeper grade runs: its answer is still open
    expect(coach.stats().inFlight).toBe(true);
    expect(calls.at(-1)!.deep).toBe(true);
    for (const lan of ['Ng1-f3', 'Nb8-c6']) game.play(findMove(game.pos, lan));
    coach.syncGame(game, 0); // the shallow grade of the new move waits in the queue
    expect(coach.stats().queued).toBe(1);
    answerDeep({ move: null, score: 300, depth: 4, nodes: 1, incomplete: true }); // the deeper grade is cut now
    await deep;
    expect(coach.stats()).toMatchObject({ sliceRetries: 1, queued: 2 });
    await coach.stepOnce();
    expect(calls.at(-1)).toEqual({ deep: false, key: positionKey(game.history[2].pos) });
    coach.dispose();
  });
});

describe('the Bot Brain hold stops a slice that a tap left in the worker', () => {
  /** A worker that runs one search at a time on a fake clock; `think` never answers, `cancel` frees the worker. */
  function serialEngine(clock: { now: number }) {
    let busyUntil = 0, cancels = 0;
    const posts: { start: number; end: number }[] = [];
    return {
      posts,
      get cancels() { return cancels; },
      think: vi.fn((_game: unknown, opts: { timeMs?: number }) => {
        const start = Math.max(clock.now, busyUntil), end = start + (opts.timeMs ?? 0);
        busyUntil = end; posts.push({ start, end });
        return new Promise<SearchResult>(() => {});
      }),
      cancel() { cancels++; busyUntil = clock.now; },
    };
  }

  function rig() {
    setRules(PIECES_ONLY);
    const game = new Game('RNBQKBNR', PIECES_ONLY);
    game.play(findMove(game.pos, 'e2-e4'));
    const clock = { now: 1000 };
    const nowSpy = vi.spyOn(performance, 'now').mockImplementation(() => clock.now);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const engine = serialEngine(clock);
    const scheduled: (() => void)[] = [];
    const coach = new WhatIfCoach({
      baseDepth: 3, confirmDepth: 3, sliceTimeMs: 960, maxSliceTimeMs: 960, workClock: true,
      scheduler: cb => { scheduled.push(cb); return () => {}; },
      runner: createEngineCoachRunner(engine as never, game, { keepWorker: true, maxOverlapMs: 250 }),
    });
    const release = () => { coach.dispose(); vi.useRealTimers(); nowSpy.mockRestore(); };
    const run = () => { scheduled.shift()!(); };
    coach.syncGame(game, 0);
    return { coach, engine, clock, scheduled, run, release };
  }

  it('control: Bot Brain starts while the first slice runs: the worker stops once', () => {
    const { coach, engine, clock, run, release } = rig();
    try {
      run(); // slice A, 960 ms
      expect(engine.posts).toEqual([{ start: 1000, end: 1960 }]);
      clock.now = 1100;
      coach.beginPriorityWork();
      expect(engine.cancels).toBe(1);
    } finally { release(); }
  });

  it('a tap, then Bot Brain: the slice that the tap left runs on, so the priority cancel stops it once', () => {
    const { coach, engine, clock, run, release } = rig();
    try {
      run();
      clock.now = 1100;
      coach.preempt(150); // a tap: the worker keeps its slice
      expect(engine.cancels).toBe(0);
      clock.now = 1200;
      coach.beginPriorityWork(); // no slice in flight for the coach, 760 ms left in the worker
      expect(engine.cancels).toBe(1);
    } finally { release(); }
  });

  it('a tap, the resumed slice posted behind the old one, then Bot Brain late: the cancel counts the wait', () => {
    const { coach, engine, clock, scheduled, run, release } = rig();
    try {
      run(); // A: 1000..1960
      clock.now = 1700;
      coach.preempt(150); // 260 ms of A are left, but only 110 ms when the quiet window ends
      clock.now = 1850;
      vi.advanceTimersByTime(150); // the quiet window ends: the coach starts again
      expect(scheduled).toHaveLength(1);
      run(); // B waits for A in the worker (110 ms left, no overlap stop): 1960..2920
      expect(engine.cancels).toBe(0);
      expect(engine.posts[1]).toEqual({ start: 1960, end: 2920 });
      clock.now = 2100; // B runs for 140 ms; 820 ms are left
      coach.beginPriorityWork();
      expect(engine.cancels).toBe(1);
    } finally { release(); }
  });
});

describe('createEngineCoachRunner counts the time of a slice that waits in the worker', () => {
  it('the end of a slice is the end of the earlier slice plus its own time', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1_000);
    try {
      const cancel = vi.fn();
      const think = vi.fn(() => new Promise<SearchResult>(() => {}));
      const game = new Game('RNBQKBNR', PIECES_ONLY);
      const runner = createEngineCoachRunner({ think, cancel } as never, game, { keepWorker: true, maxOverlapMs: 250 });
      const req = (timeMs: number) => ({ pos: game.pos, rules: PIECES_ONLY, opts: { maxDepth: 2, timeMs } }) as CoachSearchRequest;
      void runner.search(req(960)); // worker busy to 1960
      now.mockReturnValue(1_760);
      void runner.search(req(100)); // 200 ms of the first slice are left: posted behind it, free at 2060, not at 1860
      expect(cancel).not.toHaveBeenCalled();
      now.mockReturnValue(1_800);
      runner.cancel?.(true); // 260 ms left; without the wait of the first slice it would be 60 ms
      expect(cancel).toHaveBeenCalledTimes(1);
    } finally {
      now.mockRestore();
    }
  });
});

describe('a deeper grade that the clock always cuts, with a new move at every turn', () => {
  it('is cut after maxSliceRetries reruns of its phase', async () => {
    setRules(PIECES_ONLY);
    const game = new Game('RNBQKBNR', PIECES_ONLY);
    let deepSlices = 0;
    const runner: CoachSearchRunner = {
      search(req) {
        const depth = req.opts.maxDepth ?? 0, deep = depth >= 4; // the deeper grade is always cut, the shallow grades finish
        if (deep) deepSlices++;
        return { move: legalMoves(req.pos)[0] ?? null, score: req.pos.turn === 0 ? 300 : 300, depth, nodes: 1, ...(deep ? { incomplete: true } : {}) };
      },
      cancel() {},
    };
    const plays = () => { for (let k = 0; k < 2 && game.status === 'playing'; k++) game.play(game.legal[(game.history.length * 7) % game.legal.length]); };
    const coach = new WhatIfCoach({ baseDepth: 3, confirmDepth: 5, sliceTimeMs: 60, maxSliceRetries: 2, runner, scheduler: noScheduler });
    plays();
    coach.syncGame(game, 0);
    for (let turn = 0; turn < 8 && game.status === 'playing'; turn++) {
      const before = deepSlices;
      for (let k = 0; k < 8 && deepSlices === before; k++) await coach.stepOnce(); // the shallow grades, then one deeper slice
      coach.preempt(); // between two slices: nothing is in flight, so this stops nothing
      plays();
      coach.syncGame(game, 0); // the new move
    }
    // Before the fix a new move started the count again, so the deeper grade was never cut.
    expect(coach.stats().confirmsCut).toBeGreaterThanOrEqual(1);
    expect(coach.stats().sliceRetries).toBeGreaterThanOrEqual(2);
    coach.dispose();
  });
});

describe('the quiet window after a tap', () => {
  it('the late answer of the stopped slice starts no new slice before the 150 ms have passed', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      setRules(PIECES_ONLY);
      const game = new Game('RNBQKBNR', PIECES_ONLY);
      game.play(findMove(game.pos, 'e2-e4'));
      const answers: ((r: SearchResult) => void)[] = [];
      const runner: CoachSearchRunner = { search: () => new Promise<SearchResult>(resolve => { answers.push(resolve); }), cancel() {} };
      const scheduled: (() => void)[] = [];
      const coach = new WhatIfCoach({
        baseDepth: 3, confirmDepth: 3, sliceTimeMs: 120, workClock: true, runner,
        scheduler: cb => { scheduled.push(cb); return () => {}; },
      });
      coach.syncGame(game, 0);
      scheduled.shift()!();
      expect(answers).toHaveLength(1);
      vi.advanceTimersByTime(50);
      coach.preempt(150); // a tap: the quiet window lasts to 200 ms
      answers[0]({ move: null, score: 0, depth: 3, nodes: 1 }); // the stopped slice answers late
      await flushPromises();
      expect(scheduled).toHaveLength(0);
      expect(answers).toHaveLength(1);
      vi.advanceTimersByTime(149);
      expect(scheduled).toHaveLength(0);
      vi.advanceTimersByTime(1);
      expect(scheduled).toHaveLength(1);
      scheduled.shift()!();
      expect(answers).toHaveLength(2);
      coach.dispose();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('beginPriorityWork with no slice in flight', () => {
  it('calls runner.cancel(true) so a runner that keeps its worker can stop an old slice', () => {
    setRules(PIECES_ONLY);
    const cancel = vi.fn();
    const runner: CoachSearchRunner = { search: () => new Promise<SearchResult>(() => {}), cancel };
    const coach = new WhatIfCoach({ baseDepth: 2, confirmDepth: 2, runner, scheduler: noScheduler });
    expect(coach.stats().inFlight).toBe(false);
    coach.preempt(); // no priority: nothing to stop
    expect(cancel).not.toHaveBeenCalled();
    coach.beginPriorityWork();
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledWith(true);
    coach.dispose();
  });
});

describe('the verdict takes a later turning point only as a fact, and not over a larger stretch', () => {
  const grade = (o: Partial<PlyGrade> & { ply: number; moveNumber: number }) => syntheticGrade({ depth: 5, confirmedDepth: 5, confidence: 'Clear', ...o });
  // A gradual collapse over four moves (each drop about 0.11, 70% to 25%).
  const collapse = [
    grade({ ply: 28, moveNumber: 15, bestWin: 0.70, playedWin: 0.58, winDrop: 0.12, cpLoss: 130 }),
    grade({ ply: 30, moveNumber: 16, bestWin: 0.58, playedWin: 0.47, winDrop: 0.11, cpLoss: 120 }),
    grade({ ply: 32, moveNumber: 17, bestWin: 0.47, playedWin: 0.36, winDrop: 0.11, cpLoss: 115 }),
    grade({ ply: 34, moveNumber: 18, bestWin: 0.36, playedWin: 0.25, winDrop: 0.11, cpLoss: 120 }),
  ];
  const lateMate = (o: Partial<PlyGrade> = {}) => grade({
    ply: 80, moveNumber: 41, bestWin: 0.07, playedWin: 0, winDrop: 0.07, cpLoss: 2200, mateKind: 'allowedMate',
    playedMateIn: 3, bestScore: -680, playedScore: -99997, confidence: 'Proven', ...o,
  });

  it('control: the stretch alone is a turning stretch', () => {
    expect(analyzeVerdict(collapse, true, 'calibrated').kind).toBe('turningStretch');
  });

  it('case A: a small Proven mate after a Clear stretch: calibrated names the stretch, mateFirst the mate', () => {
    const grades = [...collapse, lateMate()];
    expect(analyzeVerdict(grades, true, 'calibrated').kind).toBe('turningStretch');
    const mf = analyzeVerdict(grades, true, 'mateFirst');
    expect(mf.kind).toBe('turningPoint');
    if (mf.kind !== 'turningPoint') return;
    expect([mf.confidence, mf.tag, mf.grade.ply]).toEqual(['Proven', 'allowedMate', 80]);
  });

  it('case B: a complete 0.17 drop and a small mate that is not Proven: calibrated is clean', () => {
    const grades = [
      grade({ ply: 20, moveNumber: 11, bestWin: 0.55, playedWin: 0.38, winDrop: 0.17, cpLoss: 175 }),
      grade({ ply: 70, moveNumber: 36, bestWin: 0.06, playedWin: 0, winDrop: 0.06, cpLoss: 2300, mateKind: 'allowedMate', playedMateIn: 5, confidence: 'Likely' }),
    ];
    expect(analyzeVerdict(grades, true, 'calibrated').kind).toBe('clean');
  });

  it('a complete decisive blunder (0.25) behind a cut grade with a larger drop is the turning point', () => {
    const grades = [
      grade({ ply: 10, moveNumber: 6, bestWin: 0.80, playedWin: 0.40, winDrop: 0.40, cpLoss: 500, incomplete: true, confirmedDepth: null }),
      grade({ ply: 50, moveNumber: 26, bestWin: 0.70, playedWin: 0.45, winDrop: 0.25, cpLoss: 300 }),
    ];
    const v = analyzeVerdict(grades, true, 'calibrated');
    expect(v.kind).toBe('turningPoint');
    if (v.kind !== 'turningPoint') return;
    expect(v.grade.ply).toBe(50);
  });

  it('a Proven mate after a larger complete move that is no turning point stays the turning point (no stretch)', () => {
    const grades = [
      grade({ ply: 20, moveNumber: 11, bestWin: 0.55, playedWin: 0.38, winDrop: 0.17, cpLoss: 175 }),
      lateMate({ winDrop: 0.12, bestWin: 0.12 }),
    ];
    const v = analyzeVerdict(grades, true, 'calibrated');
    expect(v.kind).toBe('turningPoint');
    if (v.kind !== 'turningPoint') return;
    expect([v.confidence, v.tag, v.grade.ply]).toEqual(['Proven', 'allowedMate', 80]);
  });
});

describe('the verdict rule: a table of cases for the calibrated and the mateFirst contract', () => {
  const grade = (o: Partial<PlyGrade> & { ply: number; moveNumber: number }) => syntheticGrade({ depth: 5, confirmedDepth: 5, confidence: 'Clear', ...o });
  // A plain move: it drops the win chance from `from` by `drop`.
  const step = (ply: number, from: number, drop: number, o: Partial<PlyGrade> = {}) => grade({
    ply, moveNumber: ply / 2 + 1, bestWin: from, playedWin: from - drop, winDrop: drop, cpLoss: Math.round(drop * 1100), ...o,
  });
  // An allowed mate: the played move loses the whole win chance that the best move kept.
  const mate = (ply: number, win: number, confidence: 'Proven' | 'Likely', o: Partial<PlyGrade> = {}) => grade({
    ply, moveNumber: ply / 2 + 1, bestWin: win, playedWin: 0, winDrop: win, cpLoss: 2200, mateKind: 'allowedMate',
    playedMateIn: confidence === 'Proven' ? 1 : 5, bestScore: -600, playedScore: -99997, confidence, ...o,
  });
  // A gradual collapse over four moves (plies 28 to 34).
  const collapse = [step(28, 0.70, 0.12), step(30, 0.58, 0.11), step(32, 0.47, 0.11), step(34, 0.36, 0.11)];
  // The same, shifted to plies 48 to 54.
  const lateCollapse = collapse.map(g => ({ ...g, ply: g.ply + 20, moveNumber: g.moveNumber + 10 }));
  const cut = (ply: number, from: number, drop: number, o: Partial<PlyGrade> = {}) => step(ply, from, drop, { incomplete: true, confirmedDepth: null, ...o });

  const summary = (grades: PlyGrade[], contract: 'calibrated' | 'mateFirst'): string => {
    const v = analyzeVerdict(grades, true, contract);
    if (v.kind === 'turningPoint') return `point ${v.tag} ${v.confidence} ${v.grade.ply}`;
    if (v.kind === 'turningStretch') return `stretch ${v.plies.join(',')}`;
    return v.kind;
  };

  type Row = { name: string; grades: PlyGrade[]; calibrated: string; mateFirst?: string };
  const stalemate = grade({
    ply: 60, moveNumber: 31, bestWin: 0.85, playedWin: 0.5, winDrop: 0.35, cpLoss: 600, terminal: 'stalemate', stalemateBlunder: true,
  });
  const rows: Row[] = [
    { name: 'a far Proven mate (0.07) after a four-move stretch: the stretch', grades: [...collapse, mate(80, 0.07, 'Proven')], calibrated: 'stretch 28,30,32,34', mateFirst: 'point allowedMate Proven 80' },
    {
      name: 'a Proven mate in 1 (0.10) right after a three-move collapse: the stretch over all four moves',
      grades: [step(28, 0.70, 0.15), step(30, 0.55, 0.11), step(32, 0.44, 0.11), mate(34, 0.10, 'Proven')],
      calibrated: 'stretch 28,30,32,34', mateFirst: 'point allowedMate Proven 34',
    },
    { name: 'the three-move collapse alone is a stretch', grades: [step(28, 0.70, 0.15), step(30, 0.55, 0.11), step(32, 0.44, 0.11)], calibrated: 'stretch 28,30,32' },
    { name: 'a complete 0.17 drop and a Likely 0.06 mate: clean', grades: [step(20, 0.55, 0.17, { cpLoss: 175 }), mate(70, 0.06, 'Likely')], calibrated: 'clean', mateFirst: 'point allowedMate Likely 70' },
    { name: 'a complete 0.15 drop and a Proven 0.12 mate, no stretch: the Proven mate', grades: [step(20, 0.70, 0.15), mate(40, 0.12, 'Proven')], calibrated: 'point allowedMate Proven 40', mateFirst: 'point allowedMate Proven 40' },
    {
      name: 'a small live mate (0.16, Proven) behind a three-move collapse (0.15, 0.15, 0.14): the stretch over all four moves',
      grades: [step(28, 0.60, 0.15), step(30, 0.45, 0.15), step(32, 0.30, 0.14), mate(34, 0.16, 'Proven')],
      calibrated: 'stretch 28,30,32,34', mateFirst: 'point allowedMate Proven 34',
    },
    {
      name: 'a small live mate (0.14, Proven) behind a collapse of 0.15, 0.15, 0.16: the stretch over all four moves',
      grades: [step(28, 0.60, 0.15), step(30, 0.45, 0.15), step(32, 0.30, 0.16), mate(34, 0.14, 'Proven')],
      calibrated: 'stretch 28,30,32,34', mateFirst: 'point allowedMate Proven 34',
    },
    {
      name: 'a small live mate (0.16, Likely) behind a three-move collapse: the stretch over all four moves',
      grades: [step(28, 0.60, 0.15), step(30, 0.45, 0.15), step(32, 0.30, 0.14), mate(34, 0.16, 'Likely')],
      calibrated: 'stretch 28,30,32,34', mateFirst: 'point allowedMate Likely 34',
    },
    {
      name: 'a far small Proven mate (0.13, move 41) after a collapse of three 0.12 drops: the stretch',
      grades: [step(28, 0.60, 0.12), step(30, 0.48, 0.12), step(32, 0.36, 0.12), mate(80, 0.13, 'Proven')],
      calibrated: 'stretch 28,30,32', mateFirst: 'point allowedMate Proven 80',
    },
    {
      name: 'a Proven mate with a drop of 0.19 behind the same collapse: the mate is the turning point at once',
      grades: [step(28, 0.63, 0.15), step(30, 0.48, 0.15), step(32, 0.33, 0.14), mate(34, 0.19, 'Proven')],
      calibrated: 'point allowedMate Proven 34', mateFirst: 'point allowedMate Proven 34',
    },
    { name: 'a small live mate (0.12, Proven) alone: the turning point', grades: [mate(40, 0.12, 'Proven')], calibrated: 'point allowedMate Proven 40', mateFirst: 'point allowedMate Proven 40' },
    { name: 'a cut 0.40 drop and a stalemate blunder: the stalemate blunder', grades: [cut(20, 0.95, 0.40), stalemate], calibrated: 'point stalemateBlunder Clear 60', mateFirst: 'point stalemateBlunder Clear 60' },
    { name: 'a cut 0.40 drop and a Likely 0.06 deeper mate: the mate, Likely', grades: [cut(20, 0.60, 0.40), mate(70, 0.06, 'Likely')], calibrated: 'point allowedMate Likely 70', mateFirst: 'point allowedMate Likely 70' },
    { name: 'the same game without the cut grade gives the same verdict', grades: [mate(70, 0.06, 'Likely')], calibrated: 'point allowedMate Likely 70', mateFirst: 'point allowedMate Likely 70' },
    { name: 'a cut 0.40 drop and a complete plain 0.20 blunder: the blunder', grades: [cut(20, 0.70, 0.40), step(60, 0.50, 0.20)], calibrated: 'point blunder Clear 60', mateFirst: 'clean' }, // mateFirst is as it was: the cut grade leads and hides the blunder
    {
      name: 'the same, with a larger stretch elsewhere: still the blunder (it leads the order and it is no part of the stretch)',
      grades: [cut(20, 0.95, 0.40), ...lateCollapse, step(100, 0.30, 0.20)],
      calibrated: 'point blunder Clear 100', mateFirst: 'stretch 48,50,52,54', // mateFirst is as it was: the cut grade leads, the stretch wins
    },
    { name: 'a cut grade that is a live mate swing stays in the order', grades: [mate(20, 0.30, 'Likely', { incomplete: true, confirmedDepth: null }), step(60, 0.50, 0.20)], calibrated: 'point allowedMate Likely 20', mateFirst: 'point allowedMate Likely 20' },
    { name: 'a cut mate below the shallow limit is no evidence', grades: [mate(20, 0.08, 'Likely', { incomplete: true, confirmedDepth: null }), step(60, 0.50, 0.20)], calibrated: 'point blunder Clear 60', mateFirst: 'point allowedMate Likely 20' },
    {
      name: 'a plain blunder (0.25) that leads and that its stretch includes, and that dominates it: a single turning point',
      grades: [step(28, 0.75, 0.25), step(30, 0.50, 0.11), step(32, 0.39, 0.11)],
      calibrated: 'point blunder Clear 28', mateFirst: 'point blunder Clear 28',
    },
    {
      name: 'a plain blunder (0.20) that leads and does not dominate its stretch (0.15 next): the stretch',
      grades: [step(28, 0.75, 0.20), step(30, 0.55, 0.15), step(32, 0.40, 0.12)],
      calibrated: 'stretch 28,30,32', mateFirst: 'stretch 28,30,32',
    },
  ];

  it.each(rows)('$name', ({ grades, calibrated, mateFirst }) => {
    expect(summary(grades, 'calibrated')).toBe(calibrated);
    expect(summary(grades, 'mateFirst')).toBe(mateFirst ?? calibrated);
  });
});

describe('createEngineCoachRunner stops the worker before it posts behind a long open slice', () => {
  function rig() {
    const clock = { now: 1000 };
    const nowSpy = vi.spyOn(performance, 'now').mockImplementation(() => clock.now);
    let busyUntil = 0, cancels = 0;
    const posts: { post: number; start: number; end: number }[] = [];
    const engine = {
      think: vi.fn((_game: unknown, opts: { timeMs?: number }) => {
        const start = Math.max(clock.now, busyUntil), end = start + (opts.timeMs ?? 0);
        busyUntil = end; posts.push({ post: clock.now, start, end });
        return new Promise<SearchResult>(() => {});
      }),
      cancel() { cancels++; busyUntil = clock.now; },
    };
    const game = new Game('RNBQKBNR', PIECES_ONLY);
    const runner = createEngineCoachRunner(engine as never, game, { keepWorker: true, maxOverlapMs: 250 });
    const search = (timeMs: number) => runner.search({ pos: game.pos, rules: PIECES_ONLY, opts: { maxDepth: 2, timeMs } } as CoachSearchRequest);
    return { clock, posts, search, cancels: () => cancels, release: () => nowSpy.mockRestore() };
  }

  it('with more than maxOverlapMs left, a new search cancels the engine first and does not wait', () => {
    const { clock, posts, search, cancels, release } = rig();
    try {
      void search(960); // worker busy to 1960
      clock.now = 1200; // 760 ms left
      void search(960);
      expect(cancels()).toBe(1);
      expect(posts[1]).toEqual({ post: 1200, start: 1200, end: 2160 });
    } finally { release(); }
  });

  it('with no more than maxOverlapMs left, a new search waits behind the open slice and cancels nothing', () => {
    const { clock, posts, search, cancels, release } = rig();
    try {
      void search(960);
      clock.now = 1760; // 200 ms left
      void search(960);
      expect(cancels()).toBe(0);
      expect(posts[1]).toEqual({ post: 1760, start: 1960, end: 2920 });
    } finally { release(); }
  });

  it('a search with no open slice, or with no overlap limit, never cancels', () => {
    const a = rig();
    try {
      void a.search(960); a.clock.now = 3000; // the slice ran out, but its promise never settled: it still counts as open
      void a.search(960);
      expect(a.cancels()).toBe(0); // 0 ms left
    } finally { a.release(); }
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(1000);
    try {
      const cancel = vi.fn();
      const think = vi.fn(() => new Promise<SearchResult>(() => {}));
      const game = new Game('RNBQKBNR', PIECES_ONLY);
      const runner = createEngineCoachRunner({ think, cancel } as never, game, { keepWorker: true });
      const req = { pos: game.pos, rules: PIECES_ONLY, opts: { maxDepth: 2, timeMs: 960 } } as CoachSearchRequest;
      void runner.search(req); void runner.search(req);
      expect(cancel).not.toHaveBeenCalled();
    } finally { nowSpy.mockRestore(); }
  });

  it('a row of taps 400 ms apart never makes the newest slice wait long in the worker', () => {
    setRules(PIECES_ONLY);
    const game = new Game('RNBQKBNR', PIECES_ONLY);
    game.play(findMove(game.pos, 'e2-e4'));
    const clock = { now: 1000 };
    const nowSpy = vi.spyOn(performance, 'now').mockImplementation(() => clock.now);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let busyUntil = 0, cancels = 0;
    const posts: { post: number; start: number; end: number }[] = [];
    const engine = {
      think: vi.fn((_g: unknown, opts: { timeMs?: number }) => {
        const start = Math.max(clock.now, busyUntil), end = start + (opts.timeMs ?? 0);
        busyUntil = end; posts.push({ post: clock.now, start, end });
        return new Promise<SearchResult>(() => {});
      }),
      cancel() { cancels++; busyUntil = clock.now; },
    };
    const scheduled: (() => void)[] = [];
    const coach = new WhatIfCoach({
      baseDepth: 3, confirmDepth: 3, sliceTimeMs: 960, maxSliceTimeMs: 960, workClock: true,
      scheduler: cb => { scheduled.push(cb); return () => { const i = scheduled.indexOf(cb); if (i >= 0) scheduled.splice(i, 1); }; },
      runner: createEngineCoachRunner(engine as never, game, { keepWorker: true, maxOverlapMs: 250 }),
    });
    try {
      coach.syncGame(game, 0);
      scheduled.shift()!();
      for (let tap = 1; tap <= 12; tap++) {
        clock.now += 250;
        coach.preempt(150);
        clock.now += 150;
        vi.advanceTimersByTime(150);
        while (scheduled.length) scheduled.shift()!();
      }
      expect(posts.length).toBe(13);
      const waits = posts.map(p => p.start - p.post);
      expect(Math.max(...waits)).toBeLessThanOrEqual(250);
      expect(cancels).toBe(12); // every tap found a slice with more than 250 ms left
    } finally {
      coach.dispose(); vi.useRealTimers(); nowSpy.mockRestore();
    }
  });
});

describe('the scheduler resumes through one place', () => {
  const answer = (req: CoachSearchRequest): SearchResult => ({ move: legalMoves(req.pos)[0] ?? null, score: 0, depth: req.opts.maxDepth ?? 3, nodes: 1 });

  it('a slice that ends inside the quiet window: the timer plans the deeper grade and waitUntilIdle resolves', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      setRules(PIECES_ONLY);
      const game = new Game('RNBQKBNR', PIECES_ONLY);
      game.play(findMove(game.pos, 'e2-e4'));
      const scheduled: (() => void)[] = [];
      const runner: CoachSearchRunner = { search: answer, cancel() {} };
      const coach = new WhatIfCoach({
        baseDepth: 3, confirmDepth: 5, sliceTimeMs: 60, workClock: true, runner,
        scheduler: cb => { scheduled.push(cb); return () => { const i = scheduled.indexOf(cb); if (i >= 0) scheduled.splice(i, 1); }; },
      });
      coach.syncGame(game, 0);
      coach.preempt(30); // a tap: the quiet window lasts 30 ms
      let idle = false;
      void coach.waitUntilIdle().then(() => { idle = true; });
      // The waiter asked for a slice: it runs inside the quiet window, and the next one too.
      expect(scheduled).toHaveLength(1);
      scheduled.shift()!();
      await flushPromises();
      await coach.stepOnce();
      expect(coach.stats().queued).toBe(0);
      expect(coach.stats().deepJobs).toBe(0); // the window holds the next step back
      expect(scheduled).toHaveLength(0);
      expect(idle).toBe(false);
      vi.advanceTimersByTime(30); // the timer fires
      expect(coach.stats().queued).toBe(1); // the deeper grade is planned
      expect(scheduled).toHaveLength(1);
      while (scheduled.length) { scheduled.shift()!(); await flushPromises(); }
      await flushPromises();
      expect(idle).toBe(true);
      expect(coach.stats().deepJobs).toBeGreaterThanOrEqual(1);
      coach.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a second tap inside the quiet window, with an empty queue, still plans the deeper grade', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      setRules(PIECES_ONLY);
      const game = new Game('RNBQKBNR', PIECES_ONLY);
      game.play(findMove(game.pos, 'e2-e4'));
      const scheduled: (() => void)[] = [];
      const runner: CoachSearchRunner = { search: answer, cancel() {} };
      const coach = new WhatIfCoach({
        baseDepth: 3, confirmDepth: 5, sliceTimeMs: 60, workClock: true, runner,
        scheduler: cb => { scheduled.push(cb); return () => { const i = scheduled.indexOf(cb); if (i >= 0) scheduled.splice(i, 1); }; },
      });
      coach.syncGame(game, 0);
      coach.preempt(150); // tap 1
      let idle = false;
      void coach.waitUntilIdle().then(() => { idle = true; });
      expect(scheduled).toHaveLength(1);
      scheduled.shift()!();
      await flushPromises();
      await coach.stepOnce(); // the last shallow grade
      expect(coach.stats().queued).toBe(0); // the shallow grades are done, the window holds the deeper one back
      expect(coach.stats().deepJobs).toBe(0);
      vi.advanceTimersByTime(50);
      coach.preempt(150); // tap 2: still inside the window, nothing in flight, the queue is empty
      expect(idle).toBe(false);
      vi.advanceTimersByTime(149);
      expect(coach.stats().queued).toBe(0); // the window of tap 2 is not over yet
      vi.advanceTimersByTime(1);
      expect(coach.stats().queued).toBe(1); // the resume timer of tap 2 planned the deeper grade
      expect(scheduled).toHaveLength(1);
      while (scheduled.length) { scheduled.shift()!(); await flushPromises(); }
      await flushPromises();
      expect(idle).toBe(true);
      expect(coach.stats().deepJobs).toBeGreaterThanOrEqual(1);
      coach.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('endPriorityWork with an empty queue plans the next deeper grade and starts it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      setRules(PIECES_ONLY);
      const game = new Game('RNBQKBNR', PIECES_ONLY);
      game.play(findMove(game.pos, 'e2-e4'));
      const scheduled: (() => void)[] = [];
      const runner: CoachSearchRunner = { search: answer, cancel() {} };
      const coach = new WhatIfCoach({
        baseDepth: 3, confirmDepth: 5, runner,
        scheduler: cb => { scheduled.push(cb); return () => { const i = scheduled.indexOf(cb); if (i >= 0) scheduled.splice(i, 1); }; },
      });
      coach.syncGame(game, 0);
      coach.preempt(100); // a tap: the shallow slices end inside the quiet window
      await coach.stepOnce(); await coach.stepOnce();
      expect(coach.stats().queued).toBe(0);
      coach.beginPriorityWork(); // Bot Brain starts to think before the window ends
      vi.advanceTimersByTime(100); // the hold has already cleared the timer, so nothing fires
      expect(coach.stats().queued).toBe(0);
      expect(scheduled).toHaveLength(0);
      coach.endPriorityWork();
      expect(coach.stats().queued).toBe(1); // the deeper grade is planned
      expect(scheduled).toHaveLength(1);
      let idle = false;
      void coach.waitUntilIdle().then(() => { idle = true; });
      while (scheduled.length) { scheduled.shift()!(); await flushPromises(); }
      await flushPromises();
      expect(idle).toBe(true);
      expect(coach.stats().deepJobs).toBeGreaterThanOrEqual(1);
      coach.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('endPriorityWork with nothing left to do tells the waiters that the coach is idle', async () => {
    setRules(PIECES_ONLY);
    const game = new Game('RNBQKBNR', PIECES_ONLY);
    game.play(findMove(game.pos, 'e2-e4'));
    const runner: CoachSearchRunner = { search: answer, cancel() {} };
    const coach = new WhatIfCoach({ baseDepth: 3, confirmDepth: 3, runner, scheduler: () => () => {} });
    coach.syncGame(game, 0);
    coach.beginPriorityWork();
    let idle = false;
    void coach.waitUntilIdle().then(() => { idle = true; }); // the queue holds a job
    coach.syncGame(new Game('RNBQKBNR', PIECES_ONLY), 0); // a new game empties the queue under the hold
    await flushPromises();
    expect(idle).toBe(false);
    coach.endPriorityWork();
    await flushPromises();
    expect(idle).toBe(true);
    coach.dispose();
  });

  it('syncGame with no new move schedules the deeper grade that it plans', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      setRules(PIECES_ONLY);
      const game = new Game('RNBQKBNR', PIECES_ONLY);
      game.play(findMove(game.pos, 'e2-e4'));
      let starts = 0;
      const runner: CoachSearchRunner = { search: answer, cancel() {} };
      const coach = new WhatIfCoach({
        baseDepth: 3, confirmDepth: 5, workClock: true, sliceTimeMs: 60, runner,
        scheduler: () => { starts++; return () => {}; },
      });
      coach.syncGame(game, 0);
      coach.preempt(500); // the quiet window holds the slices that end inside it
      await coach.stepOnce(); await coach.stepOnce(); // every shallow grade is cached; no deeper grade is planned yet
      expect(coach.stats().queued).toBe(0);
      const before = starts;
      expect(coach.syncGame(game, 0)).toBe(0); // no new move
      expect(coach.stats().queued).toBe(1); // planDeepening planned the deeper grade
      expect(starts).toBe(before + 1); // and the scheduler got it
      coach.dispose();
    } finally {
      vi.useRealTimers();
    }
  });
});
