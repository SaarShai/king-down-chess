/**
 * Zero-wait background "What If?" coach and multi-move turning-stretch detector.
 *
 * Design principles:
 * 1. Background incremental grading: each committed player move enters a low-priority queue and is
 *    graded in budgeted micro-slices (`best` then `after`), immediately preemptable whenever the
 *    player interacts or Bot Brain thinks.
 * 2. Cached per-ply verdicts: keyed by rules, position, repetition history, played move and depth so
 *    end-of-game reveal reads straight from cache in < 100 ms (zero wait).
 * 3. Rule-exact terminals and history: stalemate, 50-move, insufficient material and 3-fold
 *    repetition always score 0 (never +1500), checkmate preserves exact mate-ply distance, and every
 *    search receives the game's prior repetition keys.
 * 4. Honest verdict taxonomy:
 *    - Proven forced-mate turning point (`allowedMate` / `missedMate`) or stalemate blunder
 *    - Clear / Likely single-move turning point
 *    - Multi-move turning stretch (gradual 2–4 move collapse where no single move dominates)
 *    - Clean game ("No decisive mistake", keeping quiet false alarms <= 5%)
 */
import { fnv1a } from '../gauntlet/rng';
import type { Engine, Game } from '../game';
import {
  type Color, type Move, type Position, type Status, makeMove, status,
} from '../rules/engine';
import { positionKey } from '../rules/position-key';
import { RULES, type Rules } from '../rules/rules';
import { toLan } from '../rules/setup';
import { useBrowserNet } from './browser-net';
import { captureEvalState, setDesignValue, setEvalParams } from './eval';
import { MATE_BOUND } from './feel';
import { MATE, type SearchOptions, type SearchResult, searchOwned } from './search';

/** Texel's fitted logistic slope per centipawn (`src/sim/gen.ts`: 0.667 * ln(10) / 400). */
export const TEXEL_K_SIG = (0.667 * Math.LN10) / 400;

/** Ordinary score clip for centipawn-loss reporting; mate scores sit above this and keep ply distance. */
export const COACH_CP_CLIP = 1500;

/** Default background grading and verdict thresholds. */
export const COACH_DEFAULTS = Object.freeze({
  baseDepth: 3,
  confirmDepthDelta: 2,
  sliceTimeMs: 60,
  sliceNodeBudget: 25_000,
  maxRevealMs: 80,
  maxCacheEntries: 512,
  /** Single-move turning point gates (calibrated for <= 5% false alarms on clean games). */
  singleWinDrop: 0.18,
  singleCpLoss: 180,
  /** Multi-move turning stretch (2–4 consecutive player moves) gates. */
  stretchMinMoves: 2,
  stretchMaxMoves: 4,
  stretchMinWinDrop: 0.20,
  stretchMinNetDrop: 0.16,
  stretchEndpointWinDrop: 0.05,
  stretchStepWinDrop: 0.06,
  stretchStepCpLoss: 65,
  /** If one move causes >= 72% of a window's drop, treat it as a single blunder rather than a stretch. */
  stretchMaxSingleShare: 0.72,
  /** Two adjacent blunders within 1.5x of each other form a stretch instead of picking one arbitrarily. */
  stretchDominanceRatio: 1.5,
  /** Minimum win chance before a stalemating move counts as throwing away a won game. */
  stalemateBlunderMinWin: 0.70,
});

export type CoachConfidence = 'Proven' | 'Clear' | 'Likely';
export type MateKind = 'allowedMate' | 'missedMate' | 'foundMate' | null;
export type TurningTag = 'allowedMate' | 'missedMate' | 'stalemateBlunder' | 'blunder';

/** One committed ply to grade. `history` holds position keys strictly BEFORE `pos`. */
export interface CoachPlyInput {
  ply: number;
  moveNumber: number;
  pos: Position;
  move: Move;
  lan: string;
  after: Position;
  rules: Rules;
  history: readonly number[];
}

export interface PlyGrade {
  cacheKey: string;
  ply: number;
  moveNumber: number;
  side: Color;
  lan: string;
  bestLan: string | null;
  bestMove: Move | null;
  depth: number;
  confirmedDepth: number | null;
  bestScore: number;
  playedScore: number;
  bestWin: number;
  playedWin: number;
  winDrop: number;
  cpLoss: number;
  mateKind: MateKind;
  bestMateIn: number | null;
  playedMateIn: number | null;
  terminal: Status | null;
  stalemateBlunder: boolean;
  incomplete: boolean;
  confidence: CoachConfidence;
}

export interface WinChancePoint {
  ply: number;
  moveNumber: number;
  side: Color;
  lan: string;
  beforeWin: number;
  afterWin: number;
  winDrop: number;
  cpLoss: number;
}

export interface TurningPointVerdict {
  kind: 'turningPoint';
  confidence: CoachConfidence;
  tag: TurningTag;
  grade: PlyGrade;
  headline: string;
  detail: string;
  timeline: WinChancePoint[];
}

export interface TurningStretchVerdict {
  kind: 'turningStretch';
  confidence: CoachConfidence;
  startMove: number;
  endMove: number;
  plies: number[];
  grades: PlyGrade[];
  worstGrade: PlyGrade;
  stretchWinDrop: number;
  netWinDrop: number;
  totalCpLoss: number;
  headline: string;
  detail: string;
  timeline: WinChancePoint[];
}

export interface CleanGameVerdict {
  kind: 'clean';
  confidence: CoachConfidence;
  headline: string;
  detail: string;
  timeline: WinChancePoint[];
}

export type CoachVerdict = TurningPointVerdict | TurningStretchVerdict | CleanGameVerdict;

export interface WhatIfReport {
  verdict: CoachVerdict;
  grades: PlyGrade[];
  totalPlayerPlies: number;
  gradedPlayerPlies: number;
  cacheHits: number;
  revealedInMs: number;
  complete: boolean;
}

export interface CoachSearchRequest {
  rules: Rules;
  pos: Position;
  opts: Omit<SearchOptions, 'rng'>;
  signal?: AbortSignal;
}

/**
 * Pluggable search runner for background slices. Defaults to an isolated synchronous `searchOwned`
 * call; browsers can supply a dedicated low-priority worker runner with immediate `cancel()`.
 */
export interface CoachSearchRunner {
  search(req: CoachSearchRequest): SearchResult | Promise<SearchResult>;
  cancel?(): void;
}

export type CoachScheduler = (cb: () => void) => () => void;

export interface GradePlyOptions {
  depth?: number;
  timeMs?: number;
  nodeBudget?: number;
  workClock?: boolean;
  runner?: CoachSearchRunner;
  owner?: object;
}

export interface WhatIfCoachOptions {
  baseDepth?: number;
  confirmDepth?: number;
  sliceTimeMs?: number;
  sliceNodeBudget?: number;
  maxRevealMs?: number;
  maxCacheEntries?: number;
  workClock?: boolean;
  runner?: CoachSearchRunner;
  scheduler?: CoachScheduler;
}

export interface CoachStats {
  queued: number;
  inFlight: boolean;
  priorityLocks: number;
  preemptCount: number;
  slicesRun: number;
  cacheSize: number;
  cacheHits: number;
  /** Confirms cut by the slice budget since the last `clearCache()`; their base grades stand. */
  confirmsCut: number;
}

// -----------------------------------------------------------------------------------------------
// Pure scoring, terminal evaluation, and win-chance curve

/** Convert a centipawn or mate score (mover frame) into win chance in [0, 1] via Texel's sigmoid. */
export function winChance(cp: number): number {
  if (cp >= MATE_BOUND) return 1;
  if (cp <= -MATE_BOUND) return 0;
  return 1 / (1 + Math.exp(-TEXEL_K_SIG * cp));
}

/** Plies to mate (0 on immediate checkmate), or null for a non-mate score. */
export function mateDistance(cp: number): number | null {
  if (Math.abs(cp) < MATE_BOUND) return null;
  return Math.max(0, MATE - Math.abs(cp));
}

/**
 * Effective centipawn scale: clips non-mate scores to ±COACH_CP_CLIP while keeping mate scores
 * strictly beyond the clip with 1-cp-per-ply resolution so mate distance is never erased.
 */
export function effectiveCp(cp: number): number {
  if (Math.abs(cp) >= MATE_BOUND) {
    return Math.sign(cp) * (COACH_CP_CLIP + (Math.abs(cp) - MATE_BOUND));
  }
  return Math.max(-COACH_CP_CLIP, Math.min(COACH_CP_CLIP, cp));
}

/** Execute `fn` under `rules` and restore global rules/design cleanly on exit. */
function withCoachRules<T>(rules: Rules, fn: () => T): T {
  const prior = { ...RULES };
  const priorEval = captureEvalState();
  try {
    Object.assign(RULES, rules);
    setDesignValue(rules.design);
    return fn();
  } finally {
    Object.assign(RULES, prior);
    setDesignValue(prior.design);
    setEvalParams(priorEval);
  }
}

/**
 * Rule-exact terminal score after `mover` plays to `after`, from `mover`'s frame, or null if play
 * goes on. Stalemate, 50-move, insufficient material and 3-fold repetition always return 0.
 */
export function terminalEval(
  after: Position,
  mover: Color,
  rules: Rules,
  seenBeforeAfter: readonly number[] = [],
): { score: number; status: Status } | null {
  return withCoachRules(rules, () => {
    const s = status(after);
    if (s === 'checkmate') {
      return { score: after.turn === mover ? -MATE : MATE, status: 'checkmate' };
    }
    if (s !== 'playing') {
      return { score: 0, status: s };
    }
    if (rules.threefold) {
      const key = positionKey(after);
      let priorHits = 0;
      for (let i = 0; i < seenBeforeAfter.length; i++) {
        if (seenBeforeAfter[i] === key) priorHits++;
      }
      if (priorHits >= 2) {
        return { score: 0, status: 'drawRepetition' };
      }
    }
    return null;
  });
}

/** Stable cache key for one ply grade, binding rules, board, repetition history, move and depth. */
export function coachCacheKey(
  rules: Rules,
  pos: Position,
  history: readonly number[],
  lan: string,
  depth: number,
): string {
  const key = withCoachRules(rules, () => positionKey(pos));
  const h1 = fnv1a(JSON.stringify([
    'whatif/v1', depth, key, pos.ply, pos.turn, pos.halfmove, lan, history,
    rules.kings, rules.hands, rules.piles, rules.threefold, rules.fiftyMove,
    rules.secondPlayerDoubleFirstTurn, rules.design ?? null,
  ]));
  const h2 = fnv1a(JSON.stringify([
    lan, key, pos.ply, history.length, rules.kings, rules.hands, depth,
  ]));
  return `${depth}:${key.toString(16)}:${h1.toString(16)}:${h2.toString(16)}`;
}

/** Extract committed ply inputs for `side` (or both sides when `side` is undefined) with exact history. */
export function extractGamePlies(game: Game, side?: Color): CoachPlyInput[] {
  const keys = game.history.map(h => game.context.positionKey(h.pos));
  const rules = structuredClone(game.rules);
  const plies: CoachPlyInput[] = [];
  let turnNumber = 1;
  for (let k = 0; k < game.history.length; k++) {
    const h = game.history[k];
    const after = game.history[k + 1]?.pos ?? game.pos;
    if (k > 0 && h.pos.turn !== game.history[k - 1].pos.turn && h.pos.turn === 0) turnNumber++;
    if (side === undefined || h.pos.turn === side) {
      plies.push({
        ply: k,
        moveNumber: h.pos.move ?? turnNumber,
        pos: structuredClone(h.pos),
        move: structuredClone(h.move),
        lan: h.lan,
        after: structuredClone(after),
        rules,
        history: keys.slice(0, k),
      });
    }
  }
  return plies;
}

/** Build a `CoachPlyInput` from a position and move directly (convenient for tests and custom loops). */
export function makePlyInput(
  pos: Position,
  move: Move,
  rules: Rules,
  history: readonly number[] = [],
  ply = pos.ply,
  moveNumber = pos.move ?? Math.floor(ply / 2) + 1,
): CoachPlyInput {
  const { lan, after } = withCoachRules(rules, () => ({
    lan: toLan(pos, move),
    after: makeMove(pos, move),
  }));
  return {
    ply,
    moveNumber,
    pos: structuredClone(pos),
    move: structuredClone(move),
    lan,
    after,
    rules: structuredClone(rules),
    history: [...history],
  };
}

function defaultSearch(owner: object, req: CoachSearchRequest): SearchResult {
  const priorEval = captureEvalState();
  try {
    useBrowserNet(); // the same net as the browser Bot
    return searchOwned(owner, req.rules, req.pos, req.opts);
  } finally {
    setEvalParams(priorEval);
  }
}

/**
 * Load the browser net on this thread now (the net parses its blob once), then restore the evaluation state, so the
 * first page-thread grade of a reveal does not pay that load inside its time budget.
 */
export function warmCoachSearch(): void {
  const priorEval = captureEvalState();
  try {
    useBrowserNet();
  } finally {
    setEvalParams(priorEval);
  }
}

function buildPlyGrade(
  step: CoachPlyInput,
  depth: number,
  bestRes: SearchResult,
  playedScore: number,
  terminal: Status | null,
  afterIncomplete: boolean,
  confirmedDepth: number | null = null,
): PlyGrade {
  const bestScore = bestRes.score;
  const bestMove = bestRes.move ? structuredClone(bestRes.move) : null;
  const bestLan = bestMove ? withCoachRules(step.rules, () => toLan(step.pos, bestMove)) : null;
  const bestWin = winChance(bestScore);
  const playedWin = winChance(playedScore);
  const winDrop = Math.max(0, bestWin - playedWin);
  const cpLoss = Math.max(0, effectiveCp(bestScore) - effectiveCp(playedScore));
  const bestMateIn = mateDistance(bestScore);
  const playedMateIn = mateDistance(playedScore);
  const mateKind: MateKind =
    playedScore <= -MATE_BOUND && bestScore > -MATE_BOUND ? 'allowedMate'
      : bestScore >= MATE_BOUND && playedScore < MATE_BOUND ? 'missedMate'
        : bestScore >= MATE_BOUND && playedScore >= MATE_BOUND ? 'foundMate'
          : null;
  const stalemateBlunder = terminal === 'stalemate' && bestWin >= COACH_DEFAULTS.stalemateBlunderMinWin;
  const incomplete = !!bestRes.incomplete || afterIncomplete;

  // Proven: exact forced-mate / immediate terminal proof, or confirmed mate at deeper depth.
  // A cut confirm never counts (commitJob discards it first; this guard keeps the rule local).
  const provenMate =
    (mateKind === 'allowedMate' || mateKind === 'missedMate') &&
    (terminal === 'checkmate' ||
      terminal === 'stalemate' ||
      (bestMateIn !== null && bestMateIn <= depth) ||
      (playedMateIn !== null && playedMateIn <= depth) ||
      (confirmedDepth !== null && !incomplete));
  const confidence: CoachConfidence =
    provenMate ? 'Proven'
      : confirmedDepth !== null || stalemateBlunder ? 'Clear'
        : 'Likely';

  return {
    cacheKey: coachCacheKey(step.rules, step.pos, step.history, step.lan, depth),
    ply: step.ply,
    moveNumber: step.moveNumber,
    side: step.pos.turn,
    lan: step.lan,
    bestLan,
    bestMove,
    depth,
    confirmedDepth,
    bestScore,
    playedScore,
    bestWin,
    playedWin,
    winDrop,
    cpLoss,
    mateKind,
    bestMateIn,
    playedMateIn,
    terminal,
    stalemateBlunder,
    incomplete,
    confidence,
  };
}

/** Grade a single committed ply synchronously with full repetition history and rule-exact terminals. */
export function gradePly(step: CoachPlyInput, opts: GradePlyOptions = {}): PlyGrade {
  const depth = opts.depth ?? COACH_DEFAULTS.baseDepth;
  const owner = opts.owner ?? {};
  const deadline = opts.timeMs !== undefined ? performance.now() + opts.timeMs : Infinity;
  const run = (pos: Position, searchOpts: Omit<SearchOptions, 'rng'>): SearchResult => {
    const res = opts.runner
      ? opts.runner.search({ rules: step.rules, pos, opts: searchOpts })
      : defaultSearch(owner, { rules: step.rules, pos, opts: searchOpts });
    if (res instanceof Promise) {
      throw new Error('gradePly requires a synchronous runner; use WhatIfCoach for async runners');
    }
    return res;
  };
  const baseOpts = (maxDepth: number, history: readonly number[], sliceMs?: number): Omit<SearchOptions, 'rng'> => ({
    maxDepth,
    ...(sliceMs !== undefined ? { timeMs: sliceMs } : {}),
    ...(opts.nodeBudget !== undefined ? { nodeBudget: opts.nodeBudget } : {}),
    ...(opts.workClock !== undefined ? { workClock: opts.workClock } : {}),
    history: [...history],
  });

  const posKey = withCoachRules(step.rules, () => positionKey(step.pos));
  const seenAfter = [...step.history, posKey];
  const bestBudget = opts.timeMs !== undefined ? Math.max(4, Math.floor(opts.timeMs * 0.55)) : undefined;
  const bestRes = run(step.pos, baseOpts(depth, step.history, bestBudget));
  const bestLan = bestRes.move ? withCoachRules(step.rules, () => toLan(step.pos, bestRes.move!)) : null;

  const term = terminalEval(step.after, step.pos.turn, step.rules, seenAfter);
  if (term) {
    return buildPlyGrade(step, depth, bestRes, term.score, term.status, false);
  }
  if (bestLan === step.lan) {
    return buildPlyGrade(step, depth, bestRes, bestRes.score, null, false);
  }
  const changesTurn = step.after.turn !== step.pos.turn;
  const afterDepth = Math.max(1, changesTurn ? depth - 1 : depth);
  const afterBudget = opts.timeMs !== undefined ? Math.max(4, Math.floor(deadline - performance.now())) : undefined;
  const afterRes = run(step.after, baseOpts(afterDepth, seenAfter, afterBudget));
  const playedScore = changesTurn ? -afterRes.score : afterRes.score;
  return buildPlyGrade(step, depth, bestRes, playedScore, null, !!afterRes.incomplete);
}

/**
 * Re-grade one candidate ply at a deeper confirmation depth (`confirmDepth = baseDepth + 2`).
 * Upgrades confidence to `Proven` (confirmed forced mate) or `Clear` (confirmed significant loss).
 * A deeper search cut by its budget is no evidence: the base grade is returned unchanged.
 */
export function confirmPlyGrade(
  step: CoachPlyInput,
  base: PlyGrade,
  confirmDepth = base.depth + COACH_DEFAULTS.confirmDepthDelta,
  opts: Omit<GradePlyOptions, 'depth'> = {},
): PlyGrade {
  const deeper = gradePly(step, { ...opts, depth: confirmDepth });
  if (deeper.incomplete) return base;
  const bothMate =
    (base.mateKind === 'allowedMate' || base.mateKind === 'missedMate') &&
    (deeper.mateKind === 'allowedMate' || deeper.mateKind === 'missedMate');
  const bothDrop = base.winDrop >= 0.14 && deeper.winDrop >= 0.14;
  const confidence: CoachConfidence =
    bothMate || deeper.confidence === 'Proven' ? 'Proven'
      : bothDrop || deeper.stalemateBlunder ? 'Clear'
        : 'Likely';
  return {
    ...deeper,
    cacheKey: base.cacheKey,
    confirmedDepth: confirmDepth,
    confidence,
  };
}

// -----------------------------------------------------------------------------------------------
// Single-move turning point, multi-move turning stretch, and honest clean-game verdict

interface StretchCandidate {
  startIdx: number;
  endIdx: number;
  grades: PlyGrade[];
  worstGrade: PlyGrade;
  secondGrade: PlyGrade;
  stretchWinDrop: number;
  netWinDrop: number;
  totalCpLoss: number;
  maxSingleShare: number;
}

function findBestStretch(sorted: readonly PlyGrade[]): StretchCandidate | null {
  const n = sorted.length;
  let best: StretchCandidate | null = null;
  for (let i = 0; i < n; i++) {
    if (sorted[i].winDrop < COACH_DEFAULTS.stretchEndpointWinDrop) continue;
    for (let len = COACH_DEFAULTS.stretchMinMoves; len <= COACH_DEFAULTS.stretchMaxMoves && i + len <= n; len++) {
      const j = i + len - 1;
      if (sorted[j].winDrop < COACH_DEFAULTS.stretchEndpointWinDrop) continue;
      // Require consecutive player turns (allow at most 1 ply gap for multi-action turns, never unrelated phases).
      let contiguous = true;
      for (let k = i + 1; k <= j; k++) {
        if (sorted[k].moveNumber - sorted[k - 1].moveNumber > 2) { contiguous = false; break; }
      }
      if (!contiguous) continue;

      const slice = sorted.slice(i, j + 1);
      let realMistakes = 0;
      let stretchWinDrop = 0;
      let totalCpLoss = 0;
      let worst = slice[0];
      let second = slice[1];
      if (second.winDrop > worst.winDrop) [worst, second] = [second, worst];

      for (let k = 0; k < slice.length; k++) {
        const g = slice[k];
        stretchWinDrop += g.winDrop;
        totalCpLoss += g.cpLoss;
        if (!g.incomplete && g.winDrop >= COACH_DEFAULTS.stretchStepWinDrop && g.cpLoss >= COACH_DEFAULTS.stretchStepCpLoss) {
          realMistakes++;
        }
        if (k >= 2) {
          if (g.winDrop > worst.winDrop) { second = worst; worst = g; }
          else if (g.winDrop > second.winDrop) { second = g; }
        }
      }
      if (realMistakes < 2) continue;
      const netWinDrop = Math.max(0, slice[0].bestWin - slice[slice.length - 1].playedWin);
      if (stretchWinDrop < COACH_DEFAULTS.stretchMinWinDrop || netWinDrop < COACH_DEFAULTS.stretchMinNetDrop) continue;
      const maxSingleShare = stretchWinDrop > 0 ? worst.winDrop / stretchWinDrop : 1;
      if (maxSingleShare >= COACH_DEFAULTS.stretchMaxSingleShare) continue;

      const cand: StretchCandidate = {
        startIdx: i,
        endIdx: j,
        grades: slice,
        worstGrade: worst,
        secondGrade: second,
        stretchWinDrop,
        netWinDrop,
        totalCpLoss,
        maxSingleShare,
      };
      if (
        !best ||
        cand.stretchWinDrop > best.stretchWinDrop + 1e-6 ||
        (Math.abs(cand.stretchWinDrop - best.stretchWinDrop) <= 1e-6 && cand.grades.length < best.grades.length)
      ) {
        best = cand;
      }
    }
  }
  return best;
}

function isDecisiveSingleBlunder(g: PlyGrade): boolean {
  if (g.mateKind === 'allowedMate' || g.mateKind === 'missedMate') return true;
  if (g.stalemateBlunder) return true;
  if (g.incomplete) return false;
  return g.winDrop >= COACH_DEFAULTS.singleWinDrop && g.cpLoss >= COACH_DEFAULTS.singleCpLoss;
}

function mateRank(g: PlyGrade): number {
  return g.mateKind === 'allowedMate' ? 2 : g.mateKind === 'missedMate' ? 1 : 0;
}

function compareSeverity(a: PlyGrade, b: PlyGrade): number {
  const m = mateRank(b) - mateRank(a);
  if (m !== 0) return m;
  if (a.stalemateBlunder !== b.stalemateBlunder) return b.stalemateBlunder ? 1 : -1;
  if (Math.abs(b.winDrop - a.winDrop) > 1e-6) return b.winDrop - a.winDrop;
  if (b.cpLoss !== a.cpLoss) return b.cpLoss - a.cpLoss;
  return a.ply - b.ply;
}

function pct(x: number): string {
  return `${Math.round(x * 100)}%`;
}

function turningPointCopy(g: PlyGrade): { tag: TurningTag; headline: string; detail: string } {
  const better = g.bestLan ? ` Better was ${g.bestLan}.` : '';
  if (g.stalemateBlunder) {
    return {
      tag: 'stalemateBlunder',
      headline: `Stalemate on move ${g.moveNumber} (${g.lan})`,
      detail: `Threw away a winning position into a draw (${pct(g.bestWin)} to 50%).${better}`,
    };
  }
  if (g.mateKind === 'allowedMate') {
    return {
      tag: 'allowedMate',
      headline: `Allowed forced mate on move ${g.moveNumber} (${g.lan})`,
      detail: `Win chance fell from ${pct(g.bestWin)} to 0%.${better}`,
    };
  }
  if (g.mateKind === 'missedMate') {
    return {
      tag: 'missedMate',
      headline: `Missed forced mate on move ${g.moveNumber} (${g.lan})`,
      detail: `Win chance fell from 100% to ${pct(g.playedWin)}.${better}`,
    };
  }
  return {
    tag: 'blunder',
    headline: `Turning point on move ${g.moveNumber} (${g.lan})`,
    detail: `Win chance dropped ${Math.round(g.winDrop * 100)} points (${pct(g.bestWin)} to ${pct(g.playedWin)}).${better}`,
  };
}

/**
 * Analyze one side's graded moves into an honest verdict: Proven/Clear single-move turning point,
 * multi-move Turning Stretch, or Clean game ("No decisive mistake").
 */
export function analyzeVerdict(grades: readonly PlyGrade[], allMovesGraded = true): CoachVerdict {
  const sorted = [...grades].sort((a, b) => a.ply - b.ply);
  const timeline: WinChancePoint[] = sorted.map(g => ({
    ply: g.ply,
    moveNumber: g.moveNumber,
    side: g.side,
    lan: g.lan,
    beforeWin: g.bestWin,
    afterWin: g.playedWin,
    winDrop: g.winDrop,
    cpLoss: g.cpLoss,
  }));

  if (!sorted.length) {
    return {
      kind: 'clean',
      confidence: allMovesGraded ? 'Clear' : 'Likely',
      headline: 'No decisive mistake',
      detail: 'No player moves to review yet.',
      timeline,
    };
  }

  const bySeverity = [...sorted].sort(compareSeverity);
  const worst = bySeverity[0];
  const stretch = findBestStretch(sorted);

  // 1. Factual forced-mate or stalemate blunder always surfaces as a single turning point.
  if (worst.mateKind === 'allowedMate' || worst.mateKind === 'missedMate' || worst.stalemateBlunder) {
    const { tag, headline, detail } = turningPointCopy(worst);
    return {
      kind: 'turningPoint',
      confidence: worst.confidence,
      tag,
      grade: worst,
      headline,
      detail,
      timeline,
    };
  }

  // 2. Multi-move Turning Stretch: either a gradual collapse with no single >= 18pp blunder, or
  //    adjacent comparable mistakes where no single move dominates by 1.5x.
  const singleBlunder = isDecisiveSingleBlunder(worst);
  const stretchWins =
    stretch !== null &&
    (!singleBlunder ||
      (stretch.grades.includes(worst) &&
        worst.winDrop < COACH_DEFAULTS.stretchDominanceRatio * stretch.secondGrade.winDrop));

  if (stretchWins && stretch) {
    const startMove = stretch.grades[0].moveNumber;
    const endMove = stretch.grades[stretch.grades.length - 1].moveNumber;
    const confirmed = stretch.grades.some(g => g.confirmedDepth !== null);
    const label = startMove === endMove ? `move ${startMove}` : `moves ${startMove}–${endMove}`;
    return {
      kind: 'turningStretch',
      confidence: confirmed || stretch.netWinDrop >= 0.24 ? 'Clear' : 'Likely',
      startMove,
      endMove,
      plies: stretch.grades.map(g => g.ply),
      grades: stretch.grades,
      worstGrade: stretch.worstGrade,
      stretchWinDrop: stretch.stretchWinDrop,
      netWinDrop: stretch.netWinDrop,
      totalCpLoss: stretch.totalCpLoss,
      headline: `Turning stretch, ${label}`,
      detail: `Position slipped across ${stretch.grades.length} moves (${pct(stretch.grades[0].bestWin)} to ${pct(stretch.grades[stretch.grades.length - 1].playedWin)}).`,
      timeline,
    };
  }

  // 3. Single-move turning point.
  if (singleBlunder) {
    const { tag, headline, detail } = turningPointCopy(worst);
    const confidence: CoachConfidence =
      worst.confidence === 'Proven' ? 'Proven'
        : worst.confirmedDepth !== null || worst.winDrop >= 0.26 ? 'Clear'
          : 'Likely';
    return {
      kind: 'turningPoint',
      confidence,
      tag,
      grade: worst,
      headline,
      detail,
      timeline,
    };
  }

  // 4. Clean game: honest no-alarm verdict.
  return {
    kind: 'clean',
    confidence: allMovesGraded && sorted.every(g => !g.incomplete) ? 'Clear' : 'Likely',
    headline: 'No decisive mistake',
    detail: allMovesGraded ? 'Every move stayed within sound play.' : 'Not every move was graded.',
    timeline,
  };
}

// -----------------------------------------------------------------------------------------------
// Zero-wait background queue, budgeted micro-slices, preemption, and browser integration seam

interface PendingJob {
  kind: 'grade' | 'confirm';
  gameId: object | null;
  cacheKey: string;
  depth: number;
  step: CoachPlyInput;
  phase: 'best' | 'after';
  bestRes?: SearchResult;
  seenAfter?: number[];
  baseGrade?: PlyGrade;
}

function defaultScheduler(cb: () => void): () => void {
  const ric = (globalThis as { requestIdleCallback?: (fn: () => void, opts?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void });
  if (typeof ric.requestIdleCallback === 'function') {
    const id = ric.requestIdleCallback(cb, { timeout: 50 });
    return () => { ric.cancelIdleCallback?.(id); };
  }
  const timer = setTimeout(cb, 0);
  return () => clearTimeout(timer);
}

/**
 * Background low-priority "What If?" coach.
 *
 * Call `syncGame(game, viewerSide)` after each committed move; the coach drains one budgeted
 * micro-slice per idle tick and caches each verdict. Call `beginPriorityWork()` / `endPriorityWork()`
 * (or `preempt()`) whenever the player acts or Bot Brain starts thinking so background work yields
 * immediately. At game end, `reveal(game, viewerSide)` returns the full report from cache in < 100 ms.
 */
export class WhatIfCoach {
  private readonly baseDepth: number;
  private readonly confirmDepth: number;
  private readonly sliceTimeMs: number | undefined;
  private readonly sliceNodeBudget: number | undefined;
  private readonly maxRevealMs: number;
  private readonly maxCacheEntries: number;
  private readonly workClock: boolean;
  private readonly runner: CoachSearchRunner;
  private readonly scheduler: CoachScheduler;
  private readonly owner = {};

  private readonly cache = new Map<string, PlyGrade>();
  /** Base grades whose confirm was cut by the slice budget: keep the base grade and do not retry. */
  private readonly confirmCut = new Set<string>();
  private readonly queue: PendingJob[] = [];
  private activeGameId: object | null = null;
  private cancelScheduled: (() => void) | null = null;
  private resumeTimer: ReturnType<typeof setTimeout> | null = null;
  private inFlight: { job: PendingJob; abort: AbortController; token: number } | null = null;
  private priorityLocks = 0;
  private token = 0;
  private disposed = false;

  private preemptCount = 0;
  private slicesRun = 0;
  private cacheHits = 0;
  private idleResolvers: (() => void)[] = [];

  constructor(opts: WhatIfCoachOptions = {}) {
    this.baseDepth = opts.baseDepth ?? COACH_DEFAULTS.baseDepth;
    this.confirmDepth = opts.confirmDepth ?? this.baseDepth + COACH_DEFAULTS.confirmDepthDelta;
    this.sliceTimeMs = opts.sliceTimeMs;
    this.sliceNodeBudget = opts.sliceNodeBudget ?? (opts.sliceTimeMs === undefined ? COACH_DEFAULTS.sliceNodeBudget : undefined);
    this.maxRevealMs = opts.maxRevealMs ?? COACH_DEFAULTS.maxRevealMs;
    this.maxCacheEntries = opts.maxCacheEntries ?? COACH_DEFAULTS.maxCacheEntries;
    this.workClock = opts.workClock ?? false;
    this.runner = opts.runner ?? { search: req => defaultSearch(this.owner, req) };
    this.scheduler = opts.scheduler ?? defaultScheduler;
  }

  stats(): CoachStats {
    return {
      queued: this.queue.length,
      inFlight: this.inFlight !== null,
      priorityLocks: this.priorityLocks,
      preemptCount: this.preemptCount,
      slicesRun: this.slicesRun,
      cacheSize: this.cache.size,
      cacheHits: this.cacheHits,
      confirmsCut: this.confirmCut.size,
    };
  }

  getCached(step: CoachPlyInput, depth = this.baseDepth): PlyGrade | undefined {
    const key = coachCacheKey(step.rules, step.pos, step.history, step.lan, depth);
    const hit = this.cache.get(key);
    if (hit) {
      this.cacheHits++;
      // Touch for LRU ordering.
      this.cache.delete(key);
      this.cache.set(key, hit);
    }
    return hit;
  }

  private putCache(grade: PlyGrade): void {
    const key = grade.cacheKey;
    if (this.cache.has(key)) this.cache.delete(key);
    this.cache.set(key, grade);
    while (this.cache.size > this.maxCacheEntries) {
      const oldest = this.cache.keys().next().value;
      if (oldest === undefined) break;
      this.cache.delete(oldest);
    }
  }

  /** Queue one committed move for background low-priority grading (no-op if already cached or queued). */
  enqueue(step: CoachPlyInput, gameId: object | null = this.activeGameId): boolean {
    if (this.disposed) return false;
    const key = coachCacheKey(step.rules, step.pos, step.history, step.lan, this.baseDepth);
    if (this.cache.has(key)) return false;
    if (this.inFlight?.job.cacheKey === key && this.inFlight.job.kind === 'grade') return false;
    if (this.queue.some(j => j.cacheKey === key && j.kind === 'grade')) return false;
    this.queue.push({
      kind: 'grade',
      gameId,
      cacheKey: key,
      depth: this.baseDepth,
      step,
      phase: 'best',
    });
    this.scheduleNext();
    return true;
  }

  /** Sync with a live `Game`: drop stale jobs from previous games/undos and enqueue new player moves. */
  syncGame(game: Game, viewerSide?: Color): number {
    if (this.disposed) return 0;
    const id = game.identity;
    const plies = extractGamePlies(game, viewerSide);
    const validKeys = new Set(plies.map(s => coachCacheKey(s.rules, s.pos, s.history, s.lan, this.baseDepth)));

    if (this.activeGameId !== id) {
      this.activeGameId = id;
      this.abortInFlight(false);
      this.queue.length = 0;
    } else {
      // Remove jobs invalidated by Undo (no longer in game history).
      for (let i = this.queue.length - 1; i >= 0; i--) {
        if (!validKeys.has(this.queue[i].cacheKey)) this.queue.splice(i, 1);
      }
      if (this.inFlight && !validKeys.has(this.inFlight.job.cacheKey)) {
        this.abortInFlight(false);
      }
    }

    let added = 0;
    for (const step of plies) {
      if (this.enqueue(step, id)) added++;
    }
    this.maybeQueueConfirmation(plies, id);
    return added;
  }

  /**
   * Immediately preempt any scheduled or in-flight low-priority background work. Interrupted work
   * stays safely re-queued at the head (retaining any finished `best` micro-slice). When
   * `resumeAfterMs` is given and no priority lock is held, idle draining resumes after that quiet
   * debounce window.
   */
  preempt(resumeAfterMs?: number): void {
    this.preemptCount++;
    this.clearScheduled();
    this.abortInFlight(true);
    if (resumeAfterMs !== undefined && this.priorityLocks === 0 && !this.disposed && this.queue.length > 0) {
      this.resumeTimer = setTimeout(() => {
        this.resumeTimer = null;
        if (!this.disposed && this.priorityLocks === 0) this.scheduleNext();
      }, resumeAfterMs);
    }
  }

  /** Mark the start of high-priority foreground work (player move input or Bot Brain thinking). */
  beginPriorityWork(): void {
    this.priorityLocks++;
    this.preempt();
  }

  /** Mark the end of high-priority foreground work; resumes queued background grading once idle. */
  endPriorityWork(): void {
    if (this.priorityLocks > 0) this.priorityLocks--;
    if (this.priorityLocks === 0 && !this.disposed) {
      this.scheduleNext();
    }
  }

  /** Process one budgeted micro-slice synchronously/asynchronously (exposed for deterministic driving). */
  async stepOnce(): Promise<boolean> {
    if (this.disposed || this.priorityLocks > 0 || this.inFlight) return false;
    const job = this.queue.shift();
    if (!job) {
      this.notifyIdle();
      return false;
    }
    // Skip if already satisfied in cache.
    if (job.kind === 'grade' && this.cache.has(job.cacheKey)) {
      this.scheduleNext();
      return true;
    }
    if (job.kind === 'confirm') {
      const existing = this.cache.get(job.cacheKey);
      if (existing && existing.confirmedDepth !== null && existing.confirmedDepth >= job.depth) {
        this.scheduleNext();
        return true;
      }
    }

    const abort = new AbortController();
    const myToken = ++this.token;
    this.inFlight = { job, abort, token: myToken };
    const sliceOpts = (maxDepth: number, history: readonly number[]): Omit<SearchOptions, 'rng'> => ({
      maxDepth,
      ...(this.sliceTimeMs !== undefined ? { timeMs: this.sliceTimeMs } : {}),
      ...(this.sliceNodeBudget !== undefined ? { nodeBudget: this.sliceNodeBudget } : {}),
      ...(this.workClock ? { workClock: true } : {}),
      history: [...history],
    });

    try {
      const { step } = job;
      if (job.phase === 'best') {
        const posKey = withCoachRules(step.rules, () => positionKey(step.pos));
        job.seenAfter = [...step.history, posKey];
        const bestRes = await this.runner.search({
          rules: step.rules,
          pos: step.pos,
          opts: sliceOpts(job.depth, step.history),
          signal: abort.signal,
        });
        this.slicesRun++;
        if (this.isStale(myToken, abort)) return false;

        job.bestRes = bestRes;
        if (job.kind === 'confirm' && bestRes.incomplete) {
          // The confirm is already cut: its 'after' slice could not change the outcome (see commitJob).
          this.confirmCut.add(job.cacheKey);
          return true;
        }
        const bestLan = bestRes.move ? withCoachRules(step.rules, () => toLan(step.pos, bestRes.move!)) : null;
        const term = terminalEval(step.after, step.pos.turn, step.rules, job.seenAfter);
        if (term || bestLan === step.lan) {
          const playedScore = term ? term.score : bestRes.score;
          this.commitJob(job, bestRes, playedScore, term?.status ?? null, false);
        } else {
          // Yield after micro-slice 1 (`best`) and queue micro-slice 2 (`after`) at front.
          job.phase = 'after';
          this.queue.unshift(job);
        }
      } else {
        const changesTurn = step.after.turn !== step.pos.turn;
        const afterDepth = Math.max(1, changesTurn ? job.depth - 1 : job.depth);
        const afterRes = await this.runner.search({
          rules: step.rules,
          pos: step.after,
          opts: sliceOpts(afterDepth, job.seenAfter ?? step.history),
          signal: abort.signal,
        });
        this.slicesRun++;
        if (this.isStale(myToken, abort)) return false;

        const playedScore = changesTurn ? -afterRes.score : afterRes.score;
        this.commitJob(job, job.bestRes!, playedScore, null, !!afterRes.incomplete);
      }
    } catch {
      // Preempted or cancelled runner rejection: ignore if stale, otherwise drop cleanly.
      if (this.isStale(myToken, abort)) return false;
    } finally {
      if (this.inFlight?.token === myToken) this.inFlight = null;
      if (!this.disposed && this.priorityLocks === 0) {
        if (this.queue.length > 0) this.scheduleNext();
        else this.notifyIdle();
      }
    }
    return true;
  }

  /** Wait until all queued background slices finish (or priority work stops draining). */
  waitUntilIdle(): Promise<void> {
    if (!this.inFlight && this.queue.length === 0) return Promise.resolve();
    return new Promise(resolve => {
      this.idleResolvers.push(resolve);
      if (this.priorityLocks === 0) this.scheduleNext();
    });
  }

  /**
   * Zero-wait end-of-game reveal (`< 100 ms`). Reads every cached per-ply grade immediately and,
   * only if any tail ply is uncached, grades within `maxRevealMs` (default 80 ms) before returning.
   */
  reveal(game: Game, viewerSide?: Color, maxRevealMs = this.maxRevealMs): WhatIfReport {
    const t0 = performance.now();
    this.preempt();
    const plies = extractGamePlies(game, viewerSide);
    return this.revealPlies(plies, maxRevealMs, t0);
  }

  /** Zero-wait reveal over an explicit list of ply inputs. */
  revealPlies(plies: readonly CoachPlyInput[], maxRevealMs = this.maxRevealMs, startedAt = performance.now()): WhatIfReport {
    const grades: PlyGrade[] = [];
    const missing: CoachPlyInput[] = [];
    let hits = 0;

    for (const step of plies) {
      const hit = this.getCached(step, this.baseDepth);
      if (hit) {
        hits++;
        grades.push(hit);
      } else {
        missing.push(step);
      }
    }

    // Bounded catch-up strictly inside maxRevealMs so reveal never stalls the end-of-game sheet.
    const deadline = startedAt + Math.max(0, maxRevealMs);
    for (const step of missing) {
      const remaining = deadline - performance.now();
      if (remaining < 6) break;
      const g = gradePly(step, {
        depth: this.baseDepth,
        timeMs: Math.min(remaining, this.sliceTimeMs ?? remaining),
        nodeBudget: this.sliceNodeBudget,
        workClock: true,
        owner: this.owner,
      });
      this.putCache(g);
      grades.push(g);
    }

    grades.sort((a, b) => a.ply - b.ply);
    const complete = grades.length === plies.length;
    const verdict = analyzeVerdict(grades, complete);
    return {
      verdict,
      grades,
      totalPlayerPlies: plies.length,
      gradedPlayerPlies: grades.length,
      cacheHits: hits,
      revealedInMs: performance.now() - startedAt,
      complete,
    };
  }

  clearCache(): void {
    this.cache.clear();
    this.confirmCut.clear();
  }

  dispose(): void {
    this.disposed = true;
    this.clearScheduled();
    this.abortInFlight(false);
    this.queue.length = 0;
    this.notifyIdle();
  }

  private commitJob(
    job: PendingJob,
    bestRes: SearchResult,
    playedScore: number,
    terminal: Status | null,
    afterIncomplete: boolean,
  ): void {
    if (job.kind === 'confirm' && job.baseGrade) {
      const deeper = buildPlyGrade(job.step, job.depth, bestRes, playedScore, terminal, afterIncomplete, job.depth);
      // A confirm cut by the slice budget is no evidence. Keep the complete base grade (do not
      // silence it, never upgrade it to Proven) and do not retry it: a hard position would most
      // likely be cut again. A cut from a passing stall is not retried either; the base grade stands.
      if (deeper.incomplete) {
        this.confirmCut.add(job.cacheKey);
        return;
      }
      const bothMate =
        (job.baseGrade.mateKind === 'allowedMate' || job.baseGrade.mateKind === 'missedMate') &&
        (deeper.mateKind === 'allowedMate' || deeper.mateKind === 'missedMate');
      const bothDrop = job.baseGrade.winDrop >= 0.14 && deeper.winDrop >= 0.14;
      const confidence: CoachConfidence =
        bothMate || deeper.confidence === 'Proven' ? 'Proven'
          : bothDrop || deeper.stalemateBlunder ? 'Clear'
            : 'Likely';
      this.putCache({ ...deeper, cacheKey: job.cacheKey, confirmedDepth: job.depth, confidence });
      return;
    }
    const grade = buildPlyGrade(job.step, job.depth, bestRes, playedScore, terminal, afterIncomplete);
    this.putCache(grade);
    if (this.confirmDepth > this.baseDepth && isDecisiveSingleBlunder(grade) && !this.confirmCut.has(grade.cacheKey)) {
      const alreadyQueued =
        (this.inFlight?.job.cacheKey === grade.cacheKey && this.inFlight.job.kind === 'confirm') ||
        this.queue.some(j => j.cacheKey === grade.cacheKey && j.kind === 'confirm');
      if (!alreadyQueued) {
        this.queue.push({
          kind: 'confirm',
          gameId: job.gameId,
          cacheKey: grade.cacheKey,
          depth: this.confirmDepth,
          step: job.step,
          phase: 'best',
          baseGrade: grade,
        });
      }
    }
  }

  private maybeQueueConfirmation(plies: readonly CoachPlyInput[], gameId: object): void {
    if (this.confirmDepth <= this.baseDepth) return;
    let worstStep: CoachPlyInput | null = null;
    let worstGrade: PlyGrade | null = null;
    for (const step of plies) {
      const key = coachCacheKey(step.rules, step.pos, step.history, step.lan, this.baseDepth);
      const g = this.cache.get(key);
      if (!g || g.confirmedDepth !== null || this.confirmCut.has(g.cacheKey)) continue;
      if (isDecisiveSingleBlunder(g) && (!worstGrade || compareSeverity(g, worstGrade) < 0)) {
        worstGrade = g;
        worstStep = step;
      }
    }
    if (!worstStep || !worstGrade) return;
    const key = worstGrade.cacheKey;
    if (this.inFlight?.job.cacheKey === key && this.inFlight.job.kind === 'confirm') return;
    if (this.queue.some(j => j.cacheKey === key && j.kind === 'confirm')) return;
    this.queue.push({
      kind: 'confirm',
      gameId,
      cacheKey: key,
      depth: this.confirmDepth,
      step: worstStep,
      phase: 'best',
      baseGrade: worstGrade,
    });
    this.scheduleNext();
  }

  private isStale(myToken: number, abort: AbortController): boolean {
    return this.disposed || abort.signal.aborted || this.token !== myToken;
  }

  private clearScheduled(): void {
    this.cancelScheduled?.();
    this.cancelScheduled = null;
    if (this.resumeTimer !== null) {
      clearTimeout(this.resumeTimer);
      this.resumeTimer = null;
    }
  }

  private abortInFlight(requeue: boolean): void {
    if (!this.inFlight) return;
    const { job, abort } = this.inFlight;
    this.token++;
    this.inFlight = null;
    abort.abort();
    this.runner.cancel?.();
    if (requeue && !this.disposed) {
      this.queue.unshift(job);
    }
  }

  private scheduleNext(): void {
    if (this.disposed || this.priorityLocks > 0 || this.inFlight || this.cancelScheduled || !this.queue.length) return;
    this.cancelScheduled = this.scheduler(() => {
      this.cancelScheduled = null;
      void this.stepOnce();
    });
  }

  private notifyIdle(): void {
    if (!this.idleResolvers.length) return;
    const list = this.idleResolvers.splice(0);
    for (const fn of list) fn();
  }
}

// -----------------------------------------------------------------------------------------------
// Clean browser game-loop integration seam (zero edits to UI screens)

export interface BrowserCoachSeam {
  readonly coach: WhatIfCoach;
  /**
   * Hold background grading while Bot Brain thinks: `hold(true)` preempts, `hold(false)` resumes. Idempotent: the
   * seam holds at most one priority lock, so a page can release it at every place that cancels Bot Brain's Engine.
   * `Engine.cancel()` never settles the cancelled think, so the `finally` of `thinkWithPreemption` never runs then.
   */
  hold(on: boolean): void;
  /** Wrap `Engine.think` so every Bot Brain search preempts background grading and resumes on finish (through `hold`). */
  thinkWithPreemption(
    game: Game,
    opts: Omit<SearchOptions, 'rng'>,
    position?: Position,
  ): Promise<SearchResult>;
  /** Notify the coach that the player began interacting (drag / tap / stage) so idle work yields. */
  onPlayerInteract(): void;
  /** Notify the coach that a move was committed so background grading queues the new ply. */
  onMoveCommitted(game: Game, viewerSide?: Color): number;
  /** Instant `< 100 ms` end-of-game reveal from cached background grades. */
  reveal(game: Game, viewerSide?: Color): WhatIfReport;
  dispose(): void;
}

/**
 * Wrap a dedicated low-priority `Engine` worker as a preemptable `CoachSearchRunner`.
 * Calling `cancel()` immediately terminates/silences any in-flight background worker search.
 * `keepWorker`: `cancel()` does nothing. A preempt then drops the late answer (the coach's token goes stale) and the
 * worker finishes its slice, so the next slice pays no new worker and no new search tables.
 */
export function createEngineCoachRunner(
  engine: Pick<Engine, 'think' | 'cancel'>,
  gameHandle: Pick<Game, 'identity' | 'context'>,
  options: { keepWorker?: boolean } = {},
): CoachSearchRunner {
  return {
    search(req) {
      const handle = { identity: gameHandle.identity, context: { ...gameHandle.context, rules: req.rules } } as Game;
      return engine.think(handle, req.opts, req.pos);
    },
    cancel() {
      if (!options.keepWorker) engine.cancel();
    },
  };
}

/**
 * Create a clean browser integration seam linking an `Engine` (Bot Brain) with a `WhatIfCoach`.
 * Background grading automatically pauses whenever Bot Brain thinks or the player interacts, and
 * resumes automatically during idle time.
 */
export function createBrowserCoachSeam(
  engine: Pick<Engine, 'think'>,
  coachOptions: WhatIfCoachOptions = {},
): BrowserCoachSeam {
  const coach = new WhatIfCoach({
    sliceTimeMs: COACH_DEFAULTS.sliceTimeMs,
    workClock: true,
    ...coachOptions,
  });

  let held = false;
  const hold = (on: boolean): void => {
    if (on === held) return;
    held = on;
    if (on) coach.beginPriorityWork();
    else coach.endPriorityWork();
  };

  return {
    coach,
    hold,
    async thinkWithPreemption(game, opts, position) {
      hold(true);
      try {
        return await engine.think(game, opts, position);
      } finally {
        hold(false);
      }
    },
    onPlayerInteract() {
      coach.preempt(150);
    },
    onMoveCommitted(game, viewerSide) {
      return coach.syncGame(game, viewerSide);
    },
    reveal(game, viewerSide) {
      return coach.reveal(game, viewerSide);
    },
    dispose() {
      coach.dispose();
    },
  };
}
