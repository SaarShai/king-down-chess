/**
 * Gauntlet persistence on this device. It uses only `RUN_KEY` and `STATS_KEY`; it never reads or
 * writes the game save (`kingdown.save`). A value that is not valid JSON, has another version or has a
 * bad shape reads as null: the Gauntlet starts clean and the rest of the game sees no change.
 */
import { ALWAYS_ON, DEAL_CARDS, isAlwaysOn, sameKing } from './cards';
import { BOSS_STYLES, botSkill, isBotSkill } from '../ai/bot-policy';
import { ALL_CARDS, KINGS } from '../rules/rules';
import { POWER_READINGS } from '../rules/readings';
import { armyFault, HAND_CAP, warbandFault } from './encounters';
import { addDays, daysBetween, isDateKey, todayKey } from './rng';
import type { BattleSpec, CardName, DraftOption, GauntletMode, GauntletRunState, GauntletStats, KingChoice } from './types';

export const RUN_KEY = 'kingdown.gauntlet.run.v1';
export const STATS_KEY = 'kingdown.gauntlet.stats.v1';

/** The part of `Storage` that the Gauntlet uses. */
export interface GauntletStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** The page's `localStorage`, or null where there is none (Node, a locked-down browser). */
export function defaultStorage(): GauntletStorage | null {
  try { return (globalThis as { localStorage?: GauntletStorage }).localStorage ?? null; } catch { return null; }
}

/** The run slots under `RUN_KEY`: one Daily run and one Practice run, so a Practice run never ends a Daily run. */
interface RunFile { version: 1; daily: GauntletRunState | null; practice: GauntletRunState | null }

const STATUSES = ['selecting', 'playing', 'drafting', 'won', 'lost'];
const OUTCOMES = ['locked', 'current', 'won-clean', 'won-retry', 'lost'];
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isInt = (x: unknown, lo: number, hi: number): x is number => Number.isInteger(x) && (x as number) >= lo && (x as number) <= hi;
const strings = (x: unknown): x is string[] => Array.isArray(x) && x.every(s => typeof s === 'string');
const isKing = (x: unknown): x is KingChoice => isObj(x) && typeof x.king === 'string' && typeof x.power === 'string';

function isBattle(x: unknown, i: number): x is BattleSpec {
  if (!isObj(x) || x.index !== i || typeof x.title !== 'string' || typeof x.subtitle !== 'string' || typeof x.tierLabel !== 'string') return false;
  if (typeof x.archetype !== 'string' || !Object.hasOwn(BOSS_STYLES, x.archetype) || !isBotSkill(x.skill)) return false;
  if (typeof x.bossBack !== 'string' || armyFault(x.bossBack)) return false;
  const king = x.bossKing;
  if (king !== null && (!isKing(king) || !Object.hasOwn(KINGS, king.king) || !KINGS[king.king].includes(king.power))) return false;
  return strings(x.bossHand) && x.bossHand.length <= HAND_CAP && new Set(x.bossHand).size === x.bossHand.length &&
    (!x.bossHand.length || king === null || isAlwaysOn(king)) && x.bossHand.every(card => ALL_CARDS.includes(card as CardName));
}

const isOption = (x: unknown): x is DraftOption => isObj(x) && typeof x.id === 'string' && ['card', 'piece', 'king', 'arrange'].includes(x.kind as string)
  && typeof x.title === 'string' && typeof x.subtitle === 'string';

/** True when `x` is a whole, legal version-1 run state. */
export function isRunState(x: unknown): x is GauntletRunState {
  if (!isObj(x) || x.version !== 1 || typeof x.id !== 'string' || typeof x.seed !== 'string') return false;
  if (!isInt(x.beastChainMax, 0, 63) || typeof x.readings !== 'string' || !Object.hasOwn(POWER_READINGS, x.readings)) return false;
  if (x.promotion !== undefined && x.promotion !== 'standard' && x.promotion !== 'lineup') return false;
  if (x.mode !== 'daily' && x.mode !== 'practice') return false;
  if (x.mode === 'daily' ? !(typeof x.dateKey === 'string' && isDateKey(x.dateKey) && Number.isInteger(x.dailyNumber)) : x.dateKey !== null || x.dailyNumber !== null) return false;
  if (!isInt(x.maxHearts, 1, 9) || !isInt(x.hearts, 0, x.maxHearts) || !isInt(x.battleIndex, 0, 4)) return false;
  if (typeof x.playerBack !== 'string' || !isKing(x.playerKing) || !strings(x.playerHand)) return false;
  if (!ALWAYS_ON.some(k => sameKing(k, x.playerKing as KingChoice)) || !x.playerHand.every(c => DEAL_CARDS.includes(c as CardName))) return false;
  if (warbandFault(x.playerBack, x.playerKing, x.playerHand as CardName[])) return false;
  if (!Array.isArray(x.battles) || x.battles.length !== 5 || !x.battles.every(isBattle)) return false;
  if (!strings(x.outcomes) || x.outcomes.length !== 5 || !x.outcomes.every(o => OUTCOMES.includes(o))) return false;
  if (!Array.isArray(x.battleTurns) || x.battleTurns.length !== 5 || !x.battleTurns.every(n => isInt(n, 0, 1e6))) return false;
  if (!isInt(x.totalTurns, 0, 1e7) || !isInt(x.totalCaptures, 0, 1e7)) return false;
  if (!(x.activeStartFen === null || typeof x.activeStartFen === 'string') || !strings(x.activeMoves) || !strings(x.activeStaged)) return false;
  if (!(x.pendingDraft === null || (Array.isArray(x.pendingDraft) && x.pendingDraft.every(isOption)))) return false;
  if (!STATUSES.includes(x.status as string)) return false;
  if (x.status === 'drafting' && !x.pendingDraft?.length) return false;
  if (x.status === 'playing' && typeof x.activeStartFen !== 'string') return false;
  return true;
}

function readJson(storage: GauntletStorage | null, key: string): unknown {
  try {
    const text = storage?.getItem(key);
    return text ? JSON.parse(text) : null;
  } catch { return null; }
}

function writeJson(storage: GauntletStorage | null, key: string, value: unknown): boolean {
  if (!storage) return false;
  try { storage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}

function readRunFile(storage: GauntletStorage | null): RunFile {
  const x = readJson(storage, RUN_KEY);
  const slot = (m: GauntletMode): GauntletRunState | null => {
    const saved = isObj(x) && x.version === 1 ? x[m] : null;
    if (!isObj(saved) || !Array.isArray(saved.battles) || saved.battles.length !== 5) return null;
    const battles = saved.battles.map(b => isObj(b) && typeof b.skill === 'string' && !isBotSkill(b.skill)
      ? { ...b, skill: botSkill(b.skill) } : b);
    const run = { beastChainMax: 0, readings: 'october', ...saved, battles };
    return isRunState(run) && run.mode === m ? run : null;
  };
  return { version: 1, daily: slot('daily'), practice: slot('practice') };
}

/** The saved run of a mode, or null (none, or not readable). */
export const loadRun = (mode: GauntletMode, storage: GauntletStorage | null = defaultStorage()): GauntletRunState | null => readRunFile(storage)[mode];

/** The saved Daily run of one day, or null: a run of another day does not resume. */
export function loadDailyRun(dateKey: string, storage: GauntletStorage | null = defaultStorage()): GauntletRunState | null {
  const run = loadRun('daily', storage);
  return run?.dateKey === dateKey ? run : null;
}

/** What a Daily link opens: the day, the saved run of that day (Resume or its Chronicle), and if Begin may start a new run. */
export interface DailyOpen { dateKey: string; saved: GauntletRunState | null; canBegin: boolean }

/**
 * The Daily that a link opens (pure). A Daily begins only on its own UTC day, and only once: with a saved run of
 * the day the link gives Resume (or the Chronicle), and with a result of the day in the stats it gives no Begin.
 * A bare `?daily=1` after 00:00 UTC gives the open run of the day before, so that run is not lost. Null: the link
 * names another day with no saved run of it, so it opens Practice (an old day never counts for the Daily stats).
 */
export function openDaily(dateKey: string, bare: boolean, now: Date, slot: GauntletRunState | null, stats: GauntletStats | null): DailyOpen | null {
  if (slot?.mode === 'daily' && slot.dateKey && slot.status !== 'selecting') {
    const finished = slot.status === 'won' || slot.status === 'lost';
    const matches = slot.dateKey === dateKey || (bare && !finished && daysBetween(slot.dateKey, dateKey) === 1);
    // The result can survive a failed final run save. Keep the Chronicle, but never reopen a stale battle or draft.
    if (matches && (finished || !stats?.dailyResults[slot.dateKey])) return { dateKey: slot.dateKey, saved: slot, canBegin: false };
  }
  if (dateKey !== todayKey(now)) return null;
  return { dateKey, saved: null, canBegin: !stats?.dailyResults[dateKey] };
}

/** Save a run in its mode's slot. False when the storage refuses the write. */
export function saveRun(state: GauntletRunState, storage: GauntletStorage | null = defaultStorage()): boolean {
  const file = readRunFile(storage);
  return writeJson(storage, RUN_KEY, { ...file, [state.mode]: state });
}

/** Remove the saved run of a mode. */
export function clearRun(mode: GauntletMode, storage: GauntletStorage | null = defaultStorage()): boolean {
  const file = readRunFile(storage);
  if (!file.daily && !file.practice) {
    try { storage?.removeItem(RUN_KEY); return !!storage; } catch { return false; }
  }
  return writeJson(storage, RUN_KEY, { ...file, [mode]: null });
}

export const emptyStats = (): GauntletStats => ({ version: 1, dailyStreak: 0, bestDailyStreak: 0, lastDailyWin: null, dailyResults: {}, practicePlayed: 0, practiceWon: 0 });

function isStats(x: unknown): x is GauntletStats {
  if (!isObj(x) || x.version !== 1) return false;
  if (!isInt(x.dailyStreak, 0, 1e6) || !isInt(x.bestDailyStreak, 0, 1e6) || !isInt(x.practicePlayed, 0, 1e9) || !isInt(x.practiceWon, 0, 1e9)) return false;
  if (!(x.lastDailyWin === null || (typeof x.lastDailyWin === 'string' && isDateKey(x.lastDailyWin)))) return false;
  if (!isObj(x.dailyResults)) return false;
  return Object.entries(x.dailyResults).every(([k, r]) => isDateKey(k) && isObj(r) && (r.status === 'won' || r.status === 'lost')
    && isInt(r.battlesCleared, 0, 5) && isInt(r.heartsLeft, 0, 9) && isInt(r.totalTurns, 0, 1e7));
}

/** The saved stats, or null (none, or not readable). */
export function readStats(storage: GauntletStorage | null = defaultStorage()): GauntletStats | null {
  const x = readJson(storage, STATS_KEY);
  return isStats(x) ? x : null;
}

/** The saved stats, or empty stats. */
export const loadStats = (storage: GauntletStorage | null = defaultStorage()): GauntletStats => readStats(storage) ?? emptyStats();

export const saveStats = (stats: GauntletStats, storage: GauntletStorage | null = defaultStorage()): boolean => writeJson(storage, STATS_KEY, stats);

/** The Daily streak as seen on `dateKey`: it holds while the last cleared Daily is that day or the day before. */
export function dailyStreakOn(stats: GauntletStats | null, dateKey: string): number {
  if (!stats?.lastDailyWin || !isDateKey(dateKey)) return 0;
  const gap = daysBetween(stats.lastDailyWin, dateKey);
  return gap === 0 || gap === 1 ? stats.dailyStreak : 0;
}

/**
 * The stats after a finished run (pure). A Daily day counts once: a second finish of the same day
 * changes nothing. A cleared Daily the day after the last cleared Daily adds 1 to the streak; a
 * cleared Daily after a gap starts a new streak of 1; a lost Daily sets the streak to 0. A finish of
 * a day before the last cleared Daily keeps the streak. A run that is not finished changes nothing.
 */
export function recordFinish(stats: GauntletStats | null, state: GauntletRunState): GauntletStats {
  const s = stats ?? emptyStats();
  if (state.status !== 'won' && state.status !== 'lost') return s;
  if (state.mode === 'practice') return { ...s, practicePlayed: s.practicePlayed + 1, practiceWon: s.practiceWon + (state.status === 'won' ? 1 : 0) };
  const day = state.dateKey;
  if (!day || !isDateKey(day) || s.dailyResults[day]) return s;
  const result = { status: state.status, battlesCleared: state.outcomes.filter(o => o === 'won-clean' || o === 'won-retry').length, heartsLeft: state.hearts, totalTurns: state.totalTurns };
  const next: GauntletStats = { ...s, dailyResults: { ...s.dailyResults, [day]: result } };
  const after = !s.lastDailyWin || daysBetween(s.lastDailyWin, day) > 0;
  if (!after) return next;
  if (state.status === 'lost') return { ...next, dailyStreak: 0 };
  const streak = s.lastDailyWin && addDays(s.lastDailyWin, 1) === day && s.dailyStreak > 0 ? s.dailyStreak + 1 : 1;
  return { ...next, dailyStreak: streak, bestDailyStreak: Math.max(s.bestDailyStreak, streak), lastDailyWin: day };
}

/** Record a finished run in the stats, save them, and remove the run's slot. Returns the new stats. */
export function finishRun(state: GauntletRunState, storage: GauntletStorage | null = defaultStorage()): GauntletStats {
  const stats = recordFinish(readStats(storage), state);
  saveStats(stats, storage);
  clearRun(state.mode, storage);
  return stats;
}
