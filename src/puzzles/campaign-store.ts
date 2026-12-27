/**
 * The Learn progress: the solved campaign puzzles, the puzzle in play, and the misses and hints of each.
 * The state is one value in `kingdown.learn.v1`. The store reads and writes only that key: never the
 * saved game (`kingdown.save`) or the Daily Puzzles (`kingdown.dailyPuzzles.v1`).
 * The transitions are pure. `now` comes from the caller.
 */
import { CAMPAIGN_IDS } from './campaign';

export const LEARN_KEY = 'kingdown.learn.v1';

export interface LearnState {
  version: 1;
  /** The solved puzzle ids, in the order of their first solve. Each id one time. */
  solved: string[];
  /** The campaign index of the puzzle in play (from 0). */
  current: number;
  /** The wrong turns of each puzzle id. */
  misses: Record<string, number>;
  /** The hints that the player asked for, for each puzzle id. */
  hintsUsed: Record<string, number>;
  /** The time (ISO 8601) of the first solve of the last unsolved puzzle, or null. */
  completedAt: string | null;
  /** The clips of the Guide after which the player has done the same move. They count for no score. */
  tried?: string[];
}

const KNOWN = new Set(CAMPAIGN_IDS);
const LAST = CAMPAIGN_IDS.length - 1;

/** The first state of a new player: no puzzle solved, puzzle 1 in play. */
export const firstState = (): LearnState => ({ version: 1, solved: [], current: 0, misses: {}, hintsUsed: {}, completedAt: null });

/** The player solved each campaign puzzle. */
export const isComplete = (s: LearnState): boolean => CAMPAIGN_IDS.every(id => s.solved.includes(id));

/** The first puzzle that is not solved. When all are solved: the puzzle after `current`, the last one at most. */
export function nextIndex(s: LearnState): number {
  const open = CAMPAIGN_IDS.findIndex(id => !s.solved.includes(id));
  return open >= 0 ? open : Math.min(s.current + 1, LAST);
}

/**
 * The state for a visit: the saved state, or the first state. With `index`, that puzzle is in play
 * when it is open: a solved puzzle (a replay) or the first puzzle that is not solved. A locked index changes nothing.
 */
export function openState(saved: LearnState | null, index?: number): LearnState {
  const s = saved ?? firstState();
  if (index === undefined || !Number.isInteger(index) || index < 0 || index > LAST) return s;
  const open = s.solved.includes(CAMPAIGN_IDS[index]) || index <= nextIndex(s);
  return open ? { ...s, current: index } : s;
}

/** Puzzle `id` is solved. A replay of a solved puzzle keeps all progress. The next puzzle comes into play. */
export function recordSolve(s: LearnState, id: string, now: Date): LearnState {
  if (!KNOWN.has(id)) return s;
  const solved = s.solved.includes(id) ? s.solved : [...s.solved, id];
  const after: LearnState = { ...s, solved, current: CAMPAIGN_IDS.indexOf(id) };
  const completedAt = s.completedAt ?? (isComplete(after) ? now.toISOString() : null);
  return { ...after, current: nextIndex(after), completedAt };
}

const bump = (counts: Record<string, number>, id: string): Record<string, number> => ({ ...counts, [id]: (counts[id] ?? 0) + 1 });

/** One wrong turn on puzzle `id`. */
export const recordMiss = (s: LearnState, id: string): LearnState => KNOWN.has(id) ? { ...s, misses: bump(s.misses, id) } : s;

/** One hint on puzzle `id`. */
export const recordHint = (s: LearnState, id: string): LearnState => KNOWN.has(id) ? { ...s, hintsUsed: bump(s.hintsUsed, id) } : s;

/** A new start: the first state. Save it to clear the saved progress. */
export const reset = (): LearnState => firstState();

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isTime = (v: unknown): v is string => typeof v === 'string' && v.length <= 40 && !Number.isNaN(Date.parse(v));

/** Only the counts of known ids, in a new object (no key of the stored value comes through). */
const knownCounts = (v: Record<string, unknown>): Record<string, number> =>
  Object.fromEntries(CAMPAIGN_IDS.filter(id => Object.prototype.hasOwnProperty.call(v, id) && isCount(v[id]) && v[id] > 0).map(id => [id, v[id] as number]));

/**
 * A stored value as a state, or null. The shape must be exact: version 1, the types of each field.
 * Then the unknown puzzle ids drop out, and `current` and `completedAt` must agree with what is left.
 */
export function toLearnState(v: unknown): LearnState | null {
  if (!isRecord(v) || v.version !== 1) return null;
  const { solved, current, misses, hintsUsed, completedAt } = v;
  if (!Array.isArray(solved) || !solved.every(id => typeof id === 'string')) return null;
  if (!isCount(current) || !isRecord(misses) || !isRecord(hintsUsed)) return null;
  if (!Object.values(misses).every(isCount) || !Object.values(hintsUsed).every(isCount)) return null;
  if (completedAt !== null && !isTime(completedAt)) return null;
  const ids = [...new Set(solved as string[])].filter(id => KNOWN.has(id));
  const s: LearnState = { version: 1, solved: ids, current: 0, misses: knownCounts(misses), hintsUsed: knownCounts(hintsUsed), completedAt: null };
  s.current = current <= LAST && (ids.includes(CAMPAIGN_IDS[current]) || current <= nextIndex(s)) ? current : nextIndex(s);
  s.completedAt = isComplete(s) ? completedAt : null;
  if (Array.isArray(v.tried)) s.tried = [...new Set(v.tried.filter(id => typeof id === 'string' && /^[a-z-]{1,24}$/.test(id)))] as string[];
  return s;
}

/** The storage that the store uses: `localStorage`, or a test double. */
export type Store = Pick<Storage, 'getItem' | 'setItem'>;
const local = (): Store | null => { try { return globalThis.localStorage ?? null; } catch { return null; } };

/** The saved state, or null when there is none or it is not readable. It never throws. */
export function loadLearn(store: Store | null = local()): LearnState | null {
  try {
    const raw = store?.getItem(LEARN_KEY);
    if (!raw) return null;
    return toLearnState(JSON.parse(raw));
  } catch { return null; }
}

/** Write the state. False when there is no storage or it refuses the value (the run goes on in memory). It never throws. */
export function saveLearn(s: LearnState, store: Store | null = local()): boolean {
  try { if (!store) return false; store.setItem(LEARN_KEY, JSON.stringify(s)); return true; } catch { return false; }
}
