import { describe, expect, it } from 'vitest';
import { applyDraft, createDailyRun, createPracticeRun, pickStarter, recordProgress, resolveBattle, restoreBattleGame } from './run';
import { RUN_KEY, STATS_KEY, clearRun, dailyStreakOn, emptyStats, finishRun, isRunState, loadDailyRun, loadRun, loadStats, readStats, recordFinish, saveRun, saveStats, type GauntletStorage } from './store';
import type { GauntletRunState } from './types';

/** A storage that keeps every key it was asked for. */
function stub(initial: Record<string, string> = {}): GauntletStorage & { data: Map<string, string>; touched: Set<string> } {
  const data = new Map(Object.entries(initial)), touched = new Set<string>();
  return {
    data, touched,
    getItem: k => { touched.add(k); return data.get(k) ?? null; },
    setItem: (k, v) => { touched.add(k); data.set(k, v); },
    removeItem: k => { touched.add(k); data.delete(k); },
  };
}

const winRun = (s: GauntletRunState): GauntletRunState => {
  while (s.status === 'playing' || s.status === 'drafting') s = s.status === 'playing' ? resolveBattle(s, 'win', 10) : applyDraft(s, s.pendingDraft![0].id);
  return s;
};
const loseRun = (s: GauntletRunState): GauntletRunState => resolveBattle(resolveBattle(s, 'loss'), 'loss');

describe('gauntlet store', () => {
  it('saves and loads a run per mode, with only the two Gauntlet keys, never the game save', () => {
    const save = '{"version":3,"game":"keep me"}';
    const st = stub({ 'kingdown.save': save });
    const daily = recordProgress(pickStarter(createDailyRun('2026-11-29'), 0), ['e2-e4', 'e7-e5'], ['Ng1-f3']);
    const practice = pickStarter(createPracticeRun('p1'), 1);
    expect(saveRun(daily, st)).toBe(true);
    expect(saveRun(practice, st)).toBe(true);
    expect(loadRun('daily', st)).toEqual(daily);
    expect(loadRun('practice', st)).toEqual(practice);
    expect(loadDailyRun('2026-11-29', st)).toEqual(daily);
    expect(loadDailyRun('2026-11-30', st)).toBeNull();
    // A reload goes on from the saved moves.
    expect(restoreBattleGame(loadRun('daily', st)!)!.game.history.map(h => h.lan)).toEqual(['e2-e4', 'e7-e5']);
    expect(clearRun('practice', st)).toBe(true);
    expect(loadRun('practice', st)).toBeNull();
    expect(loadRun('daily', st)).toEqual(daily);
    clearRun('daily', st);
    clearRun('daily', st);
    expect(st.data.has(RUN_KEY)).toBe(false);
    finishRun(winRun(pickStarter(createDailyRun('2026-11-29'), 0)), st);
    expect([...st.touched].sort()).toEqual([RUN_KEY, STATS_KEY].sort());
    expect(st.data.get('kingdown.save')).toBe(save);
    expect(RUN_KEY).toBe('kingdown.gauntlet.run.v1');
    expect(STATS_KEY).toBe('kingdown.gauntlet.stats.v1');
  });

  it('reads corrupt, other-version or bad-shape values as null', () => {
    const good = pickStarter(createPracticeRun('p1'), 0);
    const bad: unknown[] = [
      'not json', '{"version":2,"daily":null,"practice":null}', JSON.stringify({ version: 1, practice: { ...good, version: 2 } }),
      JSON.stringify({ version: 1, practice: { ...good, playerBack: 'RNBQKNBR' } }),
      JSON.stringify({ version: 1, practice: { ...good, playerBack: 'RNBGGBNR' } }),
      JSON.stringify({ version: 1, practice: { ...good, hearts: 5 } }),
      JSON.stringify({ version: 1, practice: { ...good, battles: good.battles.slice(1) } }),
      JSON.stringify({ version: 1, practice: { ...good, playerHand: ['Freeze', 'Freeze'] } }),
      JSON.stringify({ version: 1, practice: { ...good, playerKing: { king: 'Frost', power: 'Freeze' } } }),
      JSON.stringify({ version: 1, practice: { ...good, status: 'drafting', pendingDraft: null } }),
      JSON.stringify({ version: 1, daily: good }), // a Practice run in the Daily slot
      JSON.stringify({ version: 1, practice: { ...good, battles: good.battles.map((b, i) => (i ? b : { ...b, bossBack: 'RNBQKBNR' })) } }),
    ];
    for (const text of bad) {
      const st = stub({ [RUN_KEY]: text as string });
      expect(loadRun('practice', st)).toBeNull();
      expect(loadRun('daily', st)).toBeNull();
    }
    expect(isRunState(good)).toBe(true);
    expect(loadRun('daily', null)).toBeNull();
    expect(saveRun(good, null)).toBe(false);
    const throwing: GauntletStorage = { getItem: () => { throw new Error('locked'); }, setItem: () => { throw new Error('full'); }, removeItem: () => { throw new Error('locked'); } };
    expect(loadRun('practice', throwing)).toBeNull();
    expect(saveRun(good, throwing)).toBe(false);
    expect(readStats(stub({ [STATS_KEY]: '{"version":2}' }))).toBeNull();
    expect(readStats(stub({ [STATS_KEY]: '{oops' }))).toBeNull();
    expect(loadStats(stub({ [STATS_KEY]: '{oops' }))).toEqual(emptyStats());
  });

  it('counts the Daily streak on consecutive cleared days, once per day', () => {
    const day = (d: string, win: boolean) => (win ? winRun : loseRun)(pickStarter(createDailyRun(d), 0));
    let stats = recordFinish(null, day('2026-11-29', true));
    expect(stats).toMatchObject({ dailyStreak: 1, bestDailyStreak: 1, lastDailyWin: '2026-11-29' });
    expect(recordFinish(stats, day('2026-11-29', false))).toBe(stats); // the same day counts once
    stats = recordFinish(stats, day('2026-11-30', true));
    stats = recordFinish(stats, day('2026-12-01', true));
    expect(stats.dailyStreak).toBe(3);
    expect(dailyStreakOn(stats, '2026-12-01')).toBe(3);
    expect(dailyStreakOn(stats, '2026-12-02')).toBe(3);
    expect(dailyStreakOn(stats, '2026-12-03')).toBe(0);
    stats = recordFinish(stats, day('2026-12-02', false));
    expect(stats).toMatchObject({ dailyStreak: 0, bestDailyStreak: 3, lastDailyWin: '2026-12-01' });
    expect(stats.dailyResults['2026-12-02']).toEqual({ status: 'lost', battlesCleared: 0, heartsLeft: 0, totalTurns: 0 });
    stats = recordFinish(stats, day('2026-12-05', true));
    expect(stats).toMatchObject({ dailyStreak: 1, bestDailyStreak: 3 });
    // An old day finished late keeps the streak.
    expect(recordFinish(stats, day('2026-12-03', true)).dailyStreak).toBe(1);
    stats = recordFinish(stats, winRun(pickStarter(createPracticeRun('a'), 0)));
    stats = recordFinish(stats, loseRun(pickStarter(createPracticeRun('b'), 0)));
    expect(stats).toMatchObject({ practicePlayed: 2, practiceWon: 1, dailyStreak: 1 });
    expect(recordFinish(stats, pickStarter(createPracticeRun('c'), 0))).toBe(stats);
    const st = stub();
    expect(saveStats(stats, st)).toBe(true);
    expect(loadStats(st)).toEqual(stats);
  });
});
