/**
 * The shared types of the rules matrix and fuzzer (runs/tools/rules-matrix-and-fuzzer/SPEC.md).
 *
 * Every tool function takes the engine as a parameter (`Api`): one bundle gives every function and
 * constant, so a planted fault runs with its own `RULES`. This module imports only types from `src/`.
 * It also holds the few pure helpers that every builder needs: the canonical move text, the move
 * lookup and the digest.
 */
import { createHash } from 'node:crypto';
import type { Color, Move, Position } from '../../src/rules/engine';
import type { CardName, PowerName, Rules } from '../../src/rules/rules';
import type { ShrunkCase } from './shrink';

type EngineModule = typeof import('../../src/rules/engine');
type RulesModule = typeof import('../../src/rules/rules');
type KeyModule = typeof import('../../src/rules/position-key');
type SetupModule = typeof import('../../src/rules/setup');
type RegistryModule = typeof import('../../src/rules/registry');
type ConfigModule = typeof import('../../src/rules/game-config');
type GameModule = typeof import('../../src/game');
type GameRulesModule = typeof import('../../src/game-rules');
type TranscriptModule = typeof import('../../src/rules/transcript');
type SearchModule = typeof import('../../src/ai/search');
type RngModule = typeof import('../../src/sim/rng');
type EvalModule = typeof import('../../src/ai/eval');

/**
 * The names that one bundle exports, per source file. `bundle.ts` builds its entry from this table,
 * and `Api` is typed from it, so the two cannot drift. Add a name here to read a new export.
 */
export const API_EXPORTS = {
  'src/rules/engine': [
    'legalMoves', 'pseudoMoves', 'makeMove', 'inCheck', 'isAttacked', 'findKing', 'status', 'materialDraw', 'insufficientMaterial',
    'genPiece', 'genPowerMoves', 'genHasteFollowUp', 'genGuardDrops', 'genClassic', 'filterMarks', 'filterHeld', 'filterFree', 'freePass',
    'typeOf', 'colorOf', 'piece', 'file', 'rank', 'sq', 'sqName', 'parseSq', 'moveNumber', 'moverAt', 'moverOf',
    'powerOf', 'handOf', 'heldCount', 'cardAt', 'powerUses', 'canSpend', 'spend', 'canCapture', 'markKind', 'cardCtx',
    'holdsTurn', 'isStill', 'isMarkTag', 'isFreeMark', 'isSpawnTag', 'keepsLost', 'drawsOnLost', 'tracksLast', 'lapsing', 'returnable',
    'followSq', 'landed', 'beastCaptureGraph', 'legacyStrikeMove', 'possibleKingAttackRays', 'attackedOnRays', 'nextHalfmove', 'resetsHalfmove', 'castleRights', 'rightsAfter', 'epAfter', 'guardMayLand', 'perft',
    'LETTERS', 'NAMES', 'CAPITAL', 'CASTLES', 'TAG_POWER', 'SPENT', 'PROMOTIONS', 'MORPH_TYPES', 'HAND_MAX', 'WHITE', 'BLACK',
    'P', 'N', 'B', 'R', 'Q', 'K', 'A', 'L', 'G', 'M', 'S', 'O', 'C', 'V', 'T',
  ],
  'src/rules/rules': [
    'RULES', 'DEFAULT_RULES', 'POWERS_BALANCED', 'setRules', 'parseRule', 'ruleDiff', 'KINGS', 'USES_RULE', 'ALL_CARDS', 'CARD_ONLY',
    'TIER1', 'PLAIN_KINGS', 'kingLabel', 'parseKing', 'parseKings', 'RULES_2017',
  ],
  'src/rules/position-key': ['positionKey', 'repetitionIdentity', 'combine', 'epForKey', 'hashBoard', 'zIndex', 'usedIndex', 'lostIndex', 'drawnIndex', 'waitIndex', 'lastIndex'],
  'src/rules/setup': [
    'fromFen', 'toFen', 'toLan', 'startPosition', 'randomBackRank', 'drawProductBackRank', 'POOL', 'CLASSIC_CHESS', 'waitGuards', 'shuffle', 'legacyStrikeForLan',
  ],
  'src/rules/registry': ['PIECES', 'POWERS_LIST', 'CARDS_LIST', 'KINGS_LIST', 'ALWAYS_ON_POWERS', 'FAIR_BAND', 'RELEASED_DEAL', 'POWERS_SHARED_BALANCED'],
  'src/rules/game-config': ['gameConfig', 'CANON', 'SURFACES', 'hasPowers', 'hasCards', 'withoutMarch'],
  'src/game': ['Game'],
  'src/game-rules': ['GameRules'],
  'src/rules/transcript': ['encodeReplayCode', 'decodeReplayCode', 'replayTranscript', 'formatTranscript', 'parseTranscript'],
  'src/ai/search': ['search', 'resetSearchState', 'searchLegal', 'probeLegalAfter', 'probeApply', 'setEvaluator', 'evaluate'],
  'src/sim/rng': ['mulberry32'],
  'src/ai/eval': ['evalBoard', 'effectiveEvaluator'],
} as const;

type Names<F extends keyof typeof API_EXPORTS> = (typeof API_EXPORTS)[F][number];

/** Every engine function and constant that the tool reads, all from ONE bundle. */
export type Api =
  & Pick<EngineModule, Names<'src/rules/engine'>>
  & Pick<RulesModule, Names<'src/rules/rules'>>
  & Pick<KeyModule, Names<'src/rules/position-key'>>
  & Pick<SetupModule, Names<'src/rules/setup'>>
  & Pick<RegistryModule, Names<'src/rules/registry'>>
  & Pick<ConfigModule, Names<'src/rules/game-config'>>
  & Pick<GameModule, Names<'src/game'>>
  & Pick<GameRulesModule, Names<'src/game-rules'>>
  & Pick<TranscriptModule, Names<'src/rules/transcript'>>
  & Pick<SearchModule, Names<'src/ai/search'>>
  & Pick<RngModule, Names<'src/sim/rng'>>
  & Pick<EvalModule, Names<'src/ai/eval'>>;

export type { Color, Move, Position, Rules };

/** One planted fault: replace `from` by `to` in `file` (relative to the checkout). `from` must match exactly once. */
export interface SourceMutation { file: string; from: string; to: string }

/** Who the bundle is: the checkout commit, the dirty flag and the digest of the bundle inputs after the mutations. */
export interface EngineIdentity {
  commit: string;
  dirty: boolean;
  /** sha256 of the sorted bundle inputs outside node_modules: relative path and bytes after the mutations. */
  sourceDigest: string;
  /** The number of input files that the digest covers. */
  inputs: number;
  /** The files of the planted mutations (empty for the clean engine). */
  mutated: string[];
}

// --- Moves and scenarios ------------------------------------------------------------------------

/**
 * A move as a plain JSON object: the fields of `Move` with no undefined value. A replay finds the
 * legal move by canonical deep equality, because LAN is not unique (scout/statuses.md G2).
 */
export type MoveJson = {
  from: number; to: number; captures: number[];
  swap?: boolean; shove?: { from: number; to: number }; selfRemove?: boolean; castle?: { from: number; to: number };
  power?: string; pushes?: { from: number; to: number }[]; via?: 'mirror' | 'mirrorb'; pass?: boolean;
  promo?: number; drop?: number; drop2?: number;
};

/**
 * Position fields that FEN drops. `fromFen` rebuilds `ply` from the full-move number (setup.ts). No engine
 * rule reads `ply` (the double first turn travels as FEN token `s`). A replay keeps it for its reports, for the
 * finding shape term `plyAtMost` and for the `game.transcript` gate.
 */
export interface ScenarioState { ply?: number }

/** A replayable line: the rules patch, a start FEN (plus what FEN drops) and the moves as objects. */
export interface Scenario {
  id: string;
  /** JSON-safe patch for `setRules`. */
  rules: Partial<Rules>;
  fen: string;
  state?: ScenarioState;
  moves: MoveJson[];
}

/** Canonical JSON: keys sorted, undefined dropped, typed arrays as plain arrays. */
export function canon(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => {
    if (ArrayBuffer.isView(v)) return Array.from(v as Uint8Array);
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(v).sort()) if ((v as Record<string, unknown>)[k] !== undefined) out[k] = (v as Record<string, unknown>)[k];
      return out;
    }
    return v;
  });
}

/** The plain JSON form of a move. */
export const moveToJson = (m: Move): MoveJson => JSON.parse(canon(m)) as MoveJson;

/** A fresh `Move` from its JSON form. */
export const jsonToMove = (m: MoveJson): Move => JSON.parse(canon(m)) as Move;

/** The legal move with the same canonical object, or undefined. */
export function findLegal(legal: readonly Move[], m: MoveJson | Move): Move | undefined {
  const key = canon(m);
  return legal.find(x => canon(x) === key);
}

/** The position of a scenario start: `fromFen` plus the state FEN drops. Call after `setRules`. */
export function scenarioStart(api: Pick<Api, 'fromFen'>, s: Pick<Scenario, 'fen' | 'state'>): Position {
  const pos = api.fromFen(s.fen);
  return s.state?.ply !== undefined ? { ...pos, ply: s.state.ply } : pos;
}

/** sha256 hex of the canonical text of a value. */
export const digest = (value: unknown): string => createHash('sha256').update(canon(value)).digest('hex');

// --- One ply --------------------------------------------------------------------------------------

/** One executed ply: the position before, the legal move played, the position after, and the legal list before. */
export interface Ply {
  index: number;
  before: Position;
  move: Move;
  after: Position;
  legalBefore: Move[];
}

// --- Factors, detectors and witnesses -----------------------------------------------------------

export type Factor = 'hook' | 'power' | 'card' | 'status';
export interface ItemRef { factor: Factor; id: string }

/** The side-aware context of a detector: the mover and the live rules (`setRules` of the patch is in force). */
export interface SideContext { mover: Color; rules: Readonly<Rules>; patch: Partial<Rules> }

/**
 * The off state of an item (SPEC 3.3, 12 note 1). `same` applies the removal that `off` chose at this
 * position to another position (the result of the ply), with the patch in force. Absent: call `off`
 * on that position again (the switch has one branch).
 */
export interface OffState { rules: Partial<Rules>; pos: Position; same?: (pos: Position) => Position }

export interface Detector {
  item: ItemRef;
  /** The item's own effect is in this ply (SPEC 3.3 `direct`). Reads data only. */
  direct(api: Api, ply: Ply, ctx: SideContext): boolean;
  /** The same state with the item removed, for the intercept test (SPEC 3.3); null when the item has no off switch (a hook). */
  off?(api: Api, rules: Partial<Rules>, pos: Position): OffState | null;
  /** Hooks only: `move` is a move of the hook in `pos`. */
  hookMove?(api: Api, pos: Position, move: Move): boolean;
  /**
   * Statuses only: every move writes the field (SPEC 9 note 4), so the detector is true on every ply.
   * The matrix lists such a status apart, as bookkeeping.
   */
  bookkeeping?: true;
}

export type ActiveKind = 'direct' | 'intercept' | 'intercepted';

/**
 * The meet clause of a witness (SPEC 13 note 2): the strongest clause that holds, in this order.
 * The tag is data about a witness; it never makes a pair covered or uncovered.
 */
export type MeetClause = 'same-move' | 'intercept-changes' | 'same-piece' | 'position-level' | 'third-card';

/** The four layers of one ply (SPEC 4). */
export type LayerId = 'L1' | 'L2' | 'L3' | 'L4';

/** The digests that a replay on another engine must give again (SPEC 10 decision 9b). */
export interface WitnessDigests {
  /** digest of the sorted canonical legal list before the ply. */
  legalBefore: string;
  /** digest of the position after the ply (canonical object). */
  after: string;
  /** digest of the kinds of the two items. */
  kinds: string;
}

/** The proof that a pair is covered (SPEC 3.4). */
export interface Witness {
  pair: string;
  items: [ItemRef, ItemRef];
  scenario: Scenario;
  /** The index of the meeting ply in `scenario.moves`. */
  plyIndex: number;
  lan: string[];
  kinds: [ActiveKind, ActiveKind];
  layers: LayerId[];
  /** Lab keys the constructor added to the product patch (SPEC 10 decision 2). */
  labKeys: string[];
  digests: WitnessDigests;
  /** The meet clause of the witness ply (SPEC 13 note 2); absent in a witness made before the tag. */
  clause?: MeetClause;
}

export type FindingClass = 'invariant violation' | 'notation gap' | 'design question';

/**
 * One term of a finding's rule scope: the key differs from its off value; or a hand holds the card
 * (and, with `power`, a king of either side holds that power); or a hand holds more than `handOver` cards.
 */
export type ScopeTerm =
  | { key: keyof Rules; off: unknown }
  | { card: CardName; power?: PowerName }
  | { handOver: number };

/**
 * A known finding (SPEC 10 decision 7): a defect the scouts proved, with its 1-move test. The fuzzer
 * reports a violation that matches a finding as KNOWN, any other as FAIL. findings.ts holds the list.
 */
export interface Finding {
  /** Stable id, such as "B1" or "cards-a-3". */
  id: string;
  title: string;
  class: FindingClass;
  /** Engine path:line of the defect (W, clean tree). */
  where: readonly string[];
  /** The scout map that proved it. */
  scout: string;
  /** The rules under which the finding exists: lab-only or product, and the terms (any one is enough). */
  scope: { lab: boolean; anyOf: readonly ScopeTerm[] };
  /** The invariant of the shrunk case (a registry id, or a `pending.` id of PENDING_CHECKS). */
  invariant: string;
  /** Other registry ids that the same defect fails in a walk. */
  alsoInvariants: readonly string[];
  /** Tells apart findings with one invariant: the power tag of the failing move, or a text in the message. */
  match?: { tag?: string; message?: string };
  /**
   * The move shape of the failing ply (SPEC 12 note 7): `isKnown` matches a violation only when its
   * move has this power tag (null: no tag), carries these move fields, and its position before has
   * a ply of at most `plyAtMost`. A law of the position after the move has no move to match: `twin`
   * asks that the two moves of a state.lan-unique message are one power-tagged and one plain move, and
   * `cause` is a regular expression that the message must match. A shape with no term matches nothing.
   */
  shape?: { tag?: string | null; fields?: readonly string[]; plyAtMost?: number; twin?: true; cause?: string };
  /** The scout's constructor before shrinking: a line and the index of the failing move. */
  source: { scenario: Scenario; plyIndex: number };
  /** The 1-move case (FEN, rules, move object; LAN is not unique: G2), as shrinkToOneMove gives it from `source` on the clean engine. */
  shrunk: ShrunkCase;
  status: 'open';
}

// --- Invariants, violations, verdicts --------------------------------------------------------------

export type InvariantClass = 'conservation' | 'determinism' | 'key' | 'check' | 'termination' | 'state' | 'search';

/** The run-level facts a check may read besides the ply. Optional fields: a check that needs one returns NOT_APPLICABLE when it is absent. */
export interface CheckContext {
  /** The rule patch in force (`setRules(patch)` was called on this bundle). */
  patch: Partial<Rules>;
  /** `legalMoves(after)`, computed once by the caller. */
  legalAfter: Move[];
  /**
   * Held plies in a row by the mover just before this ply (0 at the start of its turn). Absent when
   * the scenario does not start at a turn start that the caller knows.
   */
  heldBefore?: number;
  /** Whole turns that Black has finished since the game start; absent when the scenario starts mid-game. */
  blackTurnsDone?: number;
  /** The search check runs on the plies whose index is a multiple of this (default `SEARCH_EVERY` of invariants.ts). */
  searchEvery?: number;
  /** The game line before this ply: its start position and the moves played from it. Absent for a 1-move case. */
  history?: { start: Position; moves: readonly Move[] };
  /** How often positionKey(after) occurs in the line, the start and `after` included. Absent for a 1-move case. */
  visits?: number;
}

/** A check result: null passes, NOT_APPLICABLE does not count, a string is the violation message. */
export const NOT_APPLICABLE = Symbol('not applicable');
export type CheckResult = string | null | typeof NOT_APPLICABLE;

export interface Invariant {
  id: string;
  class: InvariantClass;
  layer: LayerId;
  /** One sentence: what holds. Exclusions by design are named here. */
  text: string;
  /** `fast` runs on every ply; `full` runs on the sampled plies only. */
  cost: 'fast' | 'full';
  check(api: Api, ply: Ply, ctx: CheckContext): CheckResult;
}

/** A failed invariant on one ply. `scenario` replays the whole line from its start; `plyIndex` names the failing move. */
export interface Violation {
  invariant: string;
  layer: LayerId;
  message: string;
  scenario: Scenario;
  plyIndex: number;
  /** The one-move form: the FEN before the ply, what FEN drops, and the move object. */
  oneMove: { fen: string; state: ScenarioState; move: MoveJson; lan: string };
}

export type Verdict = 'PASS' | 'FAIL' | 'INVALID_INPUT' | 'INCOMPLETE';
export const EXIT: Readonly<Record<Verdict, number>> = Object.freeze({ PASS: 0, FAIL: 1, INVALID_INPUT: 2, INCOMPLETE: 3 });

/** The worse of two verdicts: FAIL, then INVALID_INPUT, then INCOMPLETE, then PASS. */
export function worstVerdict(a: Verdict, b: Verdict): Verdict {
  const order: Verdict[] = ['PASS', 'INCOMPLETE', 'INVALID_INPUT', 'FAIL'];
  return order.indexOf(a) >= order.indexOf(b) ? a : b;
}
