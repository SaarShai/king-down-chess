/**
 * Balance Lab 2.0 contexts: the shipped rules, the arms of each mode, and the schedule of games.
 * Everything here is pure; `runners.ts` plays what `schedule` returns.
 *
 * Common random numbers: pair p of every arm of a mode plays army p, opening seed p, deal p and
 * drawn king p, so two arms of one mode compare on the same games.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { shippedEvalParams, type EvalParams } from '../../ai/eval';
import { HOLD_DEFAULT } from '../../ai/search';
import { parseKing } from '../../rules/rules';
import type { CardName, Rules } from '../../rules/rules';
import { POOL } from '../../rules/setup';
import { CANON, gameConfig } from '../../rules/game-config';
import { mulberry32 } from '../../sim/rng';
import type { RunSpec, Job } from '../../sim/spec';
import { digest, sourceId, specKey } from '../../sim/identity';
import { GameRules } from '../../game-rules';
import { ALWAYS_ON, FAIR_BAND, SHIPPED_POOL } from './types';
import type { AlwaysOn, Arm, FairCard, LabJob, LabMode, ModeOptions, SideTemplate } from './types';

/** The pool the lab's contexts were reviewed for; a changed pool stops the lab until someone reviews the contexts and this line. */
const REVIEWED_POOL = 'QOLRRBBNNAAGMMS';

/**
 * The shipped game the lab measures: the balanced power readings, the far2 Archer and the Guard
 * next to its king (both are also the defaults; they are named so a default change cannot move
 * the lab's context unnoticed).
 */
export const BASE_RULES: Readonly<Partial<Rules>> = CANON.labRules;
/** The lab's army draw, deal order and evaluator default come from one source (src/rules/game-config.ts). */
const LAB = gameConfig('lab');

export const LAB_ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const fileHash = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex');

export { HOLD_DEFAULT };
export const SHARE_DEFAULT = 0.5;
// The two study cards did not exist in the registration. Their Bot holds apply only to later hands.
const { GiftRing: _gift, CrashLanding: _landing, ...registeredCards } = HOLD_DEFAULT;
/** Frozen holds registered for the 2026-12-01 T1-02 / T1-03 campaign manifests; live play uses `HOLD_DEFAULT`. */
export const REGISTERED_HOLD = Object.freeze({
  ...registeredCards,
  Freeze: 40, IceWall: 30, Leap: 20, SkyLift: 60, Firewall: 60, Control: 60,
  sacrificeShare: SHARE_DEFAULT, salvationShare: SHARE_DEFAULT,
});
const SHARE_CARDS: readonly FairCard[] = ['Sacrifice', 'Salvation'];

const { net, ...tables } = shippedEvalParams();
export function evaluatorTables(evaluator: 'linear' | 'residual'): EvalParams {
  return { ...tables, evaluator, ...(evaluator === 'residual' && { net }) };
}
export function evaluatorDigests(root = LAB_ROOT): Record<'linear' | 'residual', string> {
  return {
    linear: digest(evaluatorTables('linear')),
    residual: digest({ tables: { ...tables, evaluator: 'residual' }, weights: fileHash(join(root, 'src/ai/nnue/weights.ts')) }),
  };
}

/** The documented card-worth band, in pawns (docs/balance/evidence.json, criterion `card-worth`). */
export const CARD_BAND = { min: 0.7, max: 3 } as const;
const additiveBand = (k: number): Arm['band'] => ({
  min: CARD_BAND.min * k, max: CARD_BAND.max * k,
  basis: k === 1 ? 'card-worth band' : `${k} x card-worth band (additive lab assumption, not an approved criterion)`,
});

const NONE: SideTemplate = { label: 'none' };

/** Every arm of a mode. `cards` limits the card lists (deals always draw from all eleven). */
export function armsFor(o: Pick<ModeOptions, 'mode' | 'cards' | 'holdScale' | 'shares'>): Arm[] {
  const cards = o.cards?.length ? FAIR_BAND.filter(c => o.cards!.includes(c)) : [...FAIR_BAND];
  const arm = (id: string, subject: SideTemplate, reference: SideTemplate, extra: Partial<Arm> = {}): Arm =>
    ({ mode: o.mode, id, subject, reference, mirror: false, ...extra });
  switch (o.mode) {
    case 'hold-cal': {
      const out: Arm[] = [];
      for (const c of cards) {
        if (SHARE_CARDS.includes(c)) {
          for (const s of o.shares ?? [0, 0.25, 0.75, 1]) {
            if (s === SHARE_DEFAULT) continue;
            const share = c === 'Sacrifice' ? 'sacrificeShare' : 'salvationShare';
            out.push(arm(`${c}~s${s}`, { label: `${c}~s${s}`, hand: [c], hold: { [share]: s } },
              { label: `${c}~s${SHARE_DEFAULT}`, hand: [c] }));
          }
          continue;
        }
        const base = HOLD_DEFAULT[c as keyof typeof HOLD_DEFAULT];
        for (const k of o.holdScale ?? [0, 0.5, 2, 4]) {
          const v = Math.round(base * k);
          if (v === base) continue;
          out.push(arm(`${c}~h${v}`, { label: `${c}~h${v}`, hand: [c], hold: { [c]: v } }, { label: `${c}~h${base}`, hand: [c] }));
        }
      }
      return out;
    }
    case 'cards4':
      return [
        arm('four-vs-empty', { label: 'four', deal: 4 }, NONE, { band: additiveBand(4) }),
        arm('four-mirror', { label: 'four', deal: 4 }, { label: 'four', deal: 4 }, { mirror: true }),
        arm('empty-mirror', NONE, NONE, { mirror: true }),
      ];
    case 'pairs55':
      return cardPairs(cards).map(([a, b]) => arm(`card:${a}+${b}`, { label: `card:${a}+${b}`, hand: [a, b] }, NONE, { band: additiveBand(2) }));
    case 'powers-x-cards': {
      const out: Arm[] = [];
      for (const p of ALWAYS_ON) {
        for (const c of cards) out.push(arm(`${p}|${c}`, { label: `${p}|${c}`, king: p, hand: [c] }, { label: `none|${c}`, hand: [c] }));
        out.push(arm(`${p}|cards4`, { label: `${p}|cards4`, king: p, deal: 4 }, { label: 'none|cards4', deal: 4 }));
      }
      return out;
    }
    case 'eval-parity': {
      const residual = { label: 'residual', evaluator: 'residual', deal: 4, king: 'draw' } as const;
      const linear = { label: 'linear', evaluator: 'linear', deal: 4, king: 'draw' } as const;
      return [
        arm('residual-vs-linear', residual, linear),
        arm('residual-mirror', residual, residual, { mirror: true }),
        arm('linear-mirror', linear, linear, { mirror: true }),
      ];
    }
  }
}

/** All unordered pairs of the cards, in list order: C(11, 2) = 55 for the whole band. */
export function cardPairs(cards: readonly FairCard[] = FAIR_BAND): [FairCard, FairCard][] {
  const out: [FairCard, FairCard][] = [];
  for (let i = 0; i < cards.length; i++) for (let j = i + 1; j < cards.length; j++) out.push([cards[i], cards[j]]);
  return out;
}

/** The rules of one game: the base, the two kings and the two hands. */
export function gameRules(kings: readonly [string, string], hands: readonly [readonly CardName[], readonly CardName[]]): Partial<Rules> {
  return { ...BASE_RULES, kings: [parseKing(kings[0]), parseKing(kings[1])], hands: [[...hands[0]], [...hands[1]]] };
}

/** The king choices a side template can take: every always-on power for `'draw'`. */
const kingOptions = (t: SideTemplate): (AlwaysOn | null)[] => (t.king === 'draw' ? [...ALWAYS_ON] : [t.king ?? null]);

/**
 * Refuse an arm that `setRules` would refuse in some game (a hand beside a spendable power), before
 * a worker meets it. Restores the default rules afterwards.
 */
export function checkArm(a: Arm): void {
  const hand = (t: SideTemplate): CardName[] => [...(t.hand ?? FAIR_BAND.slice(0, t.deal ?? 0))];
  for (const kw of kingOptions(a.subject)) for (const kb of kingOptions(a.reference)) {
    new GameRules(gameRules([kw ?? 'none', kb ?? 'none'], [hand(a.subject), hand(a.reference)]));
  }
}

export function drawProductArmy(rng: () => number): string {
  return LAB.drawArmy(rng, SHIPPED_POOL);
}

/** Pair p of a mode: army, opening seed, deal order and drawn king, from the mode seed only. */
export function pairDraw(seed: number, p: number): { backRank: string; seed: number; deal: CardName[]; king: AlwaysOn } {
  let h = 0x811c9dc5;
  for (const ch of `lab2|${seed}|${p}`) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193);
  const rng = mulberry32(h >>> 0);
  const backRank = drawProductArmy(rng);
  const deal: CardName[] = LAB.dealOrder(FAIR_BAND, {}, rng);
  const king = ALWAYS_ON[Math.floor(rng() * ALWAYS_ON.length)];
  return { backRank, seed: Math.floor(rng() * 2 ** 32), deal, king };
}

function sides(a: Arm, d: ReturnType<typeof pairDraw>) {
  return [a.subject, a.reference].map(t => ({
    king: t.king === 'draw' ? d.king : t.king ?? 'none',
    hand: [...(t.hand ?? d.deal.slice(0, t.deal ?? 0))] as CardName[],
    hold: t.hold ? { ...t.hold } : null,
    evaluator: t.evaluator ?? LAB.profile.evaluator,
  }));
}

/** Use the simulation identity for the fixed arm and its deterministic start stream. */
export function armKey(a: Arm, o: ModeOptions, src = sourceId(LAB_ROOT), ev = evaluatorDigests()): string {
  const [s, r] = sides(a, pairDraw(o.seed, 0));
  const endProfile = o.endProfile ?? 'throughput';
  return specKey({
    id: o.mode, games: 2 * o.pairs, ai: o.search, seed: o.seed, rules: gameRules([s.king, r.king], [s.hand, r.hand]),
    powerHoldSides: [s.hold ?? undefined, r.hold ?? undefined],
    openingRandomPlies: o.openingRandomPlies, maxPlies: o.maxPlies, multiPv: o.multiPv,
    endProfile, continuationKey: o.continuationKey,
    adjudicate: endProfile === 'natural' && !o.continuationKey ? false : o.adjudication,
  }, {
    sourceId: src, analysis: 'lab2/exploratory-v2', sampler: 'lab2/two-new-types/v2', pool: SHIPPED_POOL, deal: FAIR_BAND,
    templates: [a.subject, a.reference].map(t => ({ hand: t.hand, deal: t.deal, king: t.king })),
    mirror: a.mirror, evaluators: [ev[s.evaluator], ev[r.evaluator]],
    endProfile,
  });
}

/**
 * The mode's games, pair-major: pair 0 of every arm, then pair 1, so a `--limit` prefix still
 * spreads over the arms. Each arm plays colour-swapped pairs; a mirror arm plays two independent
 * games (the second with its own opening seed) instead, since a swapped mirror replays the first.
 */
export function schedule(o: ModeOptions): LabJob[] {
  if (SHIPPED_POOL !== REVIEWED_POOL) throw new Error(`the game's pool is ${POOL}, the lab's ${SHIPPED_POOL}: review the lab context`);
  const arms = armsFor(o);
  arms.forEach(checkArm);
  const src = sourceId(LAB_ROOT), ev = evaluatorDigests();
  const keys = new Map(arms.map(a => [a.id, armKey(a, o, src, ev)]));
  const jobs: LabJob[] = [];
  let pairId = 0;
  for (let p = 0; p < o.pairs; p++) {
    const d = pairDraw(o.seed, p);
    for (const a of arms) {
      const [s, r] = sides(a, d);
      for (const swap of [false, true]) {
        const [w, b] = swap && !a.mirror ? [r, s] : [s, r];
        const subjectWhite = a.mirror || !swap;
        jobs.push({
          mode: o.mode, arm: a.id, gameId: jobs.length, pairId, pair: p, subjectWhite,
          white: subjectWhite ? a.subject.label : a.reference.label, black: subjectWhite ? a.reference.label : a.subject.label,
          seed: a.mirror && swap ? (d.seed ^ 0x9e3779b9) >>> 0 : d.seed, backRank: d.backRank,
          kings: [w.king, b.king], hands: [w.hand, b.hand], holds: [w.hold, b.hold], evaluators: [w.evaluator, b.evaluator],
          search: o.search, maxPlies: o.maxPlies, openingRandomPlies: o.openingRandomPlies, multiPv: o.multiPv,
          endProfile: o.endProfile ?? 'throughput', adjudication: o.adjudication, continuationKey: o.continuationKey,
          specKey: keys.get(a.id)!,
        });
      }
      pairId++;
    }
  }
  return jobs;
}

/** `--shard k/N`: the jobs whose colour-swapped pair has `pairId % N === k`; both games stay together. */
export function shardJobs(jobs: readonly LabJob[], shard?: { k: number; n: number }): LabJob[] {
  if (!shard) return [...jobs];
  if (!(Number.isSafeInteger(shard.n) && shard.n >= 1 && Number.isSafeInteger(shard.k) && shard.k >= 0 && shard.k < shard.n)) {
    throw new Error(`--shard ${shard.k}/${shard.n}: need 0 <= k < N`);
  }
  return jobs.filter(j => j.pairId % shard.n === shard.k);
}

/** Files of `EvalParams` for the two evaluators of an eval-parity game (`RunSpec.evalParams`). */
export interface EvalFiles { linear: string; residual: string }

/** The `RunSpec` and `Job` that `playGame` wants for one lab game. Sides are board colours already. */
export function gameSpec(j: LabJob, evalFiles?: EvalFiles): { spec: RunSpec; job: Job } {
  const differ = !!j.expected || j.evaluators.some(e => e !== 'linear');
  if (differ && !evalFiles) throw new Error(`${j.arm}: an evaluator game needs the evaluator files`);
  const spec: RunSpec = {
    id: `lab2-${j.mode}`, games: 1, seed: j.seed,
    ai: { ...(j.search.depth !== undefined ? { depth: j.search.depth } : {}), ...(j.search.timeMs !== undefined ? { timeMs: j.search.timeMs } : {}) },
    rules: gameRules(j.kings, j.hands), ruleBase: 'product',
    ...(j.holds[0] || j.holds[1] ? { powerHoldSides: [j.holds[0] ?? undefined, j.holds[1] ?? undefined] } : {}),
    ...(differ ? { evalParams: { white: evalFiles![j.evaluators[0]], black: evalFiles![j.evaluators[1]] } } : {}),
    ...(j.multiPv ? { multiPv: true } : {}),
    maxPlies: j.maxPlies, openingRandomPlies: j.openingRandomPlies,
    endProfile: j.endProfile, adjudicate: j.endProfile === 'natural' && !j.continuationKey ? false : j.adjudication,
    continuationKey: j.continuationKey,
  };
  // `colourSwapped` stays false: the job already names each colour's side, so `playGame` must not swap.
  const job: Job = {
    gameId: j.gameId, pairId: j.pairId, colourSwapped: false, configId: j.backRank,
    seed: j.seed, backRankWhite: j.backRank, backRankBlack: j.backRank, fen: j.fen,
  };
  return { spec, job };
}

export const MODE_DEFAULTS: Readonly<Record<LabMode, { pairs: number; note: string }>> = {
  'hold-cal': { pairs: 100, note: '11 cards x 4 hold values = 44 arms' },
  cards4: { pairs: 600, note: 'four cards vs empty, with both mirrors' },
  pairs55: { pairs: 100, note: 'C(11,2) = 55 two-card hands vs none' },
  'powers-x-cards': { pairs: 100, note: '5 always-on powers x (11 cards + cards4) = 60 arms' },
  'eval-parity': { pairs: 300, note: 'residual vs linear and both mirrors, with four cards and an always-on power' },
};
