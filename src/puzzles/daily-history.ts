import { dailyNumber, dateOfSet } from './daily-calendar';
import { firstState, openState } from './daily';
import { DAILY_PUZZLES_KEY, further, isComplete, isDailyPuzzleState, loadDailyPuzzles, readDailySet, saveDailyPuzzles, type DailyPuzzleState } from './daily-save';
import { dailySetKey, dailyStore, pendingDaily, type DailyStore } from './daily-storage';

/**
 * The runs of the version before dated sets, oldest first. That version solved its sets one after the other, from
 * `from` (1 when absent) to `completedSetNumber`, and only kept the seals of its active set. A player has one such run
 * from before dated sets, and one more after each undo of a release.
 */
type OldRun = DailyPuzzleState & { from?: number };
const OLD_RUNS = 'kingdown.dailyPuzzles.v2.legacy';

function storedRuns(store: DailyStore | null): OldRun[] {
  try {
    // An earlier build kept the first run alone, with no list.
    const value: unknown = JSON.parse(store?.getItem(OLD_RUNS) ?? '[]');
    return [value].flat().filter(isDailyPuzzleState);
  } catch { return []; }
}

/** The run in v1 that only the older version can have written, or null. */
function newOldRun(store: DailyStore | null, runs: OldRun[]): OldRun | null {
  const v1 = loadDailyPuzzles(store), last = v1?.completedSetNumber;
  if (!store || !v1 || !last) return null;
  // This version writes the dated record first, then the same bytes to v1.
  if (store.getItem(DAILY_PUZZLES_KEY) === store.getItem(dailySetKey(v1.activeSetNumber))) return null;
  const known = (s: DailyPuzzleState | null) => s?.completedSetNumber === last && s.completedOnDate === v1.completedOnDate && s.streak >= v1.streak;
  if (known(loadDailyPuzzles(store, dailySetKey(last))) || runs.some(known)) return null;
  // After an undo the older version goes on from the last dated record. With no record, its run began at set 1.
  let from = last;
  while (from > 1 && !loadDailyPuzzles(store, dailySetKey(from))) from--;
  return { ...v1, from };
}

export function dailyHistory(store: DailyStore | null = dailyStore()) {
  const pending = pendingDaily(store);
  let runs: OldRun[] = [];

  /** Read the runs again: another tab, or an older one, can write at any time. True when v1 holds a new run. */
  function readRuns(): boolean {
    runs = storedRuns(store);
    const found = newOldRun(store, runs);
    if (found) runs.push(found);
    return !!found;
  }
  function keepRuns(): boolean {
    if (!readRuns()) return true;
    try { store!.setItem(OLD_RUNS, JSON.stringify(runs)); return true; } catch { return false; }
  }
  readRuns();
  const endedOn = (date: string) => runs.filter(run => run.completedOnDate === date).sort((a, b) => b.streak - a.streak)[0];
  /** The older run that reaches date `n`. Its dates are UTC: east of UTC, an early solve has the date of the day before. */
  const oldRun = (n: number) => endedOn(dateOfSet(n))
    ?? (new Date(dateOfSet(n)).getTimezoneOffset() < 0 ? endedOn(dateOfSet(n - 1)) : undefined);

  const read = (n: number) => readDailySet(n, store);

  /** Count consecutive dates, even when travel put them in a different order. */
  function streakThrough(n: number): number {
    let days = 0, best = 0;
    for (let i = n; i > 0; i--) {
      const s = read(i);
      best = Math.max(best, days + (oldRun(i)?.streak ?? 0));
      if (!s || !isComplete(s) || !s.streak || s.completedOnDate !== dateOfSet(i)) break;
      best = Math.max(best, ++days);
    }
    return best;
  }

  /** Give a set in play the last result and the streak that its date continues. */
  function credited(state: DailyPuzzleState): DailyPuzzleState {
    readRuns();
    const n = state.activeSetNumber, today = endedOn(dateOfSet(n)), streak = streakThrough(n - 1);
    // The older version may already have credited this date for a lower set number.
    if (today && today.completedSetNumber !== n && today.streak > streak) {
      const { completedSetNumber, completedOnDate, streak } = today;
      return { ...state, completedSetNumber, completedOnDate, streak };
    }
    if (!streak) return state;
    return { ...state, completedSetNumber: oldRun(n - 1)?.completedSetNumber ?? n - 1, completedOnDate: dateOfSet(n - 1), streak };
  }

  function open(now: Date): DailyPuzzleState {
    readRuns();
    const n = dailyNumber(now), saved = read(n);
    if (saved && isComplete(saved)) {
      return saved.streak ? { ...saved, streak: Math.max(saved.streak, streakThrough(n)) } : saved;
    }
    const previous = n > 1 ? read(n - 1) : null;
    return credited(saved ?? openState(previous ?? runs.at(-1) ?? null, now));
  }

  function keep(s: DailyPuzzleState) {
    const n = s.activeSetNumber;
    const best = further(read(n), s)!;
    if (saveDailyPuzzles(best, store, dailySetKey(n))) {
      pending.delete(n);
      return best;
    }
    pending.set(n, best);
    return null;
  }

  /** Write the date first. On quota errors keep the only copy of an older run intact. */
  function save(s: DailyPuzzleState, mirror = true) {
    const other = loadDailyPuzzles(store);
    const captured = keepRuns() && (!other || other.activeSetNumber === s.activeSetNumber || !!keep(other));
    // A board spanning midnight must not replace a newer tab's active set.
    const active = mirror || other?.activeSetNumber === s.activeSetNumber;
    const saved = keep(s);
    if (!saved || !active || !captured) return;
    // The old reader needs the date and streak for rollback. It can show a finished
    // result, but applying an unfinished launch index would skip a different puzzle.
    if (!saved.order || isComplete(saved)) {
      // Older readers understand the three seals but cannot read a new order marker.
      saveDailyPuzzles(saved.order === 'review' ? { ...saved, order: undefined } : saved, store);
    } else if (other?.activeSetNumber !== s.activeSetNumber) {
      const { completedSetNumber, completedOnDate, streak } = saved;
      saveDailyPuzzles({ ...firstState(s.activeSetNumber), order: undefined, completedSetNumber, completedOnDate, streak }, store);
    }
  }

  return {
    open, read, save, credited,
    /** True while the storage refuses a finished set that it does not hold: only this tab knows the result. */
    unsaved(n: number) {
      return pending.has(n) && ![dailySetKey(n), DAILY_PUZZLES_KEY].some(key => {
        const kept = loadDailyPuzzles(store, key);
        return kept?.activeSetNumber === n && isComplete(kept);
      });
    },
    earlier: (n: number) => read(n) ?? firstState(n),
    solved: (n: number, state = read(n)) => runs.some(run => (run.from ?? 1) <= n && n <= run.completedSetNumber!) || !!state && isComplete(state),
  };
}
