import { describe, expect, it } from 'vitest';
import {
  DAILY_PUZZLES_KEY, SET_HEARTS, dailyShareText, dayKey, firstState, isComplete, isDailyPuzzleState, loadDailyPuzzles,
  openState, recordMiss, recordSolve, saveDailyPuzzles, sealGrid, setPuzzles, type DailyPuzzleState,
} from './daily';
import { DAILY_SETS } from './daily-sets';
import { ALL_PUZZLES } from './index';
import { judgeTurn, puzzleGame, solutionTurns } from './play';
import { SEASON_1, SEASON_1_RESERVE, SEASON_1_SETS, seasonPuzzle } from './season-1';
const DAY = Date.UTC(2026, 10, 30, 9, 0);
/** A time on day `n` after the first day: `hour` UTC. */
const on = (n: number, hour = 9) => new Date(DAY + n * 86_400_000 + (hour - 9) * 3_600_000);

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
    expect(DAILY_SETS).toBe(SEASON_1_SETS);
    expect(DAILY_SETS).toHaveLength(83);
    const ids = DAILY_SETS.flat();
    expect(ids).toHaveLength(249);
    expect(new Set(ids).size).toBe(249);
    for (const id of ids) expect(seasonPuzzle(id), id).toBeDefined();
    // The one Season 1 puzzle out of the table is the reserve.
    expect(SEASON_1.filter(p => !ids.includes(p.id)).map(p => p.id)).toEqual([SEASON_1_RESERVE.id]);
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

describe('daily puzzles: Rule A, an open set never changes at midnight', () => {
  it.each([0, 1, 2] as const)('a set with %i of 3 solved stays the same set at the same puzzle for 10 days', solved => {
    let s = firstState();
    s = recordMiss(s);
    for (let i = 0; i < solved; i++) s = recordSolve(s, on(0));
    const before = structuredClone(s);
    for (let day = 0; day <= 10; day++) {
      for (const hour of [0, 9, 23]) {
        s = openState(s, on(day, hour));
        expect(s, `day ${day} ${hour}:00`).toEqual(before);
      }
    }
    expect(s.activeSetNumber).toBe(1);
    expect(s.puzzleIndex).toBe(solved);
  });

  it('set N comes back on day 2, day 5 and day 30 too', () => {
    let s = recordSolve(openState(null, on(0)), on(0));
    for (const day of [1, 4, 29]) expect(openState(s, on(day))).toEqual(s);
    s = recordSolve(s, on(29));
    expect(openState(s, on(30)).puzzleIndex).toBe(2);
  });
});

describe('daily puzzles: Rule B, a complete set opens the next set on the next UTC day', () => {
  it('completes on day D, stays complete for the rest of D, and opens set N+1 on D+1', () => {
    const done = finishSet(firstState(), on(0, 10));
    expect(isComplete(done)).toBe(true);
    expect(done.completedSetNumber).toBe(1);
    expect(done.completedOnDate).toBe(dayKey(on(0)));
    for (const hour of [10, 18, 23]) expect(openState(done, on(0, hour))).toEqual(done);
    const next = openState(done, on(1, 0));
    expect(next).toMatchObject({ activeSetNumber: 2, puzzleIndex: 0, results: [], missed: false, heartsLeft: SET_HEARTS, completedSetNumber: 1 });
    expect(isComplete(next)).toBe(false);
  });

  it('opens set N+1, never N+days, after a long gap, and keeps the new set open', () => {
    const done = finishSet(firstState(), on(0));
    const later = openState(done, on(5));
    expect(later.activeSetNumber).toBe(2);
    expect(openState(later, on(9))).toEqual(later);
  });

  it('one set each day at most: a second visit on D gives no new set', () => {
    let s = finishSet(firstState(), on(0));
    s = openState(s, on(0, 23));
    expect(s.activeSetNumber).toBe(1);
    expect(recordSolve(s, on(0, 23))).toEqual(s);
    expect(recordMiss(s)).toEqual(s);
  });

  it('counts the streak on consecutive days and starts it again after a gap', () => {
    let s = finishSet(firstState(), on(0));
    expect(s.streak).toBe(1);
    s = finishSet(openState(s, on(1)), on(1));
    expect(s.streak).toBe(2);
    s = finishSet(openState(s, on(2)), on(2));
    expect(s.streak).toBe(3);
    s = finishSet(openState(s, on(5)), on(5));
    expect(s).toMatchObject({ activeSetNumber: 4, streak: 1 });
  });

  it('a clock that goes back keeps the complete set', () => {
    const done = finishSet(firstState(), on(3));
    expect(openState(done, on(1))).toEqual(done);
  });
});

describe('daily puzzles: Rule C, a wrong move', () => {
  it('keeps the puzzle, costs one heart, and makes the seal a retry', () => {
    let s = recordMiss(firstState());
    expect(s).toMatchObject({ puzzleIndex: 0, missed: true, heartsLeft: SET_HEARTS - 1, results: [] });
    s = recordSolve(s, on(0));
    expect(s).toMatchObject({ puzzleIndex: 1, missed: false, results: ['retry'] });
  });

  it('never ends the run: hearts stop at 0 and the set can still end', () => {
    let s = firstState();
    for (let i = 0; i < 9; i++) s = recordMiss(s);
    expect(s.heartsLeft).toBe(0);
    s = finishSet(s, on(0), [0, 4, 0]);
    expect(isComplete(s)).toBe(true);
    expect(s.results).toEqual(['retry', 'retry', 'clean']);
    expect(sealGrid(s.results)).toBe('🥈🥈🥇');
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

  it('shares a spoiler-free line with the set number, the count and the seals', () => {
    const s = finishSet(firstState(), on(0), [0, 0, 1]);
    const text = dailyShareText(s);
    expect(text.split('\n')[0]).toBe('⚔️ King Down Daily #1 · 3/3 · 🥇🥇🥈');
    expect(text).toContain('🔥 Streak: 1');
    expect(text.split('\n').at(-1)).toBe('https://kingdown.dev/?daily=1');
    expect(text).not.toMatch(/today|[a-h][1-8]/i);
  });
});
