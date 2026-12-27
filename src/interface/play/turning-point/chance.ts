import { MATE_BOUND } from '../../../ai/feel';

/**
 * `short`, `long` and `sure`: search depths of the look at every turn, at the `look` turns that cost most, and at the two
 * that lead; the first must pass the limits again. A short look below 4 misses a checkmate in two. The rest are the limits, in win chance: `drop` that the step cost, `best` that a better step kept, `lead` over every other turn, and for a win
 * `played`: at most this much was left, so the player really was close to losing.
 */
export interface Rule { short: number; long: number; sure: number; look: number; drop: number; best: number; lead: number; played?: number }
export const LOSS: Readonly<Rule> = Object.freeze({ short: 4, long: 5, sure: 7, look: 4, drop: .25, best: .4, lead: .08 });
export const WIN: Readonly<Rule> = Object.freeze({ ...LOSS, played: .3 });

/** The slope of the coach (`TEXEL_K_SIG` in ai/what-if-coach.ts; moment.test.ts keeps the two equal). */
export const SLOPE = (0.667 * Math.LN10) / 400;
export const winChance = (cp: number): number => cp >= MATE_BOUND ? 1 : cp <= -MATE_BOUND ? 0 : 1 / (1 + Math.exp(-SLOPE * cp));
