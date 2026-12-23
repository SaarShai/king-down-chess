/** Saved Daily progress is read from Home before the puzzle pack opens. */
export { dailyNumber, nextMidnight } from './daily-calendar';
export const DAILY_PUZZLES_KEY = 'kingdown.dailyPuzzles.v1';
export const PUZZLES_PER_SET = 3;
/** The hearts at the start of each set. */
export const SET_HEARTS = 2;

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
  /** The last completed set and its local YYYY-MM-DD date (UTC in old saves), or null before the first. */
  completedSetNumber: number | null;
  completedOnDate: string | null;
  /** Sets completed on consecutive dates. An earlier set earns no day. */
  streak: number;
}

/** The active set is complete. */
export const isComplete = (s: DailyPuzzleState): boolean => s.completedSetNumber === s.activeSetNumber && s.results.length === PUZZLES_PER_SET;

const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
const isCount = (v: unknown, min: number): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= min;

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

export type DailyStore = Pick<Storage, 'getItem' | 'setItem'>;
export const dailyStore = (): DailyStore | null => { try { return globalThis.localStorage ?? null; } catch { return null; } };

/** The saved state, or null when there is none or it is not readable. */
export function loadDailyPuzzles(store: DailyStore | null = dailyStore(), key = DAILY_PUZZLES_KEY): DailyPuzzleState | null {
  try {
    const raw = store?.getItem(key);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    return isDailyPuzzleState(value) ? value : null;
  } catch { return null; }
}

/** Write the state. False when the storage refuses it (the run goes on in memory). */
export function saveDailyPuzzles(s: DailyPuzzleState, store: DailyStore | null = dailyStore(), key = DAILY_PUZZLES_KEY): boolean {
  try { store?.setItem(key, JSON.stringify(s)); return !!store; } catch { return false; }
}

/** Each numbered set has its own key. A tab saving a different date cannot overwrite this one. */
export const dailySetKey = (n: number) => `kingdown.dailyPuzzles.v2.${n}`;

/** An older tab can still write v1. Never roll back a solve or refund hearts on a stale write. */
export function further(a: DailyPuzzleState | null, b: DailyPuzzleState | null): DailyPuzzleState | null {
  if (!a || !b) return a ?? b;
  if (a.results.length !== b.results.length) return a.results.length > b.results.length ? a : b;
  if (isComplete(a)) return a;
  if (a.heartsLeft !== b.heartsLeft) return a.heartsLeft < b.heartsLeft ? a : b;
  return b.missed && !a.missed ? b : a;
}

export function readDailySet(n: number, store: DailyStore | null = dailyStore(), active = loadDailyPuzzles(store)) {
  const saved = loadDailyPuzzles(store, dailySetKey(n));
  return further(saved?.activeSetNumber === n ? saved : null, active?.activeSetNumber === n ? active : null);
}
