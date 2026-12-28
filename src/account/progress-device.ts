/** Whose puzzles, streak and lessons lie on this device. Small on purpose: Home and `/play` load it (progress.ts does the rest). */
import { DAILY_PUZZLES_KEY, pendingDaily } from '../puzzles/daily-storage';

export type ProgressStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'length' | 'key'>;
/** `LEARN_KEY` of puzzles/campaign-store.ts, which brings all lessons with it (progress.test.ts compares the two). */
export const LEARN = 'kingdown.learn.v1';
export const SEALS = 'kingdown.three-seals.v1', OLD_RUNS = 'kingdown.dailyPuzzles.v2.legacy';
export const SET_KEY = /^kingdown\.dailyPuzzles\.v2\.(\d+)$/;
const OWNER = 'kingdown.progress-owner', ASIDE = 'kingdown.progress-aside.';

export const names = (store: ProgressStore): string[] => Array.from({ length: store.length }, (_, i) => store.key(i)).filter(key => key !== null);
const progressKeys = (store: ProgressStore) => names(store).filter(key => [LEARN, SEALS, OLD_RUNS, DAILY_PUZZLES_KEY].includes(key) || SET_KEY.test(key));
function clear(store: ProgressStore): void {
  for (const key of progressKeys(store)) store.removeItem(key);
  pendingDaily(store).clear();
}

type Owner = { userId: string; moving?: true };
const ownerOf = (store: ProgressStore): Owner | null => {
  try {
    const owner: unknown = JSON.parse(store.getItem(OWNER) ?? 'null');
    return owner && typeof (owner as Owner).userId === 'string' ? owner as Owner : null;
  } catch { return null; }
};
export const ownsDevice = (store: ProgressStore, userId: string): boolean => { const owner = ownerOf(store); return owner?.userId === userId && !owner.moving; };
/**
 * The first account on a device takes what was played there. A later account gets its own copy, and the copy of the
 * account before it goes aside, whole. What is played signed out belongs to the last account. `/play` has the same rule.
 */
export function takeDevice(store: ProgressStore, userId: string): void {
  // After a deletion the device has no owner. Somebody whose copy lies aside gets it back all the same.
  const owner: Owner | null = ownerOf(store) ?? (store.getItem(ASIDE + userId) === null ? null : { userId: 'nobody' });
  if (owner?.userId === userId && !owner.moving) return;
  if (!owner) return store.setItem(OWNER, JSON.stringify({ userId }));
  if (!owner.moving) {
    // A refused write stops here: the device keeps its owner and nothing is sent.
    store.setItem(ASIDE + owner.userId, JSON.stringify(Object.fromEntries(progressKeys(store).map(key => [key, store.getItem(key)]))));
  }
  // An interrupted change starts here again: what lies on the device then belongs to nobody.
  store.setItem(OWNER, JSON.stringify({ userId, moving: true }));
  clear(store);
  const aside: Record<string, string> = JSON.parse(store.getItem(ASIDE + userId) ?? '{}');
  for (const [key, raw] of Object.entries(aside)) store.setItem(key, raw);
  store.setItem(OWNER, JSON.stringify({ userId }));
  store.removeItem(ASIDE + userId);
}
/** A deleted account leaves nothing here. The progress of other accounts, and of nobody, stays. */
export function clearProgress(store: ProgressStore, userId: string): void {
  if (ownerOf(store)?.userId === userId) {
    clear(store);
    store.removeItem(OWNER);
  }
  store.removeItem(ASIDE + userId);
}
