/**
 * Bot feel: how a weaker level picks its move from scored root candidates.
 *
 * Today each caller picks uniformly inside a flat score band, then on a `blunder` roll plays any
 * legal move (src/ai/skill.ts). A uniform band and a uniform legal pick burn cards, play a Haste
 * `pass`, and walk into mate. This module replaces both with one pure, seeded choice:
 *
 * - a Boltzmann (softmax) draw over the candidates with an exact score, weight `exp(-loss / T)`;
 * - a rare human slip: one candidate inside a bounded loss band, never a card and never a mate;
 * - guards that no roll can pass: a found mate is always played, a candidate that allows mate is
 *   never chosen, a card or a spendable power is chosen only within `cardMargin` of the best, and
 *   a `pass` only when it is the best.
 *
 * A fail-low root score (`multiPv` off) is only an upper bound: the true score can be much lower,
 * so such a candidate is never drawn. The function reads no clock and no `Math.random`; the same
 * candidates, profile and random source give the same choice.
 */
import type { SkillName } from './skill';

/**
 * Scores at or beyond this are mate scores: `MATE - 1000`, with `MATE` (100 000) as in search.ts. A local
 * value, so this module does not load the search (feel.test.ts keeps the two equal).
 */
export const MATE_BOUND = 99_000;

export interface ScoredCandidate<M = unknown> {
  move: M;
  /** Root score from the mover's point of view, in centipawns. */
  score: number;
  /** `exact`: a full-window score. `upperBound`: a fail-low bound; the true score is at most this. */
  bound: 'exact' | 'upperBound';
  /** The move plays a card or spends a king power (`Move.power` or `Move.via` with a use count). */
  spends?: boolean;
  /** A Haste `pass`: the turn ends with no second move. */
  pass?: boolean;
  /**
   * Candidates of one group share one softmax weight (for example, every move of one card), so a
   * card with 200 target squares does not get 200 draws.
   */
  group?: string;
}

export interface FeelProfile {
  /** The name a player sees. */
  label: string;
  /** Fixed search depth for the lab and the simulator (no clock, so a run replays). */
  labDepth: number;
  /** Depth cap for the live game, under the time cap; undefined: the time cap only. */
  depthCap?: number;
  /** Live think-time cap in ms, as `skillPlan` (Strong keeps its 2,500 ms). */
  timeCapMs: number;
  /** Softmax temperature in cp after the opening. 0: always the best candidate. */
  temperature: number;
  /** Softmax temperature in cp for plies below `openingPlies` (variety between games). */
  openingTemperature: number;
  openingPlies: number;
  /** The softmax never draws a candidate that loses more than this, in cp. */
  maxLoss: number;
  /** Chance of a human slip on one move. */
  slip: number;
  /** A slip loses more than `slipMin` and less than `slipMax` cp, so a slip at 300 is never a blunder. */
  slipMin: number;
  slipMax: number;
  /** A card or spendable power that is not the best is allowed only within this loss, in cp. */
  cardMargin: number;
}

/**
 * The four levels. Each step down widens the softmax, raises the slip chance and the slip band, and
 * lowers the depth. Club and Strong differ in depth (live cap 3 against the time only) and in
 * inaccuracy, so they stay apart when both have 800 ms.
 */
export const FEEL_PROFILES: Readonly<Record<SkillName, Readonly<FeelProfile>>> = Object.freeze({
  beginner: Object.freeze({
    label: 'Friendly', labDepth: 2, depthCap: 2, timeCapMs: 700,
    temperature: 60, openingTemperature: 60, openingPlies: 6, maxLoss: 180,
    slip: 0.15, slipMin: 75, slipMax: 300, cardMargin: 10,
  }),
  casual: Object.freeze({
    label: 'Focused', labDepth: 2, depthCap: 2, timeCapMs: 800,
    temperature: 30, openingTemperature: 30, openingPlies: 6, maxLoss: 100,
    slip: 0.08, slipMin: 40, slipMax: 150, cardMargin: 10,
  }),
  club: Object.freeze({
    label: 'Fierce', labDepth: 2, depthCap: 3, timeCapMs: 800,
    temperature: 10, openingTemperature: 15, openingPlies: 6, maxLoss: 40,
    slip: 0.03, slipMin: 25, slipMax: 75, cardMargin: 10,
  }),
  strong: Object.freeze({
    label: 'Sovereign Boss', labDepth: 3, timeCapMs: 2500,
    temperature: 0, openingTemperature: 12, openingPlies: 6, maxLoss: 15,
    slip: 0, slipMin: 0, slipMax: 0, cardMargin: 10,
  }),
});

export type FeelReason = 'best' | 'forcedMate' | 'softmax' | 'slip';

export interface FeelChoice<M = unknown> {
  /** Index into the candidates given. */
  index: number;
  candidate: ScoredCandidate<M>;
  /** Best exact score minus the chosen score, in cp (0 for the best). */
  loss: number;
  reason: FeelReason;
}

export const isMateScore = (cp: number): boolean => Math.abs(cp) >= MATE_BOUND;

/**
 * Choose one candidate. `ply` is the game ply (the opening temperature applies below
 * `profile.openingPlies`). Each call reads `rng` exactly twice, so a seeded stream stays in step.
 */
export function feelSelect<M>(candidates: readonly ScoredCandidate<M>[], profile: FeelProfile, rng: () => number, ply = Infinity): FeelChoice<M> {
  if (!candidates.length) throw new Error('feelSelect needs at least one candidate');
  const slipRoll = rng(), drawRoll = rng();

  // The best exact score. With no exact score, take the highest bound: the search's own choice.
  let bestIdx = -1;
  for (let i = 0; i < candidates.length; i++) {
    if (candidates[i].bound === 'exact' && (bestIdx < 0 || candidates[i].score > candidates[bestIdx].score)) bestIdx = i;
  }
  if (bestIdx < 0) {
    bestIdx = 0;
    for (let i = 1; i < candidates.length; i++) if (candidates[i].score > candidates[bestIdx].score) bestIdx = i;
    return { index: bestIdx, candidate: candidates[bestIdx], loss: 0, reason: 'best' };
  }
  const best = candidates[bestIdx].score;
  const pick = (index: number, reason: FeelReason): FeelChoice<M> => ({ index, candidate: candidates[index], loss: best - candidates[index].score, reason });
  // Never throw away a found forced mate.
  if (best >= MATE_BOUND) return pick(bestIdx, 'forcedMate');

  const allowed: number[] = [];
  for (let i = 0; i < candidates.length; i++) {
    if (i === bestIdx) { allowed.push(i); continue; }
    const c = candidates[i], loss = best - c.score;
    if (c.bound !== 'exact') continue;
    if (c.score <= -MATE_BOUND && best > -MATE_BOUND) continue; // walks into a mate
    if (c.pass) continue; // a pass only when it is the best
    if (c.spends && loss > profile.cardMargin) continue;
    allowed.push(i);
  }

  if (profile.slip > 0 && slipRoll < profile.slip) {
    const band = allowed.filter(i => {
      const loss = best - candidates[i].score;
      return !candidates[i].spends && loss > profile.slipMin && loss < profile.slipMax;
    });
    if (band.length) return pick(band[Math.min(band.length - 1, Math.floor(drawRoll * band.length))], 'slip');
  }

  const t = ply < profile.openingPlies ? profile.openingTemperature : profile.temperature;
  if (t <= 0) return pick(bestIdx, 'best');
  const pool = allowed.filter(i => best - candidates[i].score <= profile.maxLoss);
  const weight = pool.map(i => Math.exp(-(best - candidates[i].score) / t));
  // One group shares one weight: its largest, spread over its members in proportion.
  const groupSum = new Map<string, number>(), groupMax = new Map<string, number>();
  pool.forEach((i, k) => {
    const g = candidates[i].group;
    if (g === undefined) return;
    groupSum.set(g, (groupSum.get(g) ?? 0) + weight[k]);
    groupMax.set(g, Math.max(groupMax.get(g) ?? 0, weight[k]));
  });
  pool.forEach((i, k) => {
    const g = candidates[i].group;
    if (g !== undefined) weight[k] *= groupMax.get(g)! / groupSum.get(g)!;
  });
  const total = weight.reduce((a, b) => a + b, 0);
  let r = drawRoll * total;
  for (let k = 0; k < pool.length; k++) {
    r -= weight[k];
    if (r < 0) return pick(pool[k], pool[k] === bestIdx ? 'best' : 'softmax');
  }
  return pick(pool[pool.length - 1], pool[pool.length - 1] === bestIdx ? 'best' : 'softmax');
}

export type MoveDrop = 'exact' | 'inaccuracy' | 'mistake' | 'blunder' | 'cardWaste' | 'mateHang';

/** Loss bands in cp: below 25 exact, below 75 inaccuracy, below 300 mistake, else blunder. */
export const DROP_BANDS = Object.freeze({ exact: 25, inaccuracy: 75, mistake: 300 });

/**
 * Name the cost of a choice. `mateHang`: it gives up a found mate or allows a mate. `cardWaste`:
 * it spends a card (or plays a `pass`) for more than `cardMargin` cp below the best.
 */
export function classifyMoveDrop(bestCp: number, chosenCp: number, flags: { spends?: boolean; pass?: boolean; cardMargin?: number } = {}): MoveDrop {
  if ((bestCp >= MATE_BOUND && chosenCp < MATE_BOUND) || (chosenCp <= -MATE_BOUND && bestCp > -MATE_BOUND)) return 'mateHang';
  const loss = Math.max(0, bestCp - chosenCp);
  if ((flags.spends || flags.pass) && loss > (flags.cardMargin ?? 10)) return 'cardWaste';
  if (loss < DROP_BANDS.exact) return 'exact';
  if (loss < DROP_BANDS.inaccuracy) return 'inaccuracy';
  if (loss < DROP_BANDS.mistake) return 'mistake';
  return 'blunder';
}
