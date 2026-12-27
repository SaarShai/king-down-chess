/** The turn after the choice of a trial (boards.ts): one puzzle for each choice, `<trial>-<choice>`. Only a playtest build loads them. */
import type { TacticPuzzle } from '../types';
import data from './trial-pack.json';

const read = (pack: unknown): readonly TacticPuzzle[] => (pack as { puzzles: readonly TacticPuzzle[] }).puzzles;
export const TRIAL_PACK: readonly TacticPuzzle[] = /* @__PURE__ */ read(data);
