import { dailyNumber, dateOfSet } from './daily-calendar';
import { firstState, openState } from './daily';
import {
  dailySetKey, dailyStore, further, isComplete, loadDailyPuzzles, readDailySet, saveDailyPuzzles,
  type DailyPuzzleState, type DailyStore,
} from './daily-save';

const LEGACY = 'kingdown.dailyPuzzles.v2.legacy';

/** A v1 run knew the last set and streak, but only kept the seals of the active set. */
export function dailyHistory(store: DailyStore | null = dailyStore()) {
  const memory = new Map<number, DailyPuzzleState>();
  const initial = loadDailyPuzzles(store);
  const legacy = loadDailyPuzzles(store, LEGACY)
    ?? (initial && !loadDailyPuzzles(store, dailySetKey(initial.activeSetNumber)) ? initial : null);

  function read(n: number): DailyPuzzleState | null {
    return further(readDailySet(n, store), memory.get(n) ?? null);
  }

  /** Count consecutive dates, even when travel put them in a different order. */
  function streakThrough(n: number): number {
    let days = 0;
    for (let i = n; i > 0; i--) {
      const date = dateOfSet(i);
      if (legacy?.completedOnDate === date) return days + legacy.streak;
      const s = read(i);
      if (!s || !isComplete(s) || !s.streak || s.completedOnDate !== date) break;
      days++;
    }
    return days;
  }

  function open(now: Date): DailyPuzzleState {
    const n = dailyNumber(now), saved = read(n);
    if (saved && isComplete(saved)) {
      return saved.streak ? { ...saved, streak: Math.max(saved.streak, streakThrough(n)) } : saved;
    }
    const previous = n > 1 ? read(n - 1) : null;
    const state = saved ?? openState(previous ?? legacy, now);
    const streak = streakThrough(n - 1);
    if (!streak) return state;
    const date = dateOfSet(n - 1);
    return { ...state, completedSetNumber: legacy?.completedOnDate === date ? legacy.completedSetNumber : n - 1, completedOnDate: date, streak };
  }

  function keep(s: DailyPuzzleState) {
    const n = s.activeSetNumber;
    const best = further(read(n), s)!;
    memory.set(n, best);
    return saveDailyPuzzles(best, store, dailySetKey(n));
  }

  /** Write the date first. On quota errors keep the only copy of an older run intact. */
  function save(s: DailyPuzzleState, mirror = true) {
    const other = loadDailyPuzzles(store);
    const inherited = !legacy || !!loadDailyPuzzles(store, LEGACY) || saveDailyPuzzles(legacy, store, LEGACY);
    const captured = !other || other.activeSetNumber === s.activeSetNumber || keep(other);
    // A board spanning midnight must not replace a newer tab's active set.
    const active = mirror || other?.activeSetNumber === s.activeSetNumber;
    if (keep(s) && active && captured && inherited) saveDailyPuzzles(memory.get(s.activeSetNumber)!, store);
  }

  return {
    open, read, save,
    earlier: (n: number) => read(n) ?? firstState(n),
    solved: (n: number, state = read(n)) => n <= (legacy?.completedSetNumber ?? 0) || !!state && isComplete(state),
  };
}
