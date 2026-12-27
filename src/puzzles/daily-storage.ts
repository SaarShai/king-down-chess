import type { DailyPuzzleState } from './daily-save';

export const DAILY_PUZZLES_KEY = 'kingdown.dailyPuzzles.v1';
export const dailySetKey = (n: number) => `kingdown.dailyPuzzles.v2.${n}`;
export type DailyStore = Pick<Storage, 'getItem' | 'setItem'>;
export const dailyStore = (): DailyStore | null => { try { return globalThis.localStorage ?? null; } catch { return null; } };

/** Only failed writes live here. Keep them across Home in this tab until a write succeeds. */
const blocked = {};
const pending = new WeakMap<object, Map<number, DailyPuzzleState>>();
export function pendingDaily(store: DailyStore | null) {
  const key = store ?? blocked;
  let runs = pending.get(key);
  if (!runs) {
    runs = new Map();
    pending.set(key, runs);
  }
  return runs;
}
