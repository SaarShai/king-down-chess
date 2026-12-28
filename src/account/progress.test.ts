import { describe, expect, it, vi } from 'vitest';
import { CAMPAIGN_IDS } from '../puzzles/campaign';
import { LEARN_KEY, firstState as firstLearn, loadLearn, recordHint, recordSolve as solveLesson, saveLearn } from '../puzzles/campaign-store';
import { firstState, recordMiss, recordSolve } from '../puzzles/daily';
import { dateOfSet } from '../puzzles/daily-calendar';
import { dailyHistory } from '../puzzles/daily-history';
import { isComplete, readDailySet, saveDailyPuzzles } from '../puzzles/daily-save';
import { storedDailyStreak } from '../interface/daily-puzzles/home-progress';
import { MAX_API_BODY } from '../api/http';
import { accountData } from './data';
import { clearDeletedAccount } from './local';
import { ahead, joinMarks, progressSync, readMarks, writeMarks, type Marks } from './progress';
import { LEARN, clearProgress, takeDevice } from './progress-device';

function device(refuse?: (key: string) => boolean) {
  const kept = new Map<string, string>();
  return { getItem: (key: string) => kept.get(key) ?? null, removeItem: (key: string) => { kept.delete(key); },
    setItem(key: string, value: string) { if (refuse?.(key)) throw new Error('full'); kept.set(key, String(value)); },
    key: (i: number) => [...kept.keys()][i] ?? null, get length() { return kept.size; } };
}
type Device = ReturnType<typeof device>;
const noon = (n: number) => { const [y, m, d] = dateOfSet(n).split('-').map(Number); return new Date(y, m - 1, d, 12); };
/** Play set `n` as the game does: open, three solves, save. `misses`: the puzzles with a wrong move first. */
function play(store: Device, n: number, { on = n, misses = [] as number[], solves = 3 } = {}) {
  const history = dailyHistory(store), now = noon(on);
  let s = on === n ? history.open(now) : history.earlier(n);
  for (let i = s.puzzleIndex; i < solves; i++) { if (misses.includes(i)) s = recordMiss(s); s = recordSolve(s, now, on !== n); }
  history.save(s, on === n);
}
const streakOn = (store: Device, n: number) => dailyHistory(store).open(noon(n)).streak;
const lesson = (store: Device, ...ids: string[]) => saveLearn(ids.reduce((s, id) => solveLesson(s, id, noon(20)), loadLearn(store) ?? firstLearn()), store);
const [first, second, third] = CAMPAIGN_IDS;

/** The database: it joins, it never replaces. */
function cloud() {
  const rows = new Map<string, Marks>(), sent: Marks[] = [];
  const join = (user: string) => async (marks: Marks) => { sent.push(marks); rows.set(user, joinMarks(rows.get(user) ?? {}, marks)); return { ...rows.get(user) }; };
  return { rows, sent, join };
}
const link = (store: Device, server: ReturnType<typeof cloud>, userId = 'ana', on = 20, shown?: () => void) =>
  progressSync({ store, userId, join: server.join(userId), gate: accountData(userId, store, undefined), locks: undefined, now: () => noon(on), shown });

describe('marks', () => {
  it('reads every puzzle, day and lesson that is finished, and nothing that is half done', () => {
    const store = device();
    play(store, 18, { misses: [1] }); play(store, 19); play(store, 12, { on: 19 }); play(store, 20, { solves: 1 });
    saveLearn({ ...recordHint(solveLesson(firstLearn(), first, noon(20)), second), tried: ['archer-shot'] }, store);
    store.setItem('kingdown.three-seals.v1', '2');
    expect(readMarks(store)).toEqual({ 'd.18': 14, 'd.19': 16, 'd.12': 8, [`l.${first}`]: 1, [`h.${second}`]: 1, 't.archer-shot': 1, seals: 2 });
  });
  it('joins to the same result in every order, and a second time changes nothing', () => {
    const all: Marks[] = [{ 'd.1': 8, seals: 1 }, { 'd.1': 9, 'l.x': 1 }, { 'd.1': 5, 'd.2': 16, seals: 3 }];
    const want = { 'd.1': 9, 'd.2': 16, 'l.x': 1, seals: 3 };
    for (const [a, b, c] of [[0, 1, 2], [2, 1, 0], [1, 0, 2], [2, 0, 1]].map(order => order.map(i => all[i]))) {
      expect(joinMarks(joinMarks(a, b), c)).toEqual(want);
      expect(joinMarks(a, joinMarks(b, c))).toEqual(want);
    }
    expect(ahead(joinMarks(want, want), want)).toBe(false);
  });
  it('writes what it reads: a new device gets the same marks', () => {
    const a = device(), b = device();
    for (let n = 14; n <= 20; n++) play(a, n, { misses: [n % 3] });
    play(a, 3, { on: 20, misses: [0, 1, 2] }); lesson(a, first, second); a.setItem('kingdown.three-seals.v1', '3');
    expect(writeMarks(b, readMarks(a), noon(20))).toBe(true);
    expect(readMarks(b)).toEqual(readMarks(a));
    expect(writeMarks(b, readMarks(a), noon(20))).toBe(false);
    expect(loadLearn(b)).toMatchObject({ solved: [first, second], current: 2 });
  });
  it('keeps the visit with more first tries, whichever puzzles they were', () => {
    const phone = device(), tablet = device();
    play(phone, 20, { misses: [2] }); play(tablet, 20, { misses: [0, 1] });
    const marks = joinMarks(readMarks(phone), readMarks(tablet));
    expect(marks).toEqual(readMarks(phone));
    const third = device(); writeMarks(third, marks, noon(20));
    expect(readDailySet(20, third)?.results).toEqual(['clean', 'clean', 'retry']);
  });
  it('keeps the first tries with the three puzzles that earned them, and every device agrees', () => {
    const n = [...Array(19).keys()].find(k => k && firstState(k).order)!, { order } = firstState(n), key = `kingdown.dailyPuzzles.v2.${n}`;
    const older = () => { const store = device(); saveDailyPuzzles({ ...firstState(n), order: undefined, puzzleIndex: 2, results: ['clean', 'clean', 'clean'], completedSetNumber: n, completedOnDate: dateOfSet(n), streak: 1 }, store, key); return store; };
    expect(readMarks(older())).toEqual({ [`d.${n}`]: 16 });
    const alone = device(); writeMarks(alone, readMarks(older()), noon(20));
    expect(readDailySet(n, alone)).toMatchObject({ results: ['clean', 'clean', 'clean'], streak: 1 });
    expect(readDailySet(n, alone)?.order).toBeUndefined();
    // Both on their own day: today's puzzles stay. One finished later: the set of its own day stays.
    for (const [on, mark, kept, results] of [[n, 12, order, ['retry', 'retry', 'clean']], [20, 4, undefined, ['clean', 'clean', 'clean']]] as const) {
      const now = device(), all = [older(), now, device()];
      play(now, n, { on, misses: [0, 1] });
      expect(readMarks(now)).toEqual({ [`d.${n}.${order}`]: mark });
      const marks = joinMarks(readMarks(all[0]), readMarks(now));
      for (const store of all) {
        writeMarks(store, marks, noon(20));
        expect([readDailySet(n, store)?.order, readDailySet(n, store)?.results]).toEqual([kept, results]);
        expect(writeMarks(store, marks, noon(20))).toBe(false);
      }
    }
  });
  it('keeps the key of the lessons', () => { expect(LEARN).toBe(LEARN_KEY); });
});

describe('the streak', () => {
  it('goes on over two devices: days on the phone and days on the tablet make one row', () => {
    const phone = device(), tablet = device();
    for (const n of [15, 16, 18, 20]) play(phone, n);
    for (const n of [17, 19]) play(tablet, n);
    const marks = joinMarks(readMarks(phone), readMarks(tablet));
    writeMarks(phone, marks, noon(20)); writeMarks(tablet, marks, noon(20));
    expect([streakOn(phone, 20), streakOn(tablet, 20)]).toEqual([6, 6]);
  });
  it('shows on Home at once, also the day after, and the next day adds one', () => {
    const phone = device(), tablet = device();
    for (let n = 14; n <= 19; n++) play(phone, n);
    writeMarks(tablet, readMarks(phone), noon(20));
    vi.stubGlobal('localStorage', tablet);
    try { expect(storedDailyStreak(noon(20))).toBe(6); play(tablet, 20); expect(storedDailyStreak(noon(20))).toBe(7); }
    finally { vi.unstubAllGlobals(); }
  });
  it('never counts a set that was finished later as a day', () => {
    const a = device(), b = device();
    play(a, 18); play(a, 19, { on: 20 }); play(a, 20);
    writeMarks(b, readMarks(a), noon(20));
    expect(streakOn(b, 20)).toBe(1);
    expect(isComplete(readDailySet(19, b)!)).toBe(true);
  });
  it('carries the days from the version before dated sets', () => {
    const a = device(), b = device();
    a.setItem('kingdown.dailyPuzzles.v1', JSON.stringify({ ...firstState(5), completedSetNumber: 4, completedOnDate: dateOfSet(18), streak: 4 }));
    play(a, 19); play(a, 20);
    expect(streakOn(a, 20)).toBe(6);
    writeMarks(b, readMarks(a), noon(20));
    expect(streakOn(b, 20)).toBe(6);
    expect(dailyHistory(b).solved(3)).toBe(true);
    expect(readMarks(b)).toEqual(readMarks(a));
  });
  const old = (streak: number, n = 4, on = 19) => JSON.stringify({ ...firstState(n + 1), completedSetNumber: n, completedOnDate: dateOfSet(on), streak });
  it('sends the days of the version before dated sets, also when the Daily was not opened since', async () => {
    const server = cloud(), phone = device(), tablet = device();
    phone.setItem('kingdown.dailyPuzzles.v1', old(4));
    await link(phone, server).sync();
    expect(server.rows.get('ana')).toEqual({ [`r.${dateOfSet(19)}.1.4`]: 5 });
    await link(tablet, server).sync();
    vi.stubGlobal('localStorage', tablet);
    try { expect(storedDailyStreak(noon(20))).toBe(4); play(tablet, 20); expect(storedDailyStreak(noon(20))).toBe(5); }
    finally { vi.unstubAllGlobals(); }
    play(phone, 20); expect(streakOn(phone, 20)).toBe(5);
    expect(readMarks(tablet)).toEqual(readMarks(phone));
  });
  it('makes no day out of an older run without one, and drops a run that ends before it begins', () => {
    const a = device(), b = device();
    a.setItem('kingdown.dailyPuzzles.v2.legacy', `[${old(0)}]`);
    writeMarks(b, { ...readMarks(a), [`r.${dateOfSet(19)}.9.4`]: 7, [`r.${dateOfSet(19)}.0.4`]: 7 }, noon(20));
    expect(streakOn(b, 20)).toBe(0);
    expect(readMarks(b)).toEqual({ [`r.${dateOfSet(19)}.1.4`]: 1 });
  });
  it('does not touch a set that is in play, and finishes it over a finished one only once', () => {
    const phone = device(), tablet = device();
    play(phone, 20); play(tablet, 19); play(tablet, 20, { solves: 2 });
    const open = dailyHistory(tablet).open(noon(20));
    writeMarks(tablet, readMarks(phone), noon(20));
    dailyHistory(tablet).save(recordSolve(open, noon(20)));
    expect(readMarks(tablet)['d.20']).toBe(16);
    expect(streakOn(tablet, 20)).toBe(2);
  });
});

describe('a set that is open here', () => {
  it('still earns its day past midnight when another device finished it as practice', () => {
    const phone = device(), tablet = device();
    for (const n of [17, 18]) play(phone, n);
    play(phone, 19, { solves: 2 });
    const open = dailyHistory(phone).open(noon(19));
    play(tablet, 19, { on: 20 });
    expect(readMarks(tablet)['d.19']).toBe(8);
    writeMarks(phone, readMarks(tablet), noon(20));
    expect(readDailySet(19, phone)).toMatchObject({ puzzleIndex: 2, completedSetNumber: 18 });
    dailyHistory(phone).save(recordSolve(open, noon(20)));
    expect(readMarks(phone)['d.19']).toBe(16);
    expect(dailyHistory(phone).open(noon(20)).streak).toBe(3);
    // A board that nobody finished stops waiting after its next day.
    const left = device(); play(left, 19, { solves: 1 });
    writeMarks(left, readMarks(tablet), noon(20)); expect(isComplete(readDailySet(19, left)!)).toBe(false);
    writeMarks(left, readMarks(tablet), noon(21)); expect(isComplete(readDailySet(19, left)!)).toBe(true);
  });
});

describe('sync', () => {
  it('brings two devices to the same place, then both are quiet', async () => {
    const server = cloud(), phone = device(), tablet = device();
    play(phone, 19); lesson(phone, first); play(tablet, 20, { misses: [0] }); play(tablet, 19, { misses: [0, 1, 2] }); lesson(tablet, second);
    const a = link(phone, server), b = link(tablet, server);
    for (const one of [a, b, a]) expect(await one.sync()).toBe(true);
    expect(readMarks(phone)).toEqual(readMarks(tablet));
    expect(readMarks(phone)).toEqual(server.rows.get('ana'));
    expect(server.sent.filter(marks => Object.keys(marks).length)).toHaveLength(2); // Each device sent once; the reads are empty.
    const calls = server.sent.length;
    await a.send(); await b.send();
    expect(server.sent.length).toBe(calls);
    lesson(phone, third); await a.send();
    expect(server.sent.slice(calls)).toEqual([{ [`l.${third}`]: 1 }]);
  });
  it('sends years of puzzles in parts that the server takes', async () => {
    const server = cloud(), store = device();
    for (let n = 1; n <= 2000; n++) saveDailyPuzzles({ ...firstState(n), puzzleIndex: 2, results: ['clean', 'clean', 'clean'], completedSetNumber: n, completedOnDate: dateOfSet(n), streak: 1 }, store, `kingdown.dailyPuzzles.v2.${n}`);
    await link(store, server, 'ana', 2000).sync();
    expect(Object.keys(server.rows.get('ana')!)).toHaveLength(2000);
    expect(Math.max(...server.sent.map(marks => JSON.stringify({ marks }).length))).toBeLessThan(MAX_API_BODY);
  });
  it('keeps names that this page does not know, and does not draw for them', async () => {
    const server = cloud(), store = device(), shown = vi.fn();
    server.rows.set('ana', { 'crown.earth': 2, 'l.a-lesson-of-next-year': 1, 'd.0': 3, 'd.7': 99 });
    lesson(store, first); await link(store, server, 'ana', 20, shown).sync();
    expect(shown).not.toHaveBeenCalled();
    expect(server.rows.get('ana')).toMatchObject({ 'crown.earth': 2, 'l.a-lesson-of-next-year': 1, [`l.${first}`]: 1 });
    expect(loadLearn(store)?.solved).toEqual([first]);
  });
  it('waits quietly when the server does not answer, and tries again', async () => {
    const server = cloud(), store = device(); lesson(store, first);
    const join = vi.fn(server.join('ana')).mockRejectedValueOnce(new Error('offline'));
    const one = progressSync({ store, userId: 'ana', join, gate: accountData('ana', store, undefined), locks: undefined });
    expect(await one.sync()).toBe(false);
    expect(await one.send()).toBe(true);
    expect(server.rows.get('ana')).toEqual({ [`l.${first}`]: 1 });
  });
  it('keeps what is solved while the answer is on its way', async () => {
    const server = cloud(), store = device(); lesson(store, first);
    const one = progressSync({ store, userId: 'ana', gate: accountData('ana', store, undefined), locks: undefined,
      join: async marks => { const answer = await server.join('ana')(marks); lesson(store, second); return answer; } });
    await one.sync();
    expect(loadLearn(store)?.solved).toEqual([first, second]);
    await one.send();
    expect(server.rows.get('ana')).toHaveProperty([`l.${second}`]);
  });
});

describe('a device with two people', () => {
  it('gives the first account what was played there, and the second its own', async () => {
    const server = cloud(), tablet = device();
    play(tablet, 20); lesson(tablet, first);
    await link(tablet, server, 'ana').sync();
    server.rows.set('ben', { [`l.${third}`]: 1 });
    await link(tablet, server, 'ben').sync();
    expect(readMarks(tablet)).toEqual({ [`l.${third}`]: 1 });
    expect(server.rows.get('ben')).toEqual({ [`l.${third}`]: 1 });
    expect(server.rows.get('ana')).toEqual({ 'd.20': 16, [`l.${first}`]: 1 });
  });
  it('puts the whole copy aside: a set in play and unsent work are there again', async () => {
    const server = cloud(), tablet = device();
    await link(tablet, server, 'ana').sync();
    play(tablet, 20, { solves: 2 }); lesson(tablet, second); // Never sent: she went offline.
    await link(tablet, server, 'ben').sync();
    expect(readMarks(tablet)).toEqual({});
    await link(tablet, server, 'ana').sync();
    expect(readDailySet(20, tablet)?.puzzleIndex).toBe(2);
    expect(server.rows.get('ana')).toEqual({ [`l.${second}`]: 1 });
  });
  it('drops an answer for an account that is no longer here', async () => {
    const server = cloud(), tablet = device(); server.rows.set('ana', { [`l.${first}`]: 1 });
    const late = progressSync({ store: tablet, userId: 'ana', gate: accountData('ana', tablet, undefined), locks: undefined,
      join: async marks => { takeDevice(tablet, 'ben'); return server.join('ana')(marks); } });
    await late.sync();
    expect(readMarks(tablet)).toEqual({});
  });
  it('sends nothing when the device cannot put the other copy aside', async () => {
    const server = cloud(); let full = false;
    const tablet = device(key => full && key.startsWith('kingdown.progress-aside.'));
    lesson(tablet, first); await link(tablet, server, 'ana').sync();
    full = true;
    expect(await link(tablet, server, 'ben').sync()).toBe(false);
    expect(server.rows.has('ben')).toBe(false);
    expect(loadLearn(tablet)?.solved).toEqual([first]);
  });
  it('finishes a change that was cut off, without mixing the two', () => {
    let cut = false;
    const tablet = device(key => cut && key === LEARN);
    takeDevice(tablet, 'ben'); lesson(tablet, third); takeDevice(tablet, 'ana'); lesson(tablet, first);
    cut = true;
    expect(() => takeDevice(tablet, 'ben')).toThrow();
    cut = false;
    takeDevice(tablet, 'ben'); expect(loadLearn(tablet)?.solved).toEqual([third]);
    takeDevice(tablet, 'ana'); expect(loadLearn(tablet)?.solved).toEqual([first]);
  });
  it('leaves nothing of a deleted account, and touches no other', () => {
    const tablet = device();
    takeDevice(tablet, 'ana'); lesson(tablet, first); takeDevice(tablet, 'ben'); lesson(tablet, second);
    clearDeletedAccount(tablet, 'ana'); expect(loadLearn(tablet)?.solved).toEqual([second]);
    clearProgress(tablet, 'ben'); expect(tablet.length).toBe(0);
    lesson(tablet, third); clearProgress(tablet, 'ana'); expect(loadLearn(tablet)?.solved).toEqual([third]);
  });
  it('gives the next person their copy back after the first one deleted the account', () => {
    const tablet = device();
    takeDevice(tablet, 'ben'); lesson(tablet, second); takeDevice(tablet, 'ana'); lesson(tablet, first);
    clearDeletedAccount(tablet, 'ana'); lesson(tablet, third); // Somebody plays signed out.
    takeDevice(tablet, 'ben'); expect(loadLearn(tablet)?.solved).toEqual([second]);
  });
  it('goes on when the note of the owner cannot be read', () => {
    const tablet = device(); lesson(tablet, first); tablet.setItem('kingdown.progress-owner', '{');
    clearDeletedAccount(tablet, 'ben'); takeDevice(tablet, 'ana');
    expect(loadLearn(tablet)?.solved).toEqual([first]);
  });
  it('writes nothing after the account is deleted', async () => {
    const server = cloud(), store = device(), gate = accountData('ana', store, undefined); server.rows.set('ana', { [`l.${first}`]: 1 });
    const one = progressSync({ store, userId: 'ana', join: server.join('ana'), gate, locks: undefined });
    await gate.close(() => clearProgress(store, 'ana'));
    expect(await one.sync()).toBe(false);
    expect(loadLearn(store)).toBeNull();
  });
});
