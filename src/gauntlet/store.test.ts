import { describe, expect, it } from 'vitest';
import { gameBotOptions } from '../ai/bot-policy';
import { applyDraft, createDailyRun, createPracticeRun, pickStarter, recordProgress, resolveBattle, restoreBattleGame } from './run';
import { RUN_KEY, STATS_KEY, clearRun, dailyStreakOn, emptyStats, finishRun, isRunState, loadDailyRun, loadRun, loadStats, openDaily, readStats, recordFinish, saveRun, saveStats, type GauntletStorage } from './store';
import type { GauntletRunState } from './types';
import { POWER_READINGS, readingOf } from '../rules/readings';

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
  it('keeps the limit of the run across reloads, including an old unlimited battle', () => {
    const st = stub(), run = pickStarter(createPracticeRun('p1'), 0);
    expect(run.beastChainMax).toBe(3);
    saveRun(run, st);
    expect(restoreBattleGame(loadRun('practice', st)!)!.game.rules.beastChainMax).toBe(3);
    const { beastChainMax, ...old } = run;
    st.data.set(RUN_KEY, JSON.stringify({ version: 1, practice: old }));
    const legacy = loadRun('practice', st)!;
    expect(restoreBattleGame(legacy)!.game.rules.beastChainMax).toBe(0);
    saveRun(legacy, st);
    expect(JSON.parse(st.data.get(RUN_KEY)!).practice.beastChainMax).toBe(0);
  });

  it('finishes a run that began before 25 December 2026 under the readings of October', () => {
    const st = stub(), run = pickStarter(createPracticeRun('p1'), 0), readings = () => { const r = restoreBattleGame(loadRun('practice', st)!)!.game.rules; return r.iceWallUses; };
    saveRun(run, st);
    expect(readings()).toBe(1);
    const { readings: _, ...old } = run;
    st.data.set(RUN_KEY, JSON.stringify({ version: 1, practice: old }));
    expect(readings()).toBe(2);
    saveRun(loadRun('practice', st)!, st);
    expect(JSON.parse(st.data.get(RUN_KEY)!).practice.readings).toBe('october');
    expect(readings()).toBe(2);
  });

  it('finishes each run under the set of power rules that it began with', () => {
    const st = stub(), run = pickStarter(createPracticeRun('p1'), 0);
    for (const name of Object.keys(POWER_READINGS)) {
      st.data.set(RUN_KEY, JSON.stringify({ version: 1, practice: { ...run, readings: name } }));
      expect(readingOf(restoreBattleGame(loadRun('practice', st)!)!.game.rules)).toBe(name);
    }
    st.data.set(RUN_KEY, JSON.stringify({ version: 1, practice: { ...run, readings: 'toString' } }));
    expect(loadRun('practice', st)).toBeNull();
  });

  it('opens a Daily only on its own UTC day and once; a bare link after 00:00 UTC gives the open run of the day before', () => {
    const day = '2026-12-05', next = '2026-12-06', at = (key: string) => new Date(`${key}T12:00:00Z`);
    const open = pickStarter(createDailyRun(day), 0), won = winRun(open);
    // The day of the link, nothing saved: Begin.
    expect(openDaily(day, true, at(day), null, null)).toEqual({ dateKey: day, saved: null, canBegin: true });
    // A saved run of the day: Resume (or its Chronicle), never a new Begin with the hearts back.
    expect(openDaily(day, true, at(day), open, null)).toEqual({ dateKey: day, saved: open, canBegin: false });
    expect(openDaily(day, false, at(day), won, null)).toEqual({ dateKey: day, saved: won, canBegin: false });
    // A result of the day in the stats, with the slot gone or holding another day: no Begin.
    const stats = recordFinish(null, won);
    expect(openDaily(day, true, at(day), null, stats)).toEqual({ dateKey: day, saved: null, canBegin: false });
    // After 00:00 UTC: the pinned link (the run's date) and a bare link both give the open run of the day before.
    expect(openDaily(day, false, at(next), open, null)).toEqual({ dateKey: day, saved: open, canBegin: false });
    expect(openDaily(next, true, at(next), open, null)).toEqual({ dateKey: day, saved: open, canBegin: false });
    // A link that names the new day, or a finished run of the day before: the new Daily.
    expect(openDaily(next, false, at(next), open, null)).toEqual({ dateKey: next, saved: null, canBegin: true });
    expect(openDaily(next, true, at(next), won, null)).toEqual({ dateKey: next, saved: null, canBegin: true });
    // An old day with no saved run of it opens Practice (null), also when the stats have its result.
    expect(openDaily(day, false, at(next), null, null)).toBeNull();
    expect(openDaily(day, false, at(next), won, stats)).toEqual({ dateKey: day, saved: won, canBegin: false });
    expect(openDaily('2026-12-01', false, at(next), open, null)).toBeNull();
    // A Practice run or a run that waits for its warband is not a saved Daily.
    expect(openDaily(day, true, at(day), pickStarter(createPracticeRun('p'), 0), null)!.canBegin).toBe(true);
    expect(openDaily(day, true, at(day), createDailyRun(day), null)!.saved).toBeNull();
  });

  it.each(['win', 'loss'] as const)('keeps a Daily %s final when only the result was saved', outcome => {
    const day = '2026-12-05', next = '2026-12-06', today = new Date(day), tomorrow = new Date(next);
    let battle = resolveBattle(pickStarter(createDailyRun(day), 0), 'loss');
    for (let i = 0; i < 3; i++) {
      const draft = resolveBattle(battle, 'win');
      battle = applyDraft(draft, draft.pendingDraft![i].id);
    }
    const draft = resolveBattle(battle, 'win');
    const last = applyDraft(draft, draft.pendingDraft![0].id);
    const result = resolveBattle(last, outcome);
    expect(result.status).toBe(outcome === 'win' ? 'won' : 'lost');
    for (const checkpoint of [draft, last]) {
      const st = stub();
      expect(saveRun(checkpoint, st)).toBe(true);
      const blocked = { ...st, setItem: () => { throw new Error('interrupted'); } };
      if (checkpoint === draft) expect(saveRun(last, blocked)).toBe(false);
      expect(saveRun(result, blocked)).toBe(false);
      expect(openDaily(next, true, tomorrow, loadRun('daily', st), readStats(st))?.saved).toEqual(checkpoint);
      expect(saveStats(recordFinish(null, result), st)).toBe(true);
      const saved = loadRun('daily', st), stats = readStats(st);
      expect(stats?.dailyResults[day]).toMatchObject({ status: result.status, heartsLeft: result.hearts });
      expect.soft(openDaily(day, false, today, saved, stats)).toEqual({ dateKey: day, saved: null, canBegin: false });
      expect.soft(openDaily(next, true, tomorrow, saved, stats)).toEqual({ dateKey: next, saved: null, canBegin: true });
      expect.soft(openDaily(day, false, tomorrow, saved, stats)).toBeNull();
      expect(openDaily(day, false, today, result, stats)?.saved).toEqual(result);
    }
  });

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
      ...[{ bossBack: 'RNBQNNBR' }, { bossKing: { king: 'Flame', power: 'Freeze' } }, { bossHand: ['bad'] },
        { bossKing: { king: 'Frost', power: 'Freeze' }, bossHand: ['Strike'] },
        { skill: null }, { archetype: 'constructor' }].map(fields => JSON.stringify({ version: 1, practice: {
        ...good, battles: good.battles.map((b, i) => i ? b : { ...b, ...fields }),
      } })),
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

  it('restores saved boss fields and falls back for an unknown skill', () => {
    const run = createPracticeRun('old-roster');
    run.battles[0] = { ...run.battles[0], archetype: 'iron-vanguard', bossBack: 'RNBQKBNR',
      bossKing: { king: 'Spirit', power: 'Mercy' }, bossHand: ['Strike'], title: 'Old Vanguard' };
    const ready = recordProgress(pickStarter(run, 0), ['e2-e4']);
    const saved = { ...ready, battles: ready.battles.map((b, i) => i ? b : { ...b, skill: 'retired-level' }) };
    const storage = stub({ [RUN_KEY]: JSON.stringify({ version: 1, practice: saved }) });
    const resumed = loadRun('practice', storage)!;
    expect(resumed).toEqual({ ...ready, battles: [{ ...ready.battles[0], skill: 'casual' }, ...ready.battles.slice(1)] });
    const restored = restoreBattleGame(resumed)!;
    expect(restored).toMatchObject({ complete: true, replayed: 1, game: { pos: { turn: 1 } } });
    expect(gameBotOptions(restored.game, resumed.battles[0].skill).candidates?.skill).toBe('casual');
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

it('keeps the run’s promotion rule and both armies through a reload, including unmarked runs', () => {
  const st = stub(), run = pickStarter(createPracticeRun('p1'), 0);
  for (const promotion of [undefined, 'standard', 'lineup', 'unknown']) {
    st.data.set(RUN_KEY, JSON.stringify({ version: 1, practice: { ...run, promotion } }));
    const loaded = loadRun('practice', st);
    if (promotion === 'unknown') { expect(loaded).toBeNull(); continue; }
    const { game } = restoreBattleGame(loaded!)!;
    expect(game.rules.promotionSet).toBe(promotion === 'lineup' ? `lineup:${run.playerBack}:${run.battles[0].bossBack}` : 'standard');
  }
});
