import { describe, expect, it, vi } from 'vitest';
import { DAILY_PUZZLES_KEY, firstState, isComplete, isDailyPuzzleState, loadDailyPuzzles, recordMiss, recordSolve, saveDailyPuzzles, setPuzzles, type DailyPuzzleState } from './daily';
import { DAILY_SETS, LAUNCH_SETS } from './daily-sets';
import { SEASON_1_SETS } from './season-1';
import { dailyHistory } from './daily-history';
import { dailySetKey } from './daily-storage';

const on = (n: number) => new Date(2026, 10, 29 + n, 12);
const finish = (s: DailyPuzzleState, date = on(s.activeSetNumber), earlier = false) => {
  for (let i = 0; i < 3; i++) s = recordSolve(s, date, earlier);
  return s;
};
function memory() {
  const data = new Map<string, string>();
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, raw: string) => { data.set(key, raw); }, data };
}

describe('the Daily history on this device', () => {
  it('keeps every prior trio, missed turn, seal and streak across exchanges', () => {
    for (const [index, trio] of DAILY_SETS.entries()) {
      if (trio === LAUNCH_SETS[index]) continue;
      const n = index + 1, date = on(n);
      for (const order of [undefined, 'launch', 'review'] as const) {
        const sets = order === 'review' ? DAILY_SETS : order === 'launch' ? LAUNCH_SETS : SEASON_1_SETS;
        const store = memory();
        let state: DailyPuzzleState = { ...firstState(n), order };
        for (let seal = 0; seal < 3; seal++) {
          state = recordMiss(state);
          dailyHistory(store).save(state, false);
          const resumed = dailyHistory(store).earlier(n);
          expect(resumed).toEqual(state);
          expect(setPuzzles(resumed).map(p => p.id)).toEqual(sets[index]);
          state = recordSolve(resumed, date, true);
        }
        dailyHistory(store).save(state, false);
        expect(dailyHistory(store).earlier(n)).toMatchObject({ streak: 0, results: ['retry', 'retry', 'retry'] });
        expect(dailyHistory(store).solved(n)).toBe(true);
        expect(setPuzzles(dailyHistory(store).earlier(n)).map(p => p.id)).toEqual(sets[index]);
      }
      const store = memory(), history = dailyHistory(store);
      if (n > 1) history.save(finish(history.open(on(n - 1))));
      const state = history.open(date);
      expect(state.order).toBe('review');
      expect(setPuzzles(state).map(p => p.id)).toEqual(trio);
      history.save(recordSolve(state, date));
      expect(loadDailyPuzzles(store)?.results).toEqual([]);
      history.save(finish(dailyHistory(store).open(date)));
      expect(dailyHistory(store).open(date).order).toBe('review');
      expect(dailyHistory(store).open(on(n + 1)).streak).toBe(n > 1 ? 2 : 1);
      expect(loadDailyPuzzles(store)?.results).toEqual(['clean', 'clean', 'clean']);
    }
  });

  it('keeps the original trio and streak for a started set when the launch order changes', () => {
    const store = memory(), date = on(28);
    const old = recordSolve({ ...firstState(), activeSetNumber: 28, completedSetNumber: 27, completedOnDate: '2026-12-26', streak: 27 }, date);
    saveDailyPuzzles(old, store);
    const history = dailyHistory(store), resumed = history.open(date);
    expect(setPuzzles(resumed)[0].id).toBe('last-witness');
    expect(resumed.puzzleIndex).toBe(1);
    history.save(recordMiss(resumed));
    saveDailyPuzzles(recordSolve(old, date), store);
    const later = dailyHistory(store).earlier(28);
    expect(later.results).toEqual(['clean', 'retry']);
    expect(setPuzzles(later)).toEqual(setPuzzles(resumed));
    expect(recordSolve(later, date).streak).toBe(28);
  });

  it('does not merge a later v1 seal into the new trio or send that trio to an old reader', () => {
    const store = memory(), date = on(28), history = dailyHistory(store);
    const fresh = history.open(date);
    history.save(fresh);
    expect(loadDailyPuzzles(store)).toEqual({ ...firstState(), activeSetNumber: 28 });
    saveDailyPuzzles(recordSolve({ ...firstState(), activeSetNumber: 28 }, date), store);
    const reopened = dailyHistory(store).open(date);
    expect(setPuzzles(reopened)[0].id).toBe('the-back-pew');
    expect(reopened.results).toEqual([]);
    history.save(recordMiss(reopened));
    expect(loadDailyPuzzles(store)?.results).toEqual(['clean']);
    expect(dailyHistory(store).open(date).missed).toBe(true);
  });

  it.each([0, 1, 2, 3])('imports exactly %i solved puzzles from v1 before opening a new date', count => {
    const store = memory();
    let old: DailyPuzzleState = {
      ...firstState(), activeSetNumber: 5, completedSetNumber: 4, completedOnDate: '2026-12-03', streak: 3,
    };
    old = recordMiss(old);
    for (let i = 0; i < count; i++) old = recordSolve(old, on(5));
    if (count < 3) old = recordMiss(old);
    store.setItem(DAILY_PUZZLES_KEY, JSON.stringify(old));
    const history = dailyHistory(store);
    expect(history.read(5)).toEqual(old);
    expect(history.solved(4)).toBe(true);
    expect(history.solved(5)).toBe(count === 3);
    const current = history.open(on(24));
    expect(current).toMatchObject({ activeSetNumber: 24, puzzleIndex: 0, missed: false, results: [] });
    history.save(current);
    expect(isDailyPuzzleState(JSON.parse(store.getItem(DAILY_PUZZLES_KEY)!))).toBe(true);
    expect(loadDailyPuzzles(store)?.activeSetNumber).toBe(24);
    expect(dailyHistory(store).read(5)).toEqual(old);
    expect(dailyHistory(store).solved(4)).toBe(true);
  });

  it('keeps the legacy streak as a starting point even when the old numbering lagged', () => {
    const store = memory();
    const old = { ...finish(firstState()), completedOnDate: '2026-12-22', streak: 1 };
    store.setItem(DAILY_PUZZLES_KEY, JSON.stringify(old));
    const history = dailyHistory(store);
    const current = history.open(on(24));
    history.save(current);
    expect(dailyHistory(store).read(1)).toEqual(old);
    expect(finish(dailyHistory(store).open(on(24))).streak).toBe(2);
  });

  it('keeps the current set and its streak independent of earlier solves and midnight', () => {
    const history = dailyHistory(memory());
    history.save(finish(history.open(on(5))));
    const active = recordMiss(history.open(on(6)));
    history.save(active);
    history.save(finish(history.earlier(2), on(6), true), false);
    expect(history.open(on(6))).toEqual(active);
    expect(history.read(2)).toMatchObject({ activeSetNumber: 2, streak: 0 });
    history.save(finish(active, on(7)));
    expect(history.solved(6)).toBe(true);
    expect(history.read(6)).toMatchObject({ completedOnDate: '2026-12-05', streak: 2 });
    expect(finish(history.open(on(7))).streak).toBe(3);
  });

  it('keeps a three-day run through an earlier solve in the morning, then earns day four', () => {
    const store = memory(), history = dailyHistory(store);
    for (const n of [8, 9, 10]) history.save(finish(history.open(on(n))));
    const next = history.open(on(11));
    expect(next.streak).toBe(3);
    history.save(next);
    const morning = new Date(2026, 11, 10, 8);
    history.save(finish(history.earlier(2), morning, true), false);
    expect(history.read(2)?.streak).toBe(0);
    expect(loadDailyPuzzles(store)).toEqual(next);
    const reopened = dailyHistory(store).open(on(11));
    expect(finish(reopened).streak).toBe(4);
  });

  it('restores the same date after travel and counts dates in calendar order once', () => {
    const store = memory(), history = dailyHistory(store);
    history.save(finish(history.open(on(1))));
    const second = recordMiss(recordSolve(history.open(on(2)), on(2)));
    history.save(second);
    history.save(finish(history.open(on(3))));
    expect(dailyHistory(store).open(on(2))).toEqual(second);
    history.save(finish(history.open(on(2))));
    expect(history.open(on(3))).toMatchObject({ activeSetNumber: 3, streak: 3 });
    history.save(history.open(on(3)));
    expect(loadDailyPuzzles(store)?.streak).toBe(3);
    expect(finish(dailyHistory(store).open(on(4))).streak).toBe(4);
    expect(history.open(on(84))).toMatchObject({ activeSetNumber: 84, missed: false, results: [] });
    expect(history.solved(1)).toBe(true);
  });

  it('absorbs a later v1 write without resetting another set or undoing a seal', () => {
    const store = memory(), history = dailyHistory(store);
    const old = recordMiss(firstState());
    store.setItem(DAILY_PUZZLES_KEY, JSON.stringify(old));
    const active = recordMiss(history.open(on(24)));
    history.save(active);
    const solved = recordSolve(old, on(24));
    store.setItem(DAILY_PUZZLES_KEY, JSON.stringify(solved));
    history.save(active);
    expect(dailyHistory(store).read(1)).toEqual(solved);
    store.setItem(DAILY_PUZZLES_KEY, JSON.stringify(old));
    expect(dailyHistory(store).read(1)).toEqual(solved);
    expect(dailyHistory(store).open(on(24))).toEqual(active);
    history.save(firstState(), false);
    expect(dailyHistory(store).read(1)).toEqual(solved);
  });

  it('reads around bad JSON, impossible dates and a damaged individual record', () => {
    const store = memory();
    store.setItem(DAILY_PUZZLES_KEY, '{');
    expect(dailyHistory(store).open(on(4)).activeSetNumber).toBe(4);
    store.setItem(DAILY_PUZZLES_KEY, JSON.stringify({ ...finish(firstState()), completedOnDate: '2027-02-31' }));
    expect(loadDailyPuzzles(store)).toBeNull();
    const history = dailyHistory(store);
    history.save(finish(history.open(on(1))));
    history.save(recordMiss(history.open(on(2))));
    store.setItem(DAILY_PUZZLES_KEY, 'not json');
    expect(dailyHistory(store).read(2)).toMatchObject({ missed: true });
    for (const [key, value] of store.data) if (value.includes('"activeSetNumber":2')) store.setItem(key, '{');
    expect(dailyHistory(store).read(2)).toBeNull();
    expect(dailyHistory(store).solved(1)).toBe(true);
  });

  it('keeps a v1 streak earned on the upgrade date without counting that date twice', () => {
    const store = memory();
    const old = { ...finish(firstState(7)), completedOnDate: '2026-12-23', streak: 5 };
    store.setItem(DAILY_PUZZLES_KEY, JSON.stringify(old));
    const history = dailyHistory(store);
    const current = history.open(on(24));
    history.save(current);
    expect(dailyHistory(store).read(7)).toEqual(old);
    const result = finish(dailyHistory(store).open(on(24)));
    expect(result.streak).toBe(5);
    history.save(result);
    expect(loadDailyPuzzles(store)).toEqual(result);
    expect(finish(dailyHistory(store).open(on(25))).streak).toBe(6);
  });

  it.each([
    // [minutes from UTC as Date gives them, the UTC date in v1, the streak after set 28 on 27 December]
    [-540, '2026-12-25', 9], [-540, '2026-12-26', 9], [-540, '2026-12-24', 1],
    [0, '2026-12-25', 1], [0, '2026-12-26', 9], [300, '2026-12-25', 1], [300, '2026-12-26', 9],
  ])('continues a v1 streak across its UTC date (offset %i, last date %s)', (offset, completedOnDate, streak) => {
    const zone = vi.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(offset);
    try {
      const store = memory();
      store.setItem(DAILY_PUZZLES_KEY, JSON.stringify({ ...finish(firstState(8)), completedOnDate, streak: 8 }));
      const history = dailyHistory(store);
      history.save(finish(history.open(on(28))));
      expect(dailyHistory(store).read(28)).toMatchObject({ completedOnDate: '2026-12-27', streak });
      expect(finish(dailyHistory(store).open(on(29))).streak).toBe(streak + 1);
      expect(dailyHistory(store).solved(9)).toBe(false);
    } finally { zone.mockRestore(); }
  });

  it('remembers a wrong move when an older tab solves from its stale board', () => {
    const store = memory(), history = dailyHistory(store);
    const start = history.open(on(4));
    history.save(recordMiss(start));
    store.setItem(DAILY_PUZZLES_KEY, JSON.stringify(recordSolve(start, on(4))));
    const second = dailyHistory(store).open(on(4));
    expect(second).toMatchObject({ puzzleIndex: 1, results: ['retry'] });
    history.save(second);
    const done = finish(second);
    history.save(done);
    store.setItem(DAILY_PUZZLES_KEY, JSON.stringify(finish(start)));
    expect(dailyHistory(store).open(on(4))).toEqual(done);
  });

  it('retains refused writes across Home and retries storage when the player returns', () => {
    const store = memory();
    let refused = true;
    const writable = store.setItem;
    store.setItem = (key, raw) => {
      if (refused) throw new Error('full');
      writable(key, raw);
    };
    const history = dailyHistory(store);
    const second = recordMiss(recordSolve(history.open(on(12)), on(12)));
    history.save(second);
    expect(store.data.size).toBe(0);
    expect(dailyHistory(store).open(on(12))).toEqual(second);
    expect(dailyHistory(store).unsaved(12)).toBe(true);
    expect(dailyHistory(memory()).read(12)).toBeNull();
    refused = false;
    const resumed = dailyHistory(store);
    resumed.save(resumed.open(on(12)));
    expect(resumed.unsaved(12)).toBe(false);
    expect(loadDailyPuzzles(store)).toEqual(second);
    store.data.clear();
    expect(dailyHistory(store).read(12)).toBeNull();
  });

  it('calls a finished set unsaved only while the storage does not hold it', () => {
    const store = memory(), history = dailyHistory(store), writable = store.setItem;
    let run = history.open(on(12));
    for (let i = 0; i < 2; i++) run = recordSolve(run, on(12));
    history.save(run);
    store.setItem = () => { throw new Error('full'); };
    const done = recordSolve(run, on(12));
    history.save(done);
    expect(history.unsaved(12)).toBe(true); // the storage holds two of three
    store.setItem = writable;
    history.save(done);
    store.setItem = () => { throw new Error('full'); };
    history.save(history.open(on(12))); // a later visit writes again and fails
    expect(history.unsaved(12)).toBe(false);
  });

  it('never overwrites the only v1 copy when the archive cannot be written', () => {
    const store = memory();
    const original = JSON.stringify(recordMiss(firstState()));
    store.setItem(DAILY_PUZZLES_KEY, original);
    const history = dailyHistory({ ...store, setItem(key, raw) {
      if (key !== DAILY_PUZZLES_KEY) throw new Error('full');
      store.setItem(key, raw);
    } });
    const next = recordMiss(history.open(on(2)));
    history.save(next);
    expect(store.getItem(DAILY_PUZZLES_KEY)).toBe(original);
    expect(history.open(on(2))).toEqual(next);
    expect(history.read(1)).toEqual(JSON.parse(original));
    expect(dailyHistory(null).open(on(2)).activeSetNumber).toBe(2);
  });
});

/**
 * The rules of the version before dated sets (src/puzzles/daily.ts at b780f50dc): it reads and writes only v1,
 * numbers its sets one after the other and dates them in UTC. An undo of a release puts it back.
 */
const before = {
  day: (now: Date) => now.toISOString().slice(0, 10),
  open(saved: DailyPuzzleState | null, now: Date): DailyPuzzleState {
    if (!saved) return firstState();
    if (!isComplete(saved) || before.day(now) <= saved.completedOnDate!) return saved;
    const { completedSetNumber, completedOnDate, streak } = saved;
    return { ...firstState(), activeSetNumber: saved.activeSetNumber + 1, completedSetNumber, completedOnDate, streak };
  },
  solve(s: DailyPuzzleState, now: Date): DailyPuzzleState {
    if (isComplete(s)) return s;
    const results = [...s.results, s.missed ? 'retry' : 'clean'] as DailyPuzzleState['results'];
    if (s.puzzleIndex < 2) return { ...s, results, puzzleIndex: (s.puzzleIndex + 1) as 1 | 2, missed: false };
    const today = before.day(now), yesterday = before.day(new Date(Date.parse(today) - 86_400_000));
    const streak = s.completedOnDate === yesterday ? s.streak + 1 : s.completedOnDate === today ? s.streak : 1;
    return { ...s, results, missed: false, completedSetNumber: s.activeSetNumber, completedOnDate: today, streak };
  },
};
type Memory = ReturnType<typeof memory>;
/** One visit on the older version: it saves the set that it opens, then `solves` puzzles. */
function visitBefore(store: Memory, n: number, solves = 3) {
  let s = before.open(loadDailyPuzzles(store), on(n));
  saveDailyPuzzles(s, store);
  for (let i = 0; i < solves; i++) { s = before.solve(s, on(n)); saveDailyPuzzles(s, store); }
  return s;
}
/** One visit on this version. */
function visit(store: Memory, n: number, solves = 3) {
  const history = dailyHistory(store);
  let s = history.open(on(n));
  history.save(s);
  for (let i = 0; i < solves; i++) { s = recordSolve(s, on(n)); history.save(s); }
  return s;
}
const ticks = (store: Memory, through: number) => {
  const history = dailyHistory(store);
  return Array.from({ length: through }, (_, i) => i + 1).filter(n => history.solved(n));
};

describe('an undo to the version before dated sets, and the next release', () => {
  it('marks only the sets that a new player solved, and keeps the streak', () => {
    const store = memory();
    visit(store, 28);
    expect(visitBefore(store, 29)).toMatchObject({ activeSetNumber: 29, streak: 2 });
    visitBefore(store, 30);
    expect(ticks(store, 30)).toEqual([28, 29, 30]);
    expect(visit(store, 31).streak).toBe(4);
    expect(ticks(store, 31)).toEqual([28, 29, 30, 31]);
    // The plan can be used twice.
    visitBefore(store, 32);
    visitBefore(store, 33);
    expect(visit(store, 34).streak).toBe(7);
    expect(ticks(store, 34)).toEqual([28, 29, 30, 31, 32, 33, 34]);
  });

  it.each([0, 1, 2])('adds no mark for a set that the older version opened with %i puzzles solved', solved => {
    const store = memory();
    visit(store, 28);
    const left = visitBefore(store, 29, solved);
    expect(ticks(store, 29)).toEqual([28]);
    expect(dailyHistory(store).open(on(29))).toEqual(left);
    expect(visit(store, 29, 3 - solved).streak).toBe(2);
    expect(ticks(store, 29)).toEqual([28, 29]);
  });

  it('starts the older trio at seal one on rollback and keeps the result when it ends there', () => {
    const store = memory();
    visit(store, 28, 1);
    expect(visitBefore(store, 29, 2)).toMatchObject({ activeSetNumber: 28, puzzleIndex: 2, completedOnDate: null });
    expect(dailyHistory(store).read(28)?.results).toEqual(['clean']);
    expect(visitBefore(store, 29, 1)).toMatchObject({ activeSetNumber: 28, completedOnDate: '2026-12-28', streak: 1 });
    expect(setPuzzles(dailyHistory(store).read(28)!)[0].id).toBe('last-witness');
    expect(ticks(store, 29)).toEqual([28]);
    expect(dailyHistory(store).read(28)?.results).toEqual(['clean', 'clean', 'clean']);
    expect(visit(store, 30).streak).toBe(2);
    expect(ticks(store, 30)).toEqual([28, 30]);
  });

  it('keeps the streak when the older number falls behind the date', () => {
    const store = memory();
    visit(store, 28);
    expect(visitBefore(store, 30)).toMatchObject({ activeSetNumber: 29, streak: 1 });
    expect(visitBefore(store, 31)).toMatchObject({ activeSetNumber: 30, streak: 2 });
    // The set of the same date gives no second day.
    expect(visit(store, 31).streak).toBe(2);
    expect(visit(store, 32).streak).toBe(3);
    expect(ticks(store, 32)).toEqual([28, 29, 30, 31, 32]);
  });

  it('keeps the marks and the streak of a player who had progress before dated sets', () => {
    const store = memory();
    for (let n = 9; n <= 27; n++) visitBefore(store, n); // 19 sets on 19 days, a week late
    expect(visit(store, 28).streak).toBe(20);
    const first = Array.from({ length: 19 }, (_, i) => i + 1);
    expect(ticks(store, 28)).toEqual([...first, 28]);
    visitBefore(store, 29);
    visitBefore(store, 30);
    expect(ticks(store, 30)).toEqual([...first, 28, 29, 30]);
    expect(visit(store, 31).streak).toBe(23);
    expect(ticks(store, 31)).toEqual([...first, 28, 29, 30, 31]);
    expect(dailyHistory(store).read(19)).toMatchObject({ results: ['clean', 'clean', 'clean'], streak: 19 });
  });

  it('gives every mark to a player who first played after the undo', () => {
    const store = memory();
    for (let n = 29; n <= 31; n++) visitBefore(store, n);
    expect(visit(store, 32).streak).toBe(4);
    expect(ticks(store, 32)).toEqual([1, 2, 3, 32]);
  });

  it('takes the solve of an older tab that writes while this version is open', () => {
    const store = memory();
    for (let n = 24; n <= 26; n++) visitBefore(store, n);
    const old = before.open(loadDailyPuzzles(store), on(27));
    saveDailyPuzzles(old, store);
    const history = dailyHistory(store), today = history.open(on(27));
    history.save(today);
    let s = old;
    for (let i = 0; i < 3; i++) s = before.solve(s, on(27));
    saveDailyPuzzles(s, store);
    history.save(recordMiss(today));
    expect(ticks(store, 27)).toEqual([1, 2, 3, 4]);
    expect(finish(dailyHistory(store).open(on(27))).streak).toBe(4);
    expect(finish(dailyHistory(store).open(on(28))).streak).toBe(5);
  });

  it('reads the single record that an earlier build of dated sets kept', () => {
    const store = memory();
    const old = { ...finish(firstState(7)), completedOnDate: '2026-12-23', streak: 5 };
    store.setItem('kingdown.dailyPuzzles.v2.legacy', JSON.stringify(old));
    store.setItem(dailySetKey(7), JSON.stringify(old));
    expect(ticks(store, 24)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(visit(store, 25).streak).toBe(6);
    expect(ticks(store, 25)).toEqual([1, 2, 3, 4, 5, 6, 7, 25]);
  });
});
