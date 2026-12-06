/**
 * Verified base scenarios for the 18 piece hooks (scout/hooks.md), and the building blocks that the
 * pair composer reuses. Everything here is data plus small pure functions: no search.
 *
 * A fixture names its mode, and `fixtureRules` builds the product patch of that mode
 * (`gameConfig('play').rules`, SPEC 10 decision 2); `lab` holds the lab keys a fixture adds. Moves are
 * LAN text; `fixtureScenario` resolves each one to the one legal move that prints it.
 * `mirrorFixture` gives the other colour.
 *
 * A block places one item's pieces in a free region so that the item's move exists. Coordinates are
 * relative to the block's colour: `df` counts files to the right, `dr` counts ranks forward from
 * the region (or from the colour's own back rank when the block has a fixed rank). Upper-case
 * letters are the block colour's pieces, lower-case letters the other side's.
 */
import type { GameMode } from '../../src/rules/game-config';
import type { PieceHook } from '../../src/rules/registry';
import type { CardName, KingChoice, Rules } from '../../src/rules/rules';
import { canon, moveToJson, type Api, type Color, type ItemRef, type MoveJson, type Scenario, type ScenarioState } from './types';

// --- Fixtures --------------------------------------------------------------------------------------

export interface Fixture {
  id: string;
  /** The item that the stated ply fires. */
  item: ItemRef;
  /** The colour that plays the stated ply. */
  colour: Color;
  mode: GameMode;
  kings?: Rules['kings'];
  hands?: Rules['hands'];
  /** Lab keys over the product patch (SPEC 10 decision 2). */
  lab?: Partial<Rules>;
  fen: string;
  state?: ScenarioState;
  /** The line, as LAN; each LAN must name exactly one legal move. */
  lan: string[];
  /** The index in `lan` of the ply that fires the item. */
  ply: number;
  /**
   * The hook acts at position level on the stated ply, and the stated move is not a hook move: a
   * restriction hook proves itself by data on the ply (`direct`), so `hookMove` is false there.
   */
  positional?: true;
  note: string;
}

/** A look-alike: a move of another item with a hook's shape. The listed hooks must not fire on its stated ply. */
export interface LookAlike { fixture: Fixture; quiet: PieceHook[] }

const hook = (id: PieceHook): ItemRef => ({ factor: 'hook', id });
const NO_KINGS: Rules['kings'] = [null, null];
const king = (k: KingChoice['king'], power: KingChoice['power']): KingChoice => ({ king: k, power });

/** The rule patch of a fixture: the product patch of its mode, then its lab keys. */
export function fixtureRules(api: Api, fx: Pick<Fixture, 'mode' | 'kings' | 'hands' | 'lab'>): Partial<Rules> {
  const base = api.gameConfig('play').rules(fx.mode, fx.kings ?? NO_KINGS, fx.hands ?? [[], []]);
  return JSON.parse(JSON.stringify({ ...base, ...fx.lab })) as Partial<Rules>;
}

export const labKeysOf = (fx: Pick<Fixture, 'lab'>): string[] => Object.keys(fx.lab ?? {}).sort();

/**
 * The scenario of a fixture, with each LAN resolved to its one legal move. It calls `setRules` with
 * the fixture's patch and leaves it in force. It throws when a LAN names no legal move or more than one.
 */
export function fixtureScenario(api: Api, fx: Fixture): Scenario {
  const rules = fixtureRules(api, fx);
  api.setRules(JSON.parse(JSON.stringify(rules)) as Partial<Rules>);
  let pos = api.fromFen(fx.fen);
  if (fx.state?.ply !== undefined) pos = { ...pos, ply: fx.state.ply };
  const moves: MoveJson[] = [];
  for (const lan of fx.lan) {
    const hits = api.legalMoves(pos).filter(m => api.toLan(pos, m) === lan);
    if (hits.length !== 1) throw new Error(`${fx.id}: ${lan} names ${hits.length} legal moves in ${api.toFen(pos)}`);
    moves.push(moveToJson(hits[0]));
    pos = api.makeMove(pos, hits[0]);
  }
  return { id: fx.id, rules, fen: fx.fen, ...(fx.state ? { state: fx.state } : {}), moves };
}

const swapCase = (s: string): string => s.replace(/[a-z]/gi, x => (x === x.toUpperCase() ? x.toLowerCase() : x.toUpperCase()));
const mirrorSquares = (s: string): string => s.replace(/([a-h])([1-8])/g, (_, f: string, r: string) => f + (9 - Number(r)));

/** The FEN of the other colour: ranks reversed, colours swapped. Field 7 may hold only `u` and `l`. */
export function mirrorFen(fen: string): string {
  const [board, turn, castle, ep, half, full, extra] = fen.split(' ');
  if (castle !== '-' || ep !== '-') throw new Error(`mirrorFen: castling and en passant are not mirrored: ${fen}`);
  const rows = swapCase(board.split('/').reverse().join('/'));
  const tokens = (extra ?? '').split('/').filter(Boolean).map(t => {
    if (t.startsWith('l')) return 'l' + swapCase(t.slice(1));
    if (t.startsWith('u')) return 'u' + t.slice(1).split('.').reverse().join('.');
    throw new Error(`mirrorFen: field 7 token ${t} is not mirrored`);
  });
  return [rows, turn === 'w' ? 'b' : 'w', '-', '-', half, full, ...(tokens.length ? [tokens.join('/')] : [])].join(' ');
}

/** The same fixture for the other colour: board, turn, LAN squares, kings and hands mirrored. */
export function mirrorFixture(fx: Fixture): Fixture {
  const swap = <X>(x: readonly [X, X] | undefined): [X, X] | undefined => (x ? [x[1], x[0]] : undefined);
  return {
    ...fx,
    id: `${fx.id}.mirror`,
    colour: (fx.colour ^ 1) as Color,
    fen: mirrorFen(fx.fen),
    lan: fx.lan.map(mirrorSquares),
    kings: swap(fx.kings) as Rules['kings'] | undefined,
    hands: swap(fx.hands) as Rules['hands'] | undefined,
    ...(fx.state?.ply !== undefined ? { state: { ply: fx.state.ply ^ 1 } } : {}),
  };
}

const fx = (id: string, h: PieceHook, fen: string, lan: string[], note: string, extra: Partial<Fixture> = {}): Fixture =>
  ({ id, item: hook(h), colour: fen.split(' ')[1] === 'w' ? 0 : 1, mode: 'pieces', fen, lan, ply: lan.length - 1, note, ...extra });

const HASTE = { mode: 'powers' as const, kings: [king('Flame', 'Haste'), null] as Rules['kings'] };
const hand = (...cards: CardName[]): Partial<Fixture> => ({ mode: 'cards', hands: [cards, []] });

/** One or more verified scenarios per hook, White to play (scout/hooks.md sections 1-17). nextToKing has none: it is set-up only. */
export const HOOK_FIXTURES: readonly Fixture[] = [
  fx('royal', 'royal', 'k3r3/8/8/8/8/8/4R3/4K3 w - - 0 1', ['Re2-e5'], 'The pinned rook stays on the e-file; the check filter removes its side steps.', { positional: true }),
  fx('promotes', 'promotes', 'k7/4P3/8/8/8/8/8/K7 w - - 0 1', ['e7-e8=Q'], 'A pawn promotes on the last rank.'),
  fx('firstDoubleStep', 'firstDoubleStep', 'k7/8/8/8/8/8/4P3/K7 w - - 0 1', ['e2-e4'], 'The double step from the start rank.'),
  fx('shot', 'shot', 'k7/8/3p4/8/3A4/8/8/K7 w - - 0 1', ['Ad4*d6'], 'The archer takes two squares ahead without moving.'),
  fx('jumpsFriends', 'jumpsFriends', 'k7/8/8/8/8/8/3P4/K2L4 w - - 0 1', ['Ld1-d3'], 'The paladin passes its own pawn.'),
  fx('selfRemove', 'selfRemove', 'k7/8/8/3n4/8/8/8/K2L4 w - - 0 1', ['Ld1xd5'], 'The paladin takes a knight and leaves the board.'),
  fx('noKingCapture', 'noKingCapture', 'k7/8/8/8/8/8/8/KL6 b - - 0 1', ['Ka8-b8'], 'The black king steps onto the paladin file: legal only because the paladin gives no check.'),
  fx('immune', 'immune', '1k6/8/8/8/8/8/R3g3/4K3 w - - 0 1', ['Ke1xe2'], 'The king takes the guard; the rook may not.'),
  fx('noCapture.king', 'noCapture', 'k7/8/8/8/8/4g3/8/4K3 w - - 0 1', ['Ke1-e2'], 'The king steps next to an enemy guard, which attacks no square.'),
  fx('noCapture.own', 'noCapture', 'k7/8/8/3p4/3G4/8/8/K7 w - - 0 1', ['Ka1-b1'], 'The white guard may not take the pawn on d5.', { positional: true }),
  fx('swap', 'swap', 'k7/8/8/8/8/8/3N4/K2M4 w - - 0 1', ['Md1<>d2'], 'The maester trades squares with its knight.'),
  fx('kingSwap.long', 'kingSwap', 'k7/8/8/8/8/8/8/K6M w - - 0 1', ['Mh1<>a1'], 'The long swap with the king on the home rank.'),
  fx('kingSwap.adjacent', 'kingSwap', 'k7/8/8/8/8/8/8/KM6 w - - 0 1', ['Mb1<>a1'], 'The swap with the king next to the maester.'),
  fx('chain', 'chain', 'k7/8/3p4/3p4/3S4/8/8/K7 w - - 0 1', ['Sd4xd5xd6'], 'The beast takes twice.'),
  fx('shove', 'shove', 'k7/8/8/3p4/3O4/8/8/K7 w - - 0 1', ['Od4>d5-d6'], 'The ogre pushes the pawn and takes its square.'),
  fx('lob', 'lob', 'k7/8/3n4/8/8/3p4/8/K2C4 w - - 0 1', ['Cd1*d6'], 'The catapult takes over an enemy screen (lab piece from the FEN).'),
  fx('afterCaptureStep', 'afterCaptureStep', 'k7/8/4p3/8/3V4/8/8/K7 w - - 0 1', ['Vd4xe6-e7'], 'The reaver takes as a knight and steps on (lab piece from the FEN).'),
  fx('zoneMode', 'zoneMode', 'k7/8/8/8/3T4/8/8/K7 w - - 0 1', ['Td4-d7'], 'The templar on the capital moves as a queen (lab piece from the FEN).'),
  fx('onePerArmy', 'onePerArmy', 'k7/8/8/8/8/8/8/KN4S1 w - - 0 1', ['!I:b1=R'], 'Morph offers no second beast while the side has one.', hand('Morph')),
  fx('onePerArmy.guard', 'onePerArmy', 'k7/8/8/8/8/8/8/KNG5 w - - 0 1', ['!I:b1=R'], 'Morph offers no second guard while the side has one.', hand('Morph')),
  // Carriers (SPEC 10 decision 3): a hook move inside a copy or a lend still fires.
  fx('swap.haste', 'swap', 'k7/8/8/8/8/8/3N4/K2M4 w - - 0 1', ['Md1<>d2!H'], 'A Haste copy of the maester swap.', HASTE),
  fx('firstDoubleStep.haste', 'firstDoubleStep', 'k7/8/8/8/8/8/4P3/K7 w - - 0 1', ['e2-e4!H'], 'A Haste copy of the double step.', HASTE),
  fx('shot.rage', 'shot', 'k7/8/3p4/8/3A4/8/8/K7 w - - 0 1', ['Ad4*d6!A'], 'A Rage copy of the archer shot.', hand('Rage')),
  fx('chain.control', 'chain', 'k7/8/3p4/3p4/3NS3/8/8/K7 w - - 0 1', ['Nd4xd5xd6!O'], 'The beast lends its chain to the knight by Control.', hand('Control')),
  fx('jumpsFriends.mimic', 'jumpsFriends', 'k7/8/8/8/8/8/3P4/K2N1L2 w - - 0 1', ['Nd1-d3!X'], 'The paladin lends its jump over a friend to the knight by Mimic.', hand('Mimic')),
  fx('selfRemove.twoPly', 'selfRemove', 'k7/8/8/3n4/8/8/8/K2L4 w - - 0 1', ['Ld1-d2', 'Ka8-b8', 'Ld2xd5'], 'The hook fires on the third ply of a line.'),
];

/** The look-alikes of scout/hooks.md section 0 and section 19: none fires the listed hooks. */
export const HOOK_LOOKALIKES: readonly LookAlike[] = [
  { fixture: fx('la.skylift', 'swap', 'k7/8/8/8/8/8/8/KM4N1 w - - 0 1', ['!K:b1<>g1'], 'SkyLift sets swap.', hand('SkyLift')), quiet: ['swap', 'kingSwap'] },
  { fixture: fx('la.morphs', 'swap', 'k7/8/8/8/8/8/8/KM4N1 w - - 0 1', ['!IS:b1<>g1'], 'MorphS sets swap.', hand('MorphS')), quiet: ['swap', 'kingSwap'] },
  { fixture: fx('la.firewallb', 'swap', 'k7/8/8/8/8/8/3n4/K2M4 w - - 0 1', ['!E:d1<>d2'], 'FirewallB sets swap with an enemy.', hand('FirewallB')), quiet: ['swap', 'kingSwap'] },
  { fixture: fx('la.morph', 'promotes', 'k7/8/8/8/8/8/8/KN6 w - - 0 1', ['!I:b1=R'], 'Morph sets promo.', hand('Morph')), quiet: ['promotes', 'onePerArmy'] },
  { fixture: fx('la.morphp', 'promotes', 'k7/8/8/8/8/8/4P3/K7 w - - 0 1', ['!IP:e2=N'], 'MorphP sets promo on a pawn.', hand('MorphP')), quiet: ['promotes', 'firstDoubleStep'] },
  { fixture: fx('la.sacrifice', 'promotes', '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1 lN', ['!S:e2=N'], 'Sacrifice sets promo on a pawn.', { mode: 'powers', kings: [king('Stratus', 'Sacrifice'), null] }), quiet: ['promotes', 'firstDoubleStep'] },
  { fixture: fx('la.spawn', 'firstDoubleStep', 'k7/8/8/8/8/8/8/K7 w - - 0 1', ['P@e2!S'], 'Spawn sets drop on the start rank.', hand('Spawn')), quiet: ['firstDoubleStep', 'promotes', 'royal'] },
  { fixture: fx('la.salvation', 'shot', 'k7/8/8/8/8/8/8/K7 w - - 0 1 lN', ['N@b1!R'], 'Salvation sets drop.', hand('Salvation')), quiet: ['shot', 'swap', 'chain', 'lob', 'royal'] },
  { fixture: fx('la.deathtouch', 'shot', '4k3/8/8/8/8/3r4/3r4/4K3 w - - 0 1', ['Ke1*d2'], 'The Death Touch shot has the shot shape.', { mode: 'powers', kings: [king('Shadow', 'DeathTouch'), null] }), quiet: ['shot', 'lob'] },
  { fixture: fx('la.paladin-return', 'shot', 'k7/8/8/3n4/8/8/8/K2L4 w - - 0 1', ['Ld1*d5'], 'paladinReturn: the paladin takes and returns to its square.', { lab: { paladinReturn: true } }), quiet: ['shot', 'selfRemove', 'lob'] },
  { fixture: fx('la.lob-stay', 'shot', 'k7/8/3n4/8/8/3p4/8/K2C4 w - - 0 1', ['Cd1*d6'], 'The catapult stay lob has the shot shape.'), quiet: ['shot'] },
  { fixture: fx('la.strike-capture', 'shot', 'k7/8/8/8/8/8/8/K2A3r w - - 0 1', ['Ad1*h1!'], 'A Strike in capture mode takes without moving.', { mode: 'powers', kings: [king('Flame', 'Strike'), null], lab: { strikeMode: 'capture', strikeCaptures: true } }), quiet: ['shot', 'lob'] },
  { fixture: fx('la.flight', 'jumpsFriends', 'k7/8/8/8/8/8/3P4/K2L4 w - - 0 1', ['Ld1~d4'], 'Flight passes a friend.', { mode: 'powers', kings: [king('Stratus', 'Flight'), null] }), quiet: ['jumpsFriends', 'zoneMode'] },
  { fixture: fx('la.leap', 'jumpsFriends', '4k3/8/8/8/8/8/P7/R3K3 w - - 0 1', ['Ra1-a5!L'], 'Counted Leap passes an own pawn.', { mode: 'powers', kings: [king('Mud', 'Leap'), null] }), quiet: ['jumpsFriends'] },
  { fixture: fx('la.mercy-jump', 'jumpsFriends', '4k3/8/8/8/8/8/4N3/4K3 w - - 0 1', ['Ke1-e3'], 'The Mercy king jumps its knight.', { mode: 'powers', kings: [king('Spirit', 'Mercy'), null] }), quiet: ['jumpsFriends'] },
  { fixture: fx('la.quake', 'shove', 'k7/8/8/8/3N4/8/8/K7 w - - 0 1', ['!Q:e4'], 'Earth Quake pushes a neighbour.', hand('EarthQuake')), quiet: ['shove'] },
  { fixture: fx('la.king-step', 'royal', 'k7/8/8/8/8/8/8/4K3 w - - 0 1', ['Ke1-e2'], 'A plain king step: no check before or after, no rejected pseudo move (SPEC 9 note 3).'), quiet: ['royal'] },
  { fixture: fx('la.march-counted', 'firstDoubleStep', '4k3/8/8/8/8/4P3/8/4K3 w - - 0 1', ['e3-e5!M'], 'Counted March steps two from another rank.', { mode: 'powers', kings: [king('Mud', 'March'), null], lab: { marchUses: 3 } }), quiet: ['firstDoubleStep'] },
];

// --- Blocks ----------------------------------------------------------------------------------------

/** The anchor of a block: `file` 0-7, `rank` counted forward from the block colour's back rank (0-7). */
export interface Region { file: number; rank: number }

/** One piece on the board: its square and its FEN letter (upper case White). */
export interface Placement { sq: number; letter: string }

/** One item's pieces in one region, with the move that fires the item. */
export interface Block {
  item: ItemRef;
  colour: Color;
  pieces: Placement[];
  /** Squares the block needs empty. */
  clear: number[];
  /** Every square the block uses (pieces and clear). */
  squares: number[];
  move: MoveJson;
  /** The block places the own king, or the other side's king; the composer then places no second one. */
  holdsKing: { own: boolean; enemy: boolean };
  /** Cards the block colour's hand must hold. */
  hand?: CardName[];
  /** The king power of the block colour. */
  king?: KingChoice;
  /** Lab keys the block needs (SPEC 10 decision 2). */
  lab?: Partial<Rules>;
  /** FEN field 7 tokens the block needs (the reserve, as `lN`). */
  field7?: string[];
}

type Cell = readonly [number, number];
/** A block as data, in the block colour's coordinates. */
export interface BlockSpec {
  pieces: readonly (readonly [number, number, string])[];
  clear?: readonly Cell[];
  move: { from: Cell; to: Cell; captures?: readonly Cell[]; swap?: true; shove?: readonly [Cell, Cell]; selfRemove?: true; promo?: string; power?: string };
  /** `dr` counts from the back rank, not from the region. */
  fixedRank?: true;
  /** Allowed absolute files of the anchor (zoneMode needs a capital file). */
  files?: readonly number[];
  /** Allowed relative ranks of every square of the block. */
  ranks?: readonly [number, number];
  hand?: CardName[];
  field7?: string[];
}

const LETTERS = ' PNBRQKALGMSOCVT';

/** The block of `spec` for `colour` anchored at `region`, or null when it leaves the board or breaks a constraint. */
export function placeBlock(item: ItemRef, spec: BlockSpec, colour: Color, region: Region, extra: Pick<Block, 'king' | 'lab'> = {}): Block | null {
  if (spec.files && !spec.files.includes(region.file)) return null;
  const at = ([df, dr]: Cell): number => {
    const f = region.file + df, r = (spec.fixedRank ? 0 : region.rank) + dr;
    if (f < 0 || f > 7 || r < 0 || r > 7 || (spec.ranks && (r < spec.ranks[0] || r > spec.ranks[1]))) return -1;
    return (colour === 0 ? r : 7 - r) * 8 + f;
  };
  const letter = (x: string): string => (colour === 0 ? x : swapCase(x));
  const pieces = spec.pieces.map(([df, dr, l]) => ({ sq: at([df, dr]), letter: letter(l) }));
  const clear = (spec.clear ?? []).map(at);
  if ([...pieces.map(p => p.sq), ...clear].some(s => s < 0)) return null;
  if (pieces.some(p => p.letter.toUpperCase() === 'P' && (p.sq < 8 || p.sq >= 56))) return null;
  const m = spec.move, cells = [m.from, m.to, ...(m.captures ?? []), ...(m.shove ?? [])].map(at);
  if (cells.some(s => s < 0)) return null;
  const move: MoveJson = {
    from: at(m.from), to: at(m.to), captures: (m.captures ?? []).map(at),
    ...(m.swap ? { swap: true } : {}), ...(m.selfRemove ? { selfRemove: true } : {}),
    ...(m.shove ? { shove: { from: at(m.shove[0]), to: at(m.shove[1]) } } : {}),
    ...(m.promo ? { promo: LETTERS.indexOf(m.promo) } : {}), ...(m.power ? { power: m.power } : {}),
  };
  const squares = [...new Set([...pieces.map(p => p.sq), ...clear])];
  return {
    item, colour, pieces, clear, squares, move: JSON.parse(canon(move)) as MoveJson,
    holdsKing: { own: spec.pieces.some(p => p[2] === 'K'), enemy: spec.pieces.some(p => p[2] === 'k') },
    ...(spec.hand ? { hand: spec.hand } : {}), ...(spec.field7 ? { field7: spec.field7.map(t => (colour === 0 ? t : t[0] + swapCase(t.slice(1)))) } : {}),
    ...extra,
  };
}

/** The block of each hook. nextToKing has none: it never acts in play. */
export const HOOK_BLOCKS: Readonly<Partial<Record<PieceHook, BlockSpec>>> = Object.freeze({
  royal: { pieces: [[0, 0, 'K'], [0, 1, 'R'], [0, 3, 'r']], clear: [[0, 2]], move: { from: [0, 1], to: [0, 2] } },
  promotes: { fixedRank: true, pieces: [[0, 6, 'P']], clear: [[0, 7]], move: { from: [0, 6], to: [0, 7], promo: 'Q' } },
  firstDoubleStep: { fixedRank: true, pieces: [[0, 1, 'P']], clear: [[0, 2], [0, 3]], move: { from: [0, 1], to: [0, 3] } },
  shot: { pieces: [[0, 0, 'A'], [0, 2, 'n']], clear: [[0, 1]], move: { from: [0, 0], to: [0, 0], captures: [[0, 2]] } },
  jumpsFriends: { pieces: [[0, 0, 'L'], [0, 1, 'N']], clear: [[0, 2]], move: { from: [0, 0], to: [0, 2] } },
  selfRemove: { pieces: [[0, 0, 'L'], [0, 2, 'n']], clear: [[0, 1]], move: { from: [0, 0], to: [0, 2], captures: [[0, 2]], selfRemove: true } },
  noKingCapture: { pieces: [[0, 0, 'L'], [0, 3, 'k']], clear: [[0, 1], [0, 2]], move: { from: [0, 0], to: [0, 1] } },
  immune: { pieces: [[0, 0, 'R'], [0, 2, 'g']], clear: [[0, 1]], move: { from: [0, 0], to: [0, 1] } },
  noCapture: { pieces: [[0, 1, 'G'], [0, 2, 'n']], clear: [[0, 0]], move: { from: [0, 1], to: [0, 0] } },
  swap: { pieces: [[0, 0, 'M'], [0, 1, 'N']], move: { from: [0, 0], to: [0, 1], swap: true } },
  kingSwap: { pieces: [[0, 0, 'K'], [1, 0, 'M']], move: { from: [1, 0], to: [0, 0], swap: true } },
  chain: { pieces: [[0, 0, 'S'], [0, 1, 'n'], [0, 2, 'n']], move: { from: [0, 0], to: [0, 2], captures: [[0, 1], [0, 2]] } },
  shove: { pieces: [[0, 0, 'O'], [0, 1, 'n']], clear: [[0, 2]], move: { from: [0, 0], to: [0, 1], shove: [[0, 1], [0, 2]] } },
  lob: { pieces: [[0, 0, 'C'], [0, 1, 'n'], [0, 3, 'n']], clear: [[0, 2]], move: { from: [0, 0], to: [0, 0], captures: [[0, 3]] } },
  afterCaptureStep: { pieces: [[0, 0, 'V'], [1, 2, 'n']], clear: [[1, 3]], move: { from: [0, 0], to: [1, 3], captures: [[1, 2]] } },
  zoneMode: { fixedRank: true, files: [3, 4], pieces: [[0, 3, 'T']], clear: [[0, 4], [0, 5]], move: { from: [0, 3], to: [0, 5] } },
  onePerArmy: { pieces: [[0, 0, 'S'], [1, 0, 'N']], move: { from: [1, 0], to: [1, 0], promo: 'R', power: 'morph' }, hand: ['Morph'] },
});

/** The block of `h` for `colour` in `region`, or null (no block, or it does not fit). */
export const hookBlock = (h: PieceHook, colour: Color, region: Region): Block | null =>
  HOOK_BLOCKS[h] ? placeBlock(hook(h), HOOK_BLOCKS[h]!, colour, region) : null;

/** A FEN from placements: `turn` to move, no castling, no en passant, and the field 7 tokens. */
export function blockFen(pieces: readonly Placement[], turn: Color, field7: readonly string[] = []): string {
  const board = new Array<string>(64).fill('');
  for (const p of pieces) {
    if (board[p.sq]) throw new Error(`blockFen: two pieces on square ${p.sq}`);
    board[p.sq] = p.letter;
  }
  const rows: string[] = [];
  for (let r = 7; r >= 0; r--) {
    let row = '', empty = 0;
    for (let f = 0; f < 8; f++) { const x = board[r * 8 + f]; if (!x) empty++; else { row += (empty || '') + x; empty = 0; } }
    rows.push(row + (empty || ''));
  }
  return `${rows.join('/')} ${turn === 0 ? 'w' : 'b'} - - 0 1${field7.length ? ' ' + field7.join('/') : ''}`;
}
