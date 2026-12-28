/**
 * What a player has done alone (Daily sets, Learn, the Guide, the first three puzzles) as marks: one name, one whole
 * number. Two copies join by one rule, on every device and in the database (0031): for each name the larger number
 * stays. So the order and the number of joins do not matter, nothing is lost, and two devices stop sending.
 * Settings, a set that is half done and wins against the Bot stay on the device.
 */
import { CAMPAIGN_IDS } from '../puzzles/campaign';
import { firstState as firstLearn, loadLearn, nextIndex, saveLearn } from '../puzzles/campaign-store';
import { firstState } from '../puzzles/daily';
import { dailyNumber, dateOfSet } from '../puzzles/daily-calendar';
import { dailyHistory } from '../puzzles/daily-history';
import { isComplete, isDailyPuzzleState, loadDailyPuzzles, readDailySet, saveDailyPuzzles, type DailyPuzzleState } from '../puzzles/daily-save';
import { DAILY_PUZZLES_KEY, dailySetKey } from '../puzzles/daily-storage';
import { accountLock, browserLocks, type AccountData, type LockManager } from './data';
import { OLD_RUNS, SEALS, SET_KEY, names, ownsDevice, takeDevice, type ProgressStore } from './progress-device';

export type Marks = Record<string, number>;

/** The same limits as `join_progress` in the database, and well under the size of one request to the server. */
const PART = 8000, NAME = /^[a-z][a-z0-9.-]{0,63}$/, MOST = 1_000_000;
const valid = (name: string, n: unknown): n is number => NAME.test(name) && Number.isInteger(n) && (n as number) > 0 && (n as number) <= MOST;

export function joinMarks(a: Marks, b: Marks): Marks {
  const all: Marks = { ...a };
  for (const [name, n] of Object.entries(b)) if (!(all[name] >= n)) all[name] = n;
  return all;
}
/** `a` has something that `b` does not have. */
export const ahead = (a: Marks, b: Marks): boolean => Object.entries(a).some(([name, n]) => !(b[name] >= n));

type OldRun = DailyPuzzleState & { from?: number };
function oldRuns(store: ProgressStore): OldRun[] {
  try { return [JSON.parse(store.getItem(OLD_RUNS) ?? '[]')].flat().filter(isDailyPuzzleState); } catch { return []; }
}
const runName = (run: OldRun) => `r.${run.completedOnDate}.${run.from ?? 1}.${run.completedSetNumber}`;
const onItsDay = (s: DailyPuzzleState) => s.streak > 0 && s.completedOnDate === dateOfSet(s.activeSetNumber);
/** Which puzzles were solved at the first try (bits 1, 2 and 4), fewest first: so the larger mark never has fewer. */
const TRIES = [0, 1, 2, 4, 3, 5, 6, 7];
/** A finished set: 1, then its place in TRIES, then 8 for its own day. The larger number is always one real visit. */
const setMark = (s: DailyPuzzleState | null): number => !s || !isComplete(s) ? 0
  : 1 + TRIES.indexOf(s.results.reduce((sum, result, i) => sum + (result === 'clean' ? 1 << i : 0), 0)) + (onItsDay(s) ? 8 : 0);

/** A set whose three puzzles changed says which three it was (`order`, daily-save.ts): the first tries belong to them. */
const setName = (n: number, order: DailyPuzzleState['order']) => `d.${n}${order ? `.${order}` : ''}`;
/** The marks of set `n`, the one that every device keeps first: a set of its own day, then today's puzzles, then more first tries. */
function setMarks(n: number, ...from: Marks[]) {
  const today = firstState(n).order, rank = (s: { order: DailyPuzzleState['order']; mark: number }) => (s.mark > 8 ? 100 : 0) + (s.order === today ? 50 : 0) + s.mark;
  return ([undefined, 'launch', 'review'] as const).flatMap(order => {
    const mark = Math.max(0, ...from.map(marks => marks[setName(n, order)]).filter(m => m <= 16));
    return mark ? [{ order, mark }] : [];
  }).sort((a, b) => rank(b) - rank(a));
}

/** What only the page before dated sets has written: keep it by date, as opening the Daily does. */
function keepOldRun(store: ProgressStore): void {
  const active = loadDailyPuzzles(store);
  if (active && store.getItem(DAILY_PUZZLES_KEY) !== store.getItem(dailySetKey(active.activeSetNumber))) dailyHistory(store).save(active);
}
export function readMarks(store: ProgressStore): Marks {
  const marks: Marks = {}, put = (name: string, n: number) => { if (valid(name, n)) marks[name] = Math.max(marks[name] ?? 0, n); };
  for (const key of names(store)) {
    const n = Number(SET_KEY.exec(key)?.[1]);
    if (!n) continue;
    const s = readDailySet(n, store);
    put(setName(n, s?.order), setMark(s));
  }
  for (const run of oldRuns(store)) if (run.completedSetNumber) put(runName(run), run.streak + 1); // A mark is never 0.
  const learn = loadLearn(store);
  for (const id of learn?.solved ?? []) put(`l.${id}`, 1);
  for (const [id, n] of Object.entries(learn?.hintsUsed ?? {})) put(`h.${id}`, n);
  for (const clip of learn?.tried ?? []) put(`t.${clip}`, 1);
  put('seals', Math.min(3, Number(store.getItem(SEALS))));
  return marks;
}

/** Bring this device up to `marks`. It only adds. True when something here changed. */
export function writeMarks(store: ProgressStore, marks: Marks, now = new Date()): boolean {
  const mine = readMarks(store), more = Object.entries(marks).filter(([name, n]) => valid(name, n) && n > (mine[name] ?? 0));
  if (!more.length) return false;
  const under = (kind: string) => more.filter(([name]) => name.startsWith(`${kind}.`)).map(([name, n]) => [name.slice(kind.length + 1), n] as const);

  const known = under('l').map(([id]) => id).filter(id => (CAMPAIGN_IDS as readonly string[]).includes(id)), hints = under('h'), tried = under('t').map(([clip]) => clip);
  if (known.length || hints.length || tried.length) {
    const was = loadLearn(store) ?? firstLearn();
    const next = { ...was, solved: [...was.solved, ...known], hintsUsed: { ...was.hintsUsed, ...Object.fromEntries(hints) }, ...(tried.length && { tried: [...was.tried ?? [], ...tried] }) };
    saveLearn(known.length ? { ...next, current: nextIndex(next) } : next, store);
  }
  if ((marks.seals ?? 0) > (mine.seals ?? 0)) store.setItem(SEALS, String(Math.min(3, marks.seals)));

  const runs = under('r').flatMap(([rest, mark]): OldRun[] => {
    const [, date, from, to] = /^(\d{4}-\d\d-\d\d)\.(\d+)\.(\d+)$/.exec(rest) ?? [];
    const run = { ...firstState(Number(to) + 1), completedSetNumber: Number(to), completedOnDate: date, streak: mark - 1, from: Number(from) };
    return isDailyPuzzleState(run) && run.from >= 1 && run.from <= run.completedSetNumber ? [run] : [];
  });
  if (runs.length) {
    const others = oldRuns(store).filter(run => !runs.some(r => runName(r) === runName(run)));
    store.setItem(OLD_RUNS, JSON.stringify([...others, ...runs].sort((a, b) => a.completedOnDate! < b.completedOnDate! ? -1 : 1)));
  }
  for (const n of new Set(under('d').map(([rest]) => Number(/^([1-9]\d*)(\.(launch|review))?$/.exec(rest)?.[1])))) {
    const best = Number.isSafeInteger(n) ? setMarks(n, marks, mine)[0] : undefined;
    if (!best || mine[setName(n, best.order)] >= best.mark) continue;
    const place = best.mark - 1, bits = TRIES[place % 8], was = readDailySet(n, store);
    // This set is still open here, and finishing it can count for its day, also past midnight. Practice on another device waits.
    if (place < 8 && was && !isComplete(was) && n >= dailyNumber(now) - 1) continue;
    // A day counts by itself (daily-history.ts, streakThrough): only the last two days need the whole number, below.
    saveDailyPuzzles({ ...firstState(n), order: best.order, puzzleIndex: 2, results: [1, 2, 4].map(bit => bits & bit ? 'clean' : 'retry'),
      completedSetNumber: n, completedOnDate: dateOfSet(n), streak: place < 8 ? 0 : was && isComplete(was) && onItsDay(was) ? was.streak : 1 }, store, dailySetKey(n));
  }
  // Home reads the streak from the set of today or yesterday.
  const history = dailyHistory(store), midday = (back: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - back, 12);
  for (const day of [midday(1), midday(0)]) {
    const s = history.open(day), was = readDailySet(s.activeSetNumber, store);
    if (was && isComplete(was) && s.streak > was.streak) saveDailyPuzzles(s, store, dailySetKey(s.activeSetNumber));
  }
  // A new device with older runs only: the set that is open today carries their days, as after a visit to the Daily.
  if (!loadDailyPuzzles(store)) { const s = history.open(now); if (s.streak) history.save(s); }
  // A newer page can send names that this one does not know: they stay on the server and change nothing here.
  return ahead(readMarks(store), mine);
}

/** What `a` has more of than `b`, in parts that fit into one request. Any order and any split joins to the same. */
function partsAhead(a: Marks, b: Marks): Marks[] {
  const parts: Marks[] = []; let size = PART;
  for (const [name, n] of Object.entries(a)) {
    if (b[name] >= n) continue;
    if (size + name.length + 12 > PART) { parts.push({}); size = 0; }
    parts.at(-1)![name] = n; size += name.length + 12;
  }
  return parts;
}
/**
 * One account on this page. `sync()` when the player signs in and comes back, `send()` after something is solved:
 * it asks nothing when the server has it all. Both are quiet: false means "not now", and the next call tries again.
 */
export function progressSync({ store, userId, join, gate, shown, locks = browserLocks(), now = () => new Date() }: {
  store: ProgressStore; userId: string;
  /** Sends marks and answers with all marks of the account (`POST /api/me/progress`). Nothing to send reads them. */
  join(marks: Marks): Promise<Marks>;
  /** Closed while the account is being deleted. */
  gate: Pick<AccountData, 'write'>;
  /** The device has something new: draw Home again. */
  shown?(): void;
  locks?: LockManager; now?(): Date;
}) {
  let server: Marks | undefined, stopped = false;
  const held = <T>(run: () => T) => accountLock('kingdown.progress', locks, () => gate.write(run));
  async function run(always: boolean): Promise<boolean> {
    try {
      const mine = await held(() => { if (stopped) return; takeDevice(store, userId); keepOldRun(store); return readMarks(store); });
      if (!mine) return false;
      if (always || !server) server = await join({});
      for (const part of partsAhead(mine, server)) { if (stopped) return false; server = await join(part); }
      const joined = server, changed = await held(() => !stopped && ownsDevice(store, userId) && writeMarks(store, joined, now()));
      if (changed) shown?.();
      return true;
    } catch { return false; }
  }
  let queue: Promise<unknown> = Promise.resolve();
  const next = (always: boolean) => { const result = queue.then(() => run(always)); queue = result; return result; };
  return { sync: () => next(true), send: () => next(false), stop() { stopped = true; } };
}
