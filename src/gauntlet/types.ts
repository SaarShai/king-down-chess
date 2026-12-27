/** The Solo Gauntlet shared contract: the run state, the battles, the draft and the share summary. */
import type { CardName, KingChoice, PieceType } from '../rules/engine';
import type { PowerReading, PromotionReading } from '../rules/readings';
import type { SkillName } from '../ai/skill';

export type { CardName, KingChoice, PieceType, SkillName };

export type GauntletMode = 'daily' | 'practice';

export type BattleStatus = 'locked' | 'current' | 'won-clean' | 'won-retry' | 'lost';

/** The ten boss archetypes of the encounter table (`ENCOUNTERS` in encounters.ts). */
export type BossArchetypeId =
  | 'border-patrol' | 'iron-vanguard'
  | 'archer-volley' | 'ogre-phalanx'
  | 'frost-warden' | 'flame-champion' | 'sky-raider'
  | 'spirit-bastion' | 'mud-juggernaut'
  | 'shadow-sovereign';

export interface BattleSpec {
  index: 0 | 1 | 2 | 3 | 4;
  tierLabel: string;
  title: string;
  subtitle: string;
  archetype: BossArchetypeId;
  skill: SkillName;
  bossBack: string;
  bossKing: KingChoice | null;
  bossHand: readonly CardName[];
}

/**
 * One spoil of the draft. `kind: 'card'` adds `card` to the hand; with `replaceIndex` it replaces the
 * card at that hand slot (a full hand of 4). `kind: 'piece'` puts `newPiece` in place of `oldPiece` on
 * back-rank file `replaceIndex` (0 = a). `kind: 'king'` changes the king to `king`. `kind: 'arrange'`
 * sets the back rank to `newBack`.
 */
export interface DraftOption {
  id: string;
  kind: 'card' | 'piece' | 'king' | 'arrange';
  title: string;
  subtitle: string;
  card?: CardName;
  replaceIndex?: number;
  oldPiece?: string;
  newPiece?: string;
  king?: KingChoice;
  newBack?: string;
}

export interface GauntletRunState {
  version: 1;
  beastChainMax: number;
  /** The power rules of the whole run, by name. A run without this field began before 25 December 2026: october. */
  readings: PowerReading;
  promotion?: PromotionReading;
  id: string;
  mode: GauntletMode;
  dateKey: string | null;
  seed: string;
  dailyNumber: number | null;
  battleIndex: number;
  hearts: number;
  maxHearts: number;
  playerBack: string;
  playerKing: KingChoice;
  playerHand: CardName[];
  battles: BattleSpec[];
  outcomes: BattleStatus[];
  battleTurns: number[];
  totalTurns: number;
  totalCaptures: number;
  activeStartFen: string | null;
  activeMoves: string[];
  activeStaged: string[];
  pendingDraft: DraftOption[] | null;
  status: 'selecting' | 'playing' | 'drafting' | 'won' | 'lost';
}

export interface GauntletShareSummary {
  mode: GauntletMode;
  dateKey: string | null;
  dailyNumber: number | null;
  seed: string;
  status: 'won' | 'lost';
  battlesCleared: number;
  totalBattles: 5;
  heartsLeft: number;
  maxHearts: number;
  totalTurns: number;
  outcomes: readonly BattleStatus[];
  playerBack: string;
  playerKing: KingChoice;
  playerHand: readonly CardName[];
  starPiece: PieceType | null;
  streak: number;
}

/** A starting warband of the start sheet: one for a Daily run, three for a Practice run. */
export interface StarterWarband {
  id: string;
  title: string;
  subtitle: string;
  back: string;
  king: KingChoice;
  hand: readonly CardName[];
}

/** The parsed Gauntlet URL (`parseGauntletRoute`). Null from the parser means: no Gauntlet on this page. */
export interface GauntletRoute {
  mode: GauntletMode;
  /** The Daily date (UTC `YYYY-MM-DD`), or null for Practice. */
  dateKey: string | null;
  /** The Practice seed from `?gauntlet=seed:<id>`, or null: the caller makes a new seed. */
  seed: string | null;
  /** `?gauntletTest=1`: the QA flag. */
  test: boolean;
}

/** The Gauntlet record on this device (`kingdown.gauntlet.stats.v1`). */
export interface GauntletStats {
  version: 1;
  /** Daily runs cleared on consecutive UTC days, up to `lastDailyWin`. */
  dailyStreak: number;
  bestDailyStreak: number;
  lastDailyWin: string | null;
  /** The finished Daily runs by date: one result per day. */
  dailyResults: Record<string, { status: 'won' | 'lost'; battlesCleared: number; heartsLeft: number; totalTurns: number }>;
  practicePlayed: number;
  practiceWon: number;
}
