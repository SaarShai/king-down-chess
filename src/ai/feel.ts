import type { SkillName } from './skill';
import { ATTENTION, type Attention } from './perception';

/**
 * Scores at or beyond this are mate scores: `MATE - 1000`, with `MATE` (100 000) as in search.ts. A local
 * value, so this module does not load the search (feel.test.ts keeps the two equal).
 */
export const MATE_BOUND = 99_000;

/**
 * Style is a bounded centipawn bonus, the same at every Level: an action's effective loss is its loss
 * minus `STYLE_CP` per style point (points in -2...+2). Only an ordinary action that loses at most
 * `STYLE_BUDGET_CP` (and at most the Level's `maxLoss`) gets the bonus, so style never costs more than
 * `STYLE_BUDGET_CP` per action, at any Level.
 */
export const STYLE_CP = 35;
export const STYLE_BUDGET_CP = 65;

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
  style?: number;
  /** Perception (`perception.ts`): the mover does not see this move. Only Friendly and Focused set it. */
  hidden?: boolean;
  /** Perception: the mover does not see the enemy reply that refutes this move, so it looks as good as the best. */
  trap?: boolean;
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
  /** Draw the slips over the whole band, and never a clumsy one (`walksIntoCapture`). Undefined: the search offers only the mildest slip. */
  slipSpread?: boolean;
  /** A card or spendable power that is not the best is allowed only within this loss, in cp. */
  cardMargin: number;
  /** Perception: the chance to notice each hard kind of move (`perception.ts`). Undefined: the level sees every move. */
  attention?: Attention;
}

/**
 * The four levels. Each step down widens the softmax, raises the slip chance and the slip band, and
 * lowers the depth for Friendly and Focused. Fierce and Strong use the live clock.
 */
export const FEEL_PROFILES: Readonly<Record<SkillName, Readonly<FeelProfile>>> = Object.freeze({
  beginner: Object.freeze({
    label: 'Friendly', labDepth: 2, depthCap: 2, timeCapMs: 700,
    temperature: 60, openingTemperature: 60, openingPlies: 6, maxLoss: 180,
    slip: 0.15, slipMin: 75, slipMax: 300, cardMargin: 10, attention: ATTENTION.beginner,
  }),
  casual: Object.freeze({
    label: 'Focused', labDepth: 2, depthCap: 2, timeCapMs: 800,
    temperature: 30, openingTemperature: 30, openingPlies: 6, maxLoss: 100,
    slip: 0.08, slipMin: 40, slipMax: 150, cardMargin: 10, attention: ATTENTION.casual,
  }),
  club: Object.freeze({
    label: 'Fierce', labDepth: 2, timeCapMs: 800,
    temperature: 10, openingTemperature: 15, openingPlies: 6, maxLoss: 40,
    slip: 0.03, slipMin: 25, slipMax: 75, cardMargin: 10,
  }),
  strong: Object.freeze({
    label: 'Sovereign Boss', labDepth: 3, timeCapMs: 2500,
    temperature: 0, openingTemperature: 12, openingPlies: 6, maxLoss: 15,
    slip: 0, slipMin: 0, slipMax: 0, cardMargin: 10,
  }),
});

/**
 * Friendly in a Bot match on the website (KD-2026-12-23-MATCH-END): easier for a newcomer, with the mistakes of a
 * person. He slips more often and by up to a minor piece, never by a Rook or a Queen; the slip overlooks an attack
 * and does not walk into one. He also overlooks some of his own captures (`SIGHT` in bot-sight.ts).
 * The Gauntlet and the match server keep `FEEL_PROFILES.beginner`.
 */
export const GENTLE_PROFILE: Readonly<FeelProfile> = Object.freeze({
  ...FEEL_PROFILES.beginner, slip: 0.65, slipMax: 350, slipSpread: true,
});

export type FeelReason = 'best' | 'forcedMate' | 'softmax' | 'slip' | 'styleTie' | 'blindSpot';

export interface FeelChoice<M = unknown> {
  /** Index into the candidates given. */
  index: number;
  candidate: ScoredCandidate<M>;
  /** Best exact score minus the chosen score, in cp (0 for the best). */
  loss: number;
  reason: FeelReason;
}

export const isMateScore = (cp: number): boolean => Math.abs(cp) >= MATE_BOUND;

/** Whether an exact challenger can enter the draw or cash in a resource. */
export function eligibleChallenger(row: Pick<ScoredCandidate, 'score' | 'bound' | 'spends' | 'pass'> & { cashIn?: boolean },
  best: number, profile: FeelProfile, ply: number): boolean {
  if (row.bound !== 'exact' || row.score <= -MATE_BOUND || row.pass) return false;
  const loss = best - row.score;
  if ((row.spends || row.cashIn) && loss > profile.cardMargin) return false;
  const temperature = ply < profile.openingPlies ? profile.openingTemperature : profile.temperature;
  return !!row.cashIn || (temperature ? loss <= profile.maxLoss : loss === 0) ||
    (!row.spends && profile.slip > 0 && loss > profile.slipMin && loss < profile.slipMax);
}

/**
 * Choose one candidate. `ply` is the game ply (the opening temperature applies below
 * `profile.openingPlies`). Each call reads `rng` exactly twice, so a seeded stream stays in step.
 * Style: `effectiveLoss = loss - styleCp * style`, for ordinary candidates with
 * `loss <= min(styleBudgetCp, profile.maxLoss)`; the softmax weight is `exp(-effectiveLoss / t)`.
 */
export function feelSelect<M>(candidates: readonly ScoredCandidate<M>[], profile: FeelProfile, rng: () => number, ply = Infinity,
  styleBudgetCp = STYLE_BUDGET_CP, styleCp = STYLE_CP): FeelChoice<M> {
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
  // Never throw away a found forced mate.
  if (best >= MATE_BOUND) return { index: bestIdx, candidate: candidates[bestIdx], loss: 0, reason: 'forcedMate' };
  // Perception: a hidden best move gives way to the best move the mover sees. Losses for the card, pass
  // and mate rules stay against the true best; the softmax and the slip band read the perceived loss.
  const seenBest = perceivedBest(candidates, bestIdx, profile.cardMargin);
  const trueBest = bestIdx;
  bestIdx = seenBest;
  const perceived = candidates[seenBest].score;
  const blind = seenBest !== trueBest;
  const pick = (index: number, reason: FeelReason): FeelChoice<M> => ({ index, candidate: candidates[index], loss: best - candidates[index].score,
    reason: (blind || candidates[index].trap) && index !== trueBest && reason !== 'styleTie' ? 'blindSpot' : reason });

  const allowed: number[] = [];
  for (let i = 0; i < candidates.length; i++) {
    if (i === bestIdx) { allowed.push(i); continue; }
    const c = candidates[i], loss = best - c.score;
    if (c.bound !== 'exact' || c.hidden) continue;
    if (c.score <= -MATE_BOUND && best > -MATE_BOUND) continue; // walks into a mate
    if (c.pass) continue; // a pass only when it is the best
    if (c.spends && loss > profile.cardMargin) continue;
    allowed.push(i);
  }

  if (profile.slip > 0 && slipRoll < profile.slip) {
    const all = allowed.filter(i => {
      const loss = best - candidates[i].score;
      return !candidates[i].spends && loss > profile.slipMin && loss < profile.slipMax;
    });
    // A slip falls on a move whose refutation the mover does not see, when there is one.
    const traps = all.filter(i => candidates[i].trap), band = traps.length ? traps : all;
    if (band.length) return pick(band[Math.min(band.length - 1, Math.floor(drawRoll * band.length))], 'slip');
  }

  const t = ply < profile.openingPlies ? profile.openingTemperature : profile.temperature;
  const ordinary = (i: number) => !candidates[i].spends && !candidates[i].pass;
  if (t <= 0) {
    let styled = bestIdx;
    if (ordinary(bestIdx)) for (const i of allowed) {
      if (ordinary(i) && candidates[i].score === perceived && (candidates[i].style ?? 0) > (candidates[styled].style ?? 0)) styled = i;
    }
    return pick(styled, styled === bestIdx ? 'best' : 'styleTie');
  }
  // A trap looks as good as the best move it can see (perceived loss 0), within the slip band only.
  const seenLoss = (i: number) => candidates[i].trap && !candidates[i].spends && best - candidates[i].score < profile.slipMax
    ? 0 : Math.max(0, perceived - candidates[i].score);
  const pool = allowed.filter(i => seenLoss(i) <= profile.maxLoss);
  // At low temperatures (Fierce, t = 10), tighten the style budget to 30 cp, bound the slope, and
  // reward positive cues only (no -1 deadweight penalty pushing away from the best move into a plain move).
  const styleBudget = t <= 15 ? Math.min(styleBudgetCp, 30) : Math.min(styleBudgetCp, profile.maxLoss);
  const effectiveStyleCp = t <= 15 ? Math.min(styleCp, 18) : styleCp;
  const weight = pool.map(i => {
    const loss = seenLoss(i);
    const raw = ordinary(i) && loss <= styleBudget ? candidates[i].style ?? 0 : 0;
    const points = t <= 15 ? Math.max(0, raw) : raw;
    return Math.exp(-(loss - effectiveStyleCp * points) / t);
  });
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

/**
 * The best exact candidate that the mover sees: `bestIdx` unless it is hidden. With every exact candidate
 * hidden, the mover keeps `bestIdx` (a person plays something they see).
 */
function perceivedBest(candidates: readonly ScoredCandidate[], bestIdx: number, cardMargin: number): number {
  if (!candidates[bestIdx].hidden) return bestIdx;
  const best = candidates[bestIdx].score;
  let seen = -1;
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    // The card rule stays against the true best: a card that loses more than the margin is a burn.
    if (c.bound !== 'exact' || c.hidden || c.pass || c.score <= -MATE_BOUND || (c.spends && best - c.score > cardMargin)) continue;
    if (seen < 0 || c.score > candidates[seen].score) seen = i;
  }
  return seen < 0 ? bestIdx : seen;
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
