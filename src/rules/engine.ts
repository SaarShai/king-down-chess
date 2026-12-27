/**
 * King Down Chess rules engine (single source of truth).
 * Board: 64 cells, a1 = 0 … h8 = 63; file = sq & 7, rank = sq >> 3. White moves up (+rank).
 * Standard chess + 5 King Down fairy pieces. No castling, no en passant, except under `Rules.classicChess`.
 *
 * Every rule the balance lab varies lives in `./rules.ts` as one module-level object, `RULES`.
 * Read that file's header for why it is module state and not a field on `Position`. With no call
 * to `setRules` the defaults apply, which is exactly the game the browser plays today.
 */

import { isLineup, ArcherShots, CardName, PowerName, RULES, Rules, USES_RULE, playedDesign } from './rules';
import { genDesigned, shelterOf } from './design';
export type { ArcherMove, ArcherShots, BeastCapture, BeastMove, CardName, CatapultCapture, GuardCaptures, GuardReserve, KingChoice, KingName, OgreMode, OgreShoveFriends, PaladinKamikaze, PowerName, PromotionSet, Rules, StrikeMode } from './rules';
export { ALL_CARDS, BUILT, CARD_ONLY, DEFAULT_RULES, KINGS, PLAIN_KINGS, POWERS_BALANCED, POWERS_OCTOBER, RULES, RULES_2017, RULES_2021, HISTORY_WHENS, TIER1, USES_RULE, kingLabel, parseKing, parseKings, parseRule, playedDesign, ruleDiff, setRules } from './rules';

export type Color = 0 | 1;
export const WHITE: Color = 0;
export const BLACK: Color = 1;

export const P = 1, N = 2, B = 3, R = 4, Q = 5, K = 6, A = 7, L = 8, G = 9, M = 10, S = 11, O = 12, C = 13, V = 14, T = 15;
export type PieceType = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15;
/** Letter per piece type (index = type). A=archer L=paladin G=guard M=maester S=beast O=ogre C=catapult V=reaver. */
export const LETTERS = ' PNBRQKALGMSOCVT';
export const NAMES = ['', 'pawn', 'knight', 'bishop', 'rook', 'queen', 'king', 'archer', 'paladin', 'guard', 'maester', 'beast', 'ogre', 'catapult', 'reaver', 'templar'] as const;
/** A piece's name in this game: the design that plays as `T` has its own (ticket 17). */
export const nameOf = (t: PieceType): string => (t === T && playedDesign()?.name) || NAMES[t];
/** A piece's name in a sentence: "the rook", but the design's name takes no article ("Old Ward", not "the Old Ward"); a capital article starts a sentence. */
export const theName = (t: PieceType, article = 'the'): string => {
  const d = t === T && playedDesign()?.name;
  return d ? (article[0] === article[0].toUpperCase() ? d[0].toUpperCase() + d.slice(1) : d) : `${article} ${NAMES[t]}`;
};
/** "a rook", "an archer", or the design's name. */
export const aName = (t: PieceType): string => theName(t, /^[aeiou]/.test(NAMES[t]) ? 'an' : 'a');
/** Historical lab set. The released lineup reading also allows an Ogre. */
export const PROMOTIONS: readonly PieceType[] = [Q, R, B, N, A, L, G, M, S];
/**
 * Promotion targets per `Rules.promotionSet`. `standard` and `anyNonKingNoFairy` name the same
 * four pieces while every non-fairy piece is also a standard one; both names exist so a run says
 * which rule it tested.
 */
const PROMOTION_SETS: Record<string, readonly PieceType[]> = {
  anyNonKing: PROMOTIONS,
  standard: [Q, R, B, N],
  anyNonKingNoFairy: [Q, R, B, N],
  // The designer's 2026-09-13 call: a pawn never becomes a wall.
  anyNonKingNoGuard: PROMOTIONS.filter(t => t !== G),
};

// A worker plays one game at a time. Cache only the last pair, keyed by its complete rule.
let cachedSet = '';
let ranks: { choices: readonly PieceType[]; mask: number }[] = [];
function lineupRank(side: Color) {
  const set = RULES.promotionSet;
  if (set !== cachedSet) {
    ranks = set.split(':').slice(1).map(back => {
      const choices = [...new Set(back.replace(/[KP]/g, ''))].map(letter => LETTERS.indexOf(letter) as PieceType);
      return { choices, mask: choices.reduce<number>((mask, type) => mask | (1 << type), 0) };
    });
    cachedSet = set;
  }
  return ranks[side];
}
const promotionTargets = (lastRank: number) => isLineup(RULES.promotionSet)
  ? lineupRank(lastRank === 7 ? WHITE : BLACK).choices : PROMOTION_SETS[RULES.promotionSet];
/** Only membership affects legality. Older positions keep their exact keys. */
export const promotionMask = (side: Color) => isLineup(RULES.promotionSet) ? lineupRank(side).mask : 0;

/**
 * A guard that has spent its one lifetime capture (`Rules.guardCaptureLimit`). Bit 5 of the piece
 * byte: types own the low 4 bits and colour is bit 4, so this is the first free one. `typeOf` and
 * `colorOf` mask it off, `toFen` writes it as `H`/`h`, and `zIndex` hashes it.
 */
export const SPENT = 32;

export const piece = (t: PieceType, c: Color): number => t | (c << 4);
export const typeOf = (p: number): PieceType => (p & 15) as PieceType;
export const colorOf = (p: number): Color => ((p >> 4) & 1) as Color;
export const file = (s: number): number => s & 7;
export const rank = (s: number): number => s >> 3;
export const sq = (f: number, r: number): number => (r << 3) | f;
export const sqName = (s: number): string => 'abcdefgh'[file(s)] + (rank(s) + 1);
export const parseSq = (n: string): number => sq(n.charCodeAt(0) - 97, n.charCodeAt(1) - 49);

export interface Move {
  from: number;
  /** Landing square. Equals `from` for archer shots. For beast chains: the last victim square. */
  to: number;
  /** Squares emptied of enemy pieces, in order (beast chains list every victim). */
  captures: readonly number[];
  /** Maester: the friendly piece on `to` moves to `from`. */
  swap?: boolean;
  /**
   * Ogre: the piece standing on `shove.from` is pushed to `shove.to` (one square straight away from
   * the Ogre, onto an empty board square). Never a capture and never a king. The Ogre's own square
   * is `to` as usual — equal to `from` under `ogreMode: 'repel'`, equal to `shove.from` under
   * `'push'` — so no make/unmake path needs to know which reading is in force.
   */
  shove?: { from: number; to: number };
  /** Paladin: the mover leaves the board after capturing. */
  selfRemove?: boolean;
  /** Castling (`Rules.classicChess`): the king's two-square move, and the rook goes from `castle.from` to `castle.to`. */
  castle?: { from: number; to: number };
  /**
   * A king power spent by this move (docs/RULES.md §4). Each spends one of the side's uses
   * (`Position.used`):
   * - `freeze` / `ward` (Freeze, Ice Wall): mark one piece and change no square; `from === to ===`
   *   the marked piece, and the mark binds the opponent's next turn (`Position.mark`).
   * - `strike`: a non-king piece moves as a queen (`strikeMode: 'capture'`: takes without moving);
   *   it keeps its own type, so a striking pawn never promotes.
   * - `haste`: an ordinary move after which the turn does not pass: the same piece may move again
   *   (`Position.haste`), or the side ends the turn with a `pass`.
   * - `flight`: a non-king piece jumps to any empty square in its own half.
   * - `sacrifice`: an own pawn becomes a piece the side lost earlier; `from === to`, `promo` names it.
   * - `march` / `leap`: the counted pawn double step from any rank, and a slider passing over its own
   *   pawns. (At 0 uses they are always on, as ordinary moves with no tag.)
   * - Card-only cards (`CARD_ONLY`): `mimic`, a piece moves to an empty square as another own type
   *   moves; `vault`, a slider passes exactly one piece; `curse`, `from` is an *enemy* piece that
   *   steps one square; `skylift`, two own pieces trade squares (the maester swap's shape, `swap`);
   *   `salvation`, a captured piece returns (a `drop` from the reserve, `Position.lost`).
   * - The 2014 cards: `rage` / `rageb`, Haste's shape with captures (`Position.rage`); `firewall`, a
   *   mark on every own piece (`from === to ===` the own king's square, `Mark.all`); `firewallb`, an
   *   own piece and an enemy one trade squares (`swap`); `quake` / `quakeb`, `from === to ===` the
   *   chosen square and `pushes`; `burn`, `firestarter`, `control`, one piece's move or capture;
   *   `rescue`, `from === to ===` the side's own mark, renewed; `growth` / `growthb`, `from === to
   *   ===` the own king's square, a card drawn. A Mirror card is the copied card's move (`via`).
   * - `rally`: a quiet ordinary move, after which a *different* own piece may make a quiet move
   *   (`Position.rage` 3), or the side ends the turn with a `pass`.
   * - `morph` / `morphb`: an own piece becomes another type on its square; `from === to`, `promo`
   *   names the new type (Sacrifice's shape), and nothing is taken.
   * - `spawn` / `spawnk`: a new own pawn enters on the empty square `from === to` (`drop: P`, as a
   *   Salvation's piece enters); `spawn2` / `spawnk2`: a second one on `drop2` too. Nothing is taken.
   * - `morphp`: an own pawn becomes a knight or a bishop on its square (Morph's shape: `from === to`,
   *   `promo`); `morphs`: two own pieces swap places (SkyLift's shape, `swap`). Nothing is taken.
   * No power move ever captures a king, and none adds an attacked square.
   */
  power?: PowerTag;
  /** Earth Quake: the pieces pushed, each one square straight away from `from` onto an empty square. */
  pushes?: readonly { from: number; to: number }[];
  /** A Mirror (`mirror`) or MirrorB (`mirrorb`) card played as the card `power` names: it spends the Mirror. */
  via?: 'mirror' | 'mirrorb';
  /** Haste: end the turn without the optional second move; `from === to ===` the hasted piece. */
  pass?: boolean;
  promo?: PieceType;
  /**
   * A piece of this type enters from beside the board onto the empty square `from === to`: a
   * waiting guard (`Rules.guardReserve`, no power), a Salvation card's returned piece or a Spawn
   * card's new pawn. It empties no square, so it never opens a line; its colour is the mover's (`moverOf`).
   */
  drop?: PieceType;
  /** Spawn2 / SpawnK2: a second piece of `drop`'s type enters on this empty square, another than `to` (always above it). */
  drop2?: number;
}

/** The tag on a move that spends a king power (`Move.power`). */
export type PowerTag = 'freeze' | 'ward' | 'strike' | 'haste' | 'flight' | 'sacrifice' | 'march' | 'leap' | 'mimic' | 'vault' | 'curse' | 'skylift' | 'salvation'
  | 'rage' | 'rageb' | 'firewall' | 'firewallb' | 'quake' | 'quakeb' | 'burn' | 'firestarter' | 'control' | 'rescue' | 'growth' | 'growthb' | 'rally'
  | 'morph' | 'morphb' | 'spawn' | 'spawnk' | 'spawn2' | 'spawnk2' | 'morphp' | 'morphs' | 'giftring' | 'crashlanding';

export interface Position {
  board: Uint8Array;
  turn: Color;
  /** Plies since the last capture or pawn move (50-move rule). */
  halfmove: number;
  /** Plies played: every move, so a turn that goes on (a Haste's first move, a free mark) adds more than one. */
  ply: number;
  /**
   * The full-move number, as chess counts it: 1 at the start, one more after each of Black's whole
   * turns, however many plies a turn has. FEN field 6. Absent = `floor(ply / 2) + 1` (`moveNumber`).
   * Not part of the position's key, as in chess; `Rules.fromMove` reads it.
   */
  move?: number;
  /**
   * King powers: uses each side has spent of its spendable power (`Rules.freezeUses` and the rest),
   * `[white, black]`. Absent = none. Game state, not a rule: it travels with the position (FEN field
   * 7) and `positionKey` folds it in, so positions that differ only here are not the same position.
   */
  used?: readonly [number, number];
  /**
   * Freeze and Ice Wall marks, one slot per marking side (`[by White, by Black]`), so a side bound
   * by the opponent's mark can set its own without lifting it. A mark holds a piece: it follows the
   * piece to each new square (`followSq`) and ends when the piece leaves the board. A mark binds the
   * other side only; its marker's power says which kind (`markKind`). It lasts through the marking
   * side's own moves and `left` turns of the bound side (absent = 1; `markTurns: 2` makes it 2); a
   * Haste's second move is part of the same turn. `ward` (card mode only): an Ice Wall, since a hand may hold both; `all`
   * (with `ward`): a Firewall, every piece of the marking side. `left: 0` (Rescue in play): the mark
   * has just ended and binds nothing; its side may renew it on this turn, and it goes when that turn ends.
   */
  marks?: readonly [Mark | undefined, Mark | undefined];
  /**
   * `markFree`: the side has just set a free Freeze/Ice Wall mark and still makes its ordinary move
   * this turn (or ends it with a `pass`); no power is offered in that move.
   */
  free?: boolean;
  /** Haste: the square of the piece that may still make its optional second move this turn. */
  haste?: number;
  beastRun?: { sq: number; count: number };
  /**
   * That second move is a Rage card's (1: it may take), a RageB card's (2: it must take) or a Rally
   * card's (3: a different own piece moves, `haste` names the piece that may not, and nothing is
   * taken); absent = a Haste's. FEN `hd4r` / `hd4t` / `hd4o`.
   */
  rage?: 1 | 2 | 3;
  /** Card mode, Mirror: the card each side played last (a Mirror records the card it played as). Kept while a hand holds a Mirror; FEN `yHaste.Freeze`. */
  last?: readonly [CardName | undefined, CardName | undefined];
  /** Card mode, Growth: the cards each side has drawn from its pile (`Rules.piles`). FEN `d1.0`. */
  drawn?: readonly [number, number];
  /**
   * Sacrifice's reserve: pieces each side has lost (captured, or removed by its own paladin),
   * counted at index `colour * 16 + type`. Kept only while a side plays Sacrifice; a piece the power
   * returns leaves the count.
   */
  lost?: readonly number[];
  /**
   * Guards waiting beside the board (`Rules.guardReserve`), `[white, black]`; absent = none. Each
   * enters as a move (`Move.drop`). FEN field 7 `g1.1`; `positionKey` folds it in.
   */
  waiting?: readonly [number, number];
  /** `Rules.classicChess`: the castling rights left, bits `CASTLE_RIGHTS` order (K Q k q). FEN field 3. Absent = none. */
  castle?: number;
  /** `Rules.classicChess`: the square a pawn passed on its two-square advance, kept only when an enemy pawn stands beside it and may take en passant. FEN field 4. */
  ep?: number;
  /** `Rules.secondPlayerDoubleFirstTurn`: Black has made the first of its two opening moves and still moves at full move 1. `makeMove`
   * sets it only under the rule. `fromFen` sets it from FEN field 7 `s` whatever the rules; with the rule off it changes no move, key or turn, `toFen` writes
   * it back, and the next move drops it. `positionKey` folds the pending state (`doubleFirstPending`), not this field. */
  doubled?: true;
}

export interface Mark { sq: number; left?: number; ward?: boolean; all?: boolean; ring?: readonly number[] }

type Delta = readonly [number, number];
const DIRS8: readonly Delta[] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
/** The four capital squares: d4 e4 d5 e5 (the Templar's queen squares, lab; a design's center Whens). */
export const CAPITAL: readonly number[] = [27, 28, 35, 36];
const ORTHO = DIRS8.slice(0, 4);
const DIAG = DIRS8.slice(4);
const KNIGHT: readonly Delta[] = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
/** Archer "rifle" targets: diagonally adjacent, or two squares away orthogonally (blockers ignored). */
const ARCHER_SHOTS: readonly Delta[] = [[1, 1], [1, -1], [-1, 1], [-1, -1], [2, 0], [-2, 0], [0, 2], [0, -2]];
/** Every square at Chebyshev distance 2 (the 16-square ring), for `archerShots: 'ring2'`. */
const RING2: readonly Delta[] = [-2, -1, 0, 1, 2].flatMap(df => [-2, -1, 0, 1, 2]
  .filter(dr => Math.max(Math.abs(df), Math.abs(dr)) === 2).map(dr => [df, dr] as Delta));
/**
 * Shot tables per `Rules.archerShots`. Each one is closed under negation, which `isAttacked` needs:
 * it walks the same deltas *from the target* to find the shooter.
 */
const ARCHER_SHOT_SETS: Record<ArcherShots, readonly Delta[]> = {
  classic: ARCHER_SHOTS,
  plusDiag2: [...ARCHER_SHOTS, [2, 2], [2, -2], [-2, 2], [-2, -2]],
  ring2: [...DIAG, ...RING2],
  // The 2021 concept: the two forward diagonals and the square two ahead. Written from White's
  // view, because it is the one set that is *not* closed under negation.
  forward3: [[1, 1], [-1, 1], [0, 2]],
  // The two forward diagonals at distance 2, on top of classic: the measured middle ground between
  // classic and plusDiag2 (docs/research/sim-piece-balance-2026-09-17.md).
  plusDiagFwd2: [...ARCHER_SHOTS, [2, 2], [-2, 2]],
  // Three lab sets between plusDiagFwd2 and classic (2026-10-04). `plusDiagFwd2Clear` has the same
  // squares, but a diagonal-2 shot needs the square between empty (`clearsDiag2`); the other shots
  // still ignore blockers. `fwd2NoBack` drops the shot 2 straight back, `fwd2NoSide` the two 2 to the side.
  plusDiagFwd2Clear: [...ARCHER_SHOTS, [2, 2], [-2, 2]],
  fwd2NoBack: [...ARCHER_SHOTS.filter(([df, dr]) => !(df === 0 && dr === -2)), [2, 2], [-2, 2]],
  fwd2NoSide: [...ARCHER_SHOTS.filter(([df, dr]) => !(dr === 0 && Math.abs(df) === 2)), [2, 2], [-2, 2]],
  // Two-square shots only (2026-10-04): no diagonal neighbour. `over2` needs a piece between (`shotRefused`).
  far2: [[2, 0], [-2, 0], [0, 2], [0, -2], [2, 2], [-2, 2]],
  over2: [[2, 0], [-2, 0], [0, 2], [0, -2], [2, 2], [-2, 2]],
  // The diagonal neighbours and over2's shots (2026-10-04): it takes from afar only over a piece.
  nearOver2: [[1, 1], [1, -1], [-1, 1], [-1, -1], [2, 0], [-2, 0], [0, 2], [0, -2], [2, 2], [-2, 2]],
  // The two forward diagonal neighbours (a pawn's capture squares) and over2's shots (2026-10-05).
  fwdNearOver2: [[1, 1], [-1, 1], [2, 0], [-2, 0], [0, 2], [0, -2], [2, 2], [-2, 2]],
};
/** Sets written from White's view; the Black reading mirrors the rank delta. */
const FORWARD_SETS: Partial<Record<ArcherShots, readonly Delta[]>> = {
  forward3: ARCHER_SHOT_SETS.forward3,
  plusDiagFwd2: ARCHER_SHOT_SETS.plusDiagFwd2,
  plusDiagFwd2Clear: ARCHER_SHOT_SETS.plusDiagFwd2Clear,
  fwd2NoBack: ARCHER_SHOT_SETS.fwd2NoBack,
  fwd2NoSide: ARCHER_SHOT_SETS.fwd2NoSide,
  far2: ARCHER_SHOT_SETS.far2,
  over2: ARCHER_SHOT_SETS.over2,
  nearOver2: ARCHER_SHOT_SETS.nearOver2,
  fwdNearOver2: ARCHER_SHOT_SETS.fwdNearOver2,
};
/**
 * The two shot sets that look at the square between the archer and a two-square target, (df/2, dr/2)
 * from the archer: `plusDiagFwd2Clear` refuses a diagonal-2 shot when it is occupied, `over2`,
 * `nearOver2` and `fwdNearOver2` refuse every two-square shot when it is empty. Move generation and `isAttacked` both test it.
 */
/** The shot sets that shoot two squares only over a piece. */
export const overShots = (): boolean => RULES.archerShots === 'over2' || RULES.archerShots === 'nearOver2' || RULES.archerShots === 'fwdNearOver2';
const shotBlock = (): 0 | 1 | 2 => (RULES.archerShots === 'plusDiagFwd2Clear' ? 1 : overShots() ? 2 : 0);
/** Whether shot (df, dr) is refused, given the piece byte on the square between (0: empty). */
const shotRefused = (block: 0 | 1 | 2, df: number, dr: number, between: number): boolean =>
  block === 1 ? df * dr !== 0 && Math.abs(dr) === 2 && between !== 0 : block === 2 ? Math.max(Math.abs(df), Math.abs(dr)) === 2 && between === 0 : false;
const mirrored = (set: readonly Delta[]): readonly Delta[] => set.map(([df, dr]) => [df, -dr] as Delta);
/** An archer's shot deltas seen from the archer. `forward3` and `plusDiagFwd2` depend on colour. */
const MIRRORED: Partial<Record<ArcherShots, readonly Delta[]>> = Object.fromEntries(
  Object.entries(FORWARD_SETS).map(([k, set]) => [k, mirrored(set!)]),
);
const archerShotsFor = (c: Color): readonly Delta[] => {
  const forward = FORWARD_SETS[RULES.archerShots];
  if (forward) return c === BLACK ? MIRRORED[RULES.archerShots]! : forward; // built once, not per call
  return ARCHER_SHOT_SETS[RULES.archerShots];
};

/** `archerMove: 'fwdBack'` — 1 ahead or 1 back. The pair is the same two squares for either colour. */
const VERTICAL: readonly Delta[] = [[0, 1], [0, -1]];
/** `beastCapture: 'diagForward'` — the two forward diagonals, per colour. */
const DIAG_FWD: readonly [readonly Delta[], readonly Delta[]] = [[[1, 1], [-1, 1]], [[1, -1], [-1, -1]]];

function step(s: number, df: number, dr: number): number {
  const f = file(s) + df, r = rank(s) + dr;
  return f < 0 || f > 7 || r < 0 || r > 7 ? -1 : sq(f, r);
}
const fwd = (c: Color): number => (c === WHITE ? 1 : -1);
/**
 * `guardNoSecondRank` / `guardNoCapital`: may the guard `p` finish a move on `to`? The first bans
 * its own second rank (rank 2 / rank 7), the second the capital (d4 e4 d5 e5). Landing bans only,
 * never starting ones — and the one predicate `isAttacked` and the maester swaps share.
 */
export const guardMayLand = (p: number, to: number): boolean => {
  if (typeOf(p) !== G) return true;
  if (RULES.guardNoSecondRank && rank(to) === (colorOf(p) === WHITE ? 1 : 6)) return false;
  return !RULES.guardNoCapital || !CAPITAL.includes(to);
};
/** A swap does not promote the pawn it moves. */
const maySwapTo = (p: number, to: number): boolean =>
  guardMayLand(p, to) && !(typeOf(p) === P && (rank(to) === 0 || rank(to) === 7));
/** King-move distance: 1 = adjacent. Tells a long swap from the one the 8 neighbours already made. */
const chebyshev = (a: number, b: number): number => Math.max(Math.abs(file(a) - file(b)), Math.abs(rank(a) - rank(b)));
/**
 * The power side `c` plays, or `''` for a plain king (docs/RULES.md §4). One array index and one
 * null test, so it costs what `RULES.archerShots` costs — see `./rules.ts` for why the rule set is
 * module state. The six tier-1 powers are stateless, so this is the *whole* of their state.
 */
export const powerOf = (c: Color): PowerName | '' => RULES.kings[c]?.power ?? '';

/** The full-move number of `pos` (`Position.move`). */
export const moveNumber = (pos: Position): number => pos.move ?? (pos.ply >> 1) + 1;
/** `Rules.fromMove`: may `card` (a power or a card) be used on full move `move`? */
const ready = (card: CardName, move: number): boolean => !(move < (RULES.fromMove[card] ?? 0));

/**
 * Uses side `c` may spend of its power: n > 0 counted, 0 unlimited, -1 when its power is not a
 * spendable one (or it has none). The counts are rules (`USES_RULE`), the spent ones game state.
 */
export function powerUses(c: Color): number {
  const p = powerOf(c);
  const key = p ? USES_RULE[p] : undefined;
  return key ? (RULES[key] as number) : -1;
}

/** Card mode: side `c`'s dealt hand (`Rules.hands`); empty outside card mode. */
export const handOf = (c: Color): readonly CardName[] => RULES.hands[c];
/** The most cards a hand holds, dealt and drawn: one played bit and one hash key each. */
export const HAND_MAX = 8;
/** Card mode: how many cards side `c` holds, played or not, having drawn `drawn` from its pile. */
export const heldCount = (c: Color, drawn = 0): number => RULES.hands[c].length + drawn;
/** Card `k` of side `c`'s held cards: the dealt hand, then the cards drawn from the pile in order. */
export const cardAt = (c: Color, k: number): CardName => (k < RULES.hands[c].length ? RULES.hands[c][k] : RULES.piles[c][k - RULES.hands[c].length]);
/** May side `c` ever hold `card`: in its hand or its pile? */
const inDeck = (c: Color, card: CardName): boolean => RULES.hands[c].includes(card) || RULES.piles[c].includes(card);
/** Does either side's hand or pile hold `card`? */
const anyDeck = (card: CardName): boolean => inDeck(WHITE, card) || inDeck(BLACK, card);
/** The power (or card) each power-move tag spends. */
export const TAG_POWER: Readonly<Record<PowerTag, CardName>> = {
  freeze: 'Freeze', ward: 'IceWall', strike: 'Strike', haste: 'Haste', flight: 'Flight', sacrifice: 'Sacrifice', march: 'March', leap: 'Leap',
  mimic: 'Mimic', vault: 'Vault', curse: 'Curse', skylift: 'SkyLift', salvation: 'Salvation',
  rage: 'Rage', rageb: 'RageB', firewall: 'Firewall', firewallb: 'FirewallB', quake: 'EarthQuake', quakeb: 'EarthQuakeB',
  burn: 'Burn', firestarter: 'FireStarter', control: 'Control', rescue: 'Rescue', growth: 'Growth', growthb: 'GrowthB',
  rally: 'Rally', morph: 'Morph', morphb: 'MorphB', spawn: 'Spawn', spawnk: 'SpawnK', spawn2: 'Spawn2', spawnk2: 'SpawnK2',
  morphp: 'MorphP', morphs: 'MorphS', giftring: 'GiftRing', crashlanding: 'CrashLanding',
};
/** The Spawn cards' tags: a new pawn (two for `spawn2` / `spawnk2`) enters as the turn. */
export const isSpawnTag = (t: PowerTag | undefined): boolean => t === 'spawn' || t === 'spawnk' || t === 'spawn2' || t === 'spawnk2';
/** Card mode: may side `c` (cards played: the bits of `used`) still play a `power` card? */
const holdsCard = (c: Color, used: number, power: CardName, drawn = 0): boolean => {
  for (let k = 0, n = heldCount(c, drawn); k < n; k++) if (cardAt(c, k) === power && !(used >> k & 1)) return true;
  return false;
};
/**
 * Side `c`'s spent state after a power move tagged `tag`: one more use, or in card mode the bit of
 * the first unplayed card of that power (of the Mirror card, for a move `via` one).
 */
export function spend(c: Color, used: number, tag: PowerTag, drawn = 0, via?: Move['via']): number {
  if (!handOf(c).length) return used + 1;
  const card = via === 'mirror' ? 'Mirror' : via === 'mirrorb' ? 'MirrorB' : TAG_POWER[tag];
  for (let k = 0, n = heldCount(c, drawn); k < n; k++) if (cardAt(c, k) === card && !(used >> k & 1)) return used | 1 << k;
  return used;
}

/** May side `c`, having spent `used` uses (card mode: holding `drawn` drawn cards too), spend one more now? March and Leap at 0 are always on, never spent. */
export function canSpend(c: Color, used: number, drawn = 0): boolean {
  const hand = handOf(c);
  if (hand.length) return (~used & ((1 << heldCount(c, drawn)) - 1)) !== 0;
  const n = powerUses(c);
  if (n < 0) return false;
  if (n === 0) return powerOf(c) !== 'March' && powerOf(c) !== 'Leap';
  return used < n;
}

/** March and Leap at 0 uses: the stateless always-on readings (ordinary moves and attacks). */
const marchAlways = (c: Color): boolean => powerOf(c) === 'March' && RULES.marchUses === 0;
const leapAlways = (c: Color): boolean => powerOf(c) === 'Leap' && RULES.leapUses === 0;

/**
 * How a mark set by `markBy` binds the side to move `c`: not at all on the marking side's own turn,
 * else frozen (a Freeze) or warded (an Ice Wall).
 */
export function markKind(c: Color, markBy: Color | undefined, ward = false): 'frozen' | 'warded' | '' {
  if (markBy === undefined || markBy === c) return '';
  if (handOf(markBy).length) return ward ? 'warded' : 'frozen';
  const p = powerOf(markBy);
  return p === 'Freeze' ? 'frozen' : p === 'IceWall' ? 'warded' : '';
}

/**
 * Does side `c` draw on the reserve (`Position.lost`): a Sacrifice power, or a Sacrifice or Salvation
 * card in its hand or pile, or a Mirror that may copy one of either side's? Then its reserve is hashed.
 */
export const drawsOnLost = (c: Color): boolean => powerOf(c) === 'Sacrifice' || inDeck(c, 'Sacrifice') || inDeck(c, 'Salvation')
  || (inDeck(c, 'Mirror') && (anyDeck('Sacrifice') || anyDeck('Salvation')));
/** Card mode, Mirror: does a hand or pile hold a Mirror? Then each side's last card is game state (`Position.last`). */
export const tracksLast = (): boolean => anyDeck('Mirror');
/** Card mode, Rescue: a mark that ends is kept for one turn (`Mark.left` 0) while a Rescue may renew it (one-turn marks only). */
export const lapsing = (): boolean => RULES.markTurns === 1 && anyDeck('Rescue');
/** The tags that set a mark: Freeze, Ice Wall, Firewall, and Rescue, which renews one. */
export const isMarkTag = (t: PowerTag | undefined): boolean => t === 'freeze' || t === 'ward' || t === 'firewall' || t === 'rescue';
/** A move that changes no square: a mark, a renewed mark, a drawn card, a pass. */
export const isStill = (m: Move): boolean => m.pass === true || isMarkTag(m.power) || m.power === 'growth' || m.power === 'growthb';
/**
 * Does the turn go on after `m` (besides `secondPlayerDoubleFirstTurn`)? The first move of a Haste
 * a Rage or a Rally, a free mark (`markFree`), and a GrowthB card (draw, then move).
 */
export const holdsTurn = (m: Move): boolean => m.power === 'haste' || m.power === 'rage' || m.power === 'rageb' || m.power === 'rally' || m.power === 'growthb' || isFreeMark(m);
/** A free action: a mark that keeps the turn (`markFree`). It does not count for the 50-move rule. */
export const isFreeMark = (m: Move): boolean => m.power === 'giftring' || (RULES.markFree && isMarkTag(m.power));
/** A game keeps the reserve (`Position.lost`) only while a side draws on it. */
export const keepsLost = (): boolean => drawsOnLost(WHITE) || drawsOnLost(BLACK);
/** May a lost piece of type `t` come back (Sacrifice, Salvation)? Never a pawn, a king or a guard. */
export const returnable = (t: number): boolean => t !== P && t !== K && t !== G;
/** The piece that moves: a dropped piece (its square is empty), else the one on `from`. */
export const moverOf = (board: Uint8Array, m: Move, c: Color): number => (m.drop ? piece(m.drop, c) : board[m.from]);

/**
 * May the attacker `att` remove a piece of type `vic`? Guard captures nothing and is taken only by
 * a king; a paladin never takes a king. `att` is a whole piece byte, so a guard carrying `SPENT`
 * has used up `guardCaptureLimit`; a bare `PieceType` is the same byte with no flags.
 */
export function canCapture(att: number, vic: PieceType): boolean {
  const at = typeOf(att);
  // `ogreNoCapture`: a no-capture Ogre is a pure relocator. The clause lives here, where every
  // generator and `isAttacked` already ask, so the move list and the attack mirror stay in step
  // (`crossCheckAttacks`) and "it can never check or mate" follows with no branch of its own. The
  // shove is a separate path: it removes nothing and survives this rule.
  if (at === O && RULES.ogreNoCapture) return false;
  // A designed piece (`RULES.design`, the slot `T`): its "always" rules "cannot take …" and "cannot be taken by …". A rule
  // with another When reads the board: `genDesigned` and the shelter seam (`sheltered`) hold it.
  if (RULES.design && (at === T || vic === T)) for (const { when, does: x } of RULES.design.rules) {
    if (when.on !== 'always') continue;
    if (at === T && x.a === 'cannotTake' && (x.what === 'any' || (x.what === 'king' && vic === K) || (x.what === 'pawns' && vic === P))) return false;
    if (vic === T && x.a === 'cannotBeTaken' && (x.by === 'pawns' ? at === P : at !== K)) return false;
  }
  // A pawn-clearing guard still cannot take a king, so it still never checks and still cannot mate.
  if (at === G && (RULES.guardCaptures === 'none' || (RULES.guardCaptures === 'pawns' && vic !== P))) return false;
  if (at === G && RULES.guardCaptureLimit && (att & SPENT)) return false;
  if (vic === G && RULES.guardImmune) return at === K;
  // Mercy (Spirit B): this king captures nothing — **except a guard**, which only a king may ever
  // take (plan decision 15: a piece may be hard to take, never impossible; a permanently immortal
  // guard is the measured draw engine). Stated here and not in `genPiece`, so `isAttacked` follows
  // for nothing: its DIRS8 loop asks `canCapture` for the king like every other piece.
  // `mercyTakesPawns` (balance lab) adds the pawns, the way `holyLightTakesPawns` does for Holy Light.
  if (at === K && vic !== G && powerOf(colorOf(att)) === 'Mercy' && !RULES.mercyCaptures && !(vic === P && RULES.mercyTakesPawns)) return false;
  // Holy Light (Spirit A): no enemy pawn takes this side's king, and this king takes no pawn. A
  // capture is always cross-colour, so the victim's side is `colorOf(att) ^ 1` and one byte decides
  // both directions. The guard is untouched: a Spirit king still takes one (§1.9).
  if (at === P && vic === K && powerOf((colorOf(att) ^ 1) as Color) === 'HolyLight') return false;
  if (at === N && vic === K && RULES.holyLightKnights && powerOf((colorOf(att) ^ 1) as Color) === 'HolyLight') return false;
  if (at === K && vic === P && powerOf(colorOf(att)) === 'HolyLight' && !RULES.holyLightTakesPawns) return false;
  // `darknessPawnArmor` (balance lab): no enemy pawn takes a Darkness side's pawn, by the same byte.
  if (at === P && vic === P && RULES.darknessPawnArmor && powerOf((colorOf(att) ^ 1) as Color) === 'Darkness') return false;
  if (vic === K) return (at !== L || RULES.paladinChecks) && (RULES.archerChecks || at !== A);
  return true;
}

export function findKing(board: Uint8Array, c: Color): number {
  return squareOf(board, piece(K, c));
}

/**
 * `board.indexOf(p)`: the first square that holds `p`, or -1. A plain loop gives the same answer and
 * runs two to four times faster on 64 bytes than the typed-array builtin; the search calls it at every node.
 */
export function squareOf(board: Uint8Array, p: number): number {
  for (let s = 0; s < 64; s++) if (board[s] === p) return s;
  return -1;
}

/** all = every pseudo-legal move; captures = only moves that remove something (chains included); attacks = first-level captures only. */
export type GenMode = 'all' | 'captures' | 'attacks';

/** A pawn move onto `to`, as one move per promotion piece when `to` is the last rank. */
/**
 * Holy Light's aura (`holyLightAura`, balance lab): `sq` stands next to `side`'s Holy Light king, so
 * no enemy pawn may take it. The king itself is covered by `canCapture` under every reading.
 */
function inLight(board: Uint8Array, sq: number, side: number): boolean {
  if (!RULES.holyLightAura || powerOf(side as Color) !== 'HolyLight') return false;
  const k = piece(K, side as Color);
  for (let d = 0; d < 8; d++) { const n = NEIGHBOUR[sq * 8 + d]; if (n >= 0 && board[n] === k) return true; }
  return false;
}

/** Is any shelter rule on (`mercyAura`, `holyLightShelter`, `darknessShelter`, `darknessAuraPawns`)? The gate of `sheltered`'s three callers. */
const shelters = (): boolean => (!!RULES.kings[0] || !!RULES.kings[1]) &&
  (RULES.mercyAura || RULES.holyLightShelter || RULES.darknessShelter || RULES.darknessAuraPawns)
  || !!RULES.design?.rules.some(r => r.does.a === 'cannotBeTaken' && r.when.on !== 'always');

/**
 * Mercy's shelter (`mercyAura`), Holy Light's (`holyLightShelter`) and Darkness's
 * (`darknessShelter`, or `darknessAuraPawns`), balance lab: `sq` holds a piece, not a king, standing
 * next to its own side's sheltering king. Returns what the shelter stops there: every capture (2),
 * only a pawn's (1, `mercyAuraPawns`, `darknessAuraPawns`), every capture but a pawn's (3,
 * `mercyAuraPawnsTake`, `darknessShelterPawnsTake`), or nothing (0). The `*Ortho` readings shelter
 * only the four orthogonal neighbours, `darknessShelter` only the four diagonal ones (`DIRS8` 4-7).
 * A design whose "cannot be taken" When holds on its square (`shelterOf`) is sheltered from pawns (1), or from all but
 * a king (4). With a king's shelter too, both hold: 1 and 3, or 4 and 3, stop every capture (2); 1 and 4 give 4.
 */
function sheltered(board: Uint8Array, sq: number): number {
  const v = board[sq];
  if (!v || typeOf(v) === K) return 0;
  const d = RULES.design && typeOf(v) === T ? shelterOf(RULES.design, board, sq) : 0;
  const pw = powerOf(colorOf(v));
  let lo = 0, hi: number, level: number;
  if (pw === 'Mercy' && RULES.mercyAura) { hi = RULES.mercyAuraOrtho ? 4 : 8; level = RULES.mercyAuraPawns ? 1 : RULES.mercyAuraPawnsTake ? 3 : 2; }
  else if (pw === 'HolyLight' && RULES.holyLightShelter) { hi = RULES.holyLightShelterOrtho ? 4 : 8; level = 2; }
  else if (pw === 'Darkness' && RULES.darknessShelter) { lo = 4; hi = 8; level = RULES.darknessShelterPawnsTake ? 3 : 2; }
  else if (pw === 'Darkness' && RULES.darknessAuraPawns) { hi = 8; level = 1; }
  else return d;
  const k = piece(K, colorOf(v));
  for (let i = lo; i < hi; i++) { const n = NEIGHBOUR[sq * 8 + i]; if (n >= 0 && board[n] === k) return !d || d === level ? level : level === 1 ? 4 : 2; }
  return d;
}

/** Drop the moves from `n0` on that would capture a sheltered piece (see `sheltered`). */
function shelterBars(level: number, attacker: number): boolean {
  return level === 2 || (level === 1 && attacker === P) ||
    (level === 3 && attacker !== P) || (level === 4 && attacker !== K);
}

function dropSheltered(board: Uint8Array, out: Move[], n0: number): void {
  let kept = n0;
  moves: for (let i = n0; i < out.length; i++) {
    const m = out[i], caps = m.captures, t = typeOf(board[m.from]);
    for (let j = 0; j < caps.length; j++) {
      if (shelterBars(sheltered(board, caps[j]), t)) continue moves;
    }
    out[kept++] = m;
  }
  out.length = kept;
}

function pawnPush(out: Move[], from: number, to: number, captures: readonly number[], lastRank: number): void {
  if (rank(to) === lastRank) for (const promo of promotionTargets(lastRank)) out.push({ from, to, captures, promo });
  else out.push({ from, to, captures });
}

/**
 * The beast's chain from `at`, as a module function so no closure is made per generated beast.
 * `scratch` is the board with the chain's victims removed so far (made on the first link).
 */
type BeastPaths = 'paths' | 'successors' | 'single';

export const beastLimit = (): number => RULES.beastChains ? RULES.beastChainMax || 63 : 1;

function beastTarget(at: number, df: number, ddr: number, dr: number): number {
  if (RULES.beastCapture === 'adjacent' && df === 0 && ddr === dr && !RULES.beastCaptureForward) return -1;
  return step(at, df, ddr);
}

function beastChain(board: Uint8Array, scratch: Uint8Array | null, from: number, at: number, caps: number[], c: Color,
  capDirs: readonly Delta[], dr: number, limit: number, out: Move[]): void {
  for (const [df, ddr] of capDirs) {
    const target = beastTarget(at, df, ddr, dr);
    if (target < 0) continue;
    const v = (scratch ?? board)[target];
    if (!v || colorOf(v) === c) continue;
    const vt = typeOf(v);
    if (!canCapture(S, vt) || (caps.length > 0 && vt === K)) continue; // a chain may not continue onto a king
    const next = [...caps, target];
    out.push({ from, to: target, captures: next });
    if (next.length >= limit || vt === K) continue;
    const sc = scratch ?? new Uint8Array(board);
    sc[target] = 0;
    beastChain(board, sc, from, target, next, c, capDirs, dr, limit, out);
    sc[target] = v;
  }
}

interface BeastCaptureGraph {
  readonly moves: readonly Move[];
  readonly victims: readonly number[];
}

interface BeastChainCache {
  entries: { lo: number; hi: number; context: number; graph: BeastCaptureGraph }[];
  count: number;
}
let beastCache: BeastChainCache | undefined;
/** Share complete capture graphs within one search. Nested searches have their own graphs. */
export function withBeastChainCache<T>(run: () => T): T {
  const old = beastCache;
  beastCache = { entries: [], count: 0 };
  try { return run(); } finally { beastCache = old; }
}

const beastCaptureDirs = (c: Color): readonly Delta[] =>
  RULES.beastCapture === 'diagForward' ? DIAG_FWD[c] : RULES.beastCapture === 'diagonal' ? DIAG : DIRS8;

// Same edge order as beastChain. The two restricted adjacent tables omit only the forward step.
const beastLinks = [
  DIRS8, DIAG, DIAG_FWD[WHITE], DIAG_FWD[BLACK],
  DIRS8.filter((_, i) => i !== 2), DIRS8.filter((_, i) => i !== 3),
].map(dirs => Array.from({ length: 64 }, (_, at) => dirs.map(([df, dr]) => step(at, df, dr)).filter(to => to >= 0)));

const emptyBeastGraph: BeastCaptureGraph = { moves: [], victims: [] };
// The component walk and successor solver run synchronously without changing the board.
const beastQueue = new Int8Array(64);
const beastSeen = new Uint8Array(64);
const beastBits = new Int8Array(64);

/** The endpoint and set of captured squares determine the board and every remaining capture. */
class BeastSuccessors {
  private readonly low = new Set<number>();
  private readonly high = new Map<number, Set<number>>();
  private readonly caps: number[] = [];
  private readonly steps = new Array<number[] | undefined>(64);
  readonly moves: Move[] = [];

  constructor(private readonly from: number, private readonly links: readonly (readonly number[])[],
    private readonly lo: number, private readonly hi: number, private readonly kings: readonly number[], private readonly limit: number) {}

  private targets(at: number): number[] {
    const steps: number[] = this.steps[at] = [];
    for (const to of this.links[at]) {
      if (to < 32 ? this.lo & (1 << to) : this.hi & (1 << (to - 32))) steps.push(to);
    }
    return steps;
  }

  visit(at: number, lo = 0, hi = 0): void {
    for (const to of this.steps[at] ?? this.targets(at)) {
      const i = beastBits[to], bit = 1 << (i & 31);
      if ((i < 32 ? lo : hi) & bit) continue;
      const king = this.kings.includes(to);
      if (king && this.caps.length) continue;
      const nextLo = i < 32 ? lo | bit : lo, nextHi = i < 32 ? hi : hi | bit;
      let seen = nextHi ? this.high.get(nextHi) : this.low;
      if (!seen) { seen = new Set<number>(); this.high.set(nextHi, seen); }
      const key = (nextLo >>> 0) * 64 + to;
      if (seen.has(key)) continue;
      seen.add(key);
      this.caps.push(to);
      this.moves.push({ from: this.from, to, captures: this.caps.slice() });
      if (!king && this.caps.length < this.limit) this.visit(to, nextLo, nextHi);
      this.caps.pop();
    }
  }
}

export function beastCaptureGraph(board: Uint8Array, from: number, filterCaptures = true): BeastCaptureGraph {
  if (filterCaptures && RULES.capitalNoCapture && CAPITAL.includes(from)) return emptyBeastGraph;
  const c = colorOf(board[from]);
  const direction = RULES.beastCapture === 'diagForward' ? 2 + c : RULES.beastCapture === 'diagonal' ? 1 :
    RULES.beastCapture === 'adjacent' && !RULES.beastCaptureForward ? 4 + c : 0;
  const links = beastLinks[direction];
  const limit = beastLimit();
  const protectShelter = filterCaptures && shelters();
  const protectCapital = filterCaptures && RULES.capitalSanctuary;
  let lo = 0, hi = 0, king = -1, kings: number[] | undefined, count = 0;
  beastSeen.fill(0);
  // A king is an atomic capture. It can only belong to the graph as a direct neighbour.
  for (let head = -1, depth = 1, end = 0; head < count; head++) {
    if (head === end) {
      if (++depth > limit) break;
      end = count;
    }
    const targets = links[head < 0 ? from : beastQueue[head]];
    for (let i = 0; i < targets.length; i++) {
      const to = targets[i];
      if (beastSeen[to]) continue;
      beastSeen[to] = 1;
      const p = board[to];
      if (!p || colorOf(p) === c) continue;
      const t = typeOf(p);
      if ((t === K && head >= 0) || !canCapture(S, t) ||
          (protectCapital && CAPITAL.includes(to)) || (protectShelter && shelterBars(sheltered(board, to), S))) continue;
      if (to < 32) lo |= 1 << to;
      else hi |= 1 << (to - 32);
      if (t === K) {
        if (king < 0) king = to;
        else (kings ??= [king]).push(to);
      } else beastQueue[count++] = to;
    }
  }
  if (!(lo | hi)) return emptyBeastGraph;

  const context = (limit << 16) | ((king + 1) << 9) | (from << 3) | direction;
  const idx = (Math.imul(lo, 0x9e3779b1) ^ Math.imul(hi, 0x85ebca6b) ^ Math.imul(context, 0xc2b2ae35)) >>> 19;
  const cache = kings ? undefined : beastCache;
  const entry = cache?.entries[idx];
  if (entry && entry.lo === lo && entry.hi === hi && entry.context === context) return entry.graph;

  const victims: number[] = [];
  for (let sq = 0; sq < 64; sq++) {
    if (sq < 32 ? lo & (1 << sq) : hi & (1 << (sq - 32))) {
      beastBits[sq] = victims.length;
      victims.push(sq);
    }
  }
  const solver = new BeastSuccessors(from, links, lo, hi, kings ?? (king < 0 ? [] : [king]), limit);
  solver.visit(from);
  const graph = { moves: solver.moves, victims };
  if (cache && graph.moves.length <= 8192) {
    if (cache.count >= 131072) { cache.entries.length = 0; cache.count = 0; }
    cache.count += graph.moves.length - (cache.entries[idx]?.graph.moves.length ?? 0);
    cache.entries[idx] = { lo, hi, context, graph };
  }
  return graph;
}

export function compactBeastCaptures(board: Uint8Array, from: number, filterCaptures = true): readonly Move[] {
  return beastCaptureGraph(board, from, filterCaptures).moves;
}

// Quiet moves share a read-only empty capture list. Move objects still belong to their caller.
const EMPTY_CAPS: readonly number[] = Object.freeze([]);

function leaper(board: Uint8Array, from: number, c: Color, att: number, deltas: readonly Delta[], mode: GenMode, out: Move[]): void {
  const targets = deltas === KNIGHT ? KNIGHT_TO[from] : KING_TO[from];
  for (let i = 0; i < targets.length; i++) {
    const to = targets[i];
    const v = board[to];
    if (!v) { if (mode === 'all') out.push({ from, to, captures: EMPTY_CAPS }); }
    else if (colorOf(v) !== c && canCapture(att, typeOf(v))) out.push({ from, to, captures: [to] });
  }
}

/**
 * Rook, bishop and queen rays — and the seam of the always-on **Leap** (Mud B, `leapUses: 0`): a
 * slider of a Mud:Leap side passes over its **own pawns**, and every other blocker still stops the
 * ray. The paladin jumps friends already (`case L`) and a one-stepper has no ray.
 *
 * Move and capture are the same ray here, so always-on Leap **does** change the attack set:
 * `isAttacked`'s hand-written mirror of this walk carries the same condition, and
 * `crossCheckAttacks()` is what proves the two have not drifted. Counted Leap (the default, 3 uses)
 * is a power move instead (`genPowerMoves`): no king capture, no attack.
 */
function slider(board: Uint8Array, from: number, c: Color, att: number, dirs: readonly Delta[], mode: GenMode, out: Move[]): void {
  const leap = leapAlways(c);
  const start = from * 8 + (dirs === DIAG ? 4 : 0), end = start + dirs.length;
  for (let d = start; d < end; d++) {
    const ray = RAY[d];
    for (let i = 0; i < ray.length; i++) {
      const to = ray[i];
      const v = board[to];
      if (!v) { if (mode === 'all') out.push({ from, to, captures: EMPTY_CAPS }); continue; }
      if (leap && colorOf(v) === c && typeOf(v) === P) continue;
      if (colorOf(v) !== c && canCapture(att, typeOf(v))) out.push({ from, to, captures: [to] });
      break;
    }
  }
}

/**
 * The unfiltered switch behind `genPiece`; see the exported wrapper for the C2 filter. `p` is the
 * piece that moves: the one on `from`, or another type of the same colour for a Mimic card (no case
 * reads `board[from]` again).
 */
function genPieceRaw(board: Uint8Array, from: number, mode: GenMode, out: Move[], p = board[from], beastPaths: BeastPaths = 'paths', filterBeastCaptures = false): void {
  const c = colorOf(p), t = typeOf(p);
  switch (t) {
    case P: {
      const dr = fwd(c), startRank = c === WHITE ? 1 : 6, lastRank = c === WHITE ? 7 : 0;
      // **Darkness** (Shadow B): the pawn's two verbs swap — it steps on the forward diagonals and
      // captures straight ahead — and the double first step is gone. Promotion follows on its own,
      // because `pawnPush()` promotes by rank and both paths call it. The matching branch is the pawn
      // walk in `isAttacked`, which is the only other place that knows where a pawn takes from.
      const dark = powerOf(c) === 'Darkness';
      // Round-8 lab readings: ordinary pawns plus one of the two Darkness verbs. The extra verb never
      // overlaps an ordinary one (a straight capture needs an occupied square, a diagonal step an
      // empty one), so the ordinary moves below simply follow.
      if (dark && (RULES.darknessTakeAhead || RULES.darknessStepDiag)) {
        if (RULES.darknessStepDiag) {
          if (mode === 'all') for (const df of [-1, 1]) {
            const to = step(from, df, dr);
            if (to >= 0 && !board[to]) pawnPush(out, from, to, EMPTY_CAPS, lastRank);
          }
        } else {
          const ahead = step(from, 0, dr);
          if (ahead >= 0 && board[ahead] && colorOf(board[ahead]) !== c && canCapture(p, typeOf(board[ahead])) && !inLight(board, ahead, c ^ 1)) pawnPush(out, from, ahead, [ahead], lastRank);
        }
      } else if (dark) {
        if (mode === 'all') for (const df of [-1, 1]) {
          const to = step(from, df, dr);
          if (to >= 0 && !board[to]) pawnPush(out, from, to, EMPTY_CAPS, lastRank);
        }
        const ahead = step(from, 0, dr);
        if (ahead >= 0 && board[ahead] && colorOf(board[ahead]) !== c && canCapture(p, typeOf(board[ahead])) && !inLight(board, ahead, c ^ 1)) pawnPush(out, from, ahead, [ahead], lastRank);
        // `darknessKeep` (balance lab): the ordinary pawn moves below as well — the two sets never
        // overlap, because one set goes to empty squares where the other takes.
        // `darknessMoves` (balance lab): the ordinary straight steps too, but no diagonal capture.
        if (RULES.darknessMoves && !RULES.darknessKeep && mode === 'all') {
          const s1 = step(from, 0, dr);
          if (s1 >= 0 && !board[s1]) {
            pawnPush(out, from, s1, EMPTY_CAPS, lastRank);
            const s2 = step(from, 0, 2 * dr);
            if ((marchAlways(c) || rank(from) === startRank) && s2 >= 0 && !board[s2]) pawnPush(out, from, s2, EMPTY_CAPS, lastRank);
          }
        }
        if (!RULES.darknessKeep) return;
      }
      if (mode === 'all') {
        const s1 = step(from, 0, dr);
        if (s1 >= 0 && !board[s1]) {
          pawnPush(out, from, s1, EMPTY_CAPS, lastRank);
          // Always-on **March** (Mud A, `marchUses: 0`): the double step from *any* rank, both
          // squares empty. Dropping the home-rank test is the whole power — and it is why the second
          // square goes through `pawnPush()` too: from rank 6 a marching pawn lands on the last rank and
          // must promote. Counted March (the default) is a power move (`genPowerMoves`).
          const s2 = step(from, 0, 2 * dr);
          if ((marchAlways(c) || rank(from) === startRank) && s2 >= 0 && !board[s2]) pawnPush(out, from, s2, EMPTY_CAPS, lastRank);
        }
        if (RULES.marchStep && marchAlways(c)) {
          // These are quiet moves. Leave captures, checks and the March card alone.
          if (RULES.marchStep === 'diagonal') {
            for (const df of [-1, 1]) {
              const to = step(from, df, dr);
              if (to >= 0 && !board[to]) pawnPush(out, from, to, EMPTY_CAPS, lastRank);
            }
          } else {
            const s2 = step(from, 0, 2 * dr);
            if (s2 >= 0 && !board[s2]) {
              if (RULES.marchStep === 'jump' && board[s1]) pawnPush(out, from, s2, EMPTY_CAPS, lastRank);
              if (RULES.marchStep === 'three' && !board[s1]) {
                const s3 = step(from, 0, 3 * dr);
                if (s3 >= 0 && !board[s3]) pawnPush(out, from, s3, EMPTY_CAPS, lastRank);
              }
            }
          }
        }
      }
      // **C4** (`pawnCapitalCapture`, `docs/MATRIX.md` §B.2): a pawn standing in the capital
      // (d4 e4 d5 e5) may also take **straight ahead**. `pawnPush()` is the ordinary advance's own
      // path, so a capture that reached the last rank would promote exactly like a push. The move
      // is generated for `all` and `captures` but never for `attacks`: a straight capture is a
      // move, not a new attack, so `isAttacked` keeps the pawn's ordinary two diagonals (the same
      // deliberate check-detection split as `capitalSanctuary`).
      if (RULES.pawnCapitalCapture && mode !== 'attacks' && !dark && CAPITAL.includes(from)) {
        const ahead = step(from, 0, dr);
        if (ahead >= 0 && board[ahead] && colorOf(board[ahead]) !== c && canCapture(p, typeOf(board[ahead])) && !inLight(board, ahead, c ^ 1)) pawnPush(out, from, ahead, [ahead], lastRank);
      }
      for (const df of [-1, 1]) {
        const to = step(from, df, dr);
        // The real piece byte, not the bare type: `canCapture` reads the attacker's colour off it,
        // which is how Holy Light knows whose king a pawn may not take.
        if (to >= 0 && board[to] && colorOf(board[to]) !== c && canCapture(p, typeOf(board[to])) && !inLight(board, to, c ^ 1)) pawnPush(out, from, to, [to], lastRank);
      }
      return;
    }
    case N: return leaper(board, from, c, p, KNIGHT, mode, out);
    case K: {
      // **Mercy** (Spirit B): 1 or 2 squares in any direction, jumping its own pieces and stopped
      // by enemies (decision 14 — the paladin's shape, capped at 2), capturing nothing but a guard
      // (decision 15). The capture is the ordinary adjacent king capture that `canCapture` has
      // already narrowed to guards (and pawns, `mercyTakesPawns`), so `isAttacked` needs no branch:
      // the two-square reach is move-only and adds no attacked square. `darknessKingStep2` (official
      // since 2026-10-04) gives the Darkness king the same step over an empty square; it keeps its ordinary
      // adjacent capture. Round 17: `darknessKingStepSafe` refuses the step over a square the enemy
      // attacks (the king still on its square; move-only), and `darknessKingStepTakes` lets it end on
      // an enemy and take it, by the adjacent capture's rules (`canCapture` here, the shelters and
      // marks downstream). That take is an attack, mirrored in `isAttacked`; it takes precedence.
      const mercy = powerOf(c) === 'Mercy';
      if (mercy || (RULES.darknessKingStep2 && powerOf(c) === 'Darkness')) {
        const takes = !mercy && RULES.darknessKingStepTakes, safe = !mercy && !takes && RULES.darknessKingStepSafe;
        for (const [df, dr] of DIRS8) {
          const one = step(from, df, dr);
          if (one < 0) continue;
          const v = board[one];
          if (v) {
            // An enemy stops the ray (and is taken if `canCapture` lets the king: a Mercy king takes
            // a guard, and a pawn under `mercyTakesPawns`). A friend is jumped by Mercy, unless
            // `mercyNoJump` (balance lab) makes it stop the ray too; the Darkness king jumps nothing.
            if (colorOf(v) !== c) { if (canCapture(p, typeOf(v))) out.push({ from, to: one, captures: [one] }); continue; }
            if (!mercy || RULES.mercyNoJump) continue;
          } else if (mode === 'all') out.push({ from, to: one, captures: EMPTY_CAPS });
          const two = step(one, df, dr);
          if (two < 0) continue;
          const w = board[two];
          if (!w) { if (mode === 'all' && !(safe && isAttacked(board, one, (c ^ 1) as Color))) out.push({ from, to: two, captures: EMPTY_CAPS }); }
          else if (takes && colorOf(w) !== c && canCapture(p, typeOf(w))) out.push({ from, to: two, captures: [two] });
        }
        return;
      }
      // **Death Touch** (Shadow A): the king takes an adjacent enemy without leaving its square —
      // the archer's rifle shape, `to === from`, which every make/unmake path, `toLan` and even
      // `clickPath` in the HUD already handle. Decision 12: the shot **replaces** the displacement
      // capture, so the steps are move-only. Decision 13: the victim may be defended, because the
      // king never enters its square. `isAttacked` needs nothing — the shot covers exactly the 8
      // squares the king attacked before.
      if (powerOf(c) === 'DeathTouch') {
        for (let d = 0; d < 8; d++) {
          const [df, dr] = DIRS8[d];
          const to = step(from, df, dr);
          if (to < 0) continue;
          const v = board[to];
          if (!v) { if (mode === 'all') out.push({ from, to, captures: EMPTY_CAPS }); }
          else if (colorOf(v) !== c && canCapture(p, typeOf(v))) {
            out.push({ from, to: from, captures: [to] }); // the shot
            // The second reading (`deathTouchMoves`): keep the displacement capture as well.
            if (RULES.deathTouchMoves) out.push({ from, to, captures: [to] });
          }
          // `deathTouchReach` (round 8): the touch also reaches two squares in a straight line, over
          // an empty square; a move-free shot like the adjacent one. `touchReaches` holds the lines it
          // may take and `deathTouchReachPieces` spares pawns (balance lab). Mirrored in `isAttacked`.
          if (RULES.deathTouchReach && !v && touchReaches(df, dr, c)) {
            const two = step(to, df, dr);
            const w = two >= 0 ? board[two] : 0;
            if (w && colorOf(w) !== c && canCapture(p, typeOf(w)) && !(RULES.deathTouchReachPieces && typeOf(w) === P)) out.push({ from, to: from, captures: [two] });
          }
        }
        return;
      }
      return leaper(board, from, c, p, DIRS8, mode, out);
    }
    case G: {
      const n0 = out.length;
      leaper(board, from, c, p, DIRS8, mode, out); // with guardCaptures='none' (or a spent guard) canCapture is false → empty squares only
      // guardStep=2 adds the second square of each ray, and guardDoubleFirst does the same for a guard
      // on its home rank only (`leap` also over an occupied middle square). guardCapitalStep gives the
      // same second square to a guard standing in the capital (C3, docs/MATRIX.md §B.2). All are
      // move-only: a capture stays adjacent, so `isAttacked` does not change with any of them.
      const fromHome = RULES.guardDoubleFirst !== 'off' && rank(from) === (c === WHITE ? 0 : 7);
      const fromCapital = RULES.guardCapitalStep && CAPITAL.includes(from);
      if ((RULES.guardStep === 2 || fromHome || fromCapital) && mode === 'all') for (const [df, dr] of DIRS8) {
        const mid = step(from, df, dr);
        if (mid < 0 || (board[mid] && !(fromHome && RULES.guardDoubleFirst === 'leap'))) continue;
        const to = step(mid, df, dr);
        if (to >= 0 && !board[to]) out.push({ from, to, captures: EMPTY_CAPS });
      }
      // One filter over everything this guard just generated, so no branch above has to know.
      if (RULES.guardNoSecondRank || RULES.guardNoCapital) {
        let kept = n0;
        for (let i = n0; i < out.length; i++) if (guardMayLand(p, out[i].to)) out[kept++] = out[i];
        out.length = kept;
      }
      return;
    }
    case B: return slider(board, from, c, p, DIAG, mode, out);
    case R: return slider(board, from, c, p, ORTHO, mode, out);
    case Q: return slider(board, from, c, p, DIRS8, mode, out);
    case A: {
      // Steps are move-only under every archerMove: the archer never captures by displacement (an
      // orthogonally adjacent enemy is neither a step target nor a shot target), so isAttacked()
      // only needs the shot table.
      const steps = RULES.archerMove === 'any' ? DIRS8 : RULES.archerMove === 'fwdBack' ? VERTICAL : ORTHO;
      if (mode === 'all') for (const [df, dr] of steps) { const to = step(from, df, dr); if (to >= 0 && !board[to]) out.push({ from, to, captures: EMPTY_CAPS }); }
      const block = shotBlock();
      for (const [df, dr] of archerShotsFor(c)) {
        const target = step(from, df, dr);
        if (target >= 0 && board[target] && colorOf(board[target]) !== c && canCapture(A, typeOf(board[target]))
          && !(block && shotRefused(block, df, dr, board[step(from, df >> 1, dr >> 1)]))) out.push({ from, to: from, captures: [target] });
      }
      return;
    }
    case L: {
      // Queen-like rays; jumps over friendly pieces, stopped by enemies; kamikaze on capture.
      for (const [df, dr] of DIRS8) {
        for (let to = step(from, df, dr); to >= 0; to = step(to, df, dr)) {
          const v = board[to];
          if (!v) { if (mode === 'all') out.push({ from, to, captures: EMPTY_CAPS }); continue; }
          if (colorOf(v) === c) { if (RULES.paladinJumpsFriends) continue; break; }
          if (canCapture(L, typeOf(v))) {
            // "The charge" (`paladinReturn`): it comes home, which on the board is the archer's
            // rifle shape — `to === from`, the victim in `captures` — so every make/unmake and the
            // LAN round-trip already handle it. Coming home and dying are the two ways of not
            // staying, so the return wins over `paladinKamikaze`.
            if (RULES.paladinReturn) out.push({ from, to: from, captures: [to] });
            else {
              const m: Move = { from, to, captures: [to] };
              if (RULES.paladinKamikaze === 'always' || (RULES.paladinKamikaze === 'nonPawn' && typeOf(v) !== P)) m.selfRemove = true;
              out.push(m);
            }
          }
          if (RULES.paladinBlockedByEnemies) break;
        }
      }
      return;
    }
    case M: {
      for (const [df, dr] of DIRS8) {
        const to = step(from, df, dr);
        if (to < 0) continue;
        const v = board[to];
        if (!v) { if (mode === 'all') out.push({ from, to, captures: EMPTY_CAPS }); }
        else if (colorOf(v) !== c) {
          if (canCapture(M, typeOf(v))) out.push({ from, to, captures: [to] });
          // Trading places is not a capture, so it adds no attack and `isAttacked` is untouched.
          if (mode === 'all' && RULES.maesterSwapEnemy && typeOf(v) !== K && maySwapTo(v, from)) out.push({ from, to, captures: EMPTY_CAPS, swap: true });
        }
        else if (mode === 'all' && maySwapTo(v, from)) out.push({ from, to, captures: EMPTY_CAPS, swap: true });
      }
      // The second square of each ray, move-only and through an empty square, like `guardStep`.
      if (RULES.maesterStep === 2 && mode === 'all') for (const [df, dr] of DIRS8) {
        const mid = step(from, df, dr);
        if (mid < 0 || board[mid]) continue;
        const to = step(mid, df, dr);
        if (to >= 0 && !board[to]) out.push({ from, to, captures: EMPTY_CAPS });
      }
      if (mode === 'all' && RULES.maesterSwapAny) {
        // The long swap generalised to every friendly piece. The king is not in it: it keeps the
        // `maesterLongSwap` condition below, whatever that condition currently is.
        for (let to = 0; to < 64; to++) {
          const v = board[to];
          if (v && colorOf(v) === c && typeOf(v) !== K && chebyshev(from, to) > 1 && maySwapTo(v, from)) out.push({ from, to, captures: EMPTY_CAPS, swap: true });
        }
      }
      const firstRank = c === WHITE ? 0 : 7;
      const onRank = (s: number): boolean => RULES.maesterKingSwapAnywhere || rank(s) === firstRank;
      if (mode === 'all' && RULES.maesterLongSwap && onRank(from)) {
        const k = findKing(board, c);
        // Chebyshev > 1 is "not already generated above". On one rank that is the old file test.
        if (k >= 0 && onRank(k) && chebyshev(k, from) > 1) out.push({ from, to: k, captures: EMPTY_CAPS, swap: true });
      }
      return;
    }
    case S: {
      const dr = fwd(c);
      const steps = RULES.beastMove === 'any' ? DIRS8 : RULES.beastMove === 'diagFwdBack' ? DIAG : [[0, dr] as Delta];
      if (mode === 'all') for (const [df, ddr] of steps) {
        const f = step(from, df, ddr);
        if (f >= 0 && !board[f]) out.push({ from, to: f, captures: EMPTY_CAPS });
      }
      // `diagForward` (the 2021 concept) and `diagonal` (lab, 2026-09-17) replace the 8-neighbour
      // maul with the two forward diagonals, or all four. Chaining is untouched: a chain just
      // continues on the same directions from each new square.
      const capDirs = beastCaptureDirs(c);
      const limit = mode === 'attacks' || beastPaths === 'single' ? 1 : beastLimit();
      if (limit > 1 && beastPaths === 'successors') {
        for (const move of compactBeastCaptures(board, from, filterBeastCaptures)) out.push(move);
      } else beastChain(board, null, from, from, [], c, capDirs, dr, limit, out);
      return;
    }
    case V: {
      // **Reaver** (lab piece, PIECES-PROPOSED.md #5): a knight that may step one square in any
      // direction onto an empty square as part of the same move after a capture — it keeps the
      // winnings and slips out of the recapture. The step never captures and creates no attack
      // (isAttacked sees only the knight's eight), so the attack mirror needs no new branch here.
      // The step variants are omitted in attack mode only: for attack generation the plain knight
      // captures are the whole story, while capture search needs every legal capture-and-step shape.
      leaper(board, from, c, p, KNIGHT, mode, out);
      if (mode !== 'attacks') {
        const stepDirs = RULES.reaverStep === 'ortho' ? ORTHO : DIRS8;
        for (const [df, dr] of KNIGHT) {
          const victim = step(from, df, dr);
          if (victim < 0) continue;
          const v = board[victim];
          if (!v || colorOf(v) === c || !canCapture(p, typeOf(v))) continue;
          for (const [sf, sr] of stepDirs) {
            const land = step(victim, sf, sr);
            if (land >= 0 && !board[land]) out.push({ from, to: land, captures: [victim] });
          }
        }
      }
      return;
    }
    case T: {
      // A designed piece (`RULES.design`, ticket 16) plays in the Templar's slot: the Templar is paused, so no game needs both.
      if (RULES.design) return genDesigned(board, from, mode, out, RULES.design);
      // **Templar** (lab piece, PIECES-PROPOSED.md #4): a king-step while it stands anywhere, and a
      // full queen while it stands on one of the four capital squares (d4 e4 d5 e5). The switch is
      // a pure function of `from`, so no state exists; `isAttacked` mirrors it exactly (a Templar
      // blocks like any slider and is a queen only from a capital).
      if (CAPITAL.includes(from)) return slider(board, from, c, p, DIRS8, mode, out);
      return leaper(board, from, c, p, DIRS8, mode, out);
    }
    case O: {
      // An ordinary king-step attacker: it may take a king like any king-mover, never a guard
      // (`canCapture` settles both), so `isAttacked` needs nothing but the 8 neighbours.
      leaper(board, from, c, p, DIRS8, mode, out);
      // `ogreStep2` (lab reading, off by default): the second square of each ray through an empty
      // middle square — the same move-only shape as `guardStep: 2` and `maesterStep: 2`, so the
      // `isAttacked` branch above needs no change.
      if (RULES.ogreStep2 && mode === 'all') for (const [df, dr] of DIRS8) {
        const mid = step(from, df, dr);
        if (mid < 0 || board[mid]) continue;
        const to = step(mid, df, dr);
        if (to >= 0 && !board[to]) out.push({ from, to, captures: EMPTY_CAPS });
      }
      if (mode !== 'all') return; // a shove takes nothing, so it is not an attack
      // `ogreHop` (lab reading, off by default): over exactly one adjacent piece — friend, enemy or
      // king, because a hop jumps and displaces nothing — onto the empty square directly beyond.
      // Also move-only, and the landing square has to be empty, so one piece never lands on another.
      if (RULES.ogreHop) for (const [df, dr] of DIRS8) {
        const over = step(from, df, dr);
        if (over < 0 || !board[over]) continue;
        const to = step(over, df, dr);
        if (to >= 0 && !board[to]) out.push({ from, to, captures: EMPTY_CAPS });
      }
      for (const [df, dr] of DIRS8) {
        const s = step(from, df, dr);
        if (s < 0) continue;
        const v = board[s];
        // Friend or enemy, a guard included — that is the point of the piece — but never a king of
        // either colour. The square straight beyond is on the board and empty, and a guard may land there.
        if (!v || typeOf(v) === K) continue;
        const to = step(s, df, dr);
        if (to < 0 || board[to] || !guardMayLand(v, to)) continue;
        // As Strike, Flight and Curse: no pawn goes to rank 1 or 8, where it would not promote.
        if (typeOf(v) === P && (rank(to) === 0 || rank(to) === 7)) continue;
        out.push({ from, to: RULES.ogreMode === 'push' ? s : from, captures: EMPTY_CAPS, shove: { from: s, to } });
      }
      return;
    }
    case C: {
      // Rook lines, move-only: the Catapult never captures by displacement.
      if (mode === 'all') for (const [df, dr] of ORTHO) {
        for (let to = step(from, df, dr); to >= 0 && !board[to]; to = step(to, df, dr)) out.push({ from, to, captures: EMPTY_CAPS });
      }
      // The lob: the first piece on the ray is the screen and must be an **enemy** (a friendly
      // screen is no shot at all), and the first piece beyond it, at any distance, is the target.
      for (const [df, dr] of ORTHO) {
        let screen = step(from, df, dr);
        while (screen >= 0 && !board[screen]) screen = step(screen, df, dr);
        if (screen < 0 || colorOf(board[screen]) === c) continue;
        let target = step(screen, df, dr);
        while (target >= 0 && !board[target]) target = step(target, df, dr);
        if (target < 0) continue;
        const v = board[target];
        if (colorOf(v) === c || !canCapture(p, typeOf(v))) continue;
        out.push({ from, to: RULES.catapultCapture === 'land' ? target : from, captures: [target] });
      }
      return;
    }
  }
}

/**
 * Pseudo-legal moves for the piece on `from` (king safety is not checked here).
 *
 * **C2** (`capitalSanctuary`, `docs/MATRIX.md` §B.2): when on, a capture whose **victim** stands on
 * a capital square (d4 e4 d5 e5) is dropped. The filter lives here, the one function every
 * generator — `pseudoMoves`, `legalMoves` and the search's own `genLegal` — reaches the board
 * through, so the search plays exactly the rule the engine states and no capture push site has to
 * know about it. The test reads `m.captures`, not `m.to`: an archer shot, a catapult `stay` lob and
 * a Death Touch capture all keep `to === from`, and a beast chain lists every victim, so a chain
 * that would swallow a capital piece loses that extension while the shorter chain that stops before
 * it stays.
 *
 * **C5** (`capitalNoCapture`, §B.2): the mirror — when on, a move whose **mover** stands on a
 * capital square (`CAPITAL.includes(from)`) and that removes anything (`captures.length > 0`) is
 * dropped. The quiet moves of the same piece are untouched, and the two rules compose: the C2 loop
 * looks at victims, the C5 loop at the mover, and each drops only the moves it names. The C5 filter
 * needs no per-piece knowledge, so it catches displacement captures, archer shots, catapult lobs,
 * Death Touch shots, paladin charges and beast chains alike.
 *
 * `mode: 'attacks'` is deliberately left unfiltered under both rules: that is the generator
 * `isAttacked` is cross-checked against, and check/mate detection stays standard chess. Under C2 a
 * king standing in the capital can be checked and mated but never captured (no generator offers
 * the move). Under C5 a capital piece cannot capture, so it cannot *deliver* a capture — but
 * `isAttacked` is unchanged, so the same piece still counts as attacking every square it would
 * take on, and a king can therefore be checked and even mated by a piece that can never take it.
 * Detection over-reports the threat instead of missing it: deliberately conservative, and the lab
 * measures whether the inconsistency matters.
 *
 * **`ogreShoveFriends`** (2026-09-17, lab): a third single-seam filter, over an Ogre's shoves (a
 * design's push is not an Ogre's). The move itself names the victim (`shove.from`). `enemies` keeps enemy victims only, `friends` keeps friendly ones; a
 * king is excluded upstream under every value. Shoves are not attacks, so `isAttacked` never reads
 * this field.
 */
export function genPiece(board: Uint8Array, from: number, mode: GenMode, out: Move[], beastPaths: BeastPaths = 'paths'): void {
  const n0 = out.length;
  const compactBeast = beastPaths === 'successors' && beastLimit() > 1 && mode !== 'attacks' && typeOf(board[from]) === S;
  genPieceRaw(board, from, mode, out, board[from], beastPaths, compactBeast);
  if (compactBeast) return; // The capture filters already act on each link.
  // The shelters cover every mode: `isAttacked` mirrors them, so the attack sets stay equal.
  if (shelters()) dropSheltered(board, out, n0);
  if (mode === 'attacks') return; // check/mate detection stays standard: see the C2/C5 notes above
  const noTakes = RULES.capitalNoCapture && CAPITAL.includes(from);
  const limitShove = RULES.ogreShoveFriends !== 'both' && typeOf(board[from]) === O;
  if (!RULES.capitalSanctuary && !noTakes && !limitShove) return;
  const mover = colorOf(board[from]);
  let kept = n0;
  moves: for (let i = n0; i < out.length; i++) {
    const m = out[i];
    if (noTakes && m.captures.length) continue;
    if (RULES.capitalSanctuary) for (const sq of m.captures) if (CAPITAL.includes(sq)) continue moves;
    if (limitShove && m.shove && (colorOf(board[m.shove.from]) === mover) !== (RULES.ogreShoveFriends === 'friends')) continue;
    out[kept++] = m;
  }
  out.length = kept;
}

/**
 * The byte a mover leaves on its landing square: a promotion, or a guard that has just spent its
 * one lifetime capture. `src/ai/search.ts` applies the same function on its scratch board, so the
 * two make/unmake paths cannot drift apart.
 */
export function landed(mover: number, m: Move): number {
  if (m.power === 'giftring') return mover ^ 16; // change colour only, including for a spent Guard
  if (m.promo) return piece(m.promo, colorOf(mover));
  if (RULES.guardCaptureLimit && m.captures.length > 0 && typeOf(mover) === G) return mover | SPENT;
  // A design remembers its first take when a rule reads it ("after its first capture", "takes for the first time").
  if (RULES.design && m.captures.length > 0 && typeOf(mover) === T && RULES.design.rules.some(r => r.when.on === 'afterFirstCapture' || r.when.on === 'firstTake')) return mover | SPENT;
  return mover;
}

/**
 * Sacrifice's reserve after `m`: every piece it removes joins its owner's count, a paladin that
 * removes itself joins its own side's, and a piece Sacrifice or Salvation returns leaves it. Read `board`
 * *before* the move's writes.
 */
function loseInto(lost: readonly number[] | undefined, board: Uint8Array, m: Move, mover: number): number[] {
  const out = lost ? [...lost] : new Array<number>(32).fill(0);
  for (const s of m.captures) { const v = board[s]; out[colorOf(v) * 16 + typeOf(v)]++; }
  if (m.selfRemove) out[colorOf(mover) * 16 + typeOf(mover)]++;
  if (m.power === 'sacrifice' && m.promo) out[colorOf(mover) * 16 + m.promo]--;
  if (m.power === 'salvation' && m.drop) out[colorOf(mover) * 16 + m.drop]--;
  return out;
}

/**
 * Where the piece on `s` stands after `m`, a move that changes squares; -1 when `m` takes it or it
 * leaves the board. A mark holds a piece, not a square, so `makeMove` and the search move it with this.
 */
export function followSq(m: Move, s: number): number {
  if (m.captures.includes(s)) return -1;
  if (m.shove?.from === s) return m.shove.to;
  if (m.pushes) return m.pushes.find(p => p.from === s)?.to ?? s;
  if (m.castle?.from === s) return m.castle.to;
  if (s === m.from) return m.selfRemove ? -1 : m.to;
  return m.swap && s === m.to ? m.from : s;
}

// The gift is the first Freeze mark. Record its neighbours now, before the giver moves.
export function giftNeighbours(board: Uint8Array, sq: number): number[] | undefined {
  const ring: number[] = [];
  for (let d = 0; d < 8; d++) {
    const s = NEIGHBOUR[sq * 8 + d];
    if (s >= 0 && board[s] && colorOf(board[s]) === colorOf(board[sq]) && typeOf(board[s]) !== K) ring.push(s);
  }
  return ring.length ? ring.sort((a, b) => a - b) : undefined;
}

/** Capturing the gift leaves the other pieces frozen. Keep one as the primary mark. */
export function followRing(m: Move, sq: number, ring: readonly number[]): Mark | undefined {
  const head = followSq(m, sq);
  const rest = ring.map(s => followSq(m, s)).filter(s => s >= 0).sort((a, b) => a - b);
  const first = head < 0 ? rest.shift() : head;
  return first === undefined ? undefined : rest.length ? { sq: first, ring: rest } : { sq: first };
}

export function isBeast(p: number): boolean {
  const type = typeOf(p);
  return type === S || type === T && !!RULES.design?.rules.some(r => r.does.a === 'chain' && r.does.beast);
}

export function beastRunAfter(board: Uint8Array, m: Move, run: Position['beastRun']): Position['beastRun'] {
  if (!RULES.beastChainMax) return;
  if (m.captures.length && !m.selfRemove && isBeast(board[m.from])) {
    return { sq: m.to, count: (run?.sq === m.from ? run.count : 0) + m.captures.length };
  }
  if (!run || isStill(m)) return run;
  if (m.power === 'giftring' && m.from === run.sq) return;
  const sq = followSq(m, run.sq);
  if (sq >= 0) return { sq, count: run.count };
}

export function filterBeastRun(run: NonNullable<Position['beastRun']>, moves: Move[]): void {
  if (!RULES.beastChainMax) return;
  const remaining = Math.max(0, RULES.beastChainMax - run.count);
  let n = 0;
  for (const m of moves) if (m.from !== run.sq || m.captures.length <= remaining) moves[n++] = m;
  moves.length = n;
}

/** The count of the 50-move rule after `m` from `hm`: a reset, or one more action; a free action does not count. */
export function nextHalfmove(board: Uint8Array, m: Move, hm: number): number {
  return resetsHalfmove(board, m) ? 0 : (isFreeMark(m) || m.power === 'growthb') ? hm : hm + 1;
}

/** Test on the board before the move. A pawn that enters by a drop does not reset the count. */
export function resetsHalfmove(board: Uint8Array, m: Move): boolean {
  if (isStill(m) || m.power === 'giftring') return false;
  if (m.captures.length || (m.shove && typeOf(board[m.shove.from]) === P)) return true;
  if (m.pushes) return m.pushes.some(p => typeOf(board[p.from]) === P);
  return !m.drop && (typeOf(board[m.from]) === P || (m.swap === true && typeOf(board[m.to]) === P));
}

/** Write a moving action onto an owned board. Legality records the squares to restore from its input. */
function writeMoveBoard(board: Uint8Array, m: Move, mover: number, touched?: number[]): void {
  const other = board[m.to];
  for (const s of m.captures) { if (touched) touched.push(s); board[s] = 0; }
  if (m.shove) {
    const {from, to} = m.shove;
    if (touched) touched.push(from, to);
    board[to] = board[from]; board[from] = 0;
  }
  if (m.pushes) {
    for (const {from, to} of m.pushes) {
      if (touched) touched.push(from, to);
      board[to] = board[from]; board[from] = 0;
    }
  } else {
    if (touched) touched.push(m.from, m.to);
    board[m.from] = m.swap ? other : 0;
    board[m.to] = m.selfRemove ? 0 : landed(mover, m);
    if (m.drop2 !== undefined) { if (touched) touched.push(m.drop2); board[m.drop2] = mover; }
    if (m.castle) {
      const {from, to} = m.castle;
      if (touched) touched.push(from, to);
      board[to] = board[from]; board[from] = 0;
    }
  }
}

export function makeMove(pos: Position, m: Move): Position {
  const c = pos.turn, board = new Uint8Array(pos.board);
  const still = isStill(m), mover = moverOf(board, m, c);
  let lost = pos.lost;
  if (!still) {
    if (keepsLost()) lost = loseInto(lost, board, m, mover);
    writeMoveBoard(board, m, mover);
  }
  const halfmove = nextHalfmove(pos.board, m, pos.halfmove);
  // The turn holds on the first of Black's two opening moves under `secondPlayerDoubleFirstTurn` (`doubleFirstPending`; `doubled`
  // then lasts while Black still moves at full move 1), after the first move of a Haste or a Rage, after a free mark and after a GrowthB.
  const isMark = isMarkTag(m.power), pending = doubleFirstPending(pos);
  const freeAction = holdsTurn(m), hold = pending || freeAction;
  const next: Position = { board, turn: (hold ? c : c ^ 1) as Color, halfmove, ply: pos.ply + 1, move: moveNumber(pos) + (!hold && c === BLACK ? 1 : 0) };
  if (hold) {
    const run = beastRunAfter(pos.board, m, pos.beastRun);
    if (run) next.beastRun = run;
  }
  if (RULES.secondPlayerDoubleFirstTurn && c === BLACK && hold && (pos.doubled || (pending && !freeAction))) next.doubled = true;
  let used = pos.used;
  const drawnBefore = pos.drawn?.[c] ?? 0;
  if (m.power) {
    const u: [number, number] = [used?.[0] ?? 0, used?.[1] ?? 0];
    u[c] = spend(c, u[c], m.power, drawnBefore, m.via);
    used = u;
  }
  if (used && (used[0] || used[1])) next.used = used;
  // The opponent's mark binds the mover: a move that passes the turn uses up one of its turns (a
  // Haste's first move and a free mark do not). The mover's own mark lasts through its own moves; a
  // new mark replaces only the mover's own slot. While a Rescue may renew it (`lapsing`), a mark
  // that ends stays one more turn as `left: 0`, binding nothing, and goes when its side's turn ends.
  // A mark follows its piece, also on the marking side's move after a free mark.
  const marks: [Mark | undefined, Mark | undefined] = [pos.marks?.[0], pos.marks?.[1]];
  if (!still) for (let by = 0; by < 2; by++) {
    const k = marks[by];
    if (!k) continue;
    if (k.ring) {
      const nextMark = followRing(m, k.sq, k.ring);
      const { ring: _, ...base } = k;
      marks[by] = nextMark && { ...base, ...nextMark };
      continue;
    }
    const s = followSq(m, k.sq);
    if (s !== k.sq) marks[by] = s < 0 ? undefined : { ...k, sq: s };
  }
  const o = (c ^ 1) as Color, theirs = marks[o], mine = marks[c];
  if (theirs && !hold) {
    const left = (theirs.left ?? 1) - 1, { left: _, ...rest } = theirs;
    marks[o] = left > 1 ? { ...rest, left } : left === 1 ? rest : left === 0 && lapsing() ? { ...rest, left: 0 } : undefined;
  }
  if (mine?.left === 0 && !hold) marks[c] = undefined;
  if (isMark) {
    if (m.power === 'rescue') {
      // One more turn: an ended mark binds the opponent's next turn again, a live one a turn longer.
      const { left = 1, ...rest } = mine!, more = left === 0 ? 1 : left + 1;
      marks[c] = more > 1 ? { ...rest, left: more } : rest;
    } else {
      const ward = (m.power === 'ward' || m.power === 'firewall') && handOf(c).length > 0;
      marks[c] = { sq: m.to, ...(RULES.markTurns > 1 ? { left: RULES.markTurns } : {}), ...(ward ? { ward: true } : {}), ...(m.power === 'firewall' ? { all: true } : {}) };
    }
    if (RULES.markFree) next.free = true;
  }
  if (m.power === 'giftring') {
    const ring = giftNeighbours(board, m.to);
    marks[c] = ring ? { sq: m.to, ring } : { sq: m.to };
    next.free = true;
  }
  if (m.power === 'growthb') next.free = true;
  if (marks[0] || marks[1]) next.marks = marks;
  if (m.power === 'haste' || m.power === 'rage' || m.power === 'rageb' || m.power === 'rally') next.haste = m.to;
  if (m.power === 'rage' || m.power === 'rageb' || m.power === 'rally') next.rage = m.power === 'rage' ? 1 : m.power === 'rageb' ? 2 : 3;
  if (m.power === 'growth' || m.power === 'growthb') { const d: [number, number] = [pos.drawn?.[0] ?? 0, pos.drawn?.[1] ?? 0]; d[c]++; next.drawn = d; }
  else if (pos.drawn) next.drawn = pos.drawn;
  // Mirror: the card each side played last, as the card it played as.
  let last = pos.last;
  if (m.power && handOf(c).length && tracksLast()) { const l: [CardName | undefined, CardName | undefined] = [last?.[0], last?.[1]]; l[c] = TAG_POWER[m.power]; last = l; }
  if (last) next.last = last;
  if (lost) next.lost = lost;
  let waiting = pos.waiting;
  if (m.drop && !m.power && waiting) { const w: [number, number] = [waiting[0], waiting[1]]; w[c]--; waiting = w; }
  if (waiting && (waiting[0] || waiting[1])) next.waiting = waiting;
  if (pos.castle) { const r = rightsAfter(pos.castle, m); if (r) next.castle = r; }
  // A still move that holds the turn (a free mark) keeps the right for the move that follows it.
  if (RULES.classicChess) { const e = m.power === 'giftring' ? epAfterGift(board, pos.ep ?? -1) : !still ? epAfter(board, m, c) : hold ? pos.ep ?? -1 : -1; if (e >= 0) next.ep = e; }
  return next;
}

/** `Rules.secondPlayerDoubleFirstTurn`: Black is to move at full move 1 and has not begun its two opening moves (no `Position.doubled`). */
export const doubleFirstPending = (pos: Position): boolean => RULES.secondPlayerDoubleFirstTurn && pos.turn === BLACK && moveNumber(pos) === 1 && !pos.doubled;
/**
 * Whose move ply `i` is (0-based: `i` = 0 is White's first move, and `GameRecord.moves[i]`), by ply parity: a reader of stored records.
 *
 * `secondPlayerDoubleFirstTurn` hands Black plies 1 **and** 2 of a line with no held turn, so from ply 2 on the parity is
 * shifted by one for the rest of the game. Plain `i % 2` is inverted under that rule, which is how `killerMove` and `interest`
 * came out invalid in the two `dt-*` experiments (LESSONS.md 2026-09-14). `makeMove` decides the turn from the position
 * instead (`holdsTurn`, `doubleFirstPending`), so a line with a held turn (a Haste, a free mark) breaks this parity guess.
 *
 * `rules` defaults to the live rule set. A reader of *stored* games passes that run's rules instead: the per-game stamp
 * (`Stamp` in src/sim/run.ts), else the run summary, else `{}`. `{}` is safe as a last resort because a rule diff omits every
 * rule sitting at its default, so an absent key already means "the default".
 */
export function moverAt(ply: number, rules: Partial<Rules> = RULES): Color {
  return ((rules.secondPlayerDoubleFirstTurn && ply >= 2 ? ply - 1 : ply) & 1) as Color;
}

/**
 * Is `target` attacked by colour `by`? Reverse lookup from the target square (fast path for check tests).
 * Cross-checked against genPiece('attacks') in rules.test.ts — keep both in sync when adding pieces.
 */
/** A beast of colour `by` standing `(df, dr)` from the target: does it capture the target? */
function beastTakesFrom(df: number, dr: number, by: Color): boolean {
  // The beast captures at (-df, -dr) from itself. `diagForward` = the two forward diagonals only;
  // `diagonal` = all four diagonals, colour-independent; otherwise every neighbour but straight
  // ahead (the blind spot `beastCaptureForward` removes).
  if (RULES.beastCapture === 'diagForward') return df !== 0 && dr === -fwd(by);
  if (RULES.beastCapture === 'diagonal') return df !== 0 && dr !== 0;
  return RULES.beastCaptureForward || !(df === 0 && dr === -fwd(by));
}

/**
 * May the two-square Death Touch of a king of colour `c` go along `(df, dr)`, seen from the king?
 * `deathTouchReachOrtho` drops the diagonals; the balance-lab trims drop every line toward its own
 * back rank (`deathTouchReachNoBack`) or every line but straight forward and back
 * (`deathTouchReachForwardBack`). The shot in `case K` and `isAttacked` share it.
 */
function touchReaches(df: number, dr: number, c: Color): boolean {
  if (RULES.deathTouchReachOrtho && df !== 0 && dr !== 0) return false;
  if (RULES.deathTouchReachNoBack && dr === -fwd(c)) return false;
  return !RULES.deathTouchReachForwardBack || df === 0;
}

/** Is the piece on `s` of colour `by` and type `t`, and may it take a `victim` (0 = an empty target)? */
function hits(board: Uint8Array, s: number, t: PieceType, by: Color, victim: number): boolean {
  const p = board[s];
  return p !== 0 && colorOf(p) === by && typeOf(p) === t && (victim === 0 || canCapture(p, victim as PieceType));
}

/**
 * Board geometry for `isAttacked`, computed once: the knight squares of each square, its eight
 * neighbours by direction (-1 off the board), and the squares of each of its eight rays, outward.
 * Indexed `s * 8 + d` with `d` the index into `DIRS8`.
 */
const KNIGHT_TO: Int8Array[] = Array.from({ length: 64 }, (_, s) => Int8Array.from(KNIGHT.map(([df, dr]) => step(s, df, dr)).filter(t => t >= 0)));
const KING_TO: Int8Array[] = Array.from({ length: 64 }, (_, s) => Int8Array.from(DIRS8.map(([df, dr]) => step(s, df, dr)).filter(t => t >= 0)));
const NEIGHBOUR = Int8Array.from({ length: 64 * 8 }, (_, i) => step(i >> 3, DIRS8[i & 7][0], DIRS8[i & 7][1]));
const RAY: Int8Array[] = Array.from({ length: 64 * 8 }, (_, i) => {
  const [df, dr] = DIRS8[i & 7], out: number[] = [];
  for (let t = step(i >> 3, df, dr); t >= 0; t = step(t, df, dr)) out.push(t);
  return Int8Array.from(out);
});

/** The ray bit from each king square to each square on that line. */
export const KING_RAY = new Uint8Array(64 * 64);
for (let king = 0; king < 64; king++) {
  for (let direction = 0; direction < 8; direction++) {
    for (const square of RAY[king * 8 + direction]) KING_RAY[king * 64 + square] = 1 << direction;
  }
}

/**
 * Does a pawn of `by` take `target`? It stands on one of the two squares diagonally behind it — or,
 * under **Darkness**, on the single square straight behind it (the mirror of `case P`).
 * `darknessKeep` keeps both.
 */
function pawnTakes(board: Uint8Array, target: number, by: Color, victim: number): boolean {
  const back = -fwd(by), dark = powerOf(by) === 'Darkness';
  if (dark && !RULES.darknessStepDiag) { const s = step(target, 0, back); if (s >= 0 && hits(board, s, P, by, victim)) return true; }
  if (!dark || RULES.darknessKeep || RULES.darknessTakeAhead || RULES.darknessStepDiag) {
    const s1 = step(target, -1, back), s2 = step(target, 1, back);
    if ((s1 >= 0 && hits(board, s1, P, by, victim)) || (s2 >= 0 && hits(board, s2, P, by, victim))) return true;
  }
  return false;
}

export function isAttacked(board: Uint8Array, target: number, by: Color, lobber = -1): boolean {
  const shelter = shelters() ? sheltered(board, target) : 0;
  if (shelter === 2) return false;
  const victim = board[target] ? typeOf(board[target]) : 0;
  // A design that only a king may take here: the king's own attacks are the whole answer.
  if (shelter === 4) { const k = findKing(board, by), out: Move[] = []; if (k >= 0) genPieceRaw(board, k, 'attacks', out); return out.some(m => m.captures[0] === target); }
  // A shelter only a pawn may break: the pawn walk is the whole answer.
  if (shelter === 3) return pawnTakes(board, target, by, victim);
  // `isAttacked` is the hottest function in the project, so it creates no closure per call (the
  // simulator runs under tsx, whose name-keeping wraps every closure it creates), walks precomputed
  // geometry, and looks for a catapult only when a lob is geometrically possible (-1 = not yet).
  const kn = KNIGHT_TO[target];
  for (let i = 0; i < kn.length; i++) if (hits(board, kn[i], N, by, victim) || hits(board, kn[i], V, by, victim)) return true;
  for (let d = 0; d < 8; d++) {
    const s = NEIGHBOUR[target * 8 + d];
    if (s < 0) continue;
    const p = board[s];
    if (!p || colorOf(p) !== by) continue;
    // `hits` answers "can this piece take a king here" through `canCapture`, but an empty target
    // short-circuits it, so the no-capture Ogre is gated explicitly — the same shape the guard's
    // `guardCaptures` gate uses. `crossCheckAttacks` fails without it.
    if (hits(board, s, K, by, victim) || hits(board, s, M, by, victim) || (!RULES.ogreNoCapture && hits(board, s, O, by, victim)) || (!RULES.design && hits(board, s, T, by, victim)) || (RULES.guardCaptures !== 'none' && hits(board, s, G, by, victim) && guardMayLand(p, target))) return true;
    if (hits(board, s, S, by, victim) && beastTakesFrom(DIRS8[d][0], DIRS8[d][1], by)) return true;
  }
  // `deathTouchReach` (round 8): a Death Touch king two squares away in a straight line, over an
  // empty square (the mirror of its shot in `case K`). The king on `s2` touches back along -DIRS8[d];
  // an empty target stays attacked under `deathTouchReachPieces`, as `hits` treats every empty one.
  // `darknessKingStepTakes` (round 17) is the same shape on all 8 lines: the Darkness king's take.
  const touch = RULES.deathTouchReach && powerOf(by) === 'DeathTouch' && !(RULES.deathTouchReachPieces && victim === P);
  const darkTake = RULES.darknessKingStepTakes && RULES.darknessKingStep2 && powerOf(by) === 'Darkness';
  if (touch || darkTake) for (let d = 0; d < (touch && RULES.deathTouchReachOrtho ? 4 : 8); d++) {
    const s = NEIGHBOUR[target * 8 + d];
    if (s < 0 || board[s]) continue;
    const s2 = NEIGHBOUR[s * 8 + d];
    if (s2 >= 0 && hits(board, s2, K, by, victim) && (darkTake || touchReaches(-DIRS8[d][0], -DIRS8[d][1], by))) return true;
  }
  // A piece in a Holy Light king's aura is out of every pawn's reach.
  if (shelter === 0 && !inLight(board, target, by ^ 1) && pawnTakes(board, target, by, victim)) return true;
  // Walk the shot deltas *negated*: an archer that shoots (df, dr) sits at (-df, -dr) from its
  // target. The symmetric sets do not care; `forward3` does. Under `plusDiagFwd2Clear` and the
  // `overShots` sets a shot looks at the square between as in `case A`: (-df/2, -dr/2) from the target.
  const shots = archerShotsFor(by), block = shotBlock();
  for (let i = 0; i < shots.length; i++) {
    const df = shots[i][0], dr = shots[i][1], s = step(target, -df, -dr);
    if (s >= 0 && hits(board, s, A, by, victim) && !(block && shotRefused(block, df, dr, board[step(target, -df >> 1, -dr >> 1)]))) return true;
  }
  return attackedOnRays(board, target, by, 255, victim, lobber) || (RULES.design !== null && designHits(board, target, by));
}

/** A fixed king can gain a ray attack only on a line that already contains an attacker. */
export function possibleKingAttackRays(board: Uint8Array, target: number, by: Color): number {
  let directions = 0;
  for (let i = 0; i < 8; i++) {
    const ray = RAY[target * 8 + i], slider = i < 4 ? R : B;
    for (let j = 0; j < ray.length; j++) {
      const sq = ray[j], p = board[sq];
      if (!p || colorOf(p) !== by) continue;
      const t = typeOf(p);
      if ((t === slider || t === Q || t === L || (t === T && CAPITAL.includes(sq)) ||
           (t === C && i < 4 && j > 0)) && canCapture(p, K)) {
        directions |= 1 << i;
        break;
      }
    }
  }
  return directions;
}

/**
 * Test the indicated directions using the same ray rules as `isAttacked`. `lobber` is what the caller
 * knows about a catapult of `by`: -1 nothing (the walk looks for one when it needs to), 0 none stands
 * on the board, 1 one does. A wrong 0 hides a lob, so a caller gives 0 only from a proof.
 */
export function attackedOnRays(board: Uint8Array, target: number, by: Color, directions: number, victim: number, lobber = -1): boolean {
  for (let i = 0; i < 8; i++) {
    if (!(directions & (1 << i))) continue;
    const ray = RAY[target * 8 + i];
    const sliderType = i < 4 ? R : B;
    // A `by`-coloured piece in the way blocks sliders; whether it blocks a paladin is a rule, so
    // the two get their own flags (they differ under `paladinJumpsFriends: false`).
    let blockedForSliders = false, blockedForPaladin = false, first = true;
    for (let j = 0; j < ray.length; j++) {
      const s = ray[j], p = board[s];
      if (!p) continue;
      const isFirst = first;
      first = false;
      if (colorOf(p) !== by) {
        // A catapult lobs over exactly one screen, the screen is the first piece on the ray, and it
        // must not belong to the shooter — so the walk the sliders already make *is* the walk the
        // lob needs, and only the leg past the screen is new work. That is why the lob lives inside
        // this loop instead of walking four rays of its own.
        if (i < 4 && isFirst && (lobber < 0 ? (lobber = squareOf(board, piece(C, by)) >= 0 ? 1 : 0) : lobber)) {
          for (let jj = j + 1; jj < ray.length; jj++) {
            if (!board[ray[jj]]) continue;
            if (hits(board, ray[jj], C, by, victim)) return true;
            break;
          }
        }
        // An enemy of `by` stops everything, unless paladins jump enemies too: then keep looking
        // for a paladin further along the ray (sliders stay blocked; an enemy it jumps over is
        // not in its way, whatever `paladinJumpsFriends` says about its own side).
        if (RULES.paladinBlockedByEnemies) break;
        blockedForSliders = true;
        continue;
      }
      const t = typeOf(p);
      if (!blockedForSliders && (t === sliderType || t === Q || (t === T && !RULES.design && CAPITAL.includes(s))) && (victim === 0 || canCapture(p, victim as PieceType))) return true;
      if (!blockedForPaladin && t === L && (victim === 0 || canCapture(p, victim as PieceType))) return true;
      // Always-on **Leap** (Mud B): an own pawn does not stop a `by` slider, which is the mirror of
      // the `continue` in `slider()`. The paladin is untouched — it jumps friends already. Counted
      // Leap adds no attack (a power move never takes a king).
      if (!(t === P && leapAlways(by))) blockedForSliders = true;
      if (!RULES.paladinJumpsFriends) blockedForPaladin = true;
    }
  }
  return false;
}

/**
 * Does a design of `by` take on `target`? A forward test: its Whens read the board, so no reverse walk mirrors it.
 * An empty target counts as a king there (the Darkness king's safe step and the threat marks ask that).
 */
function designHits(board: Uint8Array, target: number, by: Color): boolean {
  const v = board[target], out: Move[] = [];
  if (!v) board[target] = piece(K, (by ^ 1) as Color);
  for (let s = 0; s < 64; s++) if ((board[s] & 31) === piece(T, by)) genDesigned(board, s, 'attacks', out, RULES.design!);
  board[target] = v;
  return out.some(m => m.captures[0] === target);
}

export function inCheck(pos: Position, c: Color = pos.turn): boolean {
  const k = findKing(pos.board, c);
  return k >= 0 && isAttacked(pos.board, k, (c ^ 1) as Color);
}

/**
 * The spendable king powers' moves for side `c` (docs/RULES.md §4), appended to `out` while the
 * side has a use left. `out[n0..n1)` must hold the side's ordinary moves: Haste is those moves
 * again, tagged. `src/ai/search.ts` calls this too, so the engine and the search cannot drift.
 * Legality (own king safe) is the caller's filter, like every other move; a Freeze or Ice Wall
 * changes no square, so it can never answer a check.
 */
/**
 * Card mode: what side `c`'s cards read off the position besides the board. `drawn`: cards it has
 * drawn (`Position.drawn`); `last`: the card the opponent played last (`Position.last`), a Mirror's;
 * `rescue`: the square of the side's own mark, live or just ended (`Position.marks`), a Rescue's, or -1.
 */
export interface CardCtx { drawn: number; last: CardName | undefined; rescue: number; /** The full-move number (`Rules.fromMove`). */ move: number }
/** The card state of side `c` in `pos` (`CardCtx`). */
export const cardCtx = (pos: Position, c: Color): CardCtx => ({ drawn: pos.drawn?.[c] ?? 0, last: pos.last?.[c ^ 1], rescue: pos.marks?.[c]?.sq ?? -1, move: moveNumber(pos) });
const NO_CTX: CardCtx = { drawn: 0, last: undefined, rescue: -1, move: Infinity };

/**
 * Can a move of this power take a piece and end the turn? Strike takes only under `strikeCaptures`. A
 * Haste or a Rage takes too, but the same side moves again, so it is not in this list.
 * `genPowerMoves` with `takersOnly` lists the moves of these powers alone (the search's capture search).
 */
export const takesAsTurn = (p: CardName | ''): boolean =>
  p === 'Burn' || p === 'FireStarter' || p === 'Vault' || p === 'Leap' || p === 'Control' || (p === 'Strike' && RULES.strikeCaptures);

export function genPowerMoves(board: Uint8Array, c: Color, used: number, lost: ArrayLike<number> | undefined, out: Move[], n0: number, n1: number, ctx: CardCtx = NO_CTX, beastPaths: BeastPaths = 'paths', takersOnly = false): void {
  if (!canSpend(c, used, ctx.drawn)) return;
  const start = out.length;
  const hand = handOf(c);
  const wanted = (p: CardName | ''): boolean => !takersOnly || takesAsTurn(p);
  if (!hand.length) { const p = powerOf(c); if (p && ready(p, ctx.move) && wanted(p)) genPowerMovesRaw(p, board, c, lost, out, n0, n1, ctx, beastPaths, takersOnly); }
  // Card mode: each unplayed card's moves, once per power (a second copy offers the same moves).
  else {
    const n = heldCount(c, ctx.drawn);
    for (let k = 0; k < n; k++) {
      const p = cardAt(c, k);
      if (used >> k & 1 || !firstCopy(c, used, k) || !ready(p, ctx.move)) continue;
      // Mirror: the card the opponent played last (never a Mirror: it records what a Mirror played as).
      if (p === 'Mirror') { if (ctx.last && wanted(ctx.last)) genCopy(ctx.last, 'mirror', board, c, lost, out, n0, n1, ctx, beastPaths, takersOnly); }
      // MirrorB: another unplayed card of the hand, once per card; that card stays. Not a Mirror.
      else if (p === 'MirrorB') {
        for (let j = 0; j < n; j++) {
          const q = cardAt(c, j);
          if (!(used >> j & 1) && q !== 'Mirror' && q !== 'MirrorB' && firstCopy(c, used, j) && wanted(q)) genCopy(q, 'mirrorb', board, c, lost, out, n0, n1, ctx, beastPaths, takersOnly);
        }
      } else if (wanted(p)) genPowerMovesRaw(p, board, c, lost, out, n0, n1, ctx, beastPaths, takersOnly);
    }
  }
  // A power capture (Strike, a counted Leap, a Vault) spares a sheltered piece like any other capture.
  if (shelters()) dropSheltered(board, out, start);
  // ... and obeys the capital lab rules (C2/C5) as genPiece's captures do.
  if (RULES.capitalSanctuary || RULES.capitalNoCapture) {
    let n = start;
    for (let i = start; i < out.length; i++) {
      const m = out[i];
      const barred = m.captures.length > 0 && ((RULES.capitalSanctuary && m.captures.some(v => CAPITAL.includes(v))) || (RULES.capitalNoCapture && CAPITAL.includes(m.from)));
      if (!barred) out[n++] = m;
    }
    out.length = n;
  }
}

/** Scratch for the Mimic and Vault cards: a borrowed type's moves, and the squares a piece reaches by its own moves. */
const BORROWED: Move[] = [];
const REACH = new Uint8Array(64);
/** Ordinary effects Strike could repeat, by source and ray target. */
const STRIKE_REACH = new Uint8Array(64 * 64);
const strikeHit = (stationary: boolean, selfRemove: boolean): number =>
  2 << (Number(stationary) * 2 + Number(selfRemove));

function markOrdinaryStrikeEffects(out: readonly Move[], n0: number, n1: number): void {
  STRIKE_REACH.fill(0);
  for (let i = n0; i < n1; i++) {
    const m = out[i];
    if (m.power || m.swap || m.shove || m.pushes || m.promo || m.drop || m.castle || m.pass) continue;
    const stationary = m.from === m.to;
    if (!m.captures.length && !stationary && !m.selfRemove) STRIKE_REACH[m.from * 64 + m.to] |= 1;
    if (m.captures.length === 1 && (stationary || m.captures[0] === m.to)) {
      STRIKE_REACH[m.from * 64 + m.captures[0]] |= strikeHit(stationary, !!m.selfRemove);
    }
  }
}
/**
 * Mark in `REACH` the squares the piece on `s` reaches by its own plain moves in `out[n0..n1)` (one
 * piece moving from `s` to `to`, taking at most what stands on `to`), so a card does not offer them again.
 */
function ownReach(out: readonly Move[], n0: number, n1: number, s: number): void {
  REACH.fill(0);
  for (let i = n0; i < n1; i++) {
    const m = out[i];
    if (m.from === s && m.to !== s && !m.swap && !m.shove && (!m.captures.length || (m.captures.length === 1 && m.captures[0] === m.to))) REACH[m.to] = 1;
  }
}

/** Does a Paladin `p` that takes what stands on `captures` leave the board (`paladinKamikaze`), as its own capture does? */
function paladinLeaves(board: Uint8Array, p: number, captures: readonly number[]): boolean {
  if (typeOf(p) !== L || RULES.paladinReturn || !captures.length) return false;
  return RULES.paladinKamikaze === 'always' || (RULES.paladinKamikaze === 'nonPawn' && captures.some(x => typeOf(board[x]) !== P));
}

/** Card mode: is held card `k` of side `c` the first unplayed copy of its card (`used`: the played bits)? */
function firstCopy(c: Color, used: number, k: number): boolean {
  const p = cardAt(c, k);
  for (let i = 0; i < k; i++) if (cardAt(c, i) === p && !(used >> i & 1)) return false;
  return true;
}
/** A Mirror card plays card `p`: `p`'s moves, tagged with its power, spending the Mirror (`via`). Not before `p` may be used (`Rules.fromMove`). */
function genCopy(p: CardName, via: Move['via'], board: Uint8Array, c: Color, lost: ArrayLike<number> | undefined, out: Move[], n0: number, n1: number, ctx: CardCtx, beastPaths: BeastPaths, takes = false): void {
  if (!ready(p, ctx.move)) return;
  const s0 = out.length;
  genPowerMovesRaw(p, board, c, lost, out, n0, n1, ctx, beastPaths, takes);
  for (let i = s0; i < out.length; i++) out[i].via = via;
}
/** Is an own piece of `c` on one of the eight neighbours of `s`? */
function besideOwn(board: Uint8Array, s: number, c: Color): boolean {
  for (let d = 0; d < 8; d++) { const n = NEIGHBOUR[s * 8 + d]; if (n >= 0 && board[n] && colorOf(board[n]) === c) return true; }
  return false;
}
/** The types a Morph card may make: those the draw pool fields (`POOL` in ./setup.ts; morph.test.ts holds the two together). */
export const MORPH_TYPES: readonly PieceType[] = [Q, O, L, R, B, N, A, G, M, S];
/** Burn's zone: the capital. Fire Starter's is the enemy back rank (`backRank`). */
const backRank = (c: Color): readonly number[] => (c === WHITE ? [56, 57, 58, 59, 60, 61, 62, 63] : [0, 1, 2, 3, 4, 5, 6, 7]);

// Opposite neighbours in DIRS8. Never wrap a file at the edge.
const AXES = [[0, 1], [2, 3], [4, 7], [5, 6]] as const;
export function landingPair(board: Uint8Array, to: number, c: Color): readonly [number, number] | null {
  for (const [i, j] of AXES) {
    const a = NEIGHBOUR[to * 8 + i], b = NEIGHBOUR[to * 8 + j];
    if (a < 0 || b < 0) continue;
    const l = board[a], r = board[b];
    if (l && r && colorOf(l) !== c && colorOf(r) !== c && typeOf(l) !== K && typeOf(r) !== K) return [a, b];
  }
  return null;
}

/** `takes`: list only the moves that take a piece (`genPowerMoves` with `takersOnly`); the takes listed are the same. */
function genPowerMovesRaw(power: CardName | '', board: Uint8Array, c: Color, lost: ArrayLike<number> | undefined, out: Move[], n0: number, n1: number, ctx: CardCtx, beastPaths: BeastPaths, takes = false): void {
  switch (power) {
    case 'CrashLanding': {
      // One destination per gap, even when several pairs cross. Pins and ice
      // are handled by the same final-board and mark filters as Flight.
      for (let to = 0; to < 64; to++) {
        if (board[to] || !landingPair(board, to, c)) continue;
        for (let from = 0; from < 64; from++) {
          const p = board[from];
          if (p && colorOf(p) === c && typeOf(p) !== K && typeOf(p) !== P && guardMayLand(p, to))
            out.push({ from, to, power: 'crashlanding', captures: EMPTY_CAPS });
        }
      }
      return;
    }
    case 'GiftRing': {
      const enemy = (c ^ 1) as Color, king = findKing(board, c), other = findKing(board, enemy);
      if (king >= 0 && isAttacked(board, king, enemy)) return;
      const guard = board.some(p => typeOf(p) === G && colorOf(p) === enemy);
      const after = board.slice();
      for (let s = 0; s < 64; s++) {
        const p = board[s];
        if (!p || colorOf(p) !== c || typeOf(p) === K || (guard && typeOf(p) === G) || !guardMayLand(p ^ 16, s)) continue;
        // Changing sides can create a new attack even off a ray from our king.
        after[s] = p ^ 16;
        if ((king < 0 || !isAttacked(after, king, enemy)) && (other < 0 || !isAttacked(after, other, c))) {
          out.push({ from: s, to: s, power: 'giftring', captures: EMPTY_CAPS });
        }
        after[s] = p;
      }
      return;
    }
    case 'Freeze': case 'IceWall': {
      // Freeze names an enemy piece, Ice Wall an own one; never a king.
      const tag = power === 'Freeze' ? 'freeze' : 'ward';
      const enemy = power === 'Freeze';
      const half = enemy && powerOf(c) === 'Freeze' ? RULES.freezeHalf : undefined;
      for (let s = 0; s < 64; s++) {
        const p = board[s];
        if (half && ((s >> 5) === c) !== (half === 'home')) continue;
        if (p && typeOf(p) !== K && (colorOf(p) !== c) === enemy) out.push({ from: s, to: s, captures: EMPTY_CAPS, power: tag });
      }
      return;
    }
    case 'Strike': {
      // Any own non-king piece moves as a queen, as the whole turn; it keeps its own type (`landed`)
      // and its own capture rules (`canCapture` with the real byte), and never takes a king.
      // A pawn never lands on the first or last rank: it would not promote, and could not move on.
      const capture = RULES.strikeMode === 'capture';
      markOrdinaryStrikeEffects(out, n0, n1);
      for (let s = 0; s < 64; s++) {
        const p = board[s];
        if (!p || colorOf(p) !== c || typeOf(p) === K || (typeOf(p) === P && !RULES.strikePawns)) continue;
        for (const [df, dr] of DIRS8) {
          for (let to = step(s, df, dr); to >= 0; to = step(to, df, dr)) {
            const v = board[to], edge = typeOf(p) === P && (rank(to) === 0 || rank(to) === 7);
            const ordinary = STRIKE_REACH[s * 64 + to];
            if (!v) {
              if (!capture && !takes && !edge && guardMayLand(p, to) && !(ordinary & 1)) out.push({ from: s, to, captures: EMPTY_CAPS, power: 'strike' });
              continue;
            }
            // The first occupied square stops the walk in both readings; only `move` passes through
            // empty squares. `capture` takes a queen-reach victim and stays where it stood.
            if (RULES.strikeCaptures && colorOf(v) !== c && typeOf(v) !== K && canCapture(p, typeOf(v)) &&
                !(typeOf(p) === P && inLight(board, to, c ^ 1)) && (capture || (!edge && guardMayLand(p, to)))) {
              const captures = [to];
              const selfRemove = paladinLeaves(board, p, captures);
              if (!(ordinary & strikeHit(capture, selfRemove))) {
                const m: Move = { from: s, to: capture ? s : to, captures, power: 'strike' };
                if (selfRemove) m.selfRemove = true;
                out.push(m);
              }
            }
            break;
          }
        }
      }
      return;
    }
    case 'Haste': {
      // Any ordinary move, after which the same piece may move again. A paladin that removes itself
      // has no second move to make, so its captures are not offered as a Haste.
      // `hasteCaptures: false` (balance lab): the first move is quiet too. `hasteNoCheck`: it gives no check.
      for (let i = n0; i < n1; i++) {
        const m = out[i];
        if (!m.drop && !m.selfRemove && (RULES.hasteCaptures || !m.captures.length) && !(RULES.hasteNoCheck && givesCheck(boardAfter(board, m, c), c))) out.push({ ...m, power: 'haste' });
      }
      return;
    }
    case 'Flight': {
      // Any own non-king piece to any empty square of its own half (ranks 1-4 / 5-8). A pawn may not
      // land on its own back rank, where no pawn ever stands; it may fly back to its start rank and
      // regain the double step, which is a rank test, not history.
      const lo = c === WHITE ? 0 : 32, back = c === WHITE ? 0 : 7;
      for (let s = 0; s < 64; s++) {
        const p = board[s];
        if (!p || colorOf(p) !== c || typeOf(p) === K) continue;
        const pawn = typeOf(p) === P;
        for (let t = lo; t < lo + 32; t++) {
          if (board[t] || (pawn && rank(t) === back) || !guardMayLand(p, t)) continue;
          out.push({ from: s, to: t, captures: EMPTY_CAPS, power: 'flight' });
        }
      }
      return;
    }
    case 'Sacrifice': {
      // An own pawn becomes a piece the side lost earlier, on the pawn's square; the pawn leaves play.
      // Never a guard (a pawn may not become a wall, docs/RULES.md §6.13) and never a pawn or king.
      if (!lost) return;
      // `sacrificeBehind` (balance lab): only while this side has fewer pieces, kings and pawns aside.
      if (RULES.sacrificeBehind) {
        let mine = 0, theirs = 0;
        for (let s = 0; s < 64; s++) {
          const p = board[s];
          if (p && typeOf(p) !== P && typeOf(p) !== K) { if (colorOf(p) === c) mine++; else theirs++; }
        }
        if (mine >= theirs) return;
      }
      const types: PieceType[] = [];
      const kingPower = powerOf(c) === 'Sacrifice';
      for (let t = 1; t < 16; t++) {
        if (kingPower && RULES.sacrificeNoQueen && t === Q) continue;
        if (returnable(t) && lost[c * 16 + t] > 0) types.push(t as PieceType);
      }
      if (!types.length) return;
      const pawn = piece(P, c);
      for (let s = 0; s < 64; s++) {
        if (board[s] !== pawn || (kingPower && RULES.sacrificeHome && (s >> 5) !== c)) continue;
        for (const promo of types) out.push({ from: s, to: s, captures: EMPTY_CAPS, promo, power: 'sacrifice' });
      }
      return;
    }
    case 'Salvation': {
      // A piece of Sacrifice's reserve (not a pawn, guard or king) returns to an empty square of the
      // side's own first rank, unspent and unmarked; the turn is the card. It may give check.
      if (!lost) return;
      const r0 = c === WHITE ? 0 : 56;
      for (let t = 1; t < 16; t++) {
        if (!returnable(t) || !(lost[c * 16 + t] > 0)) continue;
        for (let s = r0; s < r0 + 8; s++) if (!board[s]) out.push({ from: s, to: s, captures: EMPTY_CAPS, drop: t as PieceType, power: 'salvation' });
      }
      return;
    }
    case 'March': {
      if (marchAlways(c) && !LEGACY_MARCH) return; // The always-on March king gives each of these double steps as a plain move (:791-797). Counted reading: the double step from a rank other than the start rank, both squares empty.
      const dr = fwd(c), startRank = c === WHITE ? 1 : 6, lastRank = c === WHITE ? 7 : 0, pawn = piece(P, c);
      for (let s = 0; s < 64; s++) {
        if (board[s] !== pawn || rank(s) === startRank) continue;
        const s1 = step(s, 0, dr), s2 = s1 < 0 ? -1 : step(s1, 0, dr);
        if (s2 < 0 || board[s1] || board[s2]) continue;
        if (rank(s2) === lastRank) for (const promo of promotionTargets(lastRank)) out.push({ from: s, to: s2, captures: EMPTY_CAPS, promo, power: 'march' });
        else out.push({ from: s, to: s2, captures: EMPTY_CAPS, power: 'march' });
      }
      return;
    }
    case 'Leap': case 'Vault': {
      // Counted reading: a rook, bishop or queen continues past its own pawns; a square reached only
      // over one is a Leap. Every other blocker stops the ray, and a Leap never takes a king.
      // The Vault card: past exactly one piece of either side (a king included, which it does not
      // touch), to an empty square or onto the first piece beyond, if it may take that piece; a
      // second piece always stops it. A square its own moves reach (always-on Leap) is not offered.
      const vault = power === 'Vault', tag: PowerTag = vault ? 'vault' : 'leap'; if (!vault && leapAlways(c)) return; // The always-on Leap king gives each Leap card move as a plain move (slider).
      for (let s = 0; s < 64; s++) {
        const p = board[s];
        if (!p || colorOf(p) !== c) continue;
        const t = typeOf(p);
        const dirs = t === R ? ORTHO : t === B ? DIAG : t === Q ? DIRS8 : null;
        if (!dirs) continue;
        if (vault) ownReach(out, n0, n1, s);
        for (const [df, dr] of dirs) {
          let jumped = false;
          for (let to = step(s, df, dr); to >= 0; to = step(to, df, dr)) {
            const v = board[to];
            if (!v) { if (jumped && !takes && !(vault && REACH[to])) out.push({ from: s, to, captures: EMPTY_CAPS, power: tag }); continue; }
            if (vault ? !jumped : colorOf(v) === c && typeOf(v) === P) { jumped = true; continue; }
            if (jumped && colorOf(v) !== c && typeOf(v) !== K && canCapture(p, typeOf(v)) && !(vault && REACH[to])) out.push({ from: s, to, captures: [to], power: tag });
            break;
          }
        }
      }
      return;
    }
    case 'Mimic': {
      // A piece, not the king or a pawn, moves the way another type among the side's own pieces
      // moves (not a king or a pawn): that type's plain moves from this square onto an empty square,
      // blocked as that type is blocked, never its captures, shots, swaps, shoves or chains. It keeps
      // its own type (`landed`), lands where a guard may land if it is one, and is not offered a
      // square its own moves reach. One move per square, whichever types reach it.
      let types = 0;
      for (let s = 0; s < 64; s++) { const p = board[s]; if (p && colorOf(p) === c) types |= 1 << typeOf(p); }
      types &= ~(1 << K | 1 << P);
      for (let s = 0; s < 64; s++) {
        const p = board[s];
        if (!p || colorOf(p) !== c || typeOf(p) === K || typeOf(p) === P) continue;
        const borrow = types & ~(1 << typeOf(p));
        if (!borrow) continue;
        ownReach(out, n0, n1, s);
        for (let t = 1; t < 16; t++) {
          if (!(borrow >> t & 1)) continue;
          BORROWED.length = 0;
          // Mimic borrows quiet landings. A longer Beast capture cannot add a landing here.
          genPieceRaw(board, s, 'all', BORROWED, piece(t as PieceType, c), 'single');
          for (const m of BORROWED) {
            if (m.captures.length || m.swap || m.shove || m.selfRemove || REACH[m.to] || !guardMayLand(p, m.to)) continue;
            REACH[m.to] = 1;
            out.push({ from: s, to: m.to, captures: EMPTY_CAPS, power: 'mimic' });
          }
        }
      }
      return;
    }
    case 'Curse': {
      // An enemy piece or pawn, not the king, steps one square in any direction onto an empty square.
      // It takes nothing and stays the opponent's, of its own type; a pawn lands on ranks 2-7 only,
      // so it never promotes. Legality is the caller's as always: a Curse that puts an enemy piece
      // where it attacks our king is not legal.
      for (let s = 0; s < 64; s++) {
        const p = board[s];
        if (!p || colorOf(p) === c || typeOf(p) === K) continue;
        const pawn = typeOf(p) === P;
        for (let d = 0; d < 8; d++) {
          const to = NEIGHBOUR[s * 8 + d];
          if (to < 0 || board[to] || (pawn && (rank(to) === 0 || rank(to) === 7)) || !guardMayLand(p, to)) continue;
          out.push({ from: s, to, captures: EMPTY_CAPS, power: 'curse' });
        }
      }
      return;
    }
    case 'Rage': case 'RageB': {
      // Haste's shape with captures: any ordinary move (a take too), then the same piece may move
      // again (`genHasteFollowUp`); Rage's second move may take, RageB's must. A paladin that removes
      // itself has no second move, so its captures are not offered.
      const tag: PowerTag = power === 'Rage' ? 'rage' : 'rageb';
      for (let i = n0; i < n1; i++) if (!out[i].selfRemove && !out[i].drop) out.push({ ...out[i], power: tag });
      return;
    }
    case 'Rally': {
      // Haste's shape with two pieces: a quiet ordinary move (the king's too, as Haste allows), then
      // a different own piece may make a quiet move (`genHasteFollowUp`, `rage` 3).
      for (let i = n0; i < n1; i++) if (!out[i].captures.length && !out[i].drop) out.push({ ...out[i], power: 'rally' });
      return;
    }
    case 'Firewall': case 'Growth': case 'GrowthB': {
      // Firewall: a mark on every own piece, named by the own king's square; Growth: a card drawn,
      // while the pile has one and the hand has room (`HAND_MAX`).
      if (power !== 'Firewall' && (ctx.drawn >= RULES.piles[c].length || heldCount(c, ctx.drawn) >= HAND_MAX)) return;
      const k = findKing(board, c);
      if (k >= 0) out.push({ from: k, to: k, captures: EMPTY_CAPS, power: power === 'Firewall' ? 'firewall' : power === 'Growth' ? 'growth' : 'growthb' });
      return;
    }
    case 'Rescue': {
      // The side's own mark, live (`markTurns: 2`) or just ended (`left: 0`), binds one more turn.
      if (ctx.rescue >= 0) out.push({ from: ctx.rescue, to: ctx.rescue, captures: EMPTY_CAPS, power: 'rescue' });
      return;
    }
    case 'FirewallB': {
      // An own piece and an enemy piece next to it trade squares, kings never; a pawn does not land
      // on the first or last rank (Curse's limit), a guard only where a guard may land.
      for (let s = 0; s < 64; s++) {
        const p = board[s];
        if (!p || colorOf(p) !== c || typeOf(p) === K) continue;
        for (let d = 0; d < 8; d++) {
          const t = NEIGHBOUR[s * 8 + d], q = t < 0 ? 0 : board[t];
          if (!q || colorOf(q) === c || typeOf(q) === K) continue;
          if ((typeOf(p) === P && (rank(t) === 0 || rank(t) === 7)) || (typeOf(q) === P && (rank(s) === 0 || rank(s) === 7))) continue;
          if (guardMayLand(p, t) && guardMayLand(q, s)) out.push({ from: s, to: t, captures: EMPTY_CAPS, swap: true, power: 'firewallb' });
        }
      }
      return;
    }
    case 'EarthQuake': case 'EarthQuakeB': {
      // Any square (EarthQuakeB: one next to an own piece): each piece next to it but a king moves
      // one square straight away from it, where that square is on the board and empty. The squares
      // pushed from are the 8 neighbours, the squares pushed to the 8 two away, so no push blocks
      // another. A pawn does not land on the first or last rank, a guard only where it may land.
      const tag: PowerTag = power === 'EarthQuake' ? 'quake' : 'quakeb';
      for (let x = 0; x < 64; x++) {
        if (power === 'EarthQuakeB' && !besideOwn(board, x, c)) continue;
        let pushes: { from: number; to: number }[] | null = null;
        for (let d = 0; d < 8; d++) {
          const s = NEIGHBOUR[x * 8 + d], p = s < 0 ? 0 : board[s];
          if (!p || typeOf(p) === K) continue;
          const t = NEIGHBOUR[s * 8 + d];
          if (t < 0 || board[t] || (typeOf(p) === P && (rank(t) === 0 || rank(t) === 7)) || !guardMayLand(p, t)) continue;
          (pushes ??= []).push({ from: s, to: t });
        }
        if (pushes) out.push({ from: x, to: x, captures: EMPTY_CAPS, pushes, power: tag });
      }
      return;
    }
    case 'Burn': case 'FireStarter': {
      // An own piece, not a pawn or the king, takes as a queen would (the first piece on each of its
      // eight lines) an enemy that is not the king, standing in the zone: Burn the capital, Fire
      // Starter the enemy back rank. It lands there and keeps its type; it takes only what it may
      // take (`canCapture`), and a capture its own moves make is not offered again. A Paladin
      // leaves the board after it, as after its own capture.
      const zone = power === 'Burn' ? CAPITAL : backRank(c), tag: PowerTag = power === 'Burn' ? 'burn' : 'firestarter';
      // No enemy piece in the zone: nothing to take, so no ray needs a walk.
      if (!zone.some(z => board[z] !== 0 && colorOf(board[z]) !== c && typeOf(board[z]) !== K)) return;
      for (let s = 0; s < 64; s++) {
        const p = board[s];
        if (!p || colorOf(p) !== c || typeOf(p) === K || typeOf(p) === P) continue;
        let reach = false;
        for (const [df, dr] of DIRS8) {
          for (let to = step(s, df, dr); to >= 0; to = step(to, df, dr)) {
            const v = board[to];
            if (!v) continue;
            if (colorOf(v) !== c && typeOf(v) !== K && zone.includes(to) && canCapture(p, typeOf(v))) {
              if (!reach) { ownReach(out, n0, n1, s); reach = true; }
              if (!REACH[to] && guardMayLand(p, to)) out.push({ from: s, to, captures: [to], power: tag, ...(paladinLeaves(board, p, [to]) ? { selfRemove: true } : {}) });
            }
            break;
          }
        }
      }
      return;
    }
    case 'Control': {
      // A piece, not a pawn or the king, moves the way a friendly piece next to it moves and takes
      // (not a pawn or the king, not its own type): that type's moves from this square, its shots
      // and chains included, never a swap or a shove, and only captures the mover itself may make
      // (`canCapture` with its own byte: a guard takes nothing). It keeps its own type: a Paladin
      // leaves the board after a capture as after its own, the lender's rule does not apply; it lands
      // where a guard may land if it is one, and is not offered a move its own moves make; one move
      // per shape, whichever neighbours lend it.
      for (let s = 0; s < 64; s++) {
        const p = board[s];
        if (!p || colorOf(p) !== c || typeOf(p) === K || typeOf(p) === P) continue;
        let lend = 0;
        for (let d = 0; d < 8; d++) { const n = NEIGHBOUR[s * 8 + d], q = n < 0 ? 0 : board[n]; if (q && colorOf(q) === c) lend |= 1 << typeOf(q); }
        lend &= ~(1 << K | 1 << P | 1 << typeOf(p));
        if (!lend) continue;
        ownReach(out, n0, n1, s);
        const seen = new Set<string>();
        for (let t = 1; t < 16; t++) {
          if (!(lend >> t & 1)) continue;
          BORROWED.length = 0;
          genPieceRaw(board, s, takes ? 'captures' : 'all', BORROWED, piece(t as PieceType, c), beastPaths);
          for (const m of BORROWED) {
            if (m.swap || m.shove || (m.to !== s && !guardMayLand(p, m.to))) continue;
            if (m.captures.length > beastLimit() && isBeast(p)) continue;
            if (m.captures.some(x => typeOf(board[x]) === K || !canCapture(p, typeOf(board[x])))) continue;
            const plain = m.to !== s && (!m.captures.length || (m.captures.length === 1 && m.captures[0] === m.to));
            if (plain && REACH[m.to]) continue;
            const key = `${m.to}:${m.captures.join(',')}`;
            if (seen.has(key)) continue;
            seen.add(key);
            const { selfRemove: _, ...move } = m;
            out.push({ ...move, from: s, power: 'control', ...(paladinLeaves(board, p, m.captures) ? { selfRemove: true } : {}) });
          }
        }
      }
      return;
    }
    case 'Morph': case 'MorphB': {
      // An own piece, not the king or a pawn, becomes another type of `MORPH_TYPES` on its square,
      // as the turn; it takes nothing, and the new piece is fresh (`landed`: a spent guard's flag
      // goes). Never a second Beast for the side; never a second Guard (owner, 2026-10-09: "morph can
      // definitely make a guard. second guard - not yet."); MorphB never a queen; a guard only where a
      // guard may land. Legality is the caller's, as always.
      const tag: PowerTag = power === 'Morph' ? 'morph' : 'morphb', beast = board.includes(piece(S, c));
      let guard = false;
      for (let s = 0; s < 64; s++) if (board[s] && colorOf(board[s]) === c && typeOf(board[s]) === G) guard = true;
      for (let s = 0; s < 64; s++) {
        const p = board[s];
        if (!p || colorOf(p) !== c || typeOf(p) === K || typeOf(p) === P) continue;
        for (const t of MORPH_TYPES) {
          if (t === typeOf(p) || (t === S && beast) || (t === G && guard) || (t === Q && power === 'MorphB') || !guardMayLand(piece(t, c), s)) continue;
          out.push({ from: s, to: s, captures: EMPTY_CAPS, promo: t, power: tag });
        }
      }
      return;
    }
    case 'Spawn': case 'SpawnK': case 'Spawn2': case 'SpawnK2': {
      // A new pawn of the side enters on an empty square, as the turn; it takes nothing (`drop: P`,
      // the shape of a Salvation's entry). Spawn: the side's pawn start rank. SpawnK: a square next to
      // its own king, never on rank 1 or 8 (no pawn stands there). Spawn2 / SpawnK2: two new pawns on
      // two different such squares, each pair once (`to < drop2`; at most 28 pairs). A spawn may
      // block a check; legality is the caller's, as always.
      const near = power === 'SpawnK' || power === 'SpawnK2', two = power === 'Spawn2' || power === 'SpawnK2';
      const tag: PowerTag = near ? (two ? 'spawnk2' : 'spawnk') : two ? 'spawn2' : 'spawn';
      const at: number[] = []; // ascending, so each pair is written once
      if (near) {
        const k = findKing(board, c);
        if (k < 0) return;
        for (let dr = -1; dr <= 1; dr++) for (let df = -1; df <= 1; df++) {
          const s = df || dr ? step(k, df, dr) : -1;
          if (s >= 0 && !board[s] && rank(s) !== 0 && rank(s) !== 7) at.push(s);
        }
      } else {
        const r0 = c === WHITE ? 8 : 48;
        for (let s = r0; s < r0 + 8; s++) if (!board[s]) at.push(s);
      }
      if (!two) for (const s of at) out.push({ from: s, to: s, captures: EMPTY_CAPS, drop: P, power: tag });
      else for (let i = 0; i < at.length; i++) for (let j = i + 1; j < at.length; j++) out.push({ from: at[i], to: at[i], captures: EMPTY_CAPS, drop: P, drop2: at[j], power: tag });
      return;
    }
    case 'MorphP': {
      // An own pawn becomes a knight or a bishop on its square, as the turn, taking nothing (Morph's
      // shape). Both types always, whether or not the army fields one. It stays on its square, so it
      // still blocks and still screens a catapult; legality is the caller's, as always.
      for (let s = 0; s < 64; s++) {
        const p = board[s];
        if (!p || colorOf(p) !== c || typeOf(p) !== P) continue;
        out.push({ from: s, to: s, captures: EMPTY_CAPS, promo: N, power: 'morphp' }, { from: s, to: s, captures: EMPTY_CAPS, promo: B, power: 'morphp' });
      }
      return;
    }
    case 'SkyLift': case 'MorphS': {
      // Two own pieces trade squares at any distance, in the maester swap's shape: neither the king
      // nor a pawn, not two of one type, and each lands where a guard may land (Flight's limit).
      // MorphS is the same move under its own name: two pieces "swap types" is two pieces swap
      // places, each with its own flags (a spent guard stays spent).
      const tag: PowerTag = power === 'MorphS' ? 'morphs' : 'skylift';
      for (let a = 0; a < 64; a++) {
        const p = board[a];
        if (!p || colorOf(p) !== c || typeOf(p) === K || typeOf(p) === P) continue;
        for (let b = a + 1; b < 64; b++) {
          const q = board[b];
          if (!q || colorOf(q) !== c || typeOf(q) === K || typeOf(q) === P || typeOf(q) === typeOf(p) || !guardMayLand(p, b) || !guardMayLand(q, a)) continue;
          out.push({ from: a, to: b, captures: EMPTY_CAPS, swap: true, power: tag });
        }
      }
      return;
    }
  }
}

/** The Earth Quake `m` without its push of the piece on `s`: `m` itself when it does not push it, null when nothing else moves. */
function unpush(m: Move, s: number): Move | null {
  if (!m.pushes?.some(p => p.from === s)) return m;
  const pushes = m.pushes.filter(p => p.from !== s);
  return pushes.length ? { ...m, pushes } : null;
}

/**
 * Drop the moves a Freeze or Ice Wall mark forbids the side to move `c` (from `out[n0]` on). A
 * frozen piece does not move by any hand: not itself, not by its own maester's swap or ogre's shove or castling
 * or a SkyLift or MorphS (nor does a frozen piece or pawn morph), nor by its own side's Earth Quake, which leaves it where it stands (it may still be
 * warded); a piece dropped onto an emptied marked square is not it. A warded piece cannot be
 * captured, by a chain either — the chain's shorter prefixes stay — nor moved by a Curse or by a
 * FirewallB's swap (an Earth Quake still pushes it: a push takes nothing); a Firewall (`all`)
 * wards every piece of its side. Neither changes an attack: a frozen piece still gives check.
 * `board` is the position's, for the colour of a marked square's piece.
 */
export function filterMarks(c: Color, mark: number | undefined, markBy: Color | undefined, out: Move[], n0 = 0, ward: boolean | undefined = false, all: boolean | undefined = false, board?: Uint8Array): void {
  if (mark === undefined || mark < 0) return;
  const kind = markKind(c, markBy, ward);
  if (!kind) return;
  const own = !board || (board[mark] !== 0 && colorOf(board[mark]) === c);
  let n = n0;
  for (let i = n0; i < out.length; i++) {
    let m: Move | null = out[i];
    let blocked: boolean;
    if (kind === 'frozen') {
      blocked = (m.from === mark && m.power !== 'ward' && m.power !== 'freeze' && m.power !== 'curse' && !isStill(m) && !m.drop && !m.pushes)
        || (m.swap === true && m.to === mark && m.power !== 'firewallb') || m.shove?.from === mark || m.castle?.from === mark;
      if (!blocked && own && m.pushes) { m = unpush(m, mark); blocked = !m; }
    } else if (all) blocked = m.captures.length > 0 || m.power === 'curse' || m.power === 'firewallb';
    else blocked = m.captures.includes(mark) || (m.power === 'curse' && m.from === mark) || (m.power === 'firewallb' && m.to === mark);
    if (!blocked) out[n++] = m!;
  }
  out.length = n;
}

/**
 * Curse: the side to move `c` may not move the enemy piece that its own Freeze (`mark`, set by `c`)
 * still holds; under `markTurns: 2` that mark binds the piece's next turn too. Nor may its FirewallB
 * swap with that piece, and its Earth Quake leaves that piece where it stands.
 */
export function filterHeld(c: Color, mark: number | undefined, ward: boolean | undefined, out: Move[], board?: Uint8Array): void {
  if (mark === undefined || mark < 0 || !handOf(c).length || markKind((c ^ 1) as Color, c, ward) !== 'frozen') return;
  const theirs = !board || (board[mark] !== 0 && colorOf(board[mark]) !== c);
  let n = 0;
  for (let i = 0; i < out.length; i++) {
    let m: Move | null = out[i];
    if ((m.power === 'curse' && m.from === mark) || (m.power === 'firewallb' && m.to === mark)) continue;
    if (theirs && m.pushes && !(m = unpush(m, mark))) continue;
    out[n++] = m;
  }
  out.length = n;
}

/**
 * Haste's second move: only the hasted piece on `at` moves, and never onto a king (the first move
 * may have given check). `pass` ends the turn instead, so the side always has a move here. `rage`
 * (`Position.rage`): a Rage card's second move (1), which may take whatever the Haste rules say,
 * or a RageB's (2), which must take; the Haste readings' limits are Haste's only. A Rally's (3): any
 * own piece but the one on `at` makes a quiet move; no move of it may move that piece again (a swap
 * or a shove of it), and no waiting guard enters.
 */
export function genHasteFollowUp(board: Uint8Array, at: number, mode: GenMode, out: Move[], rage = 0, beastPaths: BeastPaths = 'paths'): void {
  const n0 = out.length;
  if (rage === 3) {
    const c = colorOf(board[at]);
    for (let s = 0; s < 64; s++) if (s !== at && board[s] && colorOf(board[s]) === c) genPiece(board, s, mode, out, beastPaths);
    let n = n0;
    for (let i = n0; i < out.length; i++) { const m = out[i]; if (!m.captures.length && !(m.swap && m.to === at) && m.shove?.from !== at) out[n++] = m; }
    out.length = n;
    if (mode === 'all') out.push({ from: at, to: at, captures: EMPTY_CAPS, pass: true });
    return;
  }
  genPiece(board, at, mode, out, beastPaths);
  // `hasteSecond: 'quiet'` (balance lab): the second move captures nothing at all.
  const quiet = !rage && (RULES.hasteSecond === 'quiet' || !RULES.hasteCaptures);
  const limits = !rage && (RULES.hasteApart || RULES.hasteNoThreat || RULES.hasteNoForward || RULES.hasteNoCheck);
  const c = colorOf(board[at]);
  let n = n0;
  for (let i = n0; i < out.length; i++) {
    const m = out[i];
    if (rage === 2 && !m.captures.length) continue;
    if ((quiet ? m.captures.length === 0 : !m.captures.some(s => typeOf(board[s]) === K)) && (!limits || hasteMayEnd(board, m, c))) out[n++] = m;
  }
  out.length = n;
  if (mode === 'all') out.push({ from: at, to: at, captures: EMPTY_CAPS, pass: true });
}

/** `board` after `m` by `c`, as a fresh board: `makeMove`'s own writes, so the caller's board is never touched. */
const boardAfter = (board: Uint8Array, m: Move, c: Color): Uint8Array => makeMove({ board, turn: c, halfmove: 0, ply: 0 }, m).board;

/** Is the king of `c`'s opponent in check on `after` (`hasteNoCheck`)? */
function givesCheck(after: Uint8Array, c: Color): boolean {
  const k = findKing(after, (c ^ 1) as Color);
  return k >= 0 && isAttacked(after, k, c);
}

/**
 * The Haste readings' limits on a second move `m` by `c` (balance lab, `Rules.hasteApart` and the
 * rest). Each reads where the hasted piece ends, `m.to`, on the board after the move: an Ogre's
 * shoved piece and a Maester's swapped friend stand where the move put them.
 */
function hasteMayEnd(board: Uint8Array, m: Move, c: Color): boolean {
  if (RULES.hasteNoForward && (rank(m.to) - rank(m.from)) * fwd(c) > 0) return false;
  const after = boardAfter(board, m, c);
  if (RULES.hasteApart) for (let d = 0; d < 8; d++) { const n = NEIGHBOUR[m.to * 8 + d]; if (n >= 0 && after[n] && colorOf(after[n]) !== c) return false; }
  if (RULES.hasteNoThreat) { const threats: Move[] = []; genPiece(after, m.to, 'captures', threats); if (threats.length) return false; }
  return !RULES.hasteNoCheck || !givesCheck(after, c);
}

/** `freezeQuiet` (balance lab): the ordinary move after a free Freeze takes nothing. */
export function filterFree(c: Color, free: boolean | undefined, out: Move[]): void {
  // ponytail: in card mode `freezeQuiet` does nothing (a lab reading, off in the official set); pass the mark's kind if it is ever needed there.
  if (!free || !RULES.freezeQuiet || powerOf(c) !== 'Freeze') return;
  let n = 0;
  for (let i = 0; i < out.length; i++) if (!out[i].captures.length) out[n++] = out[i];
  out.length = n;
}

/**
 * `guardReserve`: side `c` has a guard waiting; it may enter on any empty square of its first rank
 * (`rank1`), first two ranks (`rank12`) or the whole board (`any`) where a guard may land. An ordinary move, not a power, so
 * it is offered at every ply and after a free mark. Under `off` a waiting guard (a FEN) never enters.
 */
export function genGuardDrops(board: Uint8Array, c: Color, out: Move[]): void {
  if (RULES.guardReserve === 'off') return;
  const g = piece(G, c);
  if (RULES.guardReserve === 'any') {
    for (let s = 0; s < 64; s++) if (!board[s] && guardMayLand(g, s)) out.push({ from: s, to: s, captures: EMPTY_CAPS, drop: G });
    return;
  }
  const ranks = RULES.guardReserve === 'rank12' ? 2 : 1;
  for (let i = 0; i < ranks; i++) {
    const r0 = (c === WHITE ? i : 7 - i) * 8;
    for (let s = r0; s < r0 + 8; s++) if (!board[s] && guardMayLand(g, s)) out.push({ from: s, to: s, captures: EMPTY_CAPS, drop: G });
  }
}

/**
 * Classic chess castling (`Rules.classicChess`), one entry per right in bit order K Q k q: the king's
 * square and landing square, the rook's square and landing square, and the squares that must be empty.
 */
export const CASTLES: readonly { king: number; to: number; rook: number; rookTo: number; empty: readonly number[] }[] = [
  { king: 4, to: 6, rook: 7, rookTo: 5, empty: [5, 6] },
  { king: 4, to: 2, rook: 0, rookTo: 3, empty: [1, 2, 3] },
  { king: 60, to: 62, rook: 63, rookTo: 61, empty: [61, 62] },
  { king: 60, to: 58, rook: 56, rookTo: 59, empty: [57, 58, 59] },
];
/** The rights a move ends when it touches square `s`: a king or rook square of `CASTLES`. */
const CASTLE_LOST = ((): Uint8Array => {
  const t = new Uint8Array(64);
  CASTLES.forEach((k, i) => { t[k.king] |= 1 << i; t[k.rook] |= 1 << i; });
  return t;
})();
/** The rights the pieces on `board` allow: the king and the rook on their start squares. */
export function castleRights(board: Uint8Array): number {
  let r = 0;
  CASTLES.forEach((k, i) => { const c = (i >> 1) as Color; if (board[k.king] === piece(K, c) && board[k.rook] === piece(R, c)) r |= 1 << i; });
  return r;
}
/**
 * The rights left after `m`: a move ends every right whose king or rook leaves or changes on its square
 * (a step, a capture, a swap, a push, a power, a Morph). A piece that comes back gets none. A move in
 * place (a shot, an Earth Quake's centre) moves nothing from its own square.
 */
export function rightsAfter(rights: number, m: Move): number {
  if (!rights || isStill(m)) return rights;
  if (m.power === 'giftring') return rights & ~CASTLE_LOST[m.from];
  const inPlace = m.pushes || (m.to === m.from && !m.swap && m.promo === undefined);
  let lost = inPlace ? 0 : CASTLE_LOST[m.from] | CASTLE_LOST[m.to];
  for (let i = 0; i < m.captures.length; i++) lost |= CASTLE_LOST[m.captures[i]];
  if (m.shove) lost |= CASTLE_LOST[m.shove.from] | CASTLE_LOST[m.shove.to];
  if (m.pushes) for (const p of m.pushes) lost |= CASTLE_LOST[p.from] | CASTLE_LOST[p.to];
  if (m.drop2 !== undefined) lost |= CASTLE_LOST[m.drop2];
  return rights & ~lost;
}
/**
 * The en-passant square after `m` by `c` on `after` (the board after the move), or -1: an ordinary
 * pawn's two-square advance from its start rank, with an enemy pawn beside it. A side with Darkness
 * (its pawns take straight ahead) gives and takes none; a March step from another rank gives none.
 */
export function epAfter(after: Uint8Array, m: Move, c: Color): number {
  if (m.power || m.drop || Math.abs(m.to - m.from) !== 16 || after[m.to] !== piece(P, c) || rank(m.from) !== (c === WHITE ? 1 : 6)) return -1;
  if (powerOf(c) === 'Darkness' || powerOf((c ^ 1) as Color) === 'Darkness') return -1;
  const enemy = piece(P, (c ^ 1) as Color), f = file(m.to);
  return (f > 0 && after[m.to - 1] === enemy) || (f < 7 && after[m.to + 1] === enemy) ? (m.from + m.to) >> 1 : -1;
}
// A pawn given in place can be the last pawn entitled to capture en passant.
export function epAfterGift(board: Uint8Array, ep: number): number {
  if (ep < 0) return -1;
  const by = rank(ep) === 2 ? WHITE : BLACK, d = by === WHITE ? 8 : -8;
  return epAfter(board, { from: ep - d, to: ep + d, captures: EMPTY_CAPS }, by);
}
/**
 * Classic chess moves of `c` (`Rules.classicChess`): en passant onto `ep`, and castling by `rights`.
 * Castling needs the king and rook on their squares, the squares between empty, and the king not in
 * check and not passing an attacked square; the landing square is the legality test's.
 */
export function genClassic(board: Uint8Array, c: Color, rights: number, ep: number, mode: GenMode, out: Move[]): void {
  if (mode === 'attacks') return;
  const n0 = out.length;
  if (ep >= 0 && powerOf(c) !== 'Darkness') {
    const victim = ep - 8 * fwd(c), own = piece(P, c), f = file(victim);
    if (!board[ep] && board[victim] === piece(P, (c ^ 1) as Color) && !inLight(board, victim, c ^ 1)) {
      if (f > 0 && board[victim - 1] === own && canCapture(own, P)) out.push({ from: victim - 1, to: ep, captures: [victim] });
      if (f < 7 && board[victim + 1] === own && canCapture(own, P)) out.push({ from: victim + 1, to: ep, captures: [victim] });
    }
    if (shelters()) dropSheltered(board, out, n0);
  }
  if (mode !== 'all' || !(rights & (c === WHITE ? 3 : 12))) return;
  const them = (c ^ 1) as Color;
  for (let i = c * 2; i < c * 2 + 2; i++) {
    const k = CASTLES[i];
    if (!(rights & (1 << i)) || board[k.king] !== piece(K, c) || board[k.rook] !== piece(R, c) || k.empty.some(s => board[s])) continue;
    if (isAttacked(board, k.king, them) || isAttacked(board, k.rookTo, them)) continue;
    out.push({ from: k.king, to: k.to, captures: EMPTY_CAPS, castle: { from: k.rook, to: k.rookTo } });
  }
}

/** The `pass` that ends a free-mark turn without an ordinary move, named by the side's king square. */
export function freePass(board: Uint8Array, c: Color): Move {
  const k = findKing(board, c);
  return { from: k, to: k, captures: EMPTY_CAPS, pass: true };
}

export function pseudoMoves(pos: Position, mode: GenMode = 'all'): Move[] {
  const out: Move[] = [];
  const c = pos.turn;
  if (pos.haste !== undefined) genHasteFollowUp(pos.board, pos.haste, mode, out, pos.rage);
  else {
    for (let s = 0; s < 64; s++) if (pos.board[s] && colorOf(pos.board[s]) === c) genPiece(pos.board, s, mode, out);
    if (RULES.classicChess) genClassic(pos.board, c, pos.castle ?? 0, pos.ep ?? -1, mode, out);
    if (mode === 'all' && pos.waiting?.[c]) genGuardDrops(pos.board, c, out);
    // After a free mark (`markFree`) or a GrowthB: the ordinary move, or end the turn; no second power.
    if (pos.free) { filterFree(c, true, out); if (mode === 'all') out.push(freePass(pos.board, c)); }
    else if (mode === 'all') genPowerMoves(pos.board, c, pos.used?.[c] ?? 0, pos.lost, out, 0, out.length, cardCtx(pos, c));
  }
  if (pos.beastRun) filterBeastRun(pos.beastRun, out);
  filterPositionMarks(pos, out);
  return out;
}

function filterPositionMarks(pos: Position, out: Move[]): void {
  const c = pos.turn;
  // Only the opponent's mark binds the side to move; its own Freeze only keeps a Curse off its piece.
  // A mark that has ended (`left: 0`, waiting for a Rescue) binds nothing.
  const theirs = pos.marks?.[c ^ 1], mine = pos.marks?.[c];
  if (theirs && theirs.left !== 0) filterMarks(c, theirs.sq, (c ^ 1) as Color, out, 0, theirs.ward, theirs.all, pos.board);
  if (theirs?.ring && theirs.left !== 0) for (const s of theirs.ring) filterMarks(c, s, (c ^ 1) as Color, out, 0, false, false, pos.board);
  if (mine && mine.left !== 0) filterHeld(c, mine.sq, mine.ward, out, pos.board);
  if (mine?.ring && mine.left !== 0) for (const s of mine.ring) filterHeld(c, s, false, out, pos.board);
}

export function onlyRayAttacksCanOpen(c: Color): boolean {
  const other = (c ^ 1) as Color;
  return RULES.archerShots !== 'plusDiagFwd2Clear' && !overShots() &&
    !(RULES.deathTouchReach && powerOf(other) === 'DeathTouch') &&
    !(RULES.darknessKingStepTakes && RULES.darknessKingStep2 && powerOf(other) === 'Darkness');
}

/** Own one scratch board for the list. Restoring from the original handles repeated writes to the same square. */
function legalProbe(pos: Position, count: number): (m: Move) => boolean {
  const c = pos.turn, by = (c ^ 1) as Color, noCheck = doubleFirstPending(pos);
  const board = pos.board.slice(), king = findKing(board, c);
  const safe = (count === 0 || count > 2) && !noCheck && !RULES.design && king >= 0 && !isAttacked(board, king, by);
  const rayOnly = safe && onlyRayAttacksCanOpen(c);
  const mask = rayOnly && count >= 8 ? possibleKingAttackRays(board, king, by) : 255;
  const lob = safe && (squareOf(board, piece(C, by)) >= 0 || (overShots() && squareOf(board, piece(A, by)) >= 0));
  const touched: number[] = [];
  return m => {
    let rays = -1;
    if (safe) {
      if (isStill(m)) return true;
      // Only simple moves of our own non-king can use the fixed king's ray certificate.
      const own = board[m.from];
      if (own && colorOf(own) === c && typeOf(own) !== K && !m.swap && !m.shove && !m.pushes && !m.castle && !m.drop) {
        const line = king * 64;
        rays = KING_RAY[line + m.from] | (lob ? KING_RAY[line + m.to] : 0);
        for (const square of m.captures) rays |= KING_RAY[line + square];
        rays &= mask;
        if (rays === 0) return true;
      }
    }
    if (!isStill(m)) writeMoveBoard(board, m, moverOf(board, m, c), touched);
    let ok: boolean;
    if (rays > 0 && rayOnly) ok = !attackedOnRays(board, king, by, rays, K, lob ? -1 : 0);
    else {
      const k = findKing(board, c);
      ok = k < 0 || !isAttacked(board, k, by);
      if (ok && noCheck) {
        const other = findKing(board, by);
        ok = other < 0 || !isAttacked(board, other, c);
      }
    }
    for (let i = 0; i < touched.length; i++) board[touched[i]] = pos.board[touched[i]];
    touched.length = 0;
    return ok;
  };
}

export function legalMoves(pos: Position, mode: GenMode = 'all'): Move[] {
  const moves = pseudoMoves(pos, mode), legal = legalProbe(pos, moves.length);
  let kept = 0;
  for (const m of moves) if (legal(m)) moves[kept++] = m;
  moves.length = kept;
  return moves;
}

export function hasLegalMove(pos: Position): boolean {
  const legal = legalProbe(pos, 0), c = pos.turn;
  if (pos.haste === undefined && !pos.free && !pos.marks && !pos.beastRun) {
    const moves: Move[] = [];
    for (let s = 0; s < 64; s++) if (pos.board[s] && colorOf(pos.board[s]) === c) {
      moves.length = 0;
      genPiece(pos.board, s, 'all', moves, 'single');
      if (moves.some(legal)) return true;
    }
  }
  return pseudoMoves(pos).some(legal);
}

/** Classic capture generation with castling off emits only the two adjacent en-passant probes. */
export function hasLegalEnPassant(pos: Position): boolean {
  if (!RULES.classicChess || pos.ep === undefined || pos.ep < 0 || pos.haste !== undefined) return false;
  const moves: Move[] = [];
  genClassic(pos.board, pos.turn, 0, pos.ep, 'captures', moves);
  if (pos.free) filterFree(pos.turn, true, moves);
  filterPositionMarks(pos, moves);
  return moves.length > 0 && moves.some(legalProbe(pos, moves.length));
}

/** Accept a saved duplicate Strike move during replay when its ordinary twin is legal. */
export function legacyStrikeMove(pos: Position, twin: Move, via?: 'mirror' | 'mirrorb'): Move | null {
  if (pos.haste !== undefined || pos.free) return null;
  const c = pos.turn, used = pos.used?.[c] ?? 0, ctx = cardCtx(pos, c);
  if (!canSpend(c, used, ctx.drawn) || !ready('Strike', ctx.move)) return null;
  const hand = handOf(c);
  if (!hand.length) {
    if (via || powerOf(c) !== 'Strike') return null;
  } else {
    const n = heldCount(c, ctx.drawn);
    const has = (name: CardName): boolean => {
      for (let k = 0; k < n; k++) if (cardAt(c, k) === name && !(used >> k & 1) && ready(name, ctx.move)) return true;
      return false;
    };
    if (!via) { if (!has('Strike')) return null; }
    else if (via === 'mirror') { if (!has('Mirror') || ctx.last !== 'Strike') return null; }
    else if (!has('MirrorB') || !has('Strike')) return null;
  }
  if (twin.power || twin.swap || twin.shove || twin.pushes || twin.promo || twin.drop || twin.castle || twin.pass) return null;
  const p = pos.board[twin.from];
  if (!p || colorOf(p) !== c || typeOf(p) === K || (typeOf(p) === P && !RULES.strikePawns)) return null;
  const capture = RULES.strikeMode === 'capture';
  if (twin.captures.length > 1) return null;
  const target = twin.captures.length ? twin.captures[0] : twin.to;
  const edge = typeOf(p) === P && (rank(target) === 0 || rank(target) === 7);
  if (!twin.captures.length) {
    if (capture || twin.from === twin.to || edge || !guardMayLand(p, target)) return null;
  } else {
    const v = pos.board[target];
    if (!RULES.strikeCaptures || !v || colorOf(v) === c || typeOf(v) === K || !canCapture(p, typeOf(v))) return null;
    if (typeOf(p) === P && inLight(pos.board, target, (c ^ 1) as Color)) return null;
    if (capture ? twin.to !== twin.from : (twin.to !== target || edge || !guardMayLand(p, target))) return null;
  }
  // Unobstructed queen ray from mover to target (a Paladin jump over a friend is never a Strike).
  const df = file(target) - file(twin.from), dr = rank(target) - rank(twin.from);
  if ((!df && !dr) || (df !== 0 && dr !== 0 && Math.abs(df) !== Math.abs(dr))) return null;
  const sf = Math.sign(df), sr = Math.sign(dr);
  for (let s = step(twin.from, sf, sr); s !== target; s = step(s, sf, sr)) if (s < 0 || pos.board[s]) return null;
  const selfRemove = paladinLeaves(pos.board, p, twin.captures);
  const m: Move = { from: twin.from, to: twin.to, captures: [...twin.captures], power: 'strike' };
  if (selfRemove) m.selfRemove = true;
  if (via) m.via = via;
  return m;
}

/** A material draw needs proof that no legal sequence can give mate. */
export function insufficientMaterial(board: Uint8Array): boolean {
  return !!deadBoard(board);
}

// Distinguish the two endings in which even a live Strike cannot help. A far2 Archer
// checks only at distance two and covers none of the checked king's adjacent squares.
type DeadBoard = 'kings' | 'archer' | 'other';
function deadBoard(board: Uint8Array, legacy = false): DeadBoard | false {
  let sides = 0, pieces = 0, bishops = 0, bishopColor = -1, archer: Color | undefined;
  const others = [0, 0];
  for (let s = 0; s < 64; s++) {
    const p = board[s];
    if (!p) continue;
    const t = typeOf(p);
    if (t === K) continue;
    // Leave catapult endings open. An enemy piece can serve as its screen.
    if (t === P || t === R || t === Q || t === M || t === S || t === C || t === T || (t === A && (legacy || RULES.archerShots !== 'far2'))) return false;
    if (t === O && !RULES.ogreNoCapture) return false;
    if (t === G && RULES.guardCaptures === 'any') return false; // a commoner guard mates with a king; a pawn-only guard cannot
    if (t === L && RULES.paladinChecks) return false; // a paladin that may take a king can mate with one
    if (t !== B && t !== N && t !== V && t !== A) { others[colorOf(p)]++; continue; }
    if (t === A) archer = colorOf(p);
    sides |= 1 << colorOf(p);
    pieces++;
    if (t === B) {
      const color = (file(s) + rank(s)) & 1;
      if (bishopColor !== -1 && bishopColor !== color) return false;
      bishopColor = color;
      bishops++;
    }
    if (sides === 0b11 && bishops !== pieces) return false;
  }
  if (bishops !== pieces && pieces > 1) return false;
  // A guard, a paladin or an ogre can block an escape square, and a Freeze or an Ice Wall can keep
  // it there (K+N vs K+L, K+N+G vs K, K+A vs K+G). With a minor, it plays on.
  if (pieces && (others[WHITE] || others[BLACK])) return false;

  const white = powerOf(WHITE), black = powerOf(BLACK);
  if (RULES.darknessKingStep2 && RULES.darknessKingStepTakes && (white === 'Darkness' || black === 'Darkness')) return false;
  if (!legacy && !others[WHITE] && !others[BLACK] && (!pieces || archer !== undefined)) {
    // A king can imprison a Mercy king in a corner. Two Mercy kings cannot check one another.
    if (!RULES.mercyCaptures && (white === 'Mercy') !== (black === 'Mercy')) return false;
    if (RULES.deathTouchReach && (white === 'DeathTouch' || black === 'DeathTouch')) {
      // The public vertical reach cannot mate alone. An Archer can cover the last escape.
      if (!RULES.deathTouchReachForwardBack || (archer !== undefined && powerOf(archer) === 'DeathTouch')) return false;
    }
    return pieces ? 'archer' : 'kings';
  }
  // These readings change which squares a king can attack, so the usual mate proof no longer holds.
  if (!RULES.mercyCaptures && (white === 'Mercy' || black === 'Mercy')) return false;
  if (RULES.deathTouchReach && (white === 'DeathTouch' || black === 'DeathTouch')) return false;
  if (bishops > 1) {
    // These moves can change a bishop's square colour. The board alone cannot prove the draw.
    if (white === 'Flight' || black === 'Flight' || anyDeck('Flight') || anyDeck('Curse') || anyDeck('EarthQuake') || anyDeck('EarthQuakeB')) return false;
  }
  return 'other';
}

/**
 * Material draw under the active rules; an unspent Strike can still change mating potential, and so
 * can a piece that may still enter: a Salvation card with a returnable piece in the reserve
 * (`lost`; check a single return to bare kings, otherwise keep the game open), or a waiting guard (`waiting`) when guards mate
 * (`guardCaptures: 'any'`) or, beside a minor, when the reserve lets it enter as a blocker, and so can a Morph or MorphB card while the side has a piece to morph
 * (conservative: any piece but the king), and an unplayed Spawn card of any reading (a new pawn can
 * still promote; conservative: whether or not a square is free now). A card counts while a Mirror may copy it (the opponent
 * played it last, `last`) or a Growth may still draw it from the pile (`drawn`). The other card-only
 * cards need no clause: like Flight, each moves or takes pieces but changes no type and adds no
 * attacked square, so the material that can mate stays what the board shows. MorphP changes a type
 * but needs a pawn, and a pawn on the board already keeps the game open (`insufficientMaterial`).
 */
export function materialDraw(board: Uint8Array, used?: readonly [number, number], lost?: ArrayLike<number>, waiting?: ArrayLike<number>,
  drawn?: ArrayLike<number>, last?: readonly (CardName | undefined)[], marked = false, legacy = false): boolean {
  // The board first: it is the cheap test (a pawn or a rook ends it), and the search asks at every node.
  if (!RULES.insufficientMaterial) return false;
  const ending = deadBoard(board, legacy);
  if (!ending) return false;
  // A frozen Archer can block its own king against Death Touch. The mark remains
  // live between playing the card and moving the king, even though the card is spent.
  if (ending === 'archer' && marked && (powerOf(WHITE) === 'DeathTouch' || powerOf(BLACK) === 'DeathTouch')) return false;
  if (RULES.guardCaptures === 'any' && !!waiting && (waiting[0] > 0 || waiting[1] > 0)) return false;
  // A guard that may still enter can block a king beside a minor, as one on the board can (`insufficientMaterial`).
  if (RULES.guardReserve !== 'off' && !!waiting && (waiting[0] > 0 || waiting[1] > 0) && board.some(p => typeOf(p) === B || typeOf(p) === N || typeOf(p) === V || typeOf(p) === A)) return false;
  return !liveCard(ending, board, WHITE, used, drawn, lost, waiting, last) && !liveCard(ending, board, BLACK, used, drawn, lost, waiting, last);
}

const growthCard = (card: CardName | undefined): boolean => card === 'Growth' || card === 'GrowthB';

/** Furthest reachable draw, spending copies before the original Growth so that MirrorB keeps its source. */
function reachableDraws(c: Color, used: number, drawn: number, mirrorGrowth: boolean): number {
  while (drawn < RULES.piles[c].length && heldCount(c, drawn) < HAND_MAX) {
    let growth = -1, mirror = -1, copyOwn = -1;
    for (let i = 0; i < heldCount(c, drawn); i++) {
      if (used & (1 << i)) continue;
      const card = cardAt(c, i);
      if (growthCard(card)) growth = i;
      else if (card === 'MirrorB') copyOwn = i;
      else if (card === 'Mirror' && mirrorGrowth) mirror = i;
    }
    const spend = growth >= 0 && copyOwn >= 0 ? copyOwn : mirror >= 0 ? mirror : growth;
    if (spend < 0) break;
    used |= 1 << spend;
    drawn++;
  }
  return drawn;
}

/** Cards that can still introduce mating material. A Mirror may also copy a future opposing Growth. */
function liveCard(ending: DeadBoard, board: Uint8Array, c: Color, used?: readonly [number, number], drawn?: ArrayLike<number>,
  lost?: ArrayLike<number>, waiting?: ArrayLike<number>, last?: readonly (CardName | undefined)[]): boolean {
  const u = used?.[c] ?? 0, d = drawn?.[c] ?? 0;
  if (!handOf(c).length) return ending === 'other' && powerOf(c) === 'Strike' && canSpend(c, u);
  const other = (c ^ 1) as Color, theirLast = last?.[other], otherDrawn = drawn?.[other] ?? 0;
  const canCopyGrowth = growthCard(theirLast) || (RULES.piles[c].length > d && inDeck(c, 'Mirror') &&
    reachableDraws(other, used?.[other] ?? 0, otherDrawn, growthCard(last?.[c])) > otherDrawn);
  const reachable = reachableDraws(c, u, d, canCopyGrowth);
  // MirrorB's copy leaves the original playable. For non-draw faces one use already suffices.
  const mayPlay = (card: CardName) => holdsCard(c, u, card, reachable) ||
    (theirLast === card && holdsCard(c, u, 'Mirror', reachable));
  if (ending === 'other' && mayPlay('Strike')) return true;
  if (ending === 'archer' && RULES.deathTouchReach) {
    if (powerOf(c) === 'DeathTouch' && !(powerOf(other) === 'Darkness' && RULES.darknessKingStep2) && mayPlay('Freeze')) return true;
    if (powerOf(other) === 'DeathTouch' && mayPlay('GiftRing')) return true;
  }
  // On a board of same-colour Bishops, two enemy Bishops can flank a
  // square of the other colour. Keep that resource live until it is spent.
  if (mayPlay('CrashLanding')) {
    let own = false, enemies = 0;
    for (const p of board) if (typeOf(p) === B) {
      if (colorOf(p) === c) own = true;
      else enemies++;
    }
    if (own && enemies >= 2) return true;
  }
  if (lost && mayPlay('Salvation')) for (let t = 1; t < 16; t++) if (returnable(t) && lost[c * 16 + t] > 0) {
    if (ending !== 'kings') return true;
    for (let side = 0; side < 2; side++) for (let type = 1; type < 16; type++) {
      const allowed = side === c && type === t ? 1 : 0;
      if (returnable(type) && lost[side * 16 + type] > allowed) return true;
    }
    // Only one piece can return to bare kings. Check its material with the remaining resources
    // (including a waiting Guard). No further return is possible, so this never recurses again.
    const after = board.slice(), home = c === WHITE ? 0 : 56;
    after[after.indexOf(0, home)] = piece(t as PieceType, c);
    return !materialDraw(after, used, undefined, waiting, drawn, last);
  }
  if (mayPlay('Morph') || mayPlay('MorphB')) {
    if ((waiting?.[c] ?? 0) > 0 && RULES.guardReserve !== 'off') return true;
    if (board.some(p => p && colorOf(p) === c && typeOf(p) !== K)) return true;
  }
  for (const card of SPAWNS) if (mayPlay(card)) return true;
  return false;
}
/** The Spawn cards (`liveCard`). */
const SPAWNS: readonly CardName[] = ['Spawn', 'SpawnK', 'Spawn2', 'SpawnK2'];
export type Status = 'playing' | 'checkmate' | 'stalemate' | 'draw50' | 'drawRepetition' | 'drawMaterial';

/**
 * Pure: repetition needs move history, so only `Game.status` can report 'drawRepetition'.
 * `legal` gives the legal list of `pos` when the caller keeps it; it is asked only when a list is necessary.
 */
export function status(pos: Position, legal?: () => Move[]): Status {
  if (findKing(pos.board, pos.turn) < 0) return 'checkmate';
  if (legal ? legal().length === 0 : !hasLegalMove(pos)) return inCheck(pos) ? 'checkmate' : 'stalemate';
  if (RULES.fiftyMove && pos.halfmove >= 100) return 'draw50';
  if (materialDraw(pos.board, pos.used, pos.lost, pos.waiting, pos.drawn, pos.last, !!pos.marks)) return 'drawMaterial';
  return 'playing';
}

export function perft(pos: Position, depth: number): number {
  if (depth === 0) return 1;
  const moves = legalMoves(pos);
  if (depth === 1) return moves.length;
  let n = 0;
  for (const m of moves) n += perft(makeMove(pos, m), depth - 1);
  return n;
}

/** Set only inside `legacyMarchMove`: the March card branch then offers the twins the always-on March king's side had before 2026-12-08. */
let LEGACY_MARCH = false;
/**
 * Accept a saved March card move (`e3-e5!M`, through a Mirror card `!M!Y` or `!M!Z`) during replay beside an always-on March king.
 * Before 2026-12-08 the engine offered that card twin of the king's plain double step; `twin` is the plain move. The result is the
 * move the old engine generated, so `makeMove` spends the card as it did. The live list and the search never offer it.
 */
export function legacyMarchMove(pos: Position, twin: Move, via?: 'mirror' | 'mirrorb'): Move | null {
  if (!marchAlways(pos.turn)) return null;
  if (twin.power || twin.swap || twin.shove || twin.pushes || twin.drop || twin.castle || twin.pass || twin.captures.length) return null;
  const p = pos.board[twin.from];
  if (!p || typeOf(p) !== P || colorOf(p) !== pos.turn) return null;
  let legal: Move[];
  LEGACY_MARCH = true;
  try { legal = legalMoves(pos); } finally { LEGACY_MARCH = false; }
  return legal.find(m => m.power === 'march' && m.from === twin.from && m.to === twin.to && m.promo === twin.promo && m.via === via) ?? null;
}
