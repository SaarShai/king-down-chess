/**
 * Owner's decision, 2026-12-23. A local date has one numbered set for everyone.
 * A board keeps its number until the player finishes or leaves. Each set keeps its own progress.
 * A wrong move goes back and costs nothing (25 December 2026). The end praises each puzzle solved at the first try.
 */
import { dailyNumber, dateOfSet, dayKey } from './daily-calendar';
import { DAILY_SETS, LAUNCH_SETS } from './daily-sets';
import { isComplete, type DailyPuzzleState, type SealResult } from './daily-save';
import { SEASON_1_SETS, seasonPuzzle } from './season-1';
import type { TacticPuzzle } from './types';

export { DAILY_PUZZLES_KEY, PUZZLES_PER_SET, isComplete, isDailyPuzzleState, loadDailyPuzzles, saveDailyPuzzles,
  type DailyPuzzleState, type SealResult } from './daily-save';

export const SEAL_TITLES = ['Warm-up', 'Tactic', 'Crown'] as const;
export const SEAL_NUMERALS = ['I', 'II', 'III'] as const;

export { dayKey } from './daily-calendar';

const setIndex = (n: number) => (Math.max(1, n) - 1) % DAILY_SETS.length;
function orderFor(n: number): Pick<DailyPuzzleState, 'order'> {
  const i = setIndex(n);
  if (DAILY_SETS[i] !== LAUNCH_SETS[i]) return { order: 'review' };
  return LAUNCH_SETS[i] === SEASON_1_SETS[i] ? {} : { order: 'launch' };
}

export const firstState = (activeSetNumber = 1): DailyPuzzleState => ({
  ...orderFor(activeSetNumber),
  version: 1, activeSetNumber, puzzleIndex: 0, results: [], missed: false, heartsLeft: 2,
  completedSetNumber: null, completedOnDate: null, streak: 0,
});

/** Select by local date even when a player skipped a set or travelled back a day. */
export function openState(saved: DailyPuzzleState | null, now: Date): DailyPuzzleState {
  const number = dailyNumber(now);
  if (saved?.activeSetNumber === number) return saved;
  const state = firstState(number);
  if (!saved?.completedOnDate || saved.completedOnDate >= dateOfSet(number)) return state;
  const { completedSetNumber, completedOnDate, streak } = saved;
  return { ...state, completedSetNumber, completedOnDate, streak };
}

/** Rule C: a wrong move. The puzzle stays, and its solve is no longer a first try. */
export function recordMiss(s: DailyPuzzleState): DailyPuzzleState {
  if (isComplete(s)) return s;
  return { ...s, missed: true };
}

/** The puzzle in play is solved: the next puzzle, or the result for this set, even across midnight. */
export function recordSolve(s: DailyPuzzleState, now: Date, earlier = false): DailyPuzzleState {
  if (isComplete(s)) return s;
  const results = [...s.results, s.missed ? 'retry' : 'clean'] as SealResult[];
  if (s.puzzleIndex < 2) return { ...s, results, puzzleIndex: (s.puzzleIndex + 1) as 1 | 2, missed: false };
  // A board kept open past midnight belongs to its opening date. Only a visit through Earlier sets is practice.
  const completedOnDate = earlier ? dayKey(now) : dateOfSet(s.activeSetNumber);
  const consecutive = s.completedOnDate === dateOfSet(s.activeSetNumber - 1);
  const sameDate = s.completedOnDate === completedOnDate;
  const streak = earlier ? 0 : consecutive ? s.streak + 1 : sameDate ? Math.max(1, s.streak) : 1;
  return { ...s, results, missed: false, completedSetNumber: s.activeSetNumber, completedOnDate, streak };
}

/** The three puzzles of set `n`. After the last set of the table, the table starts again. */
export function setPuzzles(set: number | DailyPuzzleState): [TacticPuzzle, TacticPuzzle, TacticPuzzle] {
  const sets = typeof set === 'number' || set.order === 'review' ? DAILY_SETS
    : set.order === 'launch' ? LAUNCH_SETS : SEASON_1_SETS;
  const ids = sets[setIndex(typeof set === 'number' ? set : set.activeSetNumber)];
  return ids.map(id => {
    const p = seasonPuzzle(id);
    if (!p) throw new Error(`no puzzle ${id}`);
    return p;
  }) as [TacticPuzzle, TacticPuzzle, TacticPuzzle];
}

/** The Daily's own page (tools/link-faces.mjs): its link picture, then the puzzles. */
export const DAILY_PUZZLES_SITE = 'https://kingdown.dev/daily.html';
/** "All 3 solved, 2 on the first try ⭐⭐✅". It praises each first try, and with none it says nothing about tries. */
function solvedLine(results: readonly SealResult[]): string {
  const first = results.filter(result => result === 'clean').length;
  const praise = ['', ', 1 on the first try', ', 2 on the first try', ' on the first try'][first];
  return `All 3 solved${praise} ${results.map(result => result === 'clean' ? '⭐' : '✅').join('')}`;
}

const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
export const setDateLabel = (n: number) => dateFormat.format(new Date(dateOfSet(n)));
const dayFormat = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
/** "Mon 28 Dec": the start card names the day, so a new set reads as a new day. */
export const setDayLabel = (n: number) => dayFormat.format(new Date(dateOfSet(n))).replace(',', '');
export const streakLabel = (s: DailyPuzzleState) => isComplete(s) && s.streak > 0 ? `${s.streak}-day streak` : null;

/** The share text of a finished set: no board, no move, no square. */
export function dailyShareText(s: DailyPuzzleState): string {
  const lines = [`⚔️ King Down Daily #${s.activeSetNumber}`, solvedLine(s.results)];
  lines.push([setDateLabel(s.activeSetNumber), streakLabel(s)].filter(Boolean).join(' · '));
  lines.push(DAILY_PUZZLES_SITE);
  return lines.join('\n');
}
