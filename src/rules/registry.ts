/**
 * The rule registry (docs/specs/rule-registry/spec.md): one descriptor for each piece, king, king power and card.
 *
 * Plain frozen data and pure functions. The engine and `rules.ts` never import this module: the legacy tables
 * (`LETTERS`, `POOL`, `ALL_CARDS` and the rest) stay where they are, and `registry.test.ts` holds each one equal to
 * the registry from both sides. Thus the registry can only describe the game; it cannot change it.
 *
 * Nothing here imports `src/ai/` or `src/sim/`, so a page may load it with the first chunk.
 */
import type { CardName, KingName, PowerName, Rules } from './rules';
import type { PieceType, PowerTag } from './engine';
import type { Body, DesignSpec, Dir, Rule, Square } from './design';
import { DEFAULT_RULES, HISTORY_WHENS } from './rules';
import {
  DIRS, FREE_LETTERS, KING_STEP, KNIGHT_JUMP, MAX_RULES, ORTHO, PRESETS,
  designCode, empty, keyOf, limit, parseDesign, specOf, validName, type PieceDesign,
} from '../workshop/model';

/* ---- types ---- */

/** chess: the six chess pieces; pool: the new pieces of the random army; lab: built, paused; custom: a registered design. */
export type PieceStatus = 'chess' | 'pool' | 'lab' | 'custom';
/** Movement and capture atoms in Workshop words (src/rules/design.ts), from White's side, under the default rules. */
export interface MoveAtoms { readonly squares: readonly Square[]; readonly lines: readonly Dir[]; readonly rules: readonly Rule[] }
/** Rule-hook tags in the words of docs/MATRIX.md: what the engine does for the piece beyond its atoms, or a setup rule. */
export type PieceHook =
  | 'royal'            // the king: checked and mated, never captured; the one piece that captures a guard
  | 'promotes'         // a pawn on the last rank
  | 'firstDoubleStep'  // a pawn's double step from its start rank
  | 'shot'             // a capture without a move (to === from)
  | 'jumpsFriends'     // lines pass over own pieces
  | 'selfRemove'       // removed after a capture (Move.selfRemove)
  | 'noKingCapture'    // never captures a king, so never gives check
  | 'immune'           // only a king captures it
  | 'noCapture'        // captures nothing
  | 'swap'             // trades squares with a neighbour (Move.swap)
  | 'kingSwap'         // swaps with its own king: next to it, and the long swap on the home rank
  | 'chain'            // captures again from the new square
  | 'shove'            // pushes a neighbour one square (Move.shove)
  | 'lob'              // captures over an enemy screen
  | 'afterCaptureStep' // steps one square after a capture
  | 'zoneMode'         // moves another way inside a zone (the capital)
  | 'onePerArmy'       // at most one in a start army
  | 'nextToKing';      // starts next to its king
/** The Workshop body that draws a piece; a piece that no Workshop body draws is a token. */
export type PieceBody = Body | 'token';

export interface PieceDescriptor {
  /** Stable id, lower case: the engine name of a built-in piece. */
  readonly id: string;
  /** The engine name, lower case (`NAMES`), or a custom piece's own name. */
  readonly name: string;
  /** The FEN letter of the slot; a custom piece gives its display letter (from `FREE_LETTERS`) and plays as `T`. */
  readonly letter: string;
  /** The engine slot; null for a custom piece, which plays in slot T. */
  readonly type: PieceType | null;
  readonly status: PieceStatus;
  readonly atoms: MoveAtoms;
  /** exact: played in slot T, the atoms give the engine's pseudo-legal moves; partial: a hook adds engine moves. */
  readonly atomsCover: 'exact' | 'partial';
  readonly hooks: readonly PieceHook[];
  /** The Rules fields that change this piece: its moves, its captures or its place in the start army. */
  readonly ruleKeys: readonly (keyof Rules)[];
  readonly ui: { readonly label: string; readonly icon: string | null; readonly art: string | null; readonly body: PieceBody };
  readonly canon: {
    /** The Zobrist type slot (position-key.ts): the type id; T for a custom piece. */
    readonly hashSlot: number;
    /** The row block of the piece in the net's input (src/ai/nnue/net.ts), or null where no net sees it. */
    readonly netInput: number | null;
    /** How many the random-army pool (`POOL`) holds. */
    readonly poolCount: number;
    /** A promotion target (`PROMOTIONS`). */
    readonly promotion: boolean;
    /** A Morph card may make it (`MORPH_TYPES`). */
    readonly morph: boolean;
    /** Sacrifice and Salvation may bring it back (`returnable`). */
    readonly returnable: boolean;
    /** The FEN letter of the piece with its SPENT bit, or null where no rule sets the bit. */
    readonly spentLetter: string | null;
  };
  /** value: shipped centipawns (`SHIPPED_VALUES`); table: where the evaluation takes its square table from. */
  readonly eval: { readonly value: number; readonly table: 'fitted' | 'auto' | 'term' | 'king' };
}

export interface KingDescriptor {
  readonly id: KingName;
  /** The name a player reads (src/king-label.ts): Sky and Earth for Stratus and Mud. */
  readonly label: string;
  /** Power A, then power B (`KINGS`). */
  readonly powers: readonly [PowerName, PowerName];
  /** The side that shows this king when it has no power (`PLAIN_KINGS`): 0 White, 1 Black, or null. */
  readonly plainSide: 0 | 1 | null;
  readonly art: string;
}

export interface PowerDescriptor {
  readonly id: PowerName;
  readonly king: KingName;
  /** 0: power A, 1: power B. */
  readonly slot: 0 | 1;
  readonly name: string;
  /** The `Move.power` tag a use leaves, or null for a power that only changes the rules of the board. */
  readonly moveTag: PowerTag | null;
  /** The Rules field that counts its uses (`USES_RULE`), or null. */
  readonly usesRule: keyof Rules | null;
  /** Stateless: a pure rule modifier (`TIER1`). */
  readonly tier1: boolean;
  /** No uses under the balanced rules, so a hand may play beside it. */
  readonly alwaysOn: boolean;
  /** Its own fields of `POWERS_BALANCED`. */
  readonly balanced: readonly (keyof Rules)[];
  /** Every Rules field that changes it. */
  readonly ruleKeys: readonly (keyof Rules)[];
}

export interface CardDescriptor {
  readonly id: CardName;
  /** The name a player reads (`cardName` of src/powers-ui.ts). */
  readonly name: string;
  /** power: a one-use king power, also dealt as a card; card: a card that no king has. */
  readonly kind: 'power' | 'card';
  /** The `Move.power` tags its moves leave. Mirror and MirrorB leave the copied card's tag (`Move.via`). */
  readonly moveTags: readonly PowerTag[];
  /** Its index in `ALL_CARDS`: the `Z_LAST` slot of the position key. Append only. */
  readonly hashSlot: number;
  /** Its index in the released deal, or null. */
  readonly dealOrder: number | null;
  readonly fairBand: boolean;
  readonly released: boolean;
  readonly lab: boolean;
  readonly art: string | null;
  readonly fixtureId: string | null;
  /** The card this one is a variant of, or null. */
  readonly parent: CardName | null;
}

/* ---- pieces ---- */

const ALWAYS = { on: 'always' } as const;
/** Freezes a plain value and all it holds. */
const deepFreeze = <X>(v: X): X => {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) { Object.freeze(v); for (const x of Object.values(v)) deepFreeze(x); }
  return v;
};
/** The preset's own arrays, frozen in place: no Workshop file changes a preset (each edit works on a `fromPreset` copy). */
const preset = (key: string): MoveAtoms => {
  const p = PRESETS.find(x => x.key === key);
  if (!p) throw new Error(`registry: no Workshop preset "${key}"`);
  return Object.freeze({ squares: deepFreeze(p.squares), lines: deepFreeze(p.lines), rules: deepFreeze(p.rules) });
};
const atoms = (squares: Square[], lines: readonly Dir[], rules: Rule[] = []): MoveAtoms =>
  Object.freeze({ squares: deepFreeze(squares), lines: Object.freeze([...lines]), rules: deepFreeze(rules) });

/** The pieces that have a round icon (src/piece-icons.ts) and a painting (public/ui/pieces). */
const icon = (name: string): string => `ui/icons/${name}.svg`;
const art = (name: string): string => `ui/pieces/${name}-w.webp`;
const label = (name: string): string => name[0].toUpperCase() + name.slice(1);

type Row = Omit<PieceDescriptor, 'id' | 'name' | 'ui' | 'canon'> & {
  name: string; body: PieceBody; drawn: boolean;
  canon: Omit<PieceDescriptor['canon'], 'hashSlot'>;
};
const built = (r: Row): PieceDescriptor => Object.freeze({
  id: r.name, name: r.name, letter: r.letter, type: r.type, status: r.status, atoms: r.atoms, atomsCover: r.atomsCover,
  hooks: Object.freeze([...r.hooks]), ruleKeys: Object.freeze([...r.ruleKeys]),
  ui: Object.freeze({ label: label(r.name), icon: r.drawn ? icon(r.name) : null, art: r.drawn && r.type !== 6 ? art(r.name) : null, body: r.body }),
  canon: Object.freeze({ hashSlot: r.type!, ...r.canon }),
  eval: Object.freeze({ ...r.eval }),
});
const SLIDER_KEYS: readonly (keyof Rules)[] = ['leapUses'];
const CAPITAL_KEYS: readonly (keyof Rules)[] = ['capitalSanctuary', 'capitalNoCapture'];

/**
 * The 15 engine pieces, in type order (index + 1 = type). The atoms of the 11 Workshop presets come from `PRESETS`;
 * the king, the catapult, the reaver and the templar have the best atoms that the Workshop words can state.
 */
export const PIECES: readonly PieceDescriptor[] = Object.freeze([
  built({ name: 'pawn', letter: 'P', type: 1, status: 'chess', body: 'P', drawn: true, atoms: preset('pawn'), atomsCover: 'exact',
    hooks: ['promotes', 'firstDoubleStep'],
    ruleKeys: ['promotionSet', 'pawnCapitalCapture', 'marchUses', 'marchStep', 'darknessMoves', 'darknessKeep', 'darknessTakeAhead', 'darknessStepDiag', 'darknessPawnArmor', 'holyLightAura', ...CAPITAL_KEYS],
    canon: { netInput: 0, poolCount: 0, promotion: false, morph: false, returnable: false, spentLetter: null }, eval: { value: 100, table: 'fitted' } }),
  built({ name: 'knight', letter: 'N', type: 2, status: 'chess', body: 'N', drawn: true, atoms: preset('knight'), atomsCover: 'exact',
    hooks: [], ruleKeys: ['holyLightKnights', ...CAPITAL_KEYS],
    canon: { netInput: 1, poolCount: 2, promotion: true, morph: true, returnable: true, spentLetter: null }, eval: { value: 316, table: 'fitted' } }),
  built({ name: 'bishop', letter: 'B', type: 3, status: 'chess', body: 'B', drawn: true, atoms: preset('bishop'), atomsCover: 'exact',
    hooks: [], ruleKeys: [...SLIDER_KEYS, 'bishopsOppositeColours', ...CAPITAL_KEYS],
    canon: { netInput: 2, poolCount: 2, promotion: true, morph: true, returnable: true, spentLetter: null }, eval: { value: 322, table: 'fitted' } }),
  built({ name: 'rook', letter: 'R', type: 4, status: 'chess', body: 'R', drawn: true, atoms: preset('rook'), atomsCover: 'exact',
    hooks: [], ruleKeys: [...SLIDER_KEYS, ...CAPITAL_KEYS],
    canon: { netInput: 3, poolCount: 2, promotion: true, morph: true, returnable: true, spentLetter: null }, eval: { value: 449, table: 'fitted' } }),
  built({ name: 'queen', letter: 'Q', type: 5, status: 'chess', body: 'Q', drawn: true, atoms: preset('queen'), atomsCover: 'exact',
    hooks: [], ruleKeys: [...SLIDER_KEYS, ...CAPITAL_KEYS],
    canon: { netInput: 4, poolCount: 1, promotion: true, morph: true, returnable: true, spentLetter: null }, eval: { value: 933, table: 'fitted' } }),
  // In slot T a king step cannot capture a guard (only a king may), and the powers change the king: partial.
  built({ name: 'king', letter: 'K', type: 6, status: 'chess', body: 'token', drawn: true, atoms: atoms(KING_STEP('both'), []), atomsCover: 'partial',
    hooks: ['royal'],
    ruleKeys: ['kings', 'classicChess', 'mercyCaptures', 'mercyNoJump', 'mercyTakesPawns', 'holyLightTakesPawns', 'darknessKingStep2', 'darknessKingStepSafe', 'darknessKingStepTakes',
      'deathTouchMoves', 'deathTouchReach', 'deathTouchReachOrtho', 'deathTouchReachNoBack', 'deathTouchReachForwardBack', 'deathTouchReachPieces', ...CAPITAL_KEYS],
    canon: { netInput: 5, poolCount: 0, promotion: false, morph: false, returnable: false, spentLetter: null }, eval: { value: 0, table: 'king' } }),
  built({ name: 'archer', letter: 'A', type: 7, status: 'pool', body: 'A', drawn: true, atoms: preset('archer'), atomsCover: 'exact',
    hooks: ['shot'], ruleKeys: ['archerChecks', 'archerMove', 'archerShots', ...CAPITAL_KEYS],
    canon: { netInput: 6, poolCount: 2, promotion: true, morph: true, returnable: true, spentLetter: null }, eval: { value: 339, table: 'fitted' } }),
  built({ name: 'paladin', letter: 'L', type: 8, status: 'pool', body: 'L', drawn: true, atoms: preset('paladin'), atomsCover: 'exact',
    hooks: ['jumpsFriends', 'selfRemove', 'noKingCapture'],
    ruleKeys: ['paladinKamikaze', 'paladinChecks', 'paladinReturn', 'paladinJumpsFriends', 'paladinBlockedByEnemies', ...CAPITAL_KEYS],
    canon: { netInput: 7, poolCount: 1, promotion: true, morph: true, returnable: true, spentLetter: null }, eval: { value: 408, table: 'fitted' } }),
  built({ name: 'guard', letter: 'G', type: 9, status: 'pool', body: 'G', drawn: true, atoms: preset('guard'), atomsCover: 'exact',
    hooks: ['immune', 'noCapture', 'onePerArmy', 'nextToKing'],
    ruleKeys: ['guardImmune', 'guardCaptures', 'guardStep', 'guardDoubleFirst', 'guardNoSecondRank', 'guardNoCapital', 'guardReserve', 'guardCapitalStep', 'guardNextToKing', 'guardCaptureLimit', ...CAPITAL_KEYS],
    canon: { netInput: 8, poolCount: 1, promotion: true, morph: true, returnable: false, spentLetter: 'H' }, eval: { value: 96, table: 'fitted' } }),
  // The Workshop preset leaves out the long swap with the king (its note), so the hook adds it.
  built({ name: 'maester', letter: 'M', type: 10, status: 'pool', body: 'M', drawn: true, atoms: preset('maester'), atomsCover: 'partial',
    hooks: ['swap', 'kingSwap'], ruleKeys: ['maesterLongSwap', 'maesterKingSwapAnywhere', 'maesterSwapAny', 'maesterSwapEnemy', 'maesterStep', ...CAPITAL_KEYS],
    canon: { netInput: 9, poolCount: 2, promotion: true, morph: true, returnable: true, spentLetter: null }, eval: { value: 318, table: 'fitted' } }),
  built({ name: 'beast', letter: 'S', type: 11, status: 'pool', body: 'S', drawn: true, atoms: preset('beast'), atomsCover: 'exact',
    hooks: ['chain', 'onePerArmy'], ruleKeys: ['beastChains', 'beastChainMax', 'beastMove', 'beastCapture', 'beastCaptureForward', ...CAPITAL_KEYS],
    canon: { netInput: 10, poolCount: 1, promotion: true, morph: true, returnable: true, spentLetter: null }, eval: { value: 434, table: 'fitted' } }),
  // A net trained since 2026-10-02 has the Ogre's own input block after the 11 types (`OGRE_INPUTS`).
  built({ name: 'ogre', letter: 'O', type: 12, status: 'pool', body: 'O', drawn: true, atoms: preset('ogre'), atomsCover: 'exact',
    hooks: ['shove'], ruleKeys: ['ogreHop', 'ogreStep2', 'ogreMode', 'ogreNoCapture', 'ogreShoveFriends', ...CAPITAL_KEYS],
    canon: { netInput: 11, poolCount: 1, promotion: false, morph: true, returnable: true, spentLetter: null }, eval: { value: 318, table: 'auto' } }),
  // The lob over a screen has no Workshop words; the atoms keep the quiet rook slides only.
  built({ name: 'catapult', letter: 'C', type: 13, status: 'lab', body: 'token', drawn: false,
    atoms: atoms([], ORTHO, [{ when: ALWAYS, does: { a: 'cannotTake', what: 'any' } }]), atomsCover: 'partial',
    hooks: ['lob'], ruleKeys: ['catapultCapture', ...CAPITAL_KEYS],
    canon: { netInput: null, poolCount: 0, promotion: false, morph: false, returnable: true, spentLetter: null }, eval: { value: 400, table: 'auto' } }),
  // The step after a capture has no Workshop words; the atoms keep the knight.
  built({ name: 'reaver', letter: 'V', type: 14, status: 'lab', body: 'token', drawn: false, atoms: atoms(KNIGHT_JUMP(), []), atomsCover: 'partial',
    hooks: ['afterCaptureStep'], ruleKeys: ['reaverStep', ...CAPITAL_KEYS],
    canon: { netInput: null, poolCount: 0, promotion: false, morph: false, returnable: true, spentLetter: null }, eval: { value: 400, table: 'auto' } }),
  // A king step, and a queen on the capital squares. As a design it gives the same move set; `genDesigned` lists the
  // quiet king steps twice on the capital (squares and lines), so the cover is exact as a set, not as a list.
  built({ name: 'templar', letter: 'T', type: 15, status: 'lab', body: 'token', drawn: false,
    atoms: atoms(KING_STEP('both'), [], [{ when: { on: 'zone', zone: 'capital' }, does: { a: 'movesLike', as: 'queen' } }]), atomsCover: 'exact',
    hooks: ['zoneMode'], ruleKeys: ['design', ...CAPITAL_KEYS],
    canon: { netInput: null, poolCount: 0, promotion: false, morph: false, returnable: true, spentLetter: 'U' }, eval: { value: 350, table: 'term' } }),
]);

/** The FEN letter that places a piece: its own, or T for a custom piece. */
export const slotLetter = (p: PieceDescriptor): string => (p.type === null ? 'T' : p.letter);

/* ---- kings, powers, cards ---- */

const KING_ROWS: readonly [KingName, string, PowerName, PowerName][] = [
  ['Frost', 'Frost', 'Freeze', 'IceWall'], ['Flame', 'Flame', 'Strike', 'Haste'], ['Stratus', 'Sky', 'Flight', 'Sacrifice'],
  ['Mud', 'Earth', 'March', 'Leap'], ['Spirit', 'Spirit', 'HolyLight', 'Mercy'], ['Shadow', 'Shadow', 'DeathTouch', 'Darkness'],
];
/** The six kings in `KINGS` order. Spirit is White's plain king and Shadow Black's (`PLAIN_KINGS`). */
export const KINGS_LIST: readonly KingDescriptor[] = Object.freeze(KING_ROWS.map(([id, l, a, b]) => Object.freeze({
  id, label: l, powers: Object.freeze([a, b]) as readonly [PowerName, PowerName],
  plainSide: id === 'Spirit' ? 0 : id === 'Shadow' ? 1 : null, art: `ui/pieces/king-${id.toLowerCase()}-w.webp`,
} satisfies KingDescriptor)));

/** The five powers a hand may play beside: no uses under `POWERS_BALANCED`. */
export const ALWAYS_ON_POWERS = ['HolyLight', 'Mercy', 'DeathTouch', 'Darkness', 'March'] as const satisfies readonly PowerName[];
/** The `POWERS_BALANCED` fields that more than one power reads: Freeze and Ice Wall both mark, then move. */
export const POWERS_SHARED_BALANCED: readonly (keyof Rules)[] = Object.freeze(['markFree']);

type PowerRow = [PowerName, string, PowerTag | null, keyof Rules | null, boolean, (keyof Rules)[], (keyof Rules)[]];
const POWER_ROWS: readonly PowerRow[] = [
  ['Freeze', 'Freeze', 'freeze', 'freezeUses', false, ['freezeUses'], ['freezeUses', 'markFree', 'freezeHalf', 'freezeQuiet', 'markTurns']],
  ['IceWall', 'Ice Wall', 'ward', 'iceWallUses', false, ['iceWallUses'], ['iceWallUses', 'markFree', 'markTurns']],
  ['Strike', 'Strike', 'strike', 'strikeUses', false, ['strikePawns', 'strikeCaptures'], ['strikeUses', 'strikeMode', 'strikeCaptures', 'strikePawns']],
  ['Haste', 'Haste', 'haste', 'hasteUses', false, ['hasteCaptures'], ['hasteUses', 'hasteSecond', 'hasteCaptures', 'hasteApart', 'hasteNoThreat', 'hasteNoForward', 'hasteNoCheck']],
  ['Flight', 'Flight', 'flight', 'flightUses', false, [], ['flightUses']],
  ['Sacrifice', 'Sacrifice', 'sacrifice', 'sacrificeUses', false, [], ['sacrificeUses', 'sacrificeHome', 'sacrificeNoQueen', 'sacrificeBehind']],
  ['March', 'March', 'march', 'marchUses', true, ['marchUses'], ['marchStep', 'marchUses']],
  ['Leap', 'Leap', 'leap', 'leapUses', true, [], ['leapUses']],
  ['HolyLight', 'Holy Light', null, null, true, ['holyLightTakesPawns', 'holyLightShelter', 'holyLightShelterOrtho'],
    ['holyLightTakesPawns', 'holyLightAura', 'holyLightShelter', 'holyLightShelterOrtho', 'holyLightKnights']],
  ['Mercy', 'Mercy', null, null, true, ['mercyAura', 'mercyAuraPawnsTake', 'mercyTakesPawns'],
    ['mercyCaptures', 'mercyAura', 'mercyAuraOrtho', 'mercyAuraPawns', 'mercyAuraPawnsTake', 'mercyTakesPawns', 'mercyNoJump']],
  ['DeathTouch', 'Death Touch', null, null, true, ['deathTouchReach', 'deathTouchReachOrtho', 'deathTouchReachForwardBack'],
    ['deathTouchMoves', 'deathTouchReach', 'deathTouchReachOrtho', 'deathTouchReachNoBack', 'deathTouchReachForwardBack', 'deathTouchReachPieces']],
  ['Darkness', 'Darkness', null, null, true, ['darknessMoves', 'darknessKingStep2'],
    ['darknessMoves', 'darknessKeep', 'darknessTakeAhead', 'darknessStepDiag', 'darknessShelter', 'darknessShelterPawnsTake', 'darknessPawnArmor',
      'darknessAuraPawns', 'darknessKingStep2', 'darknessKingStepSafe', 'darknessKingStepTakes']],
];
/** The twelve king powers, in `BUILT` order (each king's A, then B). */
export const POWERS_LIST: readonly PowerDescriptor[] = Object.freeze(POWER_ROWS.map(([id, name, moveTag, usesRule, tier1, balanced, ruleKeys]) => {
  const king = KING_ROWS.find(k => k[2] === id || k[3] === id)!;
  return Object.freeze({
    id, king: king[0], slot: king[2] === id ? 0 : 1, name, moveTag, usesRule, tier1,
    alwaysOn: (ALWAYS_ON_POWERS as readonly string[]).includes(id), balanced: Object.freeze(balanced), ruleKeys: Object.freeze(ruleKeys),
  } satisfies PowerDescriptor);
}));

/** The eleven cards of the strict fair band, in deal order: the default deal. */
// Trial cards are legal in explicit study hands. Only this list admits one to deals.
export const TRIAL_DEAL: readonly ('GiftRing' | 'CrashLanding')[] = Object.freeze([]);
export const FAIR_BAND = ['Freeze', 'Strike', 'Flight', 'Sacrifice', 'Salvation', 'Firewall', 'Burn', 'Control', 'Mimic', 'Vault', 'SkyLift', ...TRIAL_DEAL] as const satisfies readonly CardName[];
/** The 21 released cards, in deal order (Q20). */
export const RELEASED_DEAL = [
  'Freeze', 'IceWall', 'Strike', 'Haste', 'Flight', 'Sacrifice', 'March', 'Leap', 'Salvation', 'MirrorB', 'Firewall',
  'EarthQuake', 'Burn', 'FireStarter', 'Control', 'Rally', 'MorphP', 'Mimic', 'Vault', 'Curse', 'SkyLift', ...TRIAL_DEAL,
] as const satisfies readonly CardName[];

/** [id, display name, move tags, parent]: in `ALL_CARDS` order, so the index is the hash slot. */
const CARD_ROWS: readonly [CardName, string, PowerTag[], CardName | null][] = [
  ['Freeze', 'Freeze', ['freeze'], null], ['IceWall', 'Ice Wall', ['ward'], null], ['Strike', 'Strike', ['strike'], null],
  ['Haste', 'Haste', ['haste'], null], ['Flight', 'Flight', ['flight'], null], ['Sacrifice', 'Sacrifice', ['sacrifice'], null],
  ['March', 'March', ['march'], null], ['Leap', 'Leap', ['leap'], null],
  ['Mimic', 'Mimic', ['mimic'], null], ['Vault', 'Hop', ['vault'], null], ['Curse', 'Curse', ['curse'], null],
  ['SkyLift', 'Lift', ['skylift'], null], ['Salvation', 'Salvation', ['salvation'], null],
  ['Rage', 'Rage', ['rage'], null], ['RageB', 'Rage B', ['rageb'], 'Rage'],
  ['Mirror', 'Mirror', [], null], ['MirrorB', 'Mirror', [], 'Mirror'],
  ['Firewall', 'Firewall', ['firewall'], null], ['FirewallB', 'Firewall B', ['firewallb'], 'Firewall'],
  ['EarthQuake', 'Earth Quake', ['quake'], null], ['EarthQuakeB', 'Earth Quake B', ['quakeb'], 'EarthQuake'],
  ['Burn', 'Burn', ['burn'], null], ['FireStarter', 'Fire Starter', ['firestarter'], 'Burn'],
  ['Control', 'Control', ['control'], null], ['Rescue', 'Rescue', ['rescue'], null],
  ['Growth', 'Growth', ['growth'], null], ['GrowthB', 'Growth B', ['growthb'], 'Growth'],
  ['Rally', 'Rally', ['rally'], null], ['Morph', 'Morph', ['morph'], null], ['MorphB', 'Morph B', ['morphb'], 'Morph'],
  ['Spawn', 'Spawn', ['spawn'], null], ['SpawnK', 'Spawn K', ['spawnk'], 'Spawn'], ['Spawn2', 'Spawn2', ['spawn2'], 'Spawn'],
  ['SpawnK2', 'Spawn K2', ['spawnk2'], 'Spawn'],
  ['MorphP', 'Morph', ['morphp'], 'Morph'], ['MorphS', 'Morph S', ['morphs'], 'Morph'],
  ['GiftRing', 'Gift Ring', ['giftring'], null],
  ['CrashLanding', 'Crash Landing', ['crashlanding'], null],
];
const SPENDABLE: readonly CardName[] = ['Freeze', 'IceWall', 'Strike', 'Haste', 'Flight', 'Sacrifice', 'March', 'Leap'];
/** Every card the engine deals, in `ALL_CARDS` order: the one-use king powers, then the card-only cards. */
export const CARDS_LIST: readonly CardDescriptor[] = Object.freeze(CARD_ROWS.map(([id, name, moveTags, parent], hashSlot) => {
  const deal = (RELEASED_DEAL as readonly CardName[]).indexOf(id), released = deal >= 0;
  return Object.freeze({
    id, name, kind: SPENDABLE.includes(id) ? 'power' : 'card', moveTags: Object.freeze(moveTags), hashSlot,
    dealOrder: released ? deal : null, fairBand: (FAIR_BAND as readonly CardName[]).includes(id), released, lab: !released,
    art: released ? `ui/cards/${id.toLowerCase()}.webp` : null, fixtureId: released ? `card-${id.toLowerCase()}` : null, parent,
  } satisfies CardDescriptor);
}));

/* ---- custom pieces ---- */

/** What a new piece needs: an id, a name and its atoms. The rest has defaults. */
export interface PieceInput {
  readonly id: string;
  readonly name: string;
  readonly atoms: MoveAtoms;
  /** A display letter from `FREE_LETTERS`; by default the name's initial, else the first free one. */
  readonly letter?: string;
  readonly hooks?: readonly PieceHook[];
  /** Rules fields beyond `design` that change it. */
  readonly ruleKeys?: readonly (keyof Rules)[];
  readonly body?: PieceBody;
  /** Material in centipawns. Default: slot T's shipped value; the evaluation still sets a played design's value by `worthOf`. */
  readonly value?: number;
}
/** Slot T's shipped value (`SHIPPED_VALUES[T]`), the default of a custom piece. */
export const CUSTOM_VALUE = 350;
const ID_RE = /^[a-z][a-z0-9-]{0,31}$/;
const custom: PieceDescriptor[] = [];

const holderOf = (letter: string): PieceDescriptor | undefined => custom.find(p => p.letter === letter);
/** The name's initial if it is free and no registered piece holds it, else the first free letter that none holds. */
const freeLetter = (name: string): string => {
  const i = name.trim()[0]?.toUpperCase() ?? '';
  return i && FREE_LETTERS.includes(i) && !holderOf(i) ? i : FREE_LETTERS.split('').find(l => !holderOf(l)) ?? FREE_LETTERS[0];
};
/** The hooks that only an engine piece has: the engine adds their moves by its type, never by a design. */
const ENGINE_HOOKS: readonly PieceHook[] = ['royal', 'promotes', 'firstDoubleStep', 'lob', 'afterCaptureStep', 'kingSwap', 'onePerArmy', 'nextToKing'];

/** Checks and freezes a new piece's descriptor. Throws an Error that names the reason for each refusal. */
export function definePiece(input: PieceInput): PieceDescriptor {
  if (!ID_RE.test(input.id)) throw new Error(`piece id "${input.id}": use 1 to 32 lower-case letters, digits or "-", a letter first`);
  if (PIECES.some(p => p.id === input.id)) throw new Error(`piece id "${input.id}": an engine piece has this id`);
  const letter = input.letter ?? freeLetter(input.name);
  if (letter.length !== 1 || !FREE_LETTERS.includes(letter)) throw new Error(`piece ${input.id}: the letter "${letter}" is not free (${FREE_LETTERS})`);
  if (input.value !== undefined && !(Number.isFinite(input.value) && input.value >= 0)) throw new Error(`piece ${input.id}: the value must be a number of 0 or more`);
  for (const k of input.ruleKeys ?? []) if (!Object.hasOwn(DEFAULT_RULES, k)) throw new Error(`piece ${input.id}: the rule key "${String(k)}" is not a Rules field`);
  for (const h of input.hooks ?? []) if (ENGINE_HOOKS.includes(h)) throw new Error(`piece ${input.id}: the hook "${h}" belongs to an engine piece only`);
  const a = input.atoms;
  const piece: PieceDescriptor = Object.freeze({
    id: input.id, name: input.name, letter, type: null, status: 'custom', atomsCover: 'exact',
    atoms: Object.freeze({ squares: Object.freeze(a.squares.map(s => Object.freeze({ ...s }))), lines: Object.freeze([...a.lines]), rules: Object.freeze(a.rules.map(r => deepFreeze(structuredClone(r)))) }),
    hooks: Object.freeze([...(input.hooks ?? [])]),
    ruleKeys: Object.freeze([...new Set<keyof Rules>(['design', ...CAPITAL_KEYS, ...(input.ruleKeys ?? [])])]),
    ui: Object.freeze({ label: input.name, icon: null, art: null, body: input.body ?? 'token' }),
    canon: Object.freeze({ hashSlot: 15, netInput: null, poolCount: 0, promotion: false, morph: false, returnable: true, spentLetter: 'U' }),
    eval: Object.freeze({ value: input.value ?? CUSTOM_VALUE, table: 'auto' }),
  });
  designOf(piece); // the same refusals as a share code and `setRules`
  return piece;
}
/** `definePiece`, then add it to the run-time list. Refuses an id in use. */
export function registerPiece(input: PieceInput): PieceDescriptor {
  if (pieceOfId(input.id)) throw new Error(`piece id "${input.id}" is in use`);
  const holder = input.letter === undefined ? undefined : holderOf(input.letter);
  if (holder) throw new Error(`piece ${input.id}: the letter "${input.letter}" is held by the piece ${holder.id}`);
  const p = definePiece(input);
  custom.push(p);
  return p;
}
/** Remove a registered piece; true if it was there. An engine piece cannot be removed. */
export function unregisterPiece(id: string): boolean {
  const i = custom.findIndex(p => p.id === id);
  if (i >= 0) custom.splice(i, 1);
  return i >= 0;
}
export const customPieces = (): readonly PieceDescriptor[] => [...custom];

/* ---- lookups ---- */

export const pieceOfType = (t: number): PieceDescriptor | undefined => (Number.isInteger(t) && t >= 1 && t <= 15 ? PIECES[t - 1] : undefined);
/** An engine piece by its FEN letter (either case), else a custom piece by its display letter. */
export const pieceOfLetter = (l: string): PieceDescriptor | undefined =>
  PIECES.find(p => p.letter === l.toUpperCase()) ?? custom.find(p => p.letter === l.toUpperCase());
export const pieceOfId = (id: string): PieceDescriptor | undefined => PIECES.find(p => p.id === id) ?? custom.find(p => p.id === id);
export const kingOf = (id: KingName): KingDescriptor | undefined => KINGS_LIST.find(k => k.id === id);
export const powerOfId = (id: PowerName): PowerDescriptor | undefined => POWERS_LIST.find(p => p.id === id);
export const cardOf = (id: CardName): CardDescriptor | undefined => CARDS_LIST.find(c => c.id === id);

/* ---- the design of a piece ---- */

/** The letter in an engine piece's share code: its name's initial if free, else X. A pure function, so the code never changes. */
const codeLetter = (name: string): string => { const i = name[0]?.toUpperCase() ?? ''; return i && FREE_LETTERS.includes(i) ? i : 'X'; };
const MARKS: readonly string[] = ['both', 'move', 'take', 'shoot', 'moveShoot'];
const int3 = (v: number): boolean => Number.isInteger(v) && Math.abs(v) <= 3;

/**
 * The atoms as a Workshop design that plays in slot T: `specOf` with the share code, so `nameOf`, the transcript and
 * `parseRule('design=…')` know it. An engine piece, whose letter is not free, takes a free letter for the code.
 * Throws an Error that names the reason for anything a share code or `setRules` refuses.
 */
export function designOf(piece: PieceDescriptor): DesignSpec & { code: string } {
  const why = (s: string): never => { throw new Error(`piece ${piece.id}: ${s}`); };
  const { squares, lines, rules } = piece.atoms;
  for (const s of squares) {
    if (!int3(s.x) || !int3(s.y)) why(`the square (${s.x}, ${s.y}) is out of range: x and y are whole numbers from -3 to 3`);
    if (!s.x && !s.y) why('the square (0, 0) is the piece itself');
    if (!MARKS.includes(s.mark)) why(`the square (${s.x}, ${s.y}) has no mark "${s.mark}"`);
  }
  if (new Set(squares.map(s => `${s.x},${s.y}`)).size !== squares.length) why('a square is there twice');
  if (squares.length > 48) why('more than 48 squares');
  if (lines.some(l => !DIRS.includes(l)) || new Set(lines).size !== lines.length) why('a line is not one of n ne e se s sw w nw, or is there twice');
  if (rules.length > MAX_RULES) why(`more than ${MAX_RULES} rules`);
  if (!validName(piece.name)) why(`the name "${piece.name}" is refused: 1 to 18 letters, digits, spaces, - ' ( ), no space at either end`);
  const history = rules.find(r => HISTORY_WHENS.includes(r.when.on));
  if (history) why(`the When "${history.when.on}" needs the game's history, which a game does not keep`);
  // x + 0: a mirrored -0 (KING_STEP) reads back from the share code as 0.
  const design: PieceDesign = {
    v: 1, kind: 'piece', id: piece.id, name: piece.name, named: true,
    look: { body: piece.ui.body, auto: piece.ui.body === 'token', glow: null, army: 0 },
    letter: FREE_LETTERS.includes(piece.letter) && piece.letter.length === 1 ? piece.letter : codeLetter(piece.name), ownLetter: true,
    squares: squares.map(s => ({ x: s.x + 0, y: s.y + 0, mark: s.mark })), lines: [...lines], rules: rules.map(r => JSON.parse(JSON.stringify(r)) as Rule),
    from: [], updated: 0,
  };
  const broken = limit(design);
  if (broken) why(broken);
  if (empty(design)) why('it neither moves nor takes: give it a square, a line or a "moves like" rule');
  const code = designCode(design), back = parseDesign(code);
  if (!back || keyOf(back) !== keyOf(design) || back.name !== design.name || back.letter !== design.letter) why('its share code does not read back');
  return { ...specOf(design), code };
}

/** The rules that play the piece in slot T: `base` (none: the defaults) with the piece's design. */
export function rulesWithPiece<R extends Partial<Rules>>(piece: PieceDescriptor, base?: R): R & { design: DesignSpec } {
  return { ...(base ?? {} as R), design: designOf(piece) };
}
