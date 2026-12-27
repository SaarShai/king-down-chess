/**
 * The Gauntlet run as a pure state machine. Each function returns a new state and never changes its
 * input. A call that does not fit the run's status returns the input state unchanged.
 *
 *   selecting --pickStarter--> playing --resolveBattle(win, battles 1-4)--> drafting --applyDraft--> playing
 *   playing --resolveBattle(win, battle 5)--> won
 *   playing --resolveBattle(loss | draw), hearts left--> playing (the same battle again)
 *   playing --resolveBattle(loss | draw), no hearts left--> lost
 */
import { DEFAULT_RULES, LETTERS, type PieceType } from '../rules/engine';
import { TODAYS_PROMOTION, TODAYS_READING } from '../rules/readings';
import type { Game } from '../game';
import { applyOption, draftFor, pieceValue } from './draft';
import { battleGameAt, battleStartFen, generateLadder, generateStarters } from './encounters';
import { dailyNumber, isDateKey, isSeed } from './rng';
import { dailyStreakOn, recordFinish } from './store';
import type { BattleStatus, GauntletMode, GauntletRunState, GauntletShareSummary, GauntletStats, StarterWarband } from './types';

/**
 * The hearts of a run: each lost or drawn battle spends one, and a run with none left ends.
 * Set 1 for Ironman. A won battle is `won-retry` when it spent a heart; the state has no retry
 * field, so `retried` counts it from the hearts, which is exact while a run spends at most one
 * heart per battle before it ends (true for 1 or 2 hearts).
 */
export const MAX_HEARTS = 2;

/** The number of battles in a run. */
export const BATTLES = 5;

function createRun(mode: GauntletMode, seed: string, dateKey: string | null): GauntletRunState {
  const battles = generateLadder(mode, seed), [first] = generateStarters(mode, seed);
  return {
    version: 1,
    beastChainMax: DEFAULT_RULES.beastChainMax,
    readings: TODAYS_READING, promotion: TODAYS_PROMOTION,
    id: mode === 'daily' ? `daily-${dateKey}` : `practice-${seed}`,
    mode, dateKey, seed,
    dailyNumber: dateKey ? dailyNumber(dateKey) : null,
    battleIndex: 0,
    hearts: MAX_HEARTS, maxHearts: MAX_HEARTS,
    playerBack: first.back, playerKing: { ...first.king }, playerHand: [...first.hand],
    battles,
    outcomes: battles.map(() => 'locked' as BattleStatus),
    battleTurns: battles.map(() => 0),
    totalTurns: 0, totalCaptures: 0,
    activeStartFen: null, activeMoves: [], activeStaged: [],
    pendingDraft: null,
    status: 'selecting',
  };
}

/** A new Daily run of a UTC day (`YYYY-MM-DD`). Every player of that day gets the same run. */
export function createDailyRun(dateKey: string): GauntletRunState {
  if (!isDateKey(dateKey)) throw new Error(`bad date key ${dateKey}`);
  return createRun('daily', `daily-${dateKey}`, dateKey);
}

/** A new Practice run of a seed (1 to 32 letters, digits, `_` or `-`). */
export function createPracticeRun(seed: string): GauntletRunState {
  if (!isSeed(seed)) throw new Error(`bad practice seed ${seed}`);
  return createRun('practice', seed, null);
}

/** The starting warbands of a run: 1 for Daily, 3 for Practice. */
export const startersOf = (state: GauntletRunState): StarterWarband[] => generateStarters(state.mode, state.seed);

/** Take starting warband `choiceIndex` and start battle 1. Only while the run is `selecting`. */
export function pickStarter(state: GauntletRunState, choiceIndex: number): GauntletRunState {
  if (state.status !== 'selecting') return state;
  const starter = startersOf(state)[choiceIndex];
  if (!starter) return state;
  return startBattle({ ...state, playerBack: starter.back, playerKing: { ...starter.king }, playerHand: [...starter.hand] });
}

/** Start (or start again) the current battle: a new start FEN, no moves, status `playing`. */
export function startBattle(state: GauntletRunState): GauntletRunState {
  if (state.status === 'won' || state.status === 'lost' || state.status === 'drafting') return state;
  const battle = state.battles[state.battleIndex];
  if (!battle) return state;
  const outcomes = [...state.outcomes];
  outcomes[state.battleIndex] = 'current';
  return {
    ...state, outcomes,
    activeStartFen: battleStartFen(state.playerBack, battle.bossBack),
    activeMoves: [], activeStaged: [], pendingDraft: null,
    status: 'playing',
  };
}

/** Keep the moves of the battle so far (long algebraic, both sides) and the staged input, for a reload. */
export function recordProgress(state: GauntletRunState, moves: readonly string[], staged: readonly string[] = []): GauntletRunState {
  if (state.status !== 'playing') return state;
  return { ...state, activeMoves: [...moves], activeStaged: [...staged] };
}

/** True when the current battle already spent a heart (see `MAX_HEARTS`). */
export function retried(state: GauntletRunState): boolean {
  const spent = state.maxHearts - state.hearts;
  const before = state.outcomes.slice(0, state.battleIndex).filter(o => o === 'won-retry').length;
  return spent > before;
}

/**
 * The end of the current battle. `turns` and `captures` add to the run totals for every try.
 * A win of battles 1 to 4 opens the draft; a win of battle 5 wins the run. A loss or a draw spends a
 * heart: with hearts left the same battle starts again, with none the run is lost.
 */
export function resolveBattle(state: GauntletRunState, outcome: 'win' | 'loss' | 'draw', turns = 0, captures = 0): GauntletRunState {
  if (state.status !== 'playing') return state;
  const i = state.battleIndex, t = Math.max(0, Math.floor(turns)), c = Math.max(0, Math.floor(captures));
  const outcomes = [...state.outcomes], battleTurns = [...state.battleTurns];
  battleTurns[i] += t;
  const base = { ...state, outcomes, battleTurns, totalTurns: state.totalTurns + t, totalCaptures: state.totalCaptures + c };
  const done = { activeStartFen: null, activeMoves: [], activeStaged: [] };
  if (outcome === 'win') {
    outcomes[i] = retried(state) ? 'won-retry' : 'won-clean';
    if (i === state.battles.length - 1) return { ...base, ...done, pendingDraft: null, status: 'won' };
    return { ...base, ...done, pendingDraft: draftFor(state), status: 'drafting' };
  }
  const hearts = state.hearts - 1;
  if (hearts > 0) return startBattle({ ...base, hearts });
  outcomes[i] = 'lost';
  return { ...base, ...done, hearts: 0, pendingDraft: null, status: 'lost' };
}

/** Take spoil `optionId` of the open draft and start the next battle. */
export function applyDraft(state: GauntletRunState, optionId: string): GauntletRunState {
  if (state.status !== 'drafting' || !state.pendingDraft) return state;
  const option = state.pendingDraft.find(o => o.id === optionId);
  if (!option) return state;
  const w = applyOption({ back: state.playerBack, king: state.playerKing, hand: state.playerHand }, option);
  return startBattle({
    ...state,
    playerBack: w.back, playerKing: { ...w.king }, playerHand: [...w.hand],
    battleIndex: state.battleIndex + 1,
    pendingDraft: null,
    status: 'selecting',
  });
}

/**
 * The piece to show on the share card: the army's most valuable new piece (not a rook, knight,
 * bishop or queen), else its queen, else its most valuable piece; the leftmost on a tie.
 */
export function starPieceOf(back: string): PieceType | null {
  const pieces = [...back].filter(ch => ch !== 'K');
  const best = (list: string[]): string | undefined => list.reduce<string | undefined>((a, ch) => (a === undefined || pieceValue(ch) > pieceValue(a) ? ch : a), undefined);
  const pick = best(pieces.filter(ch => !'RNBQ'.includes(ch))) ?? (pieces.includes('Q') ? 'Q' : best(pieces));
  return pick ? (LETTERS.indexOf(pick) as PieceType) : null;
}

/**
 * The share summary of a finished run. The streak counts this run (`recordFinish` is safe to call
 * again for the same day), so `stats` may be from before or after the finish. Throws for a run that
 * has not finished.
 */
export function toShareSummary(state: GauntletRunState, stats: GauntletStats | null): GauntletShareSummary {
  if (state.status !== 'won' && state.status !== 'lost') throw new Error(`run ${state.id} has not finished`);
  const after = recordFinish(stats, state);
  return {
    mode: state.mode, dateKey: state.dateKey, dailyNumber: state.dailyNumber, seed: state.seed,
    status: state.status,
    battlesCleared: state.outcomes.filter(o => o === 'won-clean' || o === 'won-retry').length,
    totalBattles: 5,
    heartsLeft: state.hearts, maxHearts: state.maxHearts,
    totalTurns: state.totalTurns,
    outcomes: [...state.outcomes],
    playerBack: state.playerBack, playerKing: { ...state.playerKing }, playerHand: [...state.playerHand],
    starPiece: starPieceOf(state.playerBack),
    streak: state.mode === 'daily' && state.dateKey ? dailyStreakOn(after, state.dateKey) : 0,
  };
}

export interface RestoredBattle {
  game: Game;
  startFen: string;
  /** The saved moves that replayed. */
  replayed: number;
  /** True when every saved move replayed. */
  complete: boolean;
  /** The saved staged moves, kept only when all replayed and each is legal now; else empty. */
  staged: string[];
  /** The end of the battle when the saved moves end it (a reload during the result animation); else null. */
  outcome: 'win' | 'loss' | 'draw' | null;
}

/** The result of a battle game for the player (side 0), or null while it is in play. */
export function battleOutcome(game: Pick<Game, 'status' | 'pos'>): 'win' | 'loss' | 'draw' | null {
  if (game.status === 'playing') return null;
  if (game.status === 'checkmate') return game.pos.turn === 1 ? 'win' : 'loss';
  return 'draw';
}

/**
 * The game of the battle in play after a reload: the saved start FEN, then the saved moves, so the
 * game's history and repetition counts are as before. Null when no battle is in play or the saved
 * start does not read.
 */
export function restoreBattleGame(state: GauntletRunState): RestoredBattle | null {
  if (state.status !== 'playing' || !state.activeStartFen) return null;
  let game: Game;
  try { game = battleGameAt(state, state.battleIndex, state.activeStartFen); } catch { return null; }
  const replayed = game.playLan(state.activeMoves, 'recorded');
  const complete = replayed === state.activeMoves.length;
  const lans = complete && game.status === 'playing' ? new Set(game.legal.map(m => game.context.toLan(game.pos, m))) : new Set<string>();
  const staged = state.activeStaged.every(s => lans.has(s)) ? [...state.activeStaged] : [];
  return { game, startFen: state.activeStartFen, replayed, complete, staged, outcome: complete ? battleOutcome(game) : null };
}
