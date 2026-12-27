/**
 * New puzzles that are in no Daily set yet: each has a real thought, and each is proved by the engine
 * (src/puzzles/new-pack.test.ts). Only a build with VITE_NEW_PUZZLES=1 loads them, for a playtest.
 */
import type { TacticPuzzle } from './types';
import data from './new-pack.json';

const read = (pack: unknown): readonly TacticPuzzle[] => (pack as { puzzles: readonly TacticPuzzle[] }).puzzles;
// Without PURE the bundler keeps the data, with every solution, in a build that never uses it.
export const NEW_PACK: readonly TacticPuzzle[] = /* @__PURE__ */ read(data);
