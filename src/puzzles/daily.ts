/**
 * The Daily Puzzles run: three puzzles in each numbered set, and the rules of the next set. No DOM.
 * - Rule A: a set that is not complete stays until the player completes it, on any later day.
 * - Rule B: a set completed on UTC day D shows its result for the rest of D; on a later day set N+1 opens.
 * - Rule C: a wrong move costs one heart (never below 0) and marks the puzzle "retry"; the player always
 *   can try again, so each set can end.
 * The state is one value in `kingdown.dailyPuzzles.v1`. The run never writes the saved game.
 */
import { DAILY_SETS } from './daily-sets';
import { seasonPuzzle } from './season-1';
import type { TacticPuzzle } from './types';

export const DAILY_PUZZLES_KEY = 'kingdown.dailyPuzzles.v1';
export const PUZZLES_PER_SET = 3;
/** The hearts at the start of each set. */
export const SET_HEARTS = 2;
export const SEAL_TITLES = ['Warm-up', 'Tactic', 'Crown'] as const;
export const SEAL_NUMERALS = ['I', 'II', 'III'] as const;

/** `clean`: solved with no wrong move. `retry`: solved after one or more wrong moves. */
export type SealResult = 'clean' | 'retry';

export interface DailyPuzzleState {
  version: 1;
  /** The set in play or, after its end, the completed set (from 1). */
  activeSetNumber: number;
  /** The puzzle in play: 0, 1 or 2. It stays 2 when the set is complete. */
  puzzleIndex: 0 | 1 | 2;
  /** One result for each solved puzzle of the active set. */
  results: SealResult[];
  /** The puzzle in play had a wrong move. */
  missed: boolean;
  heartsLeft: number;
  /** The last completed set and its UTC day (YYYY-MM-DD), or null before the first. */
  completedSetNumber: number | null;
  completedOnDate: string | null;
  /** Sets completed on consecutive UTC days, the last one included. */
  streak: number;
}

/** The UTC day of `now` (YYYY-MM-DD). */
export const dayKey = (now: Date): string => now.toISOString().slice(0, 10);
const dayBefore = (key: string): string => dayKey(new Date(Date.parse(`${key}T00:00:00Z`) - 86_400_000));

const newSet = (setNumber: number, last: Pick<DailyPuzzleState, 'completedSetNumber' | 'completedOnDate' | 'streak'>): DailyPuzzleState => ({
  version: 1, activeSetNumber: setNumber, puzzleIndex: 0, results: [], missed: false, heartsLeft: SET_HEARTS,
  completedSetNumber: last.completedSetNumber, completedOnDate: last.completedOnDate, streak: last.streak,
});

/** The first state of a new player: set 1, puzzle 1. */
export const firstState = (): DailyPuzzleState => newSet(1, { completedSetNumber: null, completedOnDate: null, streak: 0 });

/** The active set is complete. */
export const isComplete = (s: DailyPuzzleState): boolean => s.completedSetNumber === s.activeSetNumber && s.results.length === PUZZLES_PER_SET;

const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
const isCount = (v: unknown, min: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min;

export function isDailyPuzzleState(v: unknown): v is DailyPuzzleState {
  if (!v || typeof v !== 'object') return false;
  const s = v as Record<string, unknown>;
  if (s.version !== 1 || !isCount(s.activeSetNumber, 1) || ![0, 1, 2].includes(s.puzzleIndex as number)) return false;
  if (!Array.isArray(s.results) || s.results.length > PUZZLES_PER_SET || !s.results.every(r => r === 'clean' || r === 'retry')) return false;
  if (typeof s.missed !== 'boolean' || !isCount(s.heartsLeft, 0) || (s.heartsLeft as number) > SET_HEARTS || !isCount(s.streak, 0)) return false;
  if (s.completedSetNumber !== null && !isCount(s.completedSetNumber, 1)) return false;
  if (s.completedOnDate !== null && !isDay(s.completedOnDate)) return false;
  if ((s.completedSetNumber === null) !== (s.completedOnDate === null)) return false;
  const complete = s.completedSetNumber === s.activeSetNumber;
  // A live set has one result for each puzzle before the one in play; a complete set has three.
  return complete ? s.results.length === PUZZLES_PER_SET && s.puzzleIndex === 2 : s.results.length === s.puzzleIndex;
}

/**
 * The state for a visit on `now`. Rule A: a set that is not complete comes back as it is, on any day.
 * Rule B: a set completed on an earlier UTC day gives set N+1, fresh. A set completed on this day stays.
 */
export function openState(saved: DailyPuzzleState | null, now: Date): DailyPuzzleState {
  if (!saved) return firstState();
  if (!isComplete(saved) || dayKey(now) <= saved.completedOnDate!) return saved;
  const { completedSetNumber, completedOnDate, streak } = saved;
  return newSet(saved.activeSetNumber + 1, { completedSetNumber, completedOnDate, streak });
}

/** Rule C: a wrong move. The puzzle stays; it becomes a "retry" seal and costs one heart. */
export function recordMiss(s: DailyPuzzleState): DailyPuzzleState {
  if (isComplete(s)) return s;
  return { ...s, missed: true, heartsLeft: Math.max(0, s.heartsLeft - 1) };
}

/** The puzzle in play is solved: the next puzzle, or the end of the set on the UTC day of `now`. */
export function recordSolve(s: DailyPuzzleState, now: Date): DailyPuzzleState {
  if (isComplete(s)) return s;
  const results = [...s.results, s.missed ? 'retry' : 'clean'] as SealResult[];
  if (s.puzzleIndex < 2) return { ...s, results, puzzleIndex: (s.puzzleIndex + 1) as 1 | 2, missed: false };
  const today = dayKey(now);
  const streak = s.completedOnDate === dayBefore(today) ? s.streak + 1 : s.completedOnDate === today ? s.streak : 1;
  return { ...s, results, missed: false, completedSetNumber: s.activeSetNumber, completedOnDate: today, streak };
}

/** The three puzzles of set `n`. After the last set of the table, the table starts again. */
export function setPuzzles(n: number): [TacticPuzzle, TacticPuzzle, TacticPuzzle] {
  const ids = DAILY_SETS[(Math.max(1, n) - 1) % DAILY_SETS.length];
  return ids.map(id => {
    const p = seasonPuzzle(id);
    if (!p) throw new Error(`no puzzle ${id}`);
    return p;
  }) as [TacticPuzzle, TacticPuzzle, TacticPuzzle];
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;
const local = (): Store | null => { try { return globalThis.localStorage ?? null; } catch { return null; } };

/** The saved state, or null when there is none or it is not readable. */
export function loadDailyPuzzles(store: Store | null = local()): DailyPuzzleState | null {
  try {
    const raw = store?.getItem(DAILY_PUZZLES_KEY);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    return isDailyPuzzleState(value) ? value : null;
  } catch { return null; }
}

/** Write the state. False when the storage refuses it (the run goes on in memory). */
export function saveDailyPuzzles(s: DailyPuzzleState, store: Store | null = local()): boolean {
  try { store?.setItem(DAILY_PUZZLES_KEY, JSON.stringify(s)); return !!store; } catch { return false; }
}

export const DAILY_PUZZLES_SITE = 'https://kingdown.dev/?daily=1';
/** 🥇 a clean seal, 🥈 a seal after a retry, ⬜ a puzzle not solved yet. */
export const sealGrid = (results: readonly SealResult[]): string =>
  Array.from({ length: PUZZLES_PER_SET }, (_, i) => results[i] === 'clean' ? '🥇' : results[i] === 'retry' ? '🥈' : '⬜').join('');

/** The share text: no board, no move, no square. "⚔️ King Down Daily #1 · 3/3 · 🥇🥇🥈". */
export function dailyShareText(s: DailyPuzzleState): string {
  const lines = [`⚔️ King Down Daily #${s.activeSetNumber} · ${s.results.length}/${PUZZLES_PER_SET} · ${sealGrid(s.results)}`];
  if (s.streak > 0 && isComplete(s)) lines.push(`🔥 Streak: ${s.streak}`);
  lines.push(DAILY_PUZZLES_SITE);
  return lines.join('\n');
}
