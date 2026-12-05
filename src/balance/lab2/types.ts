/**
 * Balance Lab 2.0: the shared names and shapes. The lab plays the shipped rules (`contexts.ts`) with
 * the eleven fair-band cards, one `playGame` per game, and keeps each game's evaluation trace, so
 * the Browne metrics (`src/sim/metrics.ts`) come from the same records as the scores.
 */
import type { CardName, KingChoice } from '../../rules/rules';
import type { Lead } from '../../sim/metrics';
import type { EndReason, GameRecord, PlyRecord } from '../../sim/game';
import type { RunSpec } from '../../sim/spec';
import { CANON } from '../../rules/game-config';

/** The eleven cards inside the strict fair band, in the order the lab deals and lists them. */
export const FAIR_BAND = CANON.fairBand satisfies readonly CardName[];
export type FairCard = (typeof FAIR_BAND)[number];

/**
 * The five king powers a hand may play beside (`setRules` refuses a hand with a spendable power).
 * March is always on only because `POWERS_BALANCED` sets `marchUses: 0`; Leap stays spendable.
 * A literal list keeps the `AlwaysOn` type; `game-config.test.ts` holds it equal to `CANON.alwaysOn` with each king.
 */
export const ALWAYS_ON = ['Spirit:HolyLight', 'Spirit:Mercy', 'Shadow:DeathTouch', 'Shadow:Darkness', 'Mud:March'] as const;
export type AlwaysOn = (typeof ALWAYS_ON)[number];

/** The shipped army pool (the Paladin beside the Ogre). */
export const SHIPPED_POOL = CANON.pool;

export const LAB_MODES = ['hold-cal', 'cards4', 'pairs55', 'powers-x-cards', 'eval-parity'] as const;
export type LabMode = (typeof LAB_MODES)[number];

export type EvaluatorName = 'linear' | 'residual';
export type EndProfile = 'natural' | 'throughput';
export type Stratum = 'cards-only' | 'powers-only' | 'combined';
export type ScheduleColor = 'white' | 'black';

export interface ScheduledKey {
  arm: string;
  block: number;
  color: ScheduleColor;
  startKey: string;
  specKey: string;
  sourceId: string;
}

/** One side of an arm. `deal` draws that many fair-band cards per pair; `hand` is a fixed hand. */
export interface SideTemplate {
  label: string;
  hand?: readonly CardName[];
  deal?: number;
  /** `'draw'`: one always-on power per pair, the same for both sides of the pair. */
  king?: AlwaysOn | 'draw' | null;
  /** Unspent-use values for this side's search (`setPowerHold`), `sacrificeShare` included. */
  hold?: Readonly<Record<string, number>>;
  evaluator?: EvaluatorName;
}

/**
 * One measured comparison: the subject side against the reference side. A mirror arm plays one
 * template on both sides; its games are independent (no colour swap) and measure the first-move edge.
 */
export interface Arm {
  mode: LabMode;
  id: string;
  subject: SideTemplate;
  reference: SideTemplate;
  mirror: boolean;
  /** The worth band in pawns that certifies a subject against a plain reference, if one applies. */
  band?: { min: number; max: number; basis: string };
}

/** The search for every side: fixed depth (repeatable) or a fixed time (smoke runs). */
export interface Search { depth?: number; timeMs?: number }

export interface ModeOptions {
  mode: LabMode;
  /** Colour-swapped pairs per arm (a mirror arm plays this many pairs of independent games). */
  pairs: number;
  seed: number;
  search: Search;
  maxPlies: number;
  openingRandomPlies: number;
  multiPv: boolean;
  endProfile?: EndProfile;
  adjudication?: RunSpec['adjudicate'];
  continuationKey?: string;
  /** Restrict the cards an arm list covers (default: all eleven). */
  cards?: readonly FairCard[];
  /** hold-cal: multipliers of the default hold to sweep (the default itself is the reference). */
  holdScale?: readonly number[];
  /** hold-cal: Sacrifice and Salvation shares to sweep (the search's default share is 0.5). */
  shares?: readonly number[];
}

/** One game to play. Sides are already resolved to board colours. */
export interface LabJob {
  mode: LabMode;
  arm: string;
  /** Unique within the mode's schedule. */
  gameId: number;
  /** Colour-swapped pair id within the mode's schedule (the shard key). */
  pairId: number;
  /** The pair index p: pair p of every arm plays army p, opening seed p and deal p. */
  pair: number;
  subjectWhite: boolean;
  white: string;
  black: string;
  seed: number;
  backRank: string;
  kings: [string, string];
  hands: [CardName[], CardName[]];
  holds: [Record<string, number> | null, Record<string, number> | null];
  evaluators: [EvaluatorName, EvaluatorName];
  search: Search;
  maxPlies: number;
  openingRandomPlies: number;
  multiPv: boolean;
  endProfile: EndProfile;
  adjudication?: RunSpec['adjudicate'];
  continuationKey?: string;
  fen?: string;
  stratum?: Stratum;
  expected?: ScheduledKey;
  /** Hash of the semantic arm inputs. */
  specKey: string;
}

export interface CardPlay { side: 0 | 1; card: CardName; ply: number; effect?: CardName }

/** What the lab keeps of one game. `result` is White's score, `subjectScore` the subject's. */
export interface LabRecord {
  mode: LabMode;
  arm: string;
  gameId: number;
  pairId: number;
  pair: number;
  subjectWhite: boolean;
  white: string;
  black: string;
  seed: number;
  backRank: string;
  kings: [string, string];
  hands: [CardName[], CardName[]];
  evaluators: [EvaluatorName, EvaluatorName];
  result: 1 | 0.5 | 0;
  subjectScore: number;
  reason: EndReason;
  plies: number;
  turns: number;
  ms: number;
  lead: Lead;
  cardPlays: CardPlay[];
  moves: PlyRecord[];
  /** The engine source hash (`sourceId`) and the arm's `specKey`, as `src/balance/dataset.ts` reads them. */
  src: string;
  specKey: string;
  // Old imports predate these fields. Current shards require them.
  startFen?: string;
  endProfile?: EndProfile;
  rulesStatus?: GameRecord['rulesStatus'];
  cutoff?: GameRecord['cutoff'];
  continuationKey?: string | null;
  stratum?: Stratum;
  block?: number;
  color?: ScheduleColor;
  startKey?: string;
  sourceId?: string;
  gradeWhiteCp?: number[];
}

export const toKing = (k: KingChoice | null): string => (k ? `${k.king}:${k.power}` : 'none');
