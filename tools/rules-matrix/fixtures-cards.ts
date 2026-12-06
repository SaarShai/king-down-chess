/**
 * The card fixtures: for each of the 36 cards, the verified base scenario of the scout maps
 * (runs/tools/rules-matrix-and-fuzzer/scout/cards-a.md, cards-b.md section 1) under the product card
 * patch, `gameConfig('play').rules('cards', [null, null], hands)` = `{ ...POWERS_BALANCED, kings:
 * [null, null], hands }` (SPEC 10 decision 2). A fixture adds a lab key only when the card cannot fire
 * under the product patch (Growth and GrowthB need a pile: `piles`); its `labKeys` name it.
 *
 * A shape holds the card's building blocks for the pair composer, as data: the roles (mover, target,
 * lender) with the piece types the scouts verified by execution, and one placement from White's view.
 * `placeShape` places it for either colour; `shapeFixture` builds the fixture of a colour, and Black's
 * moves are White's moves mirrored, checked against Black's legal list.
 *
 * Every step of a line resolves against the legal list by LAN plus tag plus `via`, and exactly one
 * legal move must match: LAN alone is not unique (scout/statuses.md G2). The scenario stores the move objects.
 */
import type { Mark } from '../../src/rules/engine';
import type { CardName, Rules } from '../../src/rules/rules';
import { canon, moveToJson, scenarioStart, type Api, type Color, type ItemRef, type Move, type MoveJson, type Ply, type Position, type Scenario } from './types';

/** Who the role is, which piece types the scouts verified by execution, and whether a king may take it. */
export interface RoleSpec {
  side: 'own' | 'enemy' | 'either';
  /** Piece letters (`LETTERS`), uppercase. */
  types: string;
  king: boolean;
  /** Where it must stand, in words (the composer reads the placement for squares). */
  where: string;
}

/** One step of a line: the LAN as `toLan` prints it, and optionally the tag (null = no tag) and `via`. */
export interface Step { lan: string; power?: string | null; via?: 'mirror' | 'mirrorb' }

export interface CardShape {
  card: CardName;
  tag: string;
  mover: RoleSpec | null;
  target: RoleSpec | null;
  lender?: RoleSpec;
  /** White's view: own and enemy pieces by square name (kings on e1 and e8 unless given). */
  own: Record<string, string>;
  enemy: Record<string, string>;
  moverSq?: string;
  targetSq?: string;
  /** The side that moves first: 'enemy' when the opponent must play a card before (Mirror). */
  first?: 'own' | 'enemy';
  hands: { own: CardName[]; enemy: CardName[] };
  piles?: { own: CardName[] };
  /** Position state that the scout FEN seeds, from White's view. */
  state?: { lostOwn?: string; markOwn?: Mark };
  /** Lab keys beside the product patch (decision 2), with their values. */
  lab?: Partial<Rules>;
  line: Step[];
  /** The ply of the line where the card is played. */
  fire: number;
  /** The ply where a standing effect bites (the intercept test runs there). */
  bite?: number;
  /**
   * The allowed types that this placement does not fire with (`placeShape` type override), by
   * execution: the geometry suits the default type, so the composer picks another square for these.
   */
  misses?: { mover?: string; target?: string };
  /** The scout FEN of the constructor, when the shape reproduces it exactly. */
  scoutFen?: string;
  source: string;
}

const ALL = 'PNBRQALGMSOCVT';
const NON_PAWN = 'NBRQALGMSOCVT';
const role = (side: RoleSpec['side'], types: string, where: string, king = false): RoleSpec => ({ side, types, king, where });

/** The 36 card shapes, in `CARDS_LIST` order. Types and squares come from the scout maps (section per card). */
export const CARD_SHAPES: readonly CardShape[] = [
  { card: 'Freeze', tag: 'freeze', mover: null, target: role('enemy', ALL, 'any square'), own: {}, enemy: { d5: 'N' }, targetSq: 'd5',
    hands: { own: ['Freeze'], enemy: [] }, line: [{ lan: '!F:d5' }, { lan: '--' }, { lan: 'Ke8-d7' }], fire: 0, bite: 2,
    scoutFen: '4k3/8/8/3n4/8/8/8/4K3 w - - 0 1', source: 'cards-a 1' },
  { card: 'IceWall', tag: 'ward', mover: null, target: role('own', ALL, 'a square an enemy piece may capture'), own: { a4: 'R' }, enemy: { c2: 'B' }, targetSq: 'a4',
    hands: { own: ['IceWall'], enemy: [] }, line: [{ lan: '!W:a4' }, { lan: '--' }, { lan: 'Bc2-d3' }], fire: 0, bite: 2,
    scoutFen: '4k3/8/8/8/R7/8/2b5/4K3 w - - 0 1', source: 'cards-a 2' },
  { card: 'Strike', tag: 'strike', mover: role('own', 'NBRAGMSOCVT', 'a queen line to an empty square its own moves do not reach (pawns off under the product patch)'), target: null,
    own: { a1: 'N' }, enemy: {}, moverSq: 'a1', hands: { own: ['Strike'], enemy: [] }, line: [{ lan: 'Na1-a5!' }], fire: 0,
    scoutFen: '4k3/8/8/8/8/8/8/N3K3 w - - 0 1', source: 'cards-a 3' },
  { card: 'Haste', tag: 'haste', mover: role('own', ALL, 'any ordinary quiet move under the product patch', true), target: null,
    own: { a1: 'R' }, enemy: {}, moverSq: 'a1', hands: { own: ['Haste'], enemy: [] }, line: [{ lan: 'Ra1-a4!H' }, { lan: 'Ra4-b4' }], fire: 0, bite: 1,
    scoutFen: '4k3/8/8/8/8/8/8/R3K3 w - - 0 1', source: 'cards-a 4' },
  { card: 'Flight', tag: 'flight', mover: role('own', NON_PAWN, 'any square; it lands on an empty square of its own half'), target: null,
    own: { a1: 'N' }, enemy: {}, moverSq: 'a1', hands: { own: ['Flight'], enemy: [] }, line: [{ lan: 'Na1~h4' }], fire: 0,
    scoutFen: '4k3/8/8/8/8/8/8/N3K3 w - - 0 1', source: 'cards-a 5' },
  { card: 'Sacrifice', tag: 'sacrifice', mover: role('own', 'P', 'any pawn'), target: role('own', 'NBRQALMSOCVT', 'a lost piece in the reserve (never P, G, K)'),
    own: { a2: 'P' }, enemy: {}, moverSq: 'a2', state: { lostOwn: 'N' }, hands: { own: ['Sacrifice'], enemy: [] }, line: [{ lan: '!S:a2=N' }], fire: 0,
    scoutFen: '4k3/8/8/8/8/8/P7/4K3 w - - 0 1 lN', source: 'cards-a 6' },
  { card: 'March', tag: 'march', mover: role('own', 'P', 'a pawn off its start rank with two empty squares ahead'), target: null,
    own: { a3: 'P' }, enemy: {}, moverSq: 'a3', hands: { own: ['March'], enemy: [] }, line: [{ lan: 'a3-a5!M' }], fire: 0,
    scoutFen: '4k3/8/8/8/8/P7/8/4K3 w - - 0 1', source: 'cards-a 7' },
  { misses: { mover: 'B' }, card: 'Leap', tag: 'leap', mover: role('own', 'BRQ', 'a line with own pawns next to it'), target: null,
    own: { a1: 'R', a2: 'P' }, enemy: {}, moverSq: 'a1', hands: { own: ['Leap'], enemy: [] }, line: [{ lan: 'Ra1-a3!L' }], fire: 0,
    scoutFen: '4k3/8/8/8/8/8/P7/R3K3 w - - 0 1', source: 'cards-a 8' },
  { misses: { mover: 'RQLC' }, card: 'Mimic', tag: 'mimic', mover: role('own', NON_PAWN, 'a square the lender\'s quiet move reaches and its own does not'), target: null,
    lender: role('own', NON_PAWN, 'anywhere: another own type'), own: { b1: 'N', h1: 'R' }, enemy: {}, moverSq: 'b1',
    hands: { own: ['Mimic'], enemy: [] }, line: [{ lan: 'Nb1-b5!X' }], fire: 0, scoutFen: '4k3/8/8/8/8/8/8/1N2K2R w - - 0 1', source: 'cards-a 9' },
  { misses: { mover: 'B' }, card: 'Vault', tag: 'vault', mover: role('own', 'BRQ', 'a line with exactly one piece on it'), target: role('either', 'PNBRQALGMSOCVT', 'the one jumped piece', true),
    own: { a1: 'R' }, enemy: { a2: 'P' }, moverSq: 'a1', targetSq: 'a2', hands: { own: ['Vault'], enemy: [] }, line: [{ lan: 'Ra1-a3!V' }], fire: 0,
    scoutFen: '4k3/8/8/8/8/8/p7/R3K3 w - - 0 1', source: 'cards-a 10' },
  { card: 'Curse', tag: 'curse', mover: null, target: role('enemy', ALL, 'an enemy piece with an empty neighbour square'), own: {}, enemy: { d5: 'N' }, targetSq: 'd5',
    hands: { own: ['Curse'], enemy: [] }, line: [{ lan: '!C:d5-d4' }], fire: 0, scoutFen: '4k3/8/8/3n4/8/8/8/4K3 w - - 0 1', source: 'cards-a 11' },
  { misses: { mover: 'B', target: 'N' }, card: 'SkyLift', tag: 'skylift', mover: role('own', NON_PAWN, 'any square'), target: role('own', NON_PAWN, 'any square, another type'),
    own: { a1: 'N', h1: 'B' }, enemy: {}, moverSq: 'a1', targetSq: 'h1', hands: { own: ['SkyLift'], enemy: [] }, line: [{ lan: '!K:a1<>h1' }], fire: 0,
    scoutFen: '4k3/8/8/8/8/8/8/N3K2B w - - 0 1', source: 'cards-a 12' },
  { card: 'Salvation', tag: 'salvation', mover: null, target: role('own', 'NBRQALMSOCVT', 'a lost piece; it enters on an empty first-rank square'),
    own: {}, enemy: {}, state: { lostOwn: 'N' }, hands: { own: ['Salvation'], enemy: [] }, line: [{ lan: 'N@b1!R' }], fire: 0,
    scoutFen: '4k3/8/8/8/8/8/8/4K3 w - - 0 1 lN', source: 'cards-a 13' },
  { card: 'Rage', tag: 'rage', mover: role('own', ALL, 'any ordinary move', true), target: null,
    own: { a1: 'R' }, enemy: {}, moverSq: 'a1', hands: { own: ['Rage'], enemy: [] }, line: [{ lan: 'Ra1-a4!A' }, { lan: 'Ra4-a5' }], fire: 0, bite: 1,
    scoutFen: '4k3/8/8/8/8/8/8/R3K3 w - - 0 1', source: 'cards-a 14' },
  { card: 'RageB', tag: 'rageb', mover: role('own', ALL, 'any ordinary move', true), target: null,
    own: { a1: 'R' }, enemy: { a7: 'P' }, moverSq: 'a1', hands: { own: ['RageB'], enemy: [] }, line: [{ lan: 'Ra1-a4!B' }, { lan: 'Ra4xa7' }], fire: 0, bite: 1,
    scoutFen: '4k3/p7/8/8/8/8/8/R3K3 w - - 0 1', source: 'cards-a 15' },
  { card: 'Mirror', tag: '', mover: null, target: null, own: { b2: 'N' }, enemy: { d5: 'N' }, first: 'enemy', targetSq: 'd5',
    hands: { own: ['Mirror'], enemy: ['Freeze'] }, line: [{ lan: '!F:b2' }, { lan: '--' }, { lan: '!F:d5!Y' }, { lan: '--' }, { lan: 'Ke8-d7' }], fire: 2, bite: 4,
    source: 'cards-a 16 (played instead of the seeded last field: Black freezes, then White mirrors it)' },
  { card: 'MirrorB', tag: '', mover: role('own', ALL, 'the copied card\'s mover', true), target: null,
    own: { a1: 'R' }, enemy: {}, moverSq: 'a1', hands: { own: ['MirrorB', 'Haste'], enemy: [] }, line: [{ lan: 'Ra1-a4!H!Z' }], fire: 0,
    scoutFen: '4k3/8/8/8/8/8/8/R3K3 w - - 0 1', source: 'cards-a 17' },
  { card: 'Firewall', tag: 'firewall', mover: role('own', 'K', 'the own king anchors the mark', true), target: role('own', ALL, 'every own piece'),
    own: { a4: 'R' }, enemy: { c2: 'B' }, hands: { own: ['Firewall'], enemy: [] }, line: [{ lan: '!P' }, { lan: '--' }, { lan: 'Bc2-d3' }], fire: 0, bite: 2,
    scoutFen: '4k3/8/8/8/R7/8/2b5/4K3 w - - 0 1', source: 'cards-a 18' },
  { card: 'FirewallB', tag: 'firewallb', mover: role('own', ALL, 'next to the target'), target: role('enemy', ALL, 'next to the mover'),
    own: { c4: 'N' }, enemy: { d5: 'P' }, moverSq: 'c4', targetSq: 'd5', hands: { own: ['FirewallB'], enemy: [] }, line: [{ lan: '!E:c4<>d5' }], fire: 0,
    scoutFen: '4k3/8/8/3p4/2N5/8/8/4K3 w - - 0 1', source: 'cards-b FirewallB' },
  { card: 'EarthQuake', tag: 'quake', mover: null, target: role('either', ALL, 'next to the chosen square, an empty square behind it'),
    own: {}, enemy: { d5: 'N' }, targetSq: 'd5', hands: { own: ['EarthQuake'], enemy: [] }, line: [{ lan: '!Q:d4' }], fire: 0,
    scoutFen: '4k3/8/8/3n4/8/8/8/4K3 w - - 0 1', source: 'cards-b EarthQuake' },
  { card: 'EarthQuakeB', tag: 'quakeb', mover: null, target: role('either', ALL, 'next to a square that is next to an own piece'),
    own: { c3: 'N' }, enemy: { d5: 'N' }, targetSq: 'd5', hands: { own: ['EarthQuakeB'], enemy: [] }, line: [{ lan: '!U:d4' }], fire: 0,
    scoutFen: '4k3/8/8/3n4/8/2N5/8/4K3 w - - 0 1', source: 'cards-b EarthQuakeB' },
  { misses: { mover: 'BL' }, card: 'Burn', tag: 'burn', mover: role('own', 'NBRALMSOCVT', 'a queen line to the target its own capture does not reach (no Q, no L under paladinReturn off)'),
    target: role('enemy', 'PNBRQALMSOCVT', 'd4, e4, d5 or e5, the first piece on the line'), own: { a2: 'R' }, enemy: { d5: 'N' }, moverSq: 'a2', targetSq: 'd5',
    hands: { own: ['Burn'], enemy: [] }, line: [{ lan: 'Ra2xd5!N' }], fire: 0, scoutFen: '4k3/8/8/3n4/8/8/R7/4K3 w - - 0 1', source: 'cards-b Burn' },
  { misses: { mover: 'BL' }, card: 'FireStarter', tag: 'firestarter', mover: role('own', 'NBRALMSOCVT', 'a queen line to the target its own capture does not reach'),
    target: role('enemy', 'PNBRQALMSOCVT', 'the enemy back rank, the first piece on the line'), own: { c6: 'R' }, enemy: { a8: 'N' }, moverSq: 'c6', targetSq: 'a8',
    hands: { own: ['FireStarter'], enemy: [] }, line: [{ lan: 'Rc6xa8!T' }], fire: 0, scoutFen: 'n3k3/8/2R5/8/8/8/8/4K3 w - - 0 1', source: 'cards-b FireStarter' },
  { misses: { mover: 'NV' }, card: 'Control', tag: 'control', mover: role('own', NON_PAWN, 'next to the lender'), target: role('enemy', 'PNBRQALMSOCVT', 'a victim of the lent move'),
    lender: role('own', NON_PAWN, 'next to the mover, another type'), own: { a1: 'R', b1: 'N' }, enemy: { b3: 'P' }, moverSq: 'a1', targetSq: 'b3',
    hands: { own: ['Control'], enemy: [] }, line: [{ lan: 'Ra1xb3!O' }], fire: 0, scoutFen: '4k3/8/8/8/8/1p6/8/RN2K3 w - - 0 1', source: 'cards-b Control' },
  { card: 'Rescue', tag: 'rescue', mover: null, target: role('either', ALL, 'the piece under the own mark (live or left 0)', true),
    own: {}, enemy: { d6: 'N' }, targetSq: 'd6', state: { markOwn: { sq: 43, left: 0 } }, hands: { own: ['Rescue'], enemy: [] },
    line: [{ lan: '!D:d6' }, { lan: '--' }, { lan: 'Ke8-e7' }], fire: 0, bite: 2, scoutFen: '4k3/8/3n4/8/8/8/8/4K3 w - - 0 1 md6w0', source: 'cards-b Rescue' },
  { card: 'Growth', tag: 'growth', mover: null, target: null, own: { a1: 'R' }, enemy: {}, hands: { own: ['Growth'], enemy: [] }, piles: { own: ['Haste'] },
    line: [{ lan: '!G' }, { lan: 'Ke8-d7' }, { lan: 'Ra1-a2' }], fire: 0, bite: 2,
    scoutFen: '4k3/8/8/8/8/8/8/R3K3 w - - 0 1', source: 'cards-b Growth (pile Haste instead of Freeze, so the drawn card has a move on this board)' },
  { card: 'GrowthB', tag: 'growthb', mover: null, target: null, own: { a1: 'R' }, enemy: {}, hands: { own: ['GrowthB'], enemy: [] }, piles: { own: ['Haste'] },
    line: [{ lan: '!G+' }, { lan: 'Ra1-a2' }], fire: 0, bite: 1,
    scoutFen: '4k3/8/8/8/8/8/8/R3K3 w - - 0 1', source: 'cards-b GrowthB (pile Haste instead of Freeze)' },
  { card: 'Rally', tag: 'rally', mover: role('own', ALL, 'a quiet ordinary move', true), target: null,
    own: { a1: 'R' }, enemy: {}, moverSq: 'a1', hands: { own: ['Rally'], enemy: [] }, line: [{ lan: 'Ra1-a4!J' }, { lan: 'Ke1-d1' }], fire: 0, bite: 1,
    scoutFen: '4k3/8/8/8/8/8/8/R3K3 w - - 0 1', source: 'cards-b Rally' },
  { card: 'Morph', tag: 'morph', mover: role('own', NON_PAWN, 'any square; no second S or G'), target: null,
    own: { a1: 'R' }, enemy: {}, moverSq: 'a1', hands: { own: ['Morph'], enemy: [] }, line: [{ lan: '!I:a1=Q' }], fire: 0,
    scoutFen: '4k3/8/8/8/8/8/8/R3K3 w - - 0 1', source: 'cards-b Morph' },
  { card: 'MorphB', tag: 'morphb', mover: role('own', NON_PAWN, 'any square; never into a queen'), target: null,
    own: { a1: 'R' }, enemy: {}, moverSq: 'a1', hands: { own: ['MorphB'], enemy: [] }, line: [{ lan: '!I+:a1=B' }], fire: 0,
    scoutFen: '4k3/8/8/8/8/8/8/R3K3 w - - 0 1', source: 'cards-b MorphB' },
  { card: 'Spawn', tag: 'spawn', mover: null, target: null, own: {}, enemy: {}, hands: { own: ['Spawn'], enemy: [] }, line: [{ lan: 'P@c2!S' }], fire: 0,
    scoutFen: '4k3/8/8/8/8/8/8/4K3 w - - 0 1', source: 'cards-b Spawn' },
  { card: 'SpawnK', tag: 'spawnk', mover: null, target: null, own: {}, enemy: {}, hands: { own: ['SpawnK'], enemy: [] }, line: [{ lan: 'P@d2!SK' }], fire: 0,
    scoutFen: '4k3/8/8/8/8/8/8/4K3 w - - 0 1', source: 'cards-b SpawnK' },
  { card: 'Spawn2', tag: 'spawn2', mover: null, target: null, own: {}, enemy: {}, hands: { own: ['Spawn2'], enemy: [] }, line: [{ lan: 'P@c2,f2!S2' }], fire: 0,
    scoutFen: '4k3/8/8/8/8/8/8/4K3 w - - 0 1', source: 'cards-b Spawn2' },
  { card: 'SpawnK2', tag: 'spawnk2', mover: null, target: null, own: {}, enemy: {}, hands: { own: ['SpawnK2'], enemy: [] }, line: [{ lan: 'P@d2,e2!SK2' }], fire: 0,
    scoutFen: '4k3/8/8/8/8/8/8/4K3 w - - 0 1', source: 'cards-b SpawnK2' },
  { card: 'MorphP', tag: 'morphp', mover: role('own', 'P', 'any pawn'), target: null, own: { e2: 'P' }, enemy: {}, moverSq: 'e2',
    hands: { own: ['MorphP'], enemy: [] }, line: [{ lan: '!IP:e2=N' }], fire: 0, scoutFen: '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1', source: 'cards-b MorphP' },
  { misses: { mover: 'N', target: 'R' }, card: 'MorphS', tag: 'morphs', mover: role('own', NON_PAWN, 'any square'), target: role('own', NON_PAWN, 'any square, another type'),
    own: { a1: 'R', h1: 'N' }, enemy: {}, moverSq: 'a1', targetSq: 'h1', hands: { own: ['MorphS'], enemy: [] }, line: [{ lan: '!IS:a1<>h1' }], fire: 0,
    scoutFen: '4k3/8/8/8/8/8/8/R3K2N w - - 0 1', source: 'cards-b MorphS' },
];

// --- Pure placement ---------------------------------------------------------------------------------

/** A piece on a square: square index, piece letter (uppercase), colour. */
export interface Placement { sq: number; letter: string; color: Color }

const sqIndex = (name: string): number => (name.charCodeAt(1) - 49) * 8 + (name.charCodeAt(0) - 97);
/** A square of White's view, for colour `c`: Black's view flips the ranks. */
export const forColor = (s: number, c: Color): number => (c === 0 ? s : s ^ 56);

/**
 * The pieces of a shape for colour `c`: the shape's own pieces in colour `c`, its enemy pieces and the
 * two kings (own e1, enemy e8 in White's view) in the other colour. `types` replaces the letter on the
 * mover or target square (the composer's type choice); the result may then not fire, so check it.
 */
export function placeShape(shape: CardShape, c: Color, types: { mover?: string; target?: string } = {}): Placement[] {
  const out: Placement[] = [];
  const add = (name: string, letter: string, side: Color) => {
    let l = letter;
    if (types.mover && name === shape.moverSq) l = types.mover;
    if (types.target && name === shape.targetSq) l = types.target;
    out.push({ sq: forColor(sqIndex(name), c), letter: l, color: side });
  };
  const o = (c ^ 1) as Color;
  if (!Object.values(shape.own).includes('K')) add('e1', 'K', c);
  if (!Object.values(shape.enemy).includes('K')) add('e8', 'K', o);
  for (const [s, l] of Object.entries(shape.own)) add(s, l, c);
  for (const [s, l] of Object.entries(shape.enemy)) add(s, l, o);
  return out;
}

/** The FEN board text of placements. */
export function placementBoard(pieces: readonly Placement[]): string {
  const board = new Array<string>(64).fill('');
  for (const p of pieces) board[p.sq] = p.color === 0 ? p.letter : p.letter.toLowerCase();
  const rows: string[] = [];
  for (let r = 7; r >= 0; r--) {
    let row = '', empty = 0;
    for (let f = 0; f < 8; f++) { const x = board[r * 8 + f]; if (!x) empty++; else { row += (empty || '') + x; empty = 0; } }
    rows.push(row + (empty || ''));
  }
  return rows.join('/');
}

/** Hands (or piles) as the rules pair for colour `c`: `own` goes to `c`, `enemy` to the other side. */
export const pairFor = <X>(c: Color, own: X[], enemy: X[]): [X[], X[]] => (c === 0 ? [own, enemy] : [enemy, own]);

/** The product card patch for these hands (decision 2), as a JSON-safe copy. */
export function productCards(api: Pick<Api, 'gameConfig'>, hands: [CardName[], CardName[]]): Partial<Rules> {
  return JSON.parse(JSON.stringify(api.gameConfig('play').rules('cards', [null, null], hands))) as Partial<Rules>;
}

/** Mirror a move for the other colour: every square flips its rank. */
export function mirrorMove(m: MoveJson): MoveJson {
  const f = (s: number) => s ^ 56;
  const out: MoveJson = { ...m, from: f(m.from), to: f(m.to), captures: m.captures.map(f) };
  if (m.shove) out.shove = { from: f(m.shove.from), to: f(m.shove.to) };
  if (m.castle) out.castle = { from: f(m.castle.from), to: f(m.castle.to) };
  if (m.pushes) out.pushes = m.pushes.map(p => ({ from: f(p.from), to: f(p.to) }));
  if (m.drop2 !== undefined) out.drop2 = f(m.drop2);
  return JSON.parse(canon(out)) as MoveJson;
}

// --- Fixtures -----------------------------------------------------------------------------------------

/** A fixture: one item, a rule patch, a start, a line of steps, and the ply where the item fires. */
export interface Fixture {
  id: string;
  item: ItemRef;
  rules: Partial<Rules>;
  fen: string;
  state?: Scenario['state'];
  /** Steps by LAN, or move objects (a mirrored line). */
  steps: (Step | MoveJson)[];
  fire: number;
  bite?: number;
  labKeys: string[];
  /** A known finding of the scout maps that this scenario shows (decision 7); none under the product patch. */
  finding?: string;
  source: string;
}

/** The start position of a shape for colour `c`: placement, side to move, then the seeded state. Call after `setRules`. */
export function shapeStart(api: Api, shape: CardShape, c: Color, types: { mover?: string; target?: string } = {}): Position {
  const first = shape.first === 'enemy' ? (c ^ 1) as Color : c;
  let pos = api.fromFen(`${placementBoard(placeShape(shape, c, types))} ${first === 0 ? 'w' : 'b'} - - 0 1`);
  if (shape.state?.lostOwn) {
    const lost = new Array<number>(32).fill(0);
    for (const l of shape.state.lostOwn) lost[c * 16 + api.LETTERS.indexOf(l)]++;
    pos = { ...pos, lost };
  }
  if (shape.state?.markOwn) {
    const k = { ...shape.state.markOwn, sq: forColor(shape.state.markOwn.sq, c) };
    pos = { ...pos, marks: (c === 0 ? [k, undefined] : [undefined, k]) as [Mark | undefined, Mark | undefined] };
  }
  return pos;
}

/** The rule patch of a shape for colour `c`: the product card patch, then the lab keys mirrored to `c`. */
export function shapeRules(api: Api, shape: CardShape, c: Color): { rules: Partial<Rules>; labKeys: string[] } {
  const rules = productCards(api, pairFor(c, [...shape.hands.own], [...shape.hands.enemy]));
  const labKeys: string[] = [];
  if (shape.piles) { rules.piles = pairFor(c, [...shape.piles.own], []); labKeys.push('piles'); }
  for (const [k, v] of Object.entries(shape.lab ?? {})) if (k !== 'piles') { (rules as Record<string, unknown>)[k] = v; labKeys.push(k); }
  return { rules, labKeys };
}

/** The White fixture of a shape (the scout's line, by LAN). */
export function shapeFixture(api: Api, shape: CardShape, c: Color = 0, steps?: (Step | MoveJson)[]): Fixture {
  const { rules, labKeys } = shapeRules(api, shape, c);
  api.setRules(rules);
  try {
    const fen = api.toFen(shapeStart(api, shape, c));
    return {
      id: `card-${shape.card}-${c === 0 ? 'w' : 'b'}`, item: { factor: 'card', id: shape.card }, rules, fen, state: { ply: api.fromFen(fen).ply },
      steps: steps ?? shape.line, fire: shape.fire, bite: shape.bite, labKeys, source: `scout/${shape.source}`,
    };
  } finally { api.setRules(); }
}

const isStep = (s: Step | MoveJson): s is Step => typeof (s as Step).lan === 'string';

/** The one legal move a step names: LAN, tag and `via` (or the move object). Throws unless exactly one matches. */
export function resolveStep(api: Api, pos: Position, legal: readonly Move[], step: Step | MoveJson): Move {
  const hits = isStep(step)
    ? legal.filter(m => api.toLan(pos, m) === step.lan && (step.power === undefined || (m.power ?? null) === step.power) && (step.via === undefined || m.via === step.via))
    : legal.filter(m => canon(m) === canon(step));
  if (hits.length !== 1) {
    const name = isStep(step) ? step.lan : canon(step);
    throw new Error(`step ${name}: ${hits.length} legal matches in ${api.toFen(pos)} (legal: ${legal.map(m => api.toLan(pos, m)).join(' ')})`);
  }
  return hits[0];
}

/** Play a fixture under its rules: the plies and the replayable scenario. Sets the rules and resets them after. */
export function playFixture(api: Api, f: Fixture): { scenario: Scenario; plies: Ply[] } {
  api.setRules(JSON.parse(JSON.stringify(f.rules)) as Partial<Rules>);
  try {
    let pos = scenarioStart(api, f);
    const plies: Ply[] = [];
    const moves: MoveJson[] = [];
    f.steps.forEach((step, index) => {
      const legalBefore = api.legalMoves(pos);
      const move = resolveStep(api, pos, legalBefore, step);
      const after = api.makeMove(pos, move);
      plies.push({ index, before: pos, move, after, legalBefore });
      moves.push(moveToJson(move));
      pos = after;
    });
    return { scenario: { id: f.id, rules: f.rules, fen: f.fen, state: f.state, moves }, plies };
  } finally { api.setRules(); }
}

/** The Black fixture of a shape: White's resolved line mirrored, each move checked against Black's legal list by `playFixture`. */
export function mirroredFixture(api: Api, shape: CardShape): Fixture {
  const white = playFixture(api, shapeFixture(api, shape, 0));
  return shapeFixture(api, shape, 1, white.scenario.moves.map(mirrorMove));
}

/** Every card fixture: White from the scout line, Black mirrored. */
export function cardFixtures(api: Api): Fixture[] {
  return CARD_SHAPES.flatMap(s => [shapeFixture(api, s, 0), mirroredFixture(api, s)]);
}

/** The shape of a card. */
export const shapeOf = (card: string): CardShape | undefined => CARD_SHAPES.find(s => s.card === card);
