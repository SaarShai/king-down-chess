/** Which moves of the Guide the player has done on this device. The mark lives in the store of Learn, beside its puzzles, and changes no count there. */
import { firstState, loadLearn, saveLearn } from '../../puzzles/campaign-store';

/** A browser that keeps nothing remembers this visit. */
const now = new Set<string>();
export const tried = (clip: string): boolean => now.has(clip) || !!loadLearn()?.tried?.includes(clip);
export function markTried(clip: string): void {
  if (tried(clip)) return;
  now.add(clip); const state = loadLearn() ?? firstState(); saveLearn({ ...state, tried: [...state.tried ?? [], clip] });
}
