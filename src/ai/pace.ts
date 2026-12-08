import { mulberry32 } from '../gauntlet/rng';
import type { SkillName } from './skill';

/**
 * The think pause of the Friendly and Focused Bot Brain in the live game (docs/specs/perception-skill-dial/spec.md).
 * A person does not answer each move in the same time: most answers are quick, a few are slow. A log-normal
 * time gives that shape. A forced move (one legal action) is quick. A busy position (many actions) is a
 * little slower. The search time already spent counts toward the pause, so a slow search adds nothing.
 * Fierce and Sovereign Boss keep their search time only. The simulator and the tests never pause.
 * The pause is off by default: the Think pause setting or `?pace=1` turns it on (`thinkPauseOn`).
 */
export interface Pace { medianMs: number; sigma: number; minMs: number; maxMs: number }
export const PACE: Readonly<Partial<Record<SkillName, Readonly<Pace>>>> = Object.freeze({
  beginner: Object.freeze({ medianMs: 1100, sigma: 0.35, minMs: 500, maxMs: 2600 }),
  casual: Object.freeze({ medianMs: 1300, sigma: 0.35, minMs: 550, maxMs: 2800 }),
});
/** The key of the saved Think pause setting: 'on' or 'off'. */
export const PACE_KEY = 'kingdown.think-pause';
/** Whether a reply takes the think pause. `query` is the `pace` value of the link: '1' is on and '0' is off for the visit; else the saved setting decides. */
export const thinkPauseOn = (query: string | null, saved: boolean): boolean => query === '1' || (query !== '0' && saved);
/** The pause of a forced move, in ms. */
export const FORCED_MS = 450;

/** A standard normal draw from two uniform draws (Box-Muller). */
function normal(rng: () => number): number {
  const u = Math.max(rng(), 1e-12), v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/**
 * The total think time of one Bot Brain move, in ms, or 0 for a level with no pace. `legal` is the count of
 * legal actions; `seed` makes the pause repeatable for one position.
 */
export function botPaceMs(skill: SkillName, legal: number, seed: number): number {
  const pace = PACE[skill];
  if (!pace) return 0;
  if (legal <= 1) return FORCED_MS;
  const busy = Math.min(1.25, Math.max(0.8, Math.pow(legal / 35, 0.25)));
  const ms = pace.medianMs * busy * Math.exp(pace.sigma * normal(mulberry32((seed ^ 0x51ed270b) >>> 0)));
  return Math.round(Math.min(pace.maxMs, Math.max(pace.minMs, ms)));
}

/** The wait still due after the search: the pause less the time already spent, never below 0. */
export const paceWaitMs = (paceMs: number, spentMs: number): number => Math.max(0, Math.round(paceMs - spentMs));
