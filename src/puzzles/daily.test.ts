import { describe, expect, it } from 'vitest';
import {
  DAILY_PUZZLES_KEY, dailyShareText, dayKey, firstState, isComplete, isDailyPuzzleState, loadDailyPuzzles,
  openState, recordMiss, recordSolve, saveDailyPuzzles, setPuzzles, type DailyPuzzleState,
} from './daily';
import { DAILY_SETS, LAUNCH_SETS, REVIEW_EXCHANGES, TOO_PLAIN } from './daily-sets';
import { ALL_PUZZLES } from './index';
import { judgeTurn, puzzleGame, solutionTurns } from './play';
import { DAILY_NEW, SEASON_1, SEASON_1_RESERVE, SEASON_1_SETS, seasonPuzzle } from './season-1';
// Local construction also exercises the midnight after a 23 or 25 hour day.
const on = (n: number, hour = 9) => new Date(2026, 10, 30 + n, hour);

/** Solve the three puzzles of the active set; `misses[i]` wrong moves before puzzle i. */
function finishSet(s: DailyPuzzleState, now: Date, misses: readonly number[] = [0, 0, 0]): DailyPuzzleState {
  for (let i = 0; i < 3; i++) {
    for (let k = 0; k < misses[i]; k++) s = recordMiss(s);
    s = recordSolve(s, now);
  }
  return s;
}

/** A store in memory, as localStorage. */
const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, m }; };

describe('daily sets: the table', () => {
  it('has the 83 sets of Season 1, and each puzzle is in one set only', () => {
    // The certified sets with the order of the first two weeks: the same puzzles, each on the same seal, and nine new ones in place of nine plain ones.
    for (const seal of [0, 1, 2]) expect(LAUNCH_SETS.map(set => set[seal]).sort()).toEqual(SEASON_1_SETS.map(set => TOO_PLAIN[set[seal]] ?? set[seal]).sort());
    const moved = LAUNCH_SETS.flatMap((set, i) => set.join() === SEASON_1_SETS[i].join() ? [] : [i + 1]);
    expect(Math.min(...moved), 'the first launch reorder stays at set 27').toBe(27);
    for (const [i, set] of DAILY_SETS.slice(26, 35).entries()) {
      // Two kings without a power count as none.
      for (const id of set) expect({ kings: [null, null], ...seasonPuzzle(id)!.rules }, `set ${i + 27}: ${id} has no card or power`).toEqual({ kings: [null, null] });
    }
    // 27 December (launch day) and 28 December.
    for (const set of [28, 29]) expect(seasonPuzzle(DAILY_SETS[set - 1][0])!.goal, `set ${set} warm-up`).toBe('mate-in-1');
    expect(DAILY_SETS).toHaveLength(83);
    const ids = DAILY_SETS.flat();
    expect(ids).toHaveLength(249);
    expect(new Set(ids).size).toBe(249);
    for (const id of ids) expect(seasonPuzzle(id), id).toBeDefined();
    // Every retired board is still available to old saves and direct links.
    const removed = { ...TOO_PLAIN, ...REVIEW_EXCHANGES };
    expect(SEASON_1.filter(p => !ids.includes(p.id)).map(p => p.id).sort()).toEqual([SEASON_1_RESERVE.id, ...Object.keys(removed)].sort());
    expect(DAILY_NEW.map(p => p.id).sort()).toEqual(Object.values(removed).sort());
  });

  it('exchanges only the same difficulty and leaves the launch day intact', () => {
    expect(DAILY_SETS[27]).toBe(LAUNCH_SETS[27]);
    expect(new Set(Object.values(REVIEW_EXCHANGES)).size).toBe(Object.keys(REVIEW_EXCHANGES).length);
    for (const [n, before] of LAUNCH_SETS.entries()) {
      for (const [seal, id] of before.entries()) {
        const next = DAILY_SETS[n][seal];
        expect(next).toBe(REVIEW_EXCHANGES[id] ?? id);
        if (next === id) continue;
        expect(seasonPuzzle(next)!.difficulty).toBe(seasonPuzzle(id)!.difficulty);
        expect(seasonPuzzle(next)!.difficulty).toBe(seal + 1);
      }
    }
  });

  it('holds no Learn puzzle and no puzzle of the old table', () => {
    const ids = new Set(DAILY_SETS.flat());
    expect(ALL_PUZZLES.filter(p => ids.has(p.id)).map(p => p.id)).toEqual([]);
  });

  it('Seal I is the hook, Seal II the twist, Seal III the Crown: a mate in two or three turns', () => {
    for (const set of DAILY_SETS.map(set => set.map(id => seasonPuzzle(id)!))) {
      const [hook, twist, crown] = set;
      expect(['mate-in-2', 'mate-in-3'], crown.id).toContain(crown.goal);
      expect(crown.turns ?? 1, crown.id).toBeGreaterThanOrEqual(2);
      expect(hook.difficulty, hook.id).toBeLessThanOrEqual(twist.difficulty);
      expect(twist.difficulty, twist.id).toBeLessThan(crown.difficulty);
    }
  });

  it('starts again after the last set', () => {
    expect(setPuzzles(1).map(p => p.id)).toEqual(DAILY_SETS[0]);
    expect(setPuzzles(84).map(p => p.id)).toEqual(DAILY_SETS[0]);
    expect(setPuzzles(83).map(p => p.id)).toEqual(DAILY_SETS[82]);
  });
});

describe('daily puzzles: the same three puzzles on the same local date', () => {
  it.each([
    [new Date(2026, 9, 31), 1], [on(0, 0), 1], [on(0, 23), 1], [on(1, 0), 2],
    [new Date(2026, 11, 23), 24], [new Date(2027, 1, 20, 23, 59), 83], [new Date(2027, 1, 21), 84],
  ] as const)('%s opens set %i on a first visit and after a break', (date, number) => {
    for (const saved of [null, firstState(), recordMiss(firstState()), finishSet(firstState(), on(0))]) {
      const s = openState(saved, date);
      expect(s.activeSetNumber).toBe(number);
      expect(dailyShareText(s)).toContain(`Daily #${number}\n`);
      expect(setPuzzles(number).map(p => p.id)).toEqual(DAILY_SETS[(number - 1) % 83]);
    }
  });

  it.each([new Date(2027, 2, 28), new Date(2027, 9, 31)])('changes once across a summer time change on %s', date => {
    const n = openState(null, date).activeSetNumber;
    const end = new Date(date); end.setHours(23, 59, 59, 999);
    expect(openState(null, end).activeSetNumber).toBe(n);
    expect(openState(null, new Date(+end + 1)).activeSetNumber).toBe(n + 1);
  });

  it.each([0, 1, 2] as const)('keeps %i solves and the wrong move only on the matching date', solved => {
    let s = recordMiss(firstState());
    for (let i = 0; i < solved; i++) s = recordSolve(s, on(0));
    expect(openState(s, on(0, 23))).toEqual(s);
    for (const n of [1, 5, 10, 83]) {
      expect(openState(s, on(n, 0))).toMatchObject({
        activeSetNumber: n + 1, puzzleIndex: 0, results: [], missed: false,
      });
    }
  });

  it('keeps the result for one date and counts consecutive local dates only once', () => {
    let s = finishSet(firstState(), on(0, 23));
    expect(s).toMatchObject({ completedSetNumber: 1, completedOnDate: '2026-11-30', streak: 1 });
    expect(dayKey(on(1, 0))).toBe('2026-12-01');
    for (const day of [1, 2, 3, 4]) {
      s = finishSet(openState(s, on(day, 0)), on(day, 0));
      expect(s.streak).toBe(day + 1);
      expect(openState(s, on(day, 23))).toEqual(s);
      expect(recordMiss(recordSolve(s, on(day, 23)))).toEqual(s);
    }
    s = finishSet(openState(s, on(6)), on(6));
    expect(s).toMatchObject({ activeSetNumber: 7, streak: 1 });
    expect(openState(s, on(3)).activeSetNumber).toBe(4);
  });

  it('a board kept open across midnight earns the original date only', () => {
    const s = finishSet(firstState(), on(1));
    expect(s).toMatchObject({ completedSetNumber: 1, completedOnDate: '2026-11-30', streak: 1 });
    expect(openState(s, on(1))).toMatchObject({ activeSetNumber: 2, results: [] });
    expect(finishSet(openState(s, on(1)), on(1)).streak).toBe(2);
  });
});

describe('daily puzzles: Rule C, a wrong move', () => {
  it('keeps the puzzle and costs nothing; its solve is no longer a first try', () => {
    let s = recordMiss(firstState());
    expect(s).toEqual({ ...firstState(), missed: true });
    s = recordSolve(s, on(0));
    expect(s).toMatchObject({ puzzleIndex: 1, missed: false, results: ['retry'] });
  });

  it('never ends the run: nine wrong moves are the same as one, and the set can still end', () => {
    let s = firstState();
    for (let i = 0; i < 9; i++) s = recordMiss(s);
    expect(s).toEqual(recordMiss(firstState()));
    s = finishSet(s, on(0), [0, 4, 0]);
    expect(isComplete(s)).toBe(true);
    expect(s.results).toEqual(['retry', 'retry', 'clean']);
    expect(dailyShareText(s)).toContain('All 3 solved, 1 on the first try ✅✅⭐');
  });

  it.each(ALL_PUZZLES.map(p => [p.id, p] as const))('%s: the solution solves, another move is wrong', (_, p) => {
    // The written line: each solver turn, then the Bot's scripted reply.
    const game = puzzleGame(p);
    const turns = solutionTurns(p);
    expect(turns.filter(t => t.solver)).toHaveLength(p.turns ?? 1);
    for (const turn of turns.filter(t => t.solver)) {
      expect(game.playLan(turn.lans)).toBe(turn.lans.length);
      const verdict = judgeTurn(p, game);
      if (verdict.kind === 'reply') expect(game.playLan(verdict.lans)).toBe(verdict.lans.length);
      else expect(verdict.kind).toBe('solved');
    }
    // A wrong first move: the first legal one that ends the turn and is not the solution.
    const other = puzzleGame(p);
    const wrong = other.legal.find(m => { const lan = other.context.toLan(other.pos, m); const after = other.context.makeMove(other.pos, m); return lan !== p.solutionLans[0] && after.turn !== other.pos.turn; });
    expect(wrong, 'a wrong move exists').toBeDefined();
    other.play(wrong!);
    expect(judgeTurn(p, other).kind).toBe('wrong');
  });
});

describe('daily puzzles: storage and share', () => {
  it('writes one key and reads it back; a bad value reads as no state', () => {
    const store = memory();
    expect(loadDailyPuzzles(store)).toBeNull();
    const s = recordMiss(firstState());
    expect(saveDailyPuzzles(s, store)).toBe(true);
    expect([...store.m.keys()]).toEqual([DAILY_PUZZLES_KEY]);
    expect(loadDailyPuzzles(store)).toEqual(s);
    store.setItem(DAILY_PUZZLES_KEY, '{"version":1,"activeSetNumber":0}');
    expect(loadDailyPuzzles(store)).toBeNull();
    store.setItem(DAILY_PUZZLES_KEY, 'not json');
    expect(loadDailyPuzzles(store)).toBeNull();
    expect(saveDailyPuzzles(s, { getItem: () => null, setItem: () => { throw new Error('full'); } })).toBe(false);
  });

  it('accepts each state of a run and refuses a mixed one', () => {
    let s = firstState();
    expect(isDailyPuzzleState(s)).toBe(true);
    s = recordSolve(s, on(0));
    expect(isDailyPuzzleState(s)).toBe(true);
    s = finishSet(openState(s, on(0)), on(0));
    expect(isDailyPuzzleState(s)).toBe(true);
    expect(isDailyPuzzleState({ ...firstState(), puzzleIndex: 2 })).toBe(false);
    expect(isDailyPuzzleState({ ...firstState(), completedOnDate: '2026-11-30' })).toBe(false);
  });

  it('dates an earlier share by its own number without claiming a streak', () => {
    const state = { ...finishSet(firstState(23), on(23)), streak: 0, completedOnDate: '2026-12-23' };
    const text = dailyShareText(state);
    expect(text).toContain('Daily #23\n');
    expect(text.split('\n')[2]).toBe('22 Dec 2026');
    expect(text).not.toMatch(/streak|🔥/i);
    expect(dailyShareText({ ...state, activeSetNumber: 84, completedSetNumber: 84 })).toContain('21 Feb 2027');
  });

  it('shares the set number and praises each first try, with no board and no penalty', () => {
    const s = finishSet(firstState(), on(0), [0, 0, 1]);
    const text = dailyShareText(s);
    expect(text.split('\n').slice(0, 3)).toEqual(['⚔️ King Down Daily #1', 'All 3 solved, 2 on the first try ⭐⭐✅', '30 Nov 2026 · 1-day streak']);
    expect(dailyShareText(finishSet(firstState(), on(0)))).toContain('All 3 solved on the first try ⭐⭐⭐\n');
    expect(dailyShareText(finishSet(firstState(), on(0), [1, 5, 2]))).toContain('All 3 solved ✅✅✅\n');
    expect(text).not.toContain('🔥');
    expect(text.split('\n').at(-1)).toBe('https://kingdown.dev/daily.html');
    expect(text).not.toMatch(/today|[a-h][1-8]/i);
  });

  it('opens a day that was saved with spent hearts, and writes a save that the page before still reads', () => {
    for (const heartsLeft of [0, 1, 2]) {
      const store = memory(), solved = finishSet(firstState(), on(0));
      const old = { ...recordSolve(recordMiss(openState(solved, on(1))), on(1)), heartsLeft };
      store.setItem(DAILY_PUZZLES_KEY, JSON.stringify(old));
      const opened = openState(loadDailyPuzzles(store), on(1));
      expect(opened).toMatchObject({ activeSetNumber: 2, puzzleIndex: 1, results: ['retry'], completedSetNumber: 1, streak: 1 });
      const done = finishSet(recordMiss(opened), on(1), [0, 0]);
      expect(done).toMatchObject({ results: ['retry', 'retry', 'clean'], streak: 2 });
      // The old page refuses a save without a whole number of hearts from 0 to 2: the day and the streak would be lost.
      for (const state of [recordMiss(recordMiss(recordMiss(firstState()))), done]) {
        saveDailyPuzzles(state, store);
        expect([0, 1, 2]).toContain(JSON.parse(store.getItem(DAILY_PUZZLES_KEY)!).heartsLeft);
      }
    }
  });
});
