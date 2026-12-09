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
 * 4. Honest verdict taxonomy (the calibrated contract, `analyzeVerdict`):
 *    - A turning point is the move that cost the most win chance: a live mate swing (`allowedMate` /
 *      `missedMate` with a win-chance drop of at least `liveWinDrop`), a stalemate blunder, or a clear
 *      single-move blunder. A proven forced mate keeps its `Proven` label. A cut grade that is no
 *      turning point by itself is no evidence and does not count in that order. When the move with the
 *      largest drop is no turning point by itself, a proven mate or a stalemate blunder with a smaller
 *      drop is the turning point.
 *    - A live mate with a drop below `singleWinDrop` loses to a stretch that cost more win chance: the
 *      verdict is then the stretch. A live mate with a larger drop is the turning point at once, also
 *      inside a stretch: a forced mate that cost that much is named.
 *    - A mate event in a position that was already decided (win-chance drop below `liveWinDrop`) is
 *      never the turning point. The verdict lists it apart, in `decidedMates`.
 *    - Multi-move turning stretch (gradual 2–4 move collapse where no single move dominates)
 *    - Clean game ("No decisive mistake", keeping quiet false alarms <= 5%)
 *    The earlier contract, where each mate event wins, stays available as `'mateFirst'` for the bench.
 * 5. Two passes. Each move gets a shallow grade first. With idle time the coach grades moves again at
 *    the deeper depth: the candidate moments first (`triageScores`), then the other moves, the most
 *    tactical first. A new move's shallow grade always goes before a deeper grade.
 * 6. Slices that go on. A time slice that the clock cuts runs again on the same position, where the
 *    search tables are warm, with twice the time when the last run gained no depth.
 * 7. One horizon for both lines. The search of the position after the move gets a lower power limit
 *    (`AFTER_POWER_PLIES`), so the played line and the best line offer powers and cards to the same ply.
 * 8. The trap meter (`TrapMeter`): how much of the loss only the deeper grade saw, and the kind of the
 *    opponent's best reply. The page uses it to tell why a move that looked safe was a trap.
 * 9. `Proven` only for a mate that the search can prove (`mateIsProof`): the mate moves the win chance,
 *    lies inside the depth, and in a game with kings or cards is at most `PROOF_GATE_PLIES` long.
 *
 * Known limits. The power limit of point 7 is per tree ply, not per turn: when one of the two lines
 * starts with a step that keeps the turn, the limit falls on another turn in that line. A plain
 * turning point with a deeper grade is `Clear` also when its drop is small, so "probably" shows there
 * only for a move with no deeper grade; a mate verdict keeps the label of its grade, which is `Likely`
 * when the shallow or the deeper drop is below 0.14. `noteOpponentSearch` keys a result by rules, position and repetition history; it serves only games with no king and no card. A stretch can hold a cut
 * grade (`findBestStretch` counts its drop), so a stretch can rest on it. After a tap, a complete answer of the stopped slice is dropped and searched again.
 * The trap clause names the kind of the opponent's best reply at the deeper depth; when the shallow best
 * move was the played move, the coach does not know which reply the shallow search expected. When the
 * coach worker fails (not: is stopped), the Engine starts no new worker, and the game gets no line.
 */
import { contentKey } from '../rules/rule-context';
import { repetitionIdentity } from '../rules/repetition';
import type { Engine, Game } from '../game';
import {
  type Color, type Move, type Position, type Status, K, legalMoves, makeMove, status,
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
  /**
   * A slice that the clock cuts runs again on the same position: the search tables stay warm, so the
   * next slice goes on from there. A slice that gains no depth doubles its time, up to this limit.
   */
  maxSliceTimeMs: 960,
  /** The most reruns of one cut slice before the coach keeps what it has. */
  maxSliceRetries: 16,
  /** How many candidate moments of a game the coach grades again at the deeper depth. */
  candidateCount: 4,
  /** A move below this triage score is quiet: the coach does not grade it again. */
  candidateMinScore: 0.04,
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
  /**
   * A mate event changes the game only when the win chance moves by at least this much. Below it the
   * position was already decided (a slower mate in a won game, a faster loss in a lost game).
   */
  liveWinDrop: 0.05,
  /**
   * The same limit for a mate event that only the shallow grade saw. A shallow grade can misjudge a
   * decided position by a few points, so it needs twice the drop before the mate counts as live.
   */
  shallowLiveWinDrop: 0.10,
  /** After the candidates, the coach uses idle time for this many more moves, the most tactical first. */
  extraCandidates: Number.POSITIVE_INFINITY,
});

/**
 * The deeper depth for a game with these rules: two plies over the base depth, or one ply in a game
 * with cards. A card turn has many more moves, and one ply fewer keeps a deeper grade near one second.
 */
export function coachConfirmDepth(rules: Pick<Rules, 'hands'>, baseDepth: number = COACH_DEFAULTS.baseDepth): number {
  const cards = rules.hands.some(hand => hand.length > 0);
  return baseDepth + (cards ? COACH_DEFAULTS.confirmDepthDelta - 1 : COACH_DEFAULTS.confirmDepthDelta);
}

/**
 * The power limit of the search of the position AFTER a move. The search offers king powers and cards
 * only at plies 0 to 2 of its tree (`powerPlies`, default 2). The 'best' search starts before the move,
 * so its limit ends two plies after the move's own ply. A search that starts after the move must end at
 * the same ply: its limit is 1. With the default the opponent got one more power ply in the played line
 * only, and the grade showed a loss that the best line did not pay for (the truth audit, 2026-12-05).
 */
export const AFTER_POWER_PLIES = 1;

/**
 * The extra search options of the position after a move. A plain game gets none: its search does not
 * depend on the power limit, and without the option the 'after' search keeps the tables of the 'best'
 * search (the search keys its tables by the limit).
 */
function afterSearchOptions(rules: Rules): Pick<SearchOptions, 'powerPlies'> {
  return isPlainGame(rules) ? {} : { powerPlies: AFTER_POWER_PLIES };
}

/** A game with no king and no hand has no power moves: a search of it does not depend on the power limit. */
export function isPlainGame(rules: Pick<Rules, 'kings' | 'hands'>): boolean {
  return rules.kings.every(king => !king) && rules.hands.every(hand => hand.length === 0);
}

export type CoachConfidence = 'Proven' | 'Clear' | 'Likely';
export type MateKind = 'allowedMate' | 'missedMate' | 'foundMate' | null;
export type TurningTag = 'allowedMate' | 'missedMate' | 'stalemateBlunder' | 'blunder';
/**
 * `calibrated` (default): the turning point is the move with the largest real win-chance drop.
 * `mateFirst`: the first contract, where each mate event wins, also in a decided position.
 */
export type VerdictContract = 'calibrated' | 'mateFirst';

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
  historyIds?: readonly string[];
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
  /** Why the move was a trap; only on a move that the coach graded again at the deeper depth. */
  trap?: TrapMeter | null;
  /** The opponent's best reply in this grade's search of the position after the move; absent when the grade ran no such search. */
  replyLan?: string | null;
}

/** What answers a move: the kind of Bot Brain's best reply. */
export type TrapReply = 'card' | 'kingPower' | 'newPiece' | 'capture' | 'checkmate' | 'quiet';

/**
 * The trap meter of one move: how much of its cost a shallow look does not see. A player who looks
 * a few moves ahead reads the position as the shallow grade does; the deep grade shows what was hidden.
 */
export interface TrapMeter {
  shallowDepth: number;
  deepDepth: number;
  /** The win-chance drop that the shallow grade saw. */
  shallowWinDrop: number;
  /** The win-chance drop that the deep grade found. */
  deepWinDrop: number;
  /** The hidden part of the drop, 0 to 1: deep drop minus shallow drop. */
  meter: number;
  /** The shallow grade liked the move: it was its best move, or it lost less than `liveWinDrop`. */
  tempting: boolean;
  /** Bot Brain's best reply to the move at the deep depth, and its kind. */
  reply: Move | null;
  replyLan: string | null;
  replyKind: TrapReply | null;
  /**
   * The shallow grade named the same reply. Then the player could see the reply itself, and what the
   * shallow look did not see came later in the line: the page must not name the kind of the reply as
   * the hidden thing.
   */
  replySeen: boolean;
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
  /** Mate events in positions that were already decided. They are facts, but not turning points. */
  decidedMates: PlyGrade[];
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
  decidedMates: PlyGrade[];
}

export interface CleanGameVerdict {
  kind: 'clean';
  confidence: CoachConfidence;
  headline: string;
  detail: string;
  timeline: WinChancePoint[];
  decidedMates: PlyGrade[];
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
  /** Stop the search in flight. `priority`: foreground work starts now (Bot Brain thinks), not only a tap. */
  cancel?(priority?: boolean): void;
}

export type CoachScheduler = (cb: () => void) => () => void;

export interface GradePlyOptions {
  depth?: number;
  timeMs?: number;
  nodeBudget?: number;
  workClock?: boolean;
  runner?: CoachSearchRunner;
  owner?: object;
  /** A finished search of the position before the move at this depth: the grade runs no 'best' search. */
  best?: SearchResult;
  /** The opponent's search score of the position after the move, at the 'after' depth: the grade runs no 'after' search. */
  afterScore?: number;
}

export interface WhatIfCoachOptions {
  baseDepth?: number;
  /** The deeper depth for candidate moments (default: base depth + 2). Equal to the base depth: no second pass. */
  confirmDepth?: number;
  sliceTimeMs?: number;
  /**
   * A node limit for each background slice. Leave it out with `sliceTimeMs`: a search under a node
   * limit scans its root with a full window and drops its tables when it is cut, so a cut slice
   * cannot go on (src/ai/search.ts, `searchCore` and `searchOwned`).
   */
  sliceNodeBudget?: number;
  /** A node limit for the page-thread grades of `reveal` only (a guard against a stopped clock). */
  revealNodeBudget?: number;
  maxSliceTimeMs?: number;
  maxSliceRetries?: number;
  candidateCount?: number;
  extraCandidates?: number;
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
  /** Search nodes of all slices: a measure of the work done that does not depend on the clock. */
  nodesRun: number;
  /** The longest time limit that one slice got, in ms (0 with no time slices). A preempt can wait this long for the worker. */
  longestSliceMs: number;
  cacheSize: number;
  cacheHits: number;
  /** Confirms cut by the slice budget since the last `clearCache()`; their base grades stand. */
  confirmsCut: number;
  /** Cut slices that ran again on the same position. */
  sliceRetries: number;
  /** Candidate moments graded again at the deeper depth (complete or cut). */
  deepJobs: number;
  /** Slices of the 'after' kind that an opponent search result replaced. */
  reusedAfter: number;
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
  seenBeforeAfter: readonly string[] = [],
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
      const key = repetitionIdentity(after);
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
  history: readonly number[] | readonly string[],
  lan: string,
  depth: number,
): string {
  return contentKey([rules, pos, history, lan, depth]);
}

/** The exact history supplied to a search of the position after the graded move. */
function afterHistoryIds(step: CoachPlyInput): string[] | undefined {
  if (!step.historyIds && step.history.length) return undefined;
  return [...step.historyIds ?? [], withCoachRules(step.rules, () => repetitionIdentity(step.pos))];
}

/** Extract committed ply inputs for `side` (or both sides when `side` is undefined) with exact history. */
export function extractGamePlies(game: Game, side?: Color): CoachPlyInput[] {
  const keys = game.history.map(h => game.context.positionKey(h.pos));
  const ids = game.history.map(h => game.context.repetitionIdentity(h.pos));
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
        historyIds: ids.slice(0, k),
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
  historyIds?: readonly string[],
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
    historyIds: historyIds?.slice() ?? (history.length ? undefined : []),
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

/**
 * The longest mate, in plies, that the search can prove in a game with kings or cards. The search offers
 * a king power or a card only near its root (`powerPlies`; `AFTER_POWER_PLIES` for the position after the
 * move), so it sees each escape of the side that defends only at that side's first reply. A mate in 3
 * plies has one reply of that side; a longer mate has a later reply that the search looked at without
 * powers and cards, and is no proof.
 */
export const PROOF_GATE_PLIES = 3;

/**
 * Is the mate of a grade a proof? The rules:
 * - The mate must move the win chance (`isLiveMateSwing`), also when the played move ended the game. In a decided position the search sees one side
 *   of the claim only to its depth: a "missed" mate where the played move mates one turn later, or an
 *   "allowed" mate in a position that was lost already, is no proof.
 * - A missed mate counts by the distance of the best line, an allowed mate by the distance of the played
 *   line. That distance is from the position after the move, one ply later than `depth` counts.
 * - The mate must lie inside the depth of the search, and in a game with kings or cards inside
 *   `PROOF_GATE_PLIES`.
 * - The grade must be complete: both of its searches finished.
 * `depth` is the depth of the grade; `confirmedDepth` is not null for a deeper grade.
 */
export function mateIsProof(
  rules: Pick<Rules, 'kings' | 'hands'>,
  g: Pick<PlyGrade, 'mateKind' | 'winDrop' | 'bestMateIn' | 'playedMateIn' | 'terminal' | 'confirmedDepth'> & { incomplete?: boolean },
  depth: number,
  changesTurn = true,
): boolean {
  // A cut search is no proof: the mate it found is real, but the other line (the best move of an
  // allowed mate, the played move of a missed mate) comes from a search that did not finish, so the
  // win-chance drop that makes the mate a live one is not sure.
  if (g.incomplete || !isLiveMateSwing(g)) return false;
  const limit = isPlainGame(rules) ? depth : Math.min(depth, PROOF_GATE_PLIES);
  if (g.mateKind === 'missedMate') return g.bestMateIn !== null && g.bestMateIn <= limit;
  const afterDepth = Math.max(1, changesTurn ? depth - 1 : depth);
  return g.playedMateIn !== null && g.playedMateIn <= afterDepth && g.playedMateIn <= limit;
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

  const provenMate = mateIsProof(step.rules, { mateKind, winDrop, bestMateIn, playedMateIn, terminal, confirmedDepth, incomplete }, depth, step.pos.turn !== step.after.turn);
  const confidence: CoachConfidence =
    provenMate ? 'Proven' // a cut deeper grade never comes here: commitJob drops it first
      : confirmedDepth !== null || stalemateBlunder ? 'Clear'
        : 'Likely';

  return {
    cacheKey: coachCacheKey(step.rules, step.pos, step.historyIds ?? step.history, step.lan, depth),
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
  const baseOpts = (maxDepth: number, history: readonly number[], historyIds: readonly string[] | undefined, sliceMs?: number): Omit<SearchOptions, 'rng'> => ({
    maxDepth,
    ...(sliceMs !== undefined ? { timeMs: sliceMs } : {}),
    ...(opts.nodeBudget !== undefined ? { nodeBudget: opts.nodeBudget } : {}),
    ...(opts.workClock !== undefined ? { workClock: opts.workClock } : {}),
    history: [...history], historyIds: historyIds?.slice(),
  });

  const posKey = withCoachRules(step.rules, () => positionKey(step.pos));
  const seenAfter = [...step.history, posKey], idsAfter = afterHistoryIds(step);
  const bestShare = opts.afterScore !== undefined ? 1 : 0.55;
  const bestBudget = opts.timeMs !== undefined ? Math.max(4, Math.floor(opts.timeMs * bestShare)) : undefined;
  const bestRes = opts.best ?? run(step.pos, baseOpts(depth, step.history, step.historyIds, bestBudget));
  const bestLan = bestRes.move ? withCoachRules(step.rules, () => toLan(step.pos, bestRes.move!)) : null;

  const term = terminalEval(step.after, step.pos.turn, step.rules, idsAfter);
  if (term) {
    return buildPlyGrade(step, depth, bestRes, term.score, term.status, false);
  }
  if (bestLan === step.lan) {
    return buildPlyGrade(step, depth, bestRes, bestRes.score, null, false);
  }
  const changesTurn = step.after.turn !== step.pos.turn;
  if (changesTurn && opts.afterScore !== undefined) return buildPlyGrade(step, depth, bestRes, -opts.afterScore, null, false);
  const afterDepth = Math.max(1, changesTurn ? depth - 1 : depth);
  const afterBudget = opts.timeMs !== undefined ? Math.max(4, Math.floor(deadline - performance.now())) : undefined;
  const afterRes = run(step.after, { ...baseOpts(afterDepth, seenAfter, idsAfter, afterBudget), ...afterSearchOptions(step.rules) });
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
  const bothDrop = base.winDrop >= 0.14 && deeper.winDrop >= 0.14;
  const confidence: CoachConfidence =
    mateIsProof(step.rules, { ...deeper, confirmedDepth: confirmDepth }, confirmDepth, step.pos.turn !== step.after.turn) ? 'Proven'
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

const isMateEvent = (g: Pick<PlyGrade, 'mateKind'>): boolean => g.mateKind === 'allowedMate' || g.mateKind === 'missedMate';

/** A mate event that changed the game: the win chance moved by at least `liveWinDrop`. */
export function isLiveMateSwing(g: Pick<PlyGrade, 'mateKind' | 'winDrop' | 'confirmedDepth'>): boolean {
  const limit = g.confirmedDepth === null ? COACH_DEFAULTS.shallowLiveWinDrop : COACH_DEFAULTS.liveWinDrop;
  return isMateEvent(g) && g.winDrop >= limit;
}

/** A mate event in a position that was already decided: a fact about the move, but not a turning point. */
export function isDecidedMateEvent(g: Pick<PlyGrade, 'mateKind' | 'winDrop' | 'confirmedDepth' | 'stalemateBlunder'>): boolean {
  return isMateEvent(g) && !g.stalemateBlunder && !isLiveMateSwing(g);
}

/** Does this one grade make a single-move turning point under `contract`? */
export function isDecisiveSingleBlunder(g: PlyGrade, contract: VerdictContract = 'calibrated'): boolean {
  if (contract === 'mateFirst' ? isMateEvent(g) : isLiveMateSwing(g)) return true;
  if (g.stalemateBlunder) return true;
  if (g.incomplete) return false;
  return g.winDrop >= COACH_DEFAULTS.singleWinDrop && g.cpLoss >= COACH_DEFAULTS.singleCpLoss;
}

function mateRank(g: PlyGrade): number {
  return g.mateKind === 'allowedMate' ? 2 : g.mateKind === 'missedMate' ? 1 : 0;
}

/** The first contract: each mate event outranks each other move. */
function compareSeverityMateFirst(a: PlyGrade, b: PlyGrade): number {
  const m = mateRank(b) - mateRank(a);
  if (m !== 0) return m;
  if (a.stalemateBlunder !== b.stalemateBlunder) return b.stalemateBlunder ? 1 : -1;
  if (Math.abs(b.winDrop - a.winDrop) > 1e-6) return b.winDrop - a.winDrop;
  if (b.cpLoss !== a.cpLoss) return b.cpLoss - a.cpLoss;
  return a.ply - b.ply;
}

/**
 * The calibrated contract: the move that cost the most win chance comes first. A live mate swing or a
 * stalemate blunder wins a tie; a mate event in a decided position ranks by its small drop only.
 */
function compareSeverityCalibrated(a: PlyGrade, b: PlyGrade): number {
  if (Math.abs(b.winDrop - a.winDrop) > 1e-6) return b.winDrop - a.winDrop;
  const m = (isLiveMateSwing(b) ? mateRank(b) : 0) - (isLiveMateSwing(a) ? mateRank(a) : 0);
  if (m !== 0) return m;
  if (a.stalemateBlunder !== b.stalemateBlunder) return b.stalemateBlunder ? 1 : -1;
  if (b.cpLoss !== a.cpLoss) return b.cpLoss - a.cpLoss;
  return a.ply - b.ply;
}

function compareSeverity(a: PlyGrade, b: PlyGrade, contract: VerdictContract = 'calibrated'): number {
  return contract === 'mateFirst' ? compareSeverityMateFirst(a, b) : compareSeverityCalibrated(a, b);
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
export function analyzeVerdict(
  grades: readonly PlyGrade[],
  allMovesGraded = true,
  contract: VerdictContract = 'calibrated',
): CoachVerdict {
  const sorted = [...grades].sort((a, b) => a.ply - b.ply);
  const decidedMates = contract === 'calibrated' ? sorted.filter(isDecidedMateEvent) : [];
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
      decidedMates,
    };
  }

  const bySeverity = [...sorted].sort((a, b) => compareSeverity(a, b, contract));
  const stretch = findBestStretch(sorted);
  // The calibrated order is by win-chance drop, so its first move can be one that is no turning point
  // by itself. Two rules keep that move from hiding a real one:
  // - A cut grade that is no turning point by itself is no evidence: the order leaves it out.
  // - When the first move is then a complete drop below the limits, a later move in the order that is
  //   a fact (a proven mate, a stalemate blunder) is the turning point, but only when no stretch cost
  //   more win chance than that move. With such a stretch, the stretch is the verdict.
  // (`mateFirst` stays as it was: there a mate event is always first.)
  let worst = bySeverity[0];
  if (contract === 'calibrated') {
    const order = bySeverity.filter(g => !g.incomplete || isDecisiveSingleBlunder(g, contract));
    worst = order[0] ?? worst;
    if (!isDecisiveSingleBlunder(worst, contract)) {
      const next = order.find(g => isDecisiveSingleBlunder(g, contract) && (g.confidence === 'Proven' || g.stalemateBlunder));
      if (next && !(stretch !== null && stretch.stretchWinDrop > next.winDrop)) worst = next;
    }
  }

  // A live mate with a drop below `singleWinDrop` is a small event. When a stretch cost more win chance,
  // the stretch is the verdict, as for each other move below that limit.
  const smallMate = contract === 'calibrated' && isLiveMateSwing(worst) && !worst.stalemateBlunder &&
    worst.winDrop < COACH_DEFAULTS.singleWinDrop && stretch !== null && stretch.stretchWinDrop > worst.winDrop;

  // 1. A forced mate that changed the game, or a stalemate blunder, surfaces as a single turning point.
  //    (`mateFirst`: each mate event does, also in a decided position.)
  if (!smallMate && ((contract === 'mateFirst' ? isMateEvent(worst) : isLiveMateSwing(worst)) || worst.stalemateBlunder)) {
    const { tag, headline, detail } = turningPointCopy(worst);
    return {
      kind: 'turningPoint',
      confidence: worst.confidence,
      tag,
      grade: worst,
      headline,
      detail,
      timeline,
      decidedMates,
    };
  }

  // 2. Multi-move Turning Stretch: either a gradual collapse with no single >= 18pp blunder, or
  //    adjacent comparable mistakes where no single move dominates by 1.5x.
  const singleBlunder = isDecisiveSingleBlunder(worst, contract);
  const stretchWins =
    stretch !== null &&
    (smallMate || !singleBlunder ||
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
      decidedMates,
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
      decidedMates,
    };
  }

  // 4. Clean game: honest no-alarm verdict.
  return {
    kind: 'clean',
    confidence: allMovesGraded && sorted.every(g => !g.incomplete) ? 'Clear' : 'Likely',
    headline: 'No decisive mistake',
    detail: allMovesGraded ? 'Every move stayed within sound play.' : 'Not every move was graded.',
    timeline,
    decidedMates,
  };
}

// -----------------------------------------------------------------------------------------------
// Two-pass triage: which moments get the deeper grade, and why a move was a trap

/**
 * A cheap triage score for each shallow grade (`base` in ply order), from the shallow grades alone:
 * - the win-chance drop that the shallow grade saw;
 * - the unexplained collapse: the win chance after the move was higher than the best win chance at
 *   one of the player's next two moves. The shallow grade missed something at this move, and the
 *   loss showed one or two moves later;
 * - a mate event that moved the win chance, or a stalemate blunder, goes first (the deeper grade tells a
 *   live mate from a decided one).
 * A quiet move scores near 0 and is not graded again.
 */
export function triageScores(base: readonly PlyGrade[]): number[] {
  return base.map((g, i) => {
    const next = base[i + 1], next2 = base[i + 2];
    const floor = next ? Math.min(next.bestWin, next2 ? next2.bestWin : 1) : null;
    const collapse = floor === null ? 0 : Math.max(0, g.playedWin - floor);
    // A mate event that the shallow grade puts in a decided position is noise: it gets no flag, so a
    // long won endgame cannot fill the candidate list.
    const flag = (isMateEvent(g) && g.winDrop >= COACH_DEFAULTS.liveWinDrop) || g.stalemateBlunder ? 1 : 0;
    return flag + g.winDrop + collapse;
  });
}

/** The kind of Bot Brain's best reply to the move of `step`: what the player did not see. */
export function replyKindOf(step: CoachPlyInput, reply: Move | null): TrapReply | null {
  if (!reply || step.after.turn === step.pos.turn) return null;
  return withCoachRules(step.rules, () => {
    if (status(makeMove(step.after, reply)) === 'checkmate') return 'checkmate';
    if (reply.power && !reply.pass) return step.rules.hands[step.after.turn]?.length ? 'card' : 'kingPower';
    if ((step.after.board[reply.from] & 15) > K) return 'newPiece';
    return reply.captures.length ? 'capture' : 'quiet';
  });
}

/** The trap meter of a move from its shallow grade, its deep grade and the best reply at the deep depth. */
export function buildTrapMeter(step: CoachPlyInput, shallow: PlyGrade, deep: PlyGrade, reply: Move | null): TrapMeter {
  const replyLan = reply ? withCoachRules(step.rules, () => toLan(step.after, reply)) : null;
  return {
    shallowDepth: shallow.depth,
    deepDepth: deep.depth,
    shallowWinDrop: shallow.winDrop,
    deepWinDrop: deep.winDrop,
    meter: Math.max(0, Math.min(1, deep.winDrop - shallow.winDrop)),
    tempting: shallow.bestLan === shallow.lan || shallow.winDrop < COACH_DEFAULTS.liveWinDrop,
    reply: reply ? structuredClone(reply) : null,
    replyLan,
    replyKind: replyKindOf(step, reply),
    replySeen: replyLan !== null && shallow.replyLan === replyLan,
  };
}

/** An opponent search result that can stand in for an 'after' slice of the same depth. */
interface OpponentHint { score: number; depth: number; move: Move | null }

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
  idsAfter?: string[];
  baseGrade?: PlyGrade;
  /** Reruns of the current slice after a cut, and the depth the last one completed. */
  tries: number;
  boost: number;
  lastDepth: number;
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
  private readonly revealNodeBudget: number | undefined;
  private readonly maxSliceTimeMs: number;
  private readonly maxSliceRetries: number;
  private readonly candidateCount: number;
  private readonly extraCandidates: number;
  private readonly maxRevealMs: number;
  private readonly maxCacheEntries: number;
  private readonly workClock: boolean;
  private readonly runner: CoachSearchRunner;
  private readonly scheduler: CoachScheduler;
  private readonly owner = {};

  private readonly cache = new Map<string, PlyGrade>();
  /** Base grades whose confirm was cut by the slice budget: keep the base grade and do not retry. */
  private readonly confirmCut = new Set<string>();
  /** The plies of the active game by cache key, and their shallow grades (kept when a deep grade replaces one in the cache). */
  private readonly steps = new Map<string, CoachPlyInput>();
  private readonly baseGrades = new Map<string, PlyGrade>();
  /** Plies of the active game that the deeper pass took (complete or cut). */
  private readonly deepTaken = new Set<string>();
  /** Opponent search results by position, for the 'after' slice of the same depth. */
  private readonly hints = new Map<string, OpponentHint>();
  /** The forcing count of each move (see `forcingCount`), found once. */
  private readonly forcing = new Map<string, number>();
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
  private nodesRun = 0;
  private longestSliceMs = 0;
  private cacheHits = 0;
  private sliceRetries = 0;
  private reusedAfter = 0;
  private idleResolvers: (() => void)[] = [];

  constructor(opts: WhatIfCoachOptions = {}) {
    this.baseDepth = opts.baseDepth ?? COACH_DEFAULTS.baseDepth;
    this.confirmDepth = opts.confirmDepth ?? this.baseDepth + COACH_DEFAULTS.confirmDepthDelta;
    this.sliceTimeMs = opts.sliceTimeMs;
    this.sliceNodeBudget = opts.sliceNodeBudget ?? (opts.sliceTimeMs === undefined ? COACH_DEFAULTS.sliceNodeBudget : undefined);
    this.revealNodeBudget = opts.revealNodeBudget ?? this.sliceNodeBudget;
    this.maxSliceTimeMs = Math.max(opts.sliceTimeMs ?? 0, opts.maxSliceTimeMs ?? COACH_DEFAULTS.maxSliceTimeMs);
    this.maxSliceRetries = opts.maxSliceRetries ?? COACH_DEFAULTS.maxSliceRetries;
    this.candidateCount = opts.candidateCount ?? COACH_DEFAULTS.candidateCount;
    this.extraCandidates = opts.extraCandidates ?? COACH_DEFAULTS.extraCandidates;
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
      nodesRun: this.nodesRun,
      longestSliceMs: this.longestSliceMs,
      cacheSize: this.cache.size,
      cacheHits: this.cacheHits,
      confirmsCut: this.confirmCut.size,
      sliceRetries: this.sliceRetries,
      deepJobs: this.deepTaken.size,
      reusedAfter: this.reusedAfter,
    };
  }

  getCached(step: CoachPlyInput, depth = this.baseDepth): PlyGrade | undefined {
    const key = coachCacheKey(step.rules, step.pos, step.historyIds ?? step.history, step.lan, depth);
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
    const key = coachCacheKey(step.rules, step.pos, step.historyIds ?? step.history, step.lan, this.baseDepth);
    this.steps.set(key, step);
    if (this.cache.has(key)) return false;
    if (this.inFlight?.job.cacheKey === key && this.inFlight.job.kind === 'grade') return false;
    if (this.queue.some(j => j.cacheKey === key && j.kind === 'grade')) return false;
    // A new move goes after the earlier moves and before every deeper grade, also one whose slices are
    // under way: the report needs each shallow grade, and a deeper grade is only a second look. The
    // search drops its tables when it goes back to an earlier position, so that deeper grade starts
    // its phase again (with its longer slice time). Its rerun count stays: `maxSliceRetries` is the
    // limit for one phase of one deeper grade, however often a new move interrupts it.
    let at = 0;
    while (at < this.queue.length && this.queue[at].kind === 'grade') at++;
    const cut = this.queue[at];
    if (cut && cut.kind === 'confirm') cut.lastDepth = 0;
    this.queue.splice(at, 0, {
      kind: 'grade',
      gameId,
      cacheKey: key,
      depth: this.baseDepth,
      step,
      phase: 'best',
      tries: 0,
      boost: 0,
      lastDepth: 0,
    });
    this.scheduleNext();
    return true;
  }

  /** Sync with a live `Game`: drop stale jobs from previous games/undos and enqueue new player moves. */
  syncGame(game: Game, viewerSide?: Color): number {
    if (this.disposed) return 0;
    const id = game.identity;
    const plies = extractGamePlies(game, viewerSide);
    const validKeys = new Set(plies.map(s => coachCacheKey(s.rules, s.pos, s.historyIds ?? s.history, s.lan, this.baseDepth)));

    if (this.activeGameId !== id) {
      this.activeGameId = id;
      this.abortInFlight(false);
      this.queue.length = 0;
      this.steps.clear();
      this.baseGrades.clear();
      this.deepTaken.clear();
      this.hints.clear();
      this.forcing.clear();
    } else {
      // Remove jobs invalidated by Undo (no longer in game history).
      for (let i = this.queue.length - 1; i >= 0; i--) {
        if (!validKeys.has(this.queue[i].cacheKey)) this.queue.splice(i, 1);
      }
      if (this.inFlight && !validKeys.has(this.inFlight.job.cacheKey)) {
        this.abortInFlight(false);
      }
      for (const key of [...this.steps.keys()]) {
        if (!validKeys.has(key)) { this.steps.delete(key); this.baseGrades.delete(key); this.deepTaken.delete(key); }
      }
    }

    let added = 0;
    for (const step of plies) {
      if (this.enqueue(step, id)) added++;
    }
    this.planDeepening();
    this.scheduleNext();
    return added;
  }

  /**
   * Give the coach a search result of the opponent (Bot Brain) on `pos`, the position after a player
   * turn. When a grade needs the 'after' search of that position at the same depth, the coach takes
   * this result and runs no search. Pass only a complete, plain result: `score` is the search's own
   * best score (not a softened choice), with the same rules and net as the coach and no persona hold.
   * The coach keeps a result only in a game with no king and no card (`isPlainGame`).
   */
  noteOpponentSearch(rules: Rules, pos: Position, result: Pick<SearchResult, 'score' | 'depth' | 'move' | 'incomplete'>, historyIds: readonly string[]): void {
    if (this.disposed || result.incomplete || result.depth < 1 || !Number.isFinite(result.score)) return;
    // With kings or cards the coach searches this position with a lower power limit than the opponent
    // did (`AFTER_POWER_PLIES`), so the two scores are not the same search.
    if (!isPlainGame(rules)) return;
    const key = this.hintKey(rules, pos, historyIds);
    const prior = this.hints.get(key);
    if (prior && prior.depth >= result.depth) return;
    this.hints.set(key, { score: result.score, depth: result.depth, move: result.move ? structuredClone(result.move) : null });
    while (this.hints.size > this.maxCacheEntries) {
      const oldest = this.hints.keys().next().value;
      if (oldest === undefined) break;
      this.hints.delete(oldest);
    }
  }

  private hintKey(rules: Rules, pos: Position, historyIds: readonly string[]): string {
    return coachCacheKey(rules, pos, historyIds, '', 0);
  }

  /**
   * Immediately preempt any scheduled or in-flight low-priority background work. Interrupted work
   * stays safely re-queued at the head (retaining any finished `best` micro-slice). When
   * `resumeAfterMs` is given and no priority lock is held, idle draining resumes after that quiet
   * debounce window.
   */
  preempt(resumeAfterMs?: number, priority = false): void {
    this.preemptCount++;
    this.clearScheduled();
    this.abortInFlight(true, priority);
    if (resumeAfterMs !== undefined && this.priorityLocks === 0 && !this.disposed) {
      this.resumeTimer = setTimeout(() => {
        this.resumeTimer = null;
        this.resume();
      }, resumeAfterMs);
    }
  }

  /** Mark the start of high-priority foreground work (player move input or Bot Brain thinking). */
  beginPriorityWork(): void {
    this.priorityLocks++;
    this.preempt(undefined, true);
  }

  /** Mark the end of high-priority foreground work; resumes queued background grading once idle. */
  endPriorityWork(): void {
    if (this.priorityLocks > 0) this.priorityLocks--;
    this.resume();
  }

  /**
   * Go on with background work when nothing holds it: plan the next deeper grade when the queue is
   * empty, start the next slice, or tell the waiters that the coach is idle. In the quiet window after
   * a tap (`preempt(resumeAfterMs)`) the timer calls this, not the late answer of the stopped slice.
   */
  private resume(): void {
    if (this.disposed || this.priorityLocks > 0 || this.resumeTimer !== null) return;
    if (this.queue.length === 0) this.planDeepening();
    if (this.queue.length > 0) this.scheduleNext();
    else if (!this.inFlight) this.notifyIdle();
  }

  /** Process one budgeted micro-slice synchronously/asynchronously (exposed for deterministic driving). */
  async stepOnce(): Promise<boolean> {
    if (this.disposed || this.priorityLocks > 0 || this.inFlight) return false;
    if (!this.queue.length) this.planDeepening();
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
    if (this.sliceTimeMs !== undefined) {
      this.longestSliceMs = Math.max(this.longestSliceMs, Math.min(this.maxSliceTimeMs, this.sliceTimeMs * 2 ** job.boost));
    }
    const sliceOpts = (maxDepth: number, history: readonly number[], historyIds?: readonly string[]): Omit<SearchOptions, 'rng'> => ({
      maxDepth,
      ...(this.sliceTimeMs !== undefined ? { timeMs: Math.min(this.maxSliceTimeMs, this.sliceTimeMs * 2 ** job.boost) } : {}),
      ...(this.sliceNodeBudget !== undefined ? { nodeBudget: this.sliceNodeBudget } : {}),
      ...(this.workClock ? { workClock: true } : {}),
      history: [...history], historyIds: historyIds?.slice(),
    });

    try {
      const { step } = job;
      if (job.phase === 'best') {
        const posKey = withCoachRules(step.rules, () => positionKey(step.pos));
        job.seenAfter = [...step.history, posKey];
        job.idsAfter = afterHistoryIds(step);
        const bestRes = await this.runner.search({
          rules: step.rules,
          pos: step.pos,
          opts: sliceOpts(job.depth, step.history, step.historyIds),
          signal: abort.signal,
        });
        this.slicesRun++; this.nodesRun += bestRes.nodes;
        if (this.isStale(myToken, abort)) return false;
        if (this.retrySlice(job, bestRes)) return true;

        job.bestRes = bestRes;
        if (job.kind === 'confirm' && bestRes.incomplete) {
          // The confirm is already cut: its 'after' slice could not change the outcome (see commitJob).
          this.confirmCut.add(job.cacheKey);
          return true;
        }
        const bestLan = bestRes.move ? withCoachRules(step.rules, () => toLan(step.pos, bestRes.move!)) : null;
        const term = terminalEval(step.after, step.pos.turn, step.rules, job.idsAfter);
        if (term || bestLan === step.lan) {
          const playedScore = term ? term.score : bestRes.score;
          this.commitJob(job, bestRes, playedScore, term?.status ?? null, false, null);
        } else {
          // Yield after micro-slice 1 (`best`) and queue micro-slice 2 (`after`). A shallow grade goes on
          // at once; a deeper grade lets the new moves that wait go first (its 'after' search starts cold).
          job.phase = 'after';
          job.tries = 0; job.boost = 0; job.lastDepth = 0;
          this.requeue(job);
        }
      } else {
        const changesTurn = step.after.turn !== step.pos.turn;
        const afterDepth = Math.max(1, changesTurn ? job.depth - 1 : job.depth);
        // The opponent searched this position to the same depth: take its result, run no search.
        const hint = changesTurn && job.idsAfter ? this.hints.get(this.hintKey(step.rules, step.after, job.idsAfter)) : undefined;
        if (hint && hint.depth === afterDepth) {
          this.reusedAfter++;
          this.commitJob(job, job.bestRes!, -hint.score, null, false, hint.move);
          return true;
        }
        const afterRes = await this.runner.search({
          rules: step.rules,
          pos: step.after,
          opts: { ...sliceOpts(afterDepth, job.seenAfter ?? step.history, job.idsAfter), ...afterSearchOptions(step.rules) },
          signal: abort.signal,
        });
        this.slicesRun++; this.nodesRun += afterRes.nodes;
        if (this.isStale(myToken, abort)) return false;
        if (this.retrySlice(job, afterRes)) return true;

        const playedScore = changesTurn ? -afterRes.score : afterRes.score;
        this.commitJob(job, job.bestRes!, playedScore, null, !!afterRes.incomplete, afterRes.move);
      }
    } catch {
      // Preempted or cancelled runner rejection: ignore if stale, otherwise drop cleanly.
      if (this.isStale(myToken, abort)) return false;
    } finally {
      if (this.inFlight?.token === myToken) this.inFlight = null;
      this.resume();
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
      // The worker may have finished half of this grade, and the opponent may have searched the
      // position after the move: the reveal takes both and searches only what is left.
      const key = coachCacheKey(step.rules, step.pos, step.historyIds ?? step.history, step.lan, this.baseDepth);
      const job = this.queue.find(j => j.kind === 'grade' && j.cacheKey === key);
      const best = job && job.phase === 'after' && job.bestRes && !job.bestRes.incomplete ? job.bestRes : undefined;
      const ids = step.after.turn !== step.pos.turn && afterHistoryIds(step);
      const hint = ids ? this.hints.get(this.hintKey(step.rules, step.after, ids)) : undefined;
      const g = gradePly(step, {
        depth: this.baseDepth,
        timeMs: Math.min(remaining, this.sliceTimeMs ?? remaining),
        nodeBudget: this.revealNodeBudget,
        workClock: true,
        owner: this.owner,
        best,
        afterScore: hint && hint.depth === Math.max(1, this.baseDepth - 1) ? hint.score : undefined,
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
    this.baseGrades.clear();
    this.deepTaken.clear();
  }

  /**
   * A slice that the clock cut runs again on the same position, where the search tables are warm. It
   * gets twice the time when the last run gained no depth. Only time slices can go on: under a node
   * limit the search keeps no tables from a cut run.
   */
  private retrySlice(job: PendingJob, res: SearchResult): boolean {
    if (!res.incomplete || this.sliceTimeMs === undefined || this.sliceNodeBudget !== undefined) return false;
    if (job.tries >= this.maxSliceRetries) return false;
    job.tries++;
    if (res.depth <= job.lastDepth) job.boost++;
    job.lastDepth = res.depth;
    this.sliceRetries++;
    this.requeue(job);
    return true;
  }

  /**
   * Put a job back at the head of the queue. A deeper grade goes after the shallow grades that wait: the
   * report needs each shallow grade, and a deeper grade is only a second look.
   */
  private requeue(job: PendingJob): void {
    let at = 0;
    if (job.kind === 'confirm') while (at < this.queue.length && this.queue[at].kind === 'grade') at++;
    this.queue.splice(at, 0, job);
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
    reply: Move | null,
  ): void {
    if (job.kind === 'confirm' && job.baseGrade) {
      const deeper = buildPlyGrade(job.step, job.depth, bestRes, playedScore, terminal, afterIncomplete, job.depth);
      // A confirm cut by the slice budget is no evidence. Keep the complete base grade (do not
      // silence it, never upgrade it to Proven) and do not take it again.
      if (deeper.incomplete) {
        this.confirmCut.add(job.cacheKey);
        return;
      }
      const bothDrop = job.baseGrade.winDrop >= 0.14 && deeper.winDrop >= 0.14;
      const confidence: CoachConfidence =
        deeper.confidence === 'Proven' ? 'Proven'
          : bothDrop || deeper.stalemateBlunder ? 'Clear'
            : 'Likely';
      const trap = buildTrapMeter(job.step, job.baseGrade, deeper, deeper.bestLan === deeper.lan ? null : reply);
      this.putCache({ ...deeper, cacheKey: job.cacheKey, confirmedDepth: job.depth, confidence, trap });
      return;
    }
    const grade = buildPlyGrade(job.step, job.depth, bestRes, playedScore, terminal, afterIncomplete);
    if (reply) grade.replyLan = withCoachRules(job.step.rules, () => toLan(job.step.after, reply));
    this.putCache(grade);
    if (this.steps.has(grade.cacheKey)) this.baseGrades.set(grade.cacheKey, grade);
  }

  /** How tactical the position after a move is: the opponent's captures and power or card moves. */
  private forcingCount(step: CoachPlyInput): number {
    return withCoachRules(step.rules, () => {
      let n = 0;
      for (const m of legalMoves(step.after)) if (m.captures.length || (m.power && !m.pass)) n++;
      return n;
    });
  }

  /**
   * The second pass. When no shallow grade waits, queue the deeper grade of the next moment:
   * first the candidates (the highest triage scores, at most `candidateCount`), then, with idle time
   * left, the most tactical of the other moves (at most `extraCandidates`). One deeper grade at a time.
   */
  private planDeepening(): void {
    if (this.disposed || this.confirmDepth <= this.baseDepth) return;
    if (this.inFlight || this.queue.length > 0) return;
    const base = [...this.steps.entries()]
      .map(([key, step]) => ({ key, step, grade: this.baseGrades.get(key) }))
      .filter((x): x is { key: string; step: CoachPlyInput; grade: PlyGrade } => x.grade !== undefined)
      .sort((a, b) => a.grade.ply - b.grade.ply);
    if (!base.length) return;
    const scores = triageScores(base.map(x => x.grade));
    const ranked = base.map((x, i) => ({ ...x, score: scores[i] }))
      .sort((a, b) => b.score - a.score || a.grade.ply - b.grade.ply);
    const open = (key: string): boolean => !this.deepTaken.has(key) && !this.confirmCut.has(key);
    const candidates = ranked.slice(0, this.candidateCount).filter(x => x.score >= COACH_DEFAULTS.candidateMinScore);
    let next = candidates.find(x => open(x.key));
    if (!next && this.extraCandidates > 0) {
      const chosen = new Set(candidates.map(x => x.key));
      const extraTaken = [...this.deepTaken].filter(key => this.steps.has(key) && !chosen.has(key)).length;
      if (extraTaken < this.extraCandidates) {
        const rest = ranked.filter(x => !chosen.has(x.key) && open(x.key) && !x.grade.terminal);
        let best: (typeof rest)[number] | undefined, bestForcing = -1;
        for (const x of rest) {
          const f = this.forcing.get(x.key) ?? this.forcingCount(x.step);
          this.forcing.set(x.key, f);
          if (f > bestForcing) { best = x; bestForcing = f; }
        }
        next = best;
      }
    }
    if (!next) return;
    this.deepTaken.add(next.key);
    this.queue.push({
      kind: 'confirm',
      gameId: this.activeGameId,
      cacheKey: next.key,
      depth: this.confirmDepth,
      step: next.step,
      phase: 'best',
      baseGrade: next.grade,
      tries: 0,
      boost: 0,
      lastDepth: 0,
    });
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

  private abortInFlight(requeue: boolean, priority = false): void {
    if (!this.inFlight) {
      // A runner that keeps its worker can still run a slice that an earlier preempt left: priority
      // work must be able to stop it.
      if (priority) this.runner.cancel?.(true);
      return;
    }
    const { job, abort } = this.inFlight;
    this.token++;
    this.inFlight = null;
    abort.abort();
    this.runner.cancel?.(priority);
    if (requeue && !this.disposed) this.requeue(job);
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
  /** Give the coach a complete, plain Bot Brain search result on `pos` (see `WhatIfCoach.noteOpponentSearch`). */
  onBotThink(game: Game, pos: Position, result: Pick<SearchResult, 'score' | 'depth' | 'move' | 'incomplete'>): void;
  /** Instant `< 100 ms` end-of-game reveal from cached background grades. */
  reveal(game: Game, viewerSide?: Color): WhatIfReport;
  dispose(): void;
}

/**
 * Wrap a dedicated low-priority `Engine` worker as a preemptable `CoachSearchRunner`.
 * Calling `cancel()` immediately terminates/silences any in-flight background worker search.
 * `keepWorker`: `cancel()` does nothing. A preempt then drops the late answer (the coach's token goes stale) and the
 * worker finishes its slice, so the next slice pays no new worker and no new search tables.
 * `maxOverlapMs` (with `keepWorker`): when foreground work starts (`cancel(true)`: Bot Brain thinks) and the slice in
 * flight has more than this time left, the worker stops at once. A rerun slice can be long (`maxSliceTimeMs`), and it
 * must not run beside the whole of Bot Brain's think. The next slice then pays a new worker and new tables.
 */
export function createEngineCoachRunner(
  engine: Pick<Engine, 'think' | 'cancel'>,
  gameHandle: Pick<Game, 'identity' | 'context'>,
  options: { keepWorker?: boolean; maxOverlapMs?: number } = {},
): CoachSearchRunner {
  /**
   * The time when the worker is free at the latest; 0 when it is free now or a slice has no time limit.
   * With `keepWorker` a slice that a preempt left runs to its time limit, and the worker runs one search
   * at a time: the next slice starts after it, so its end is the earlier end plus its own time.
   * This is an estimate: it leaves out the load time of a new worker, and a slice can end early.
   */
  let until = 0;
  /** The number of the last search, and the number of the search that the worker has not answered (0: none). */
  let seq = 0, open = 0;
  const stop = (): void => { open = 0; until = 0; engine.cancel(); };
  return {
    search(req) {
      const handle = { identity: gameHandle.identity, context: { ...gameHandle.context, rules: req.rules } } as Game;
      // A slice that a tap stopped still runs in a kept worker. A new slice would wait behind it, and a
      // row of taps would pile slices up until the Engine gives the worker up. With more than the
      // overlap limit left, stop the worker first: the new slice starts in a new worker.
      if (options.keepWorker && open && options.maxOverlapMs !== undefined && until - performance.now() > options.maxOverlapMs) stop();
      const mine = open = ++seq;
      until = req.opts.timeMs !== undefined ? Math.max(until, performance.now()) + req.opts.timeMs : 0;
      const done = (): void => { if (open === mine) { open = 0; until = 0; } };
      const result = engine.think(handle, req.opts, req.pos);
      result.then(done, done);
      return result;
    },
    cancel(priority) {
      if (!open) return; // the worker is idle: nothing to stop, and its tables stay
      if (!options.keepWorker) { stop(); return; }
      if (priority && options.maxOverlapMs !== undefined && until - performance.now() > options.maxOverlapMs) stop();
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
    onBotThink(game, pos, result) {
      const end = pos === game.pos ? game.history.length : game.history.findIndex(h => h.pos === pos);
      if (end >= 0) coach.noteOpponentSearch(game.rules, pos, result, game.history.slice(0, end).map(h => game.context.repetitionIdentity(h.pos)));
    },
    reveal(game, viewerSide) {
      return coach.reveal(game, viewerSide);
    },
    dispose() {
      coach.dispose();
    },
  };
}
