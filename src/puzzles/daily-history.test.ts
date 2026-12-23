import { describe, expect, it } from 'vitest';
import { DAILY_PUZZLES_KEY, firstState, isDailyPuzzleState, loadDailyPuzzles, recordMiss, recordSolve, type DailyPuzzleState } from './daily';
import { dailyHistory } from './daily-history';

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
    expect(current).toMatchObject({ activeSetNumber: 24, puzzleIndex: 0, heartsLeft: 2, results: [] });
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
    expect(history.open(on(84))).toMatchObject({ activeSetNumber: 84, heartsLeft: 2, results: [] });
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
    expect(dailyHistory(store).read(2)).toMatchObject({ heartsLeft: 1, missed: true });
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

  it('keeps a spent heart when an older tab solves from its stale board', () => {
    const store = memory(), history = dailyHistory(store);
    const start = history.open(on(4));
    history.save(recordMiss(start));
    store.setItem(DAILY_PUZZLES_KEY, JSON.stringify(recordSolve(start, on(4))));
    const second = dailyHistory(store).open(on(4));
    expect(second).toMatchObject({ puzzleIndex: 1, heartsLeft: 1, results: ['retry'] });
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
    expect(dailyHistory(memory()).read(12)).toBeNull();
    refused = false;
    const resumed = dailyHistory(store);
    resumed.save(resumed.open(on(12)));
    expect(loadDailyPuzzles(store)).toEqual(second);
    store.data.clear();
    expect(dailyHistory(store).read(12)).toBeNull();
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
