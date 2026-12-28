/**
 * Verified base scenarios for the 12 king powers (scout/powers.md), and the building blocks that the
 * pair composer reuses: for each power, the kings entry and the board feature the power needs.
 * Data plus small pure functions; no search. The types and helpers are those of fixtures-hooks.ts.
 *
 * Every fixture runs under the product patch of its mode (`gameConfig('play').rules`). Two readings
 * are not product readings and carry their lab key: March counted (`marchUses: 3`) and Leap always
 * on (`leapUses: 0`).
 */
import type { CardName, PowerName, Rules } from '../../src/rules/rules';
import { kingChoice } from './detect-powers';
import { placeBlock, type Block, type BlockSpec, type Fixture, type Region } from './fixtures-hooks';
import type { Color, MoveJson } from './types';

/** A look-alike for powers: the listed powers must not fire on its stated ply. */
export interface PowerLookAlike { fixture: Fixture; quiet: PowerName[] }

const fx = (id: string, power: PowerName, fen: string, lan: string[], note: string, extra: Partial<Fixture> = {}): Fixture => ({
  id, item: { factor: 'power', id: power }, colour: fen.split(' ')[1] === 'w' ? 0 : 1, mode: 'powers',
  kings: [kingChoice(power), null], fen, lan, ply: lan.length - 1, note, ...extra,
});

/** A card-and-power fixture: White plays `power` (always on) and holds `cards` (mode both). */
const withHand = (power: PowerName, cards: CardName[]): Partial<Fixture> => ({ mode: 'both', kings: [kingChoice(power), null], hands: [cards, []] });

/** One or more verified scenarios per power, White to play (scout/powers.md sections 1-12). */
export const POWER_FIXTURES: readonly Fixture[] = [
  fx('Freeze', 'Freeze', 'r3k3/8/8/8/8/8/8/4K3 w - - 0 1', ['!F:a8'], 'Freeze marks the rook; markFree keeps the turn.'),
  fx('IceWall', 'IceWall', '3rk3/8/8/8/3N4/8/8/4K3 w - - 0 1', ['!W:d4'], 'Ice Wall wards the knight.'),
  fx('Strike', 'Strike', '4k3/8/8/8/8/8/8/1N2K3 w - - 0 1', ['Nb1-b5!'], 'The knight moves as a queen once.'),
  fx('Haste', 'Haste', '4k3/8/8/8/8/8/8/R3K3 w - - 0 1', ['Ra1-a4!H'], 'The rook moves and the turn holds.'),
  fx('Flight', 'Flight', '4k3/8/8/8/8/8/8/1N2K3 w - - 0 1', ['Nb1~h4'], 'The knight flies within its own half.'),
  fx('Sacrifice', 'Sacrifice', '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1 lN', ['!S:e2=N'], 'The pawn becomes the lost knight.'),
  fx('March', 'March', '4k3/8/8/8/8/4P3/8/4K3 w - - 0 1', ['e3-e5'], 'Always-on March (product): the double step from the third rank.'),
  fx('March.counted', 'March', '4k3/8/8/8/8/4P3/8/4K3 w - - 0 1', ['e3-e5!M'], 'Counted March, a lab reading.', { lab: { marchUses: 3 } }),
  fx('Leap', 'Leap', '4k3/8/8/8/8/8/P7/R3K3 w - - 0 1', ['Ra1-a5!L'], 'Counted Leap (product): the rook passes its pawn.'),
  fx('Leap.always', 'Leap', '4k3/8/8/8/8/8/P7/R3K3 w - - 0 1', ['Ra1-a5'], 'Always-on Leap, a lab reading.', { lab: { leapUses: 0 } }),
  fx('HolyLight', 'HolyLight', '4k3/8/8/8/8/3p4/8/4K3 w - - 0 1', ['Ke1-e2'], 'No pawn takes the Holy Light king, so it may step beside one.'),
  fx('Mercy', 'Mercy', '4k3/8/8/8/8/8/4N3/4K3 w - - 0 1', ['Ke1-e3'], 'The Mercy king jumps its knight.'),
  fx('DeathTouch', 'DeathTouch', '4k3/8/8/8/8/3r4/3r4/4K3 w - - 0 1', ['Ke1*d2'], 'The king takes a defended rook without moving.'),
  fx('DeathTouch.reach', 'DeathTouch', '4k3/8/8/8/8/4r3/8/4K3 w - - 0 1', ['Ke1*e3'], 'The touch reaches two squares ahead, the launch reading.', { lab: { deathTouchReach: true } }),
  fx('Darkness', 'Darkness', '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1', ['e2-d3'], 'The Darkness pawn steps diagonally.'),
  fx('Darkness.take', 'Darkness', '4k3/8/8/8/8/3pp3/4P3/4K3 w - - 0 1', ['e2xe3'], 'The Darkness pawn takes straight ahead.'),
  fx('Darkness.king', 'Darkness', '4k3/8/8/8/8/8/8/4K3 w - - 0 1', ['Ke1-e3'], 'The Darkness king steps two squares.'),
  // A carrier tag on an always-on move (scout/powers.md section 13): a Haste card copy.
  fx('March.haste-card', 'March', '4k3/8/8/8/8/4P3/8/4K3 w - - 0 1', ['e3-e5!H'], 'A Haste card copies the March step.', withHand('March', ['Haste'])),
  fx('Mercy.haste-card', 'Mercy', '4k3/8/8/8/8/8/4N3/4K3 w - - 0 1', ['Ke1-e3!H'], 'A Haste card copies the Mercy jump.', withHand('Mercy', ['Haste'])),
  fx('Darkness.haste-card', 'Darkness', '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1', ['e2-d3!H'], 'A Haste card copies the Darkness step.', withHand('Darkness', ['Haste'])),
];

/** A ply where the power's position state acts: `off()` changes the legal set by exactly these counts. */
export interface PowerStateFixture { fixture: Fixture; added: number; removed: number }

/**
 * The position state of the tagged powers (scout/powers.md sections 1, 2 and 4). On the stated ply the
 * power fires no move of its own; the intercept test of `off()` must find it, with the counts of the
 * scout map: the Freeze mark binds the 10 rook moves, the Ice Wall ward binds `Rd8xd4`, and the Haste
 * follow-up offers 15 moves against 19: off adds the 5 king steps and removes the pass `--`.
 */
export const POWER_STATE_FIXTURES: readonly PowerStateFixture[] = [
  { fixture: fx('Freeze.bind', 'Freeze', 'r3k3/8/8/8/8/8/8/4K3 w - - 0 1', ['!F:a8', '--', 'Ke8-d8'], 'Black moves while the mark binds its rook.', { colour: 1 }), added: 10, removed: 0 },
  { fixture: fx('IceWall.ward', 'IceWall', '3rk3/8/8/8/3N4/8/8/4K3 w - - 0 1', ['!W:d4', '--', 'Ke8-e7'], 'Black moves while the ward covers the knight.', { colour: 1 }), added: 1, removed: 0 },
  { fixture: fx('Haste.followUp', 'Haste', '4k3/8/8/8/8/8/8/R3K3 w - - 0 1', ['Ra1-a4!H', 'Ra4-h4'], 'The second move of the hasted rook.'), added: 5, removed: 1 },
];

/** Look-alikes: a card with a power's name and tag is the card, not the power (scout/powers.md finding 1). */
export const POWER_LOOKALIKES: readonly PowerLookAlike[] = [
  {
    fixture: { ...fx('la.strike-card', 'Strike', 'r3k3/8/8/8/8/8/8/1N2K3 w - - 0 1', ['Nb1-b5!'], 'A Strike card beside a black Freeze king.'), mode: 'both', kings: [null, kingChoice('Freeze')], hands: [['Strike'], []] },
    quiet: ['Strike', 'Freeze'],
  },
  {
    fixture: { ...fx('la.haste-card', 'Haste', '4k3/8/8/8/8/8/8/R3K3 w - - 0 1', ['Ra1-a4!H'], 'A Haste card in card mode.'), mode: 'cards', kings: [null, null], hands: [['Haste'], []] },
    quiet: ['Haste', 'March', 'Mercy', 'Darkness', 'HolyLight', 'DeathTouch'],
  },
  {
    fixture: { ...fx('la.freeze-card', 'Freeze', 'r3k3/8/8/8/8/8/8/4K3 w - - 0 1', ['!F:a8'], 'A Freeze card in card mode.'), mode: 'cards', kings: [null, null], hands: [['Freeze'], []] },
    quiet: ['Freeze', 'IceWall'],
  },
];

// --- Blocks ----------------------------------------------------------------------------------------

/** The readings of March and Leap: the product one, or the lab one with its key. */
export type Reading = 'product' | 'lab';

interface PowerBlockSpec extends BlockSpec { lab?: Partial<Rules> }

/** The board feature of each power, in the block colour's coordinates. */
export const POWER_BLOCKS: Readonly<Record<PowerName, PowerBlockSpec>> = Object.freeze({
  Freeze: { pieces: [[0, 0, 'n']], move: { from: [0, 0], to: [0, 0], power: 'freeze' } },
  IceWall: { pieces: [[0, 0, 'N']], move: { from: [0, 0], to: [0, 0], power: 'ward' } },
  Strike: { pieces: [[0, 0, 'N']], clear: [[0, 1], [0, 2], [0, 3]], move: { from: [0, 0], to: [0, 3], power: 'strike' } },
  Haste: { pieces: [[0, 0, 'R']], clear: [[0, 1]], move: { from: [0, 0], to: [0, 1], power: 'haste' } },
  Flight: { ranks: [0, 3], pieces: [[0, 0, 'N']], clear: [[1, 0]], move: { from: [0, 0], to: [1, 0], power: 'flight' } },
  Sacrifice: { pieces: [[0, 0, 'P']], move: { from: [0, 0], to: [0, 0], promo: 'N', power: 'sacrifice' }, field7: ['lN'] },
  March: { ranks: [2, 6], pieces: [[0, 0, 'P']], clear: [[0, 1], [0, 2]], move: { from: [0, 0], to: [0, 2] } },
  Leap: { pieces: [[0, 0, 'R'], [0, 1, 'P']], clear: [[0, 2]], move: { from: [0, 0], to: [0, 2], power: 'leap' } },
  HolyLight: { pieces: [[0, 2, 'p'], [1, 0, 'K']], clear: [[1, 1]], move: { from: [1, 0], to: [1, 1] } },
  Mercy: { pieces: [[0, 0, 'K'], [0, 1, 'N']], clear: [[0, 2]], move: { from: [0, 0], to: [0, 2] } },
  DeathTouch: { pieces: [[0, 0, 'K'], [1, 1, 'r']], move: { from: [0, 0], to: [0, 0], captures: [[1, 1]] } },
  Darkness: { ranks: [1, 6], pieces: [[0, 0, 'P']], clear: [[1, 1]], move: { from: [0, 0], to: [1, 1] } },
});

/** The lab readings of March (counted) and Leap (always on): the key and the move tag they change. */
const LAB_READING: Readonly<Partial<Record<PowerName, { lab: Partial<Rules>; power: string | undefined }>>> = {
  March: { lab: { marchUses: 3 }, power: 'march' },
  Leap: { lab: { leapUses: 0 }, power: undefined },
};

/**
 * The block of `power` for `colour` in `region`: the pieces, the move, and the kings entry of that
 * colour. `reading: 'lab'` gives counted March or always-on Leap with its lab key. Null when the
 * block does not fit.
 */
export function powerBlock(power: PowerName, colour: Color, region: Region, reading: Reading = 'product'): Block | null {
  let spec: BlockSpec = POWER_BLOCKS[power];
  const lab = reading === 'lab' ? LAB_READING[power] : undefined;
  if (reading === 'lab' && !lab) return null;
  if (lab) {
    const { power: _old, ...move } = spec.move;
    spec = { ...spec, move: lab.power ? { ...move, power: lab.power } : move };
  }
  return placeBlock({ factor: 'power', id: power }, spec, colour, region, { king: kingChoice(power), ...(lab ? { lab: lab.lab } : {}) });
}

// --- Built pair cases ---------------------------------------------------------------------------------

/**
 * The deliberate constructors of the pair composer (round 3). Each case is one start for a pair that
 * the block composer of pairwise.ts misses: a FEN, the mode whose product patch it uses, the kings and
 * hands, and lab keys only when the product patch cannot fire the pair (SPEC 10 decision 2; the note
 * then names the engine line that blocks it). A scripted line (`pre`, LAN) may lead to the meeting
 * ply. The composer runs these cases before its block and random tiers.
 *
 * A case never seeds a mark, `last`, `used` or `drawn` (exclusions.md section 2): a mark comes from a
 * scripted card or power move. A reserve token (field 7 `l...`) appears only for a side that draws on it.
 */

export interface BuiltCase {
  /** The pair ids this case serves. */
  pairs: readonly string[];
  /** Placement and side to move; field 7 may carry a reserve token. */
  fen: string;
  mode: 'pieces' | 'powers' | 'cards' | 'both';
  kings?: Rules['kings'];
  hands?: Rules['hands'];
  piles?: Rules['piles'];
  lab?: Partial<Rules>;
  /** A scripted line (LAN) played before the search; it must be legal under the case's patch. */
  pre?: readonly string[];
  /** A scripted line as move objects (SPEC 10 decision 8: LAN is not unique for a tagged drop or a pass); used instead of `pre`. */
  preMoves?: readonly MoveJson[];
  /** The case meets through a card that is not an item of the pair (a helper move, a drawn card or the Growth draw gate). */
  helper?: string;
  /** The engine condition the case builds, in one short line. */
  note: string;
}

type KingPower = PowerName | null;
type Hand = CardName[];
/** The kings entry: the power of each side's king (the king type that holds it), or none. */
export const kings = (w: KingPower, b: KingPower): Rules['kings'] => [w ? kingChoice(w) : null, b ? kingChoice(b) : null];
export const hands = (w: Hand, b: Hand): Rules['hands'] => [w, b];

export const BUILT: readonly BuiltCase[] = [
  { pairs: ["card:Sacrifice|power:Freeze"], fen: "4k3/8/3p3p/8/8/8/8/4K3 w - - 0 1 ln", mode: "both", kings: kings("Freeze", null), hands: hands([], ["Sacrifice"]), pre: ["!F:d6", "--"], note: "the Freeze mark binds a pawn that the Sacrifice card would change (filterMarks, engine.ts:2041-2044)" },
  { pairs: ["card:March|power:Freeze"], fen: "4k3/8/3p3p/8/8/8/8/4K3 w - - 0 1", mode: "both", kings: kings("Freeze", null), hands: hands([], ["March"]), pre: ["!F:d6", "--"], note: "the Freeze mark binds a pawn that the March card would move" },
  { pairs: ["card:MorphP|power:Freeze"], fen: "4k3/8/3p3p/8/8/8/8/4K3 w - - 0 1", mode: "both", kings: kings("Freeze", null), hands: hands([], ["MorphP"]), pre: ["!F:d6", "--"], note: "the Freeze mark binds a pawn that the MorphP card would change" },
  { pairs: ["card:Leap|power:Freeze"], fen: "r3k2b/p5p1/8/8/8/8/8/4K3 w - - 0 1", mode: "both", kings: kings("Freeze", null), hands: hands([], ["Leap"]), pre: ["!F:a8", "--"], note: "the Freeze mark binds a rook that the Leap card would move" },
  { pairs: ["card:Vault|power:Freeze"], fen: "r3k2b/p5p1/8/8/8/8/8/4K3 w - - 0 1", mode: "both", kings: kings("Freeze", null), hands: hands([], ["Vault"]), pre: ["!F:a8", "--"], note: "the Freeze mark binds a rook that the Vault card would move" },
  { pairs: ["card:Burn|power:Freeze"], fen: "4k2n/n7/8/4N3/3N4/8/8/4K3 w - - 0 1", mode: "both", kings: kings("Freeze", null), hands: hands([], ["Burn"]), pre: ["!F:a7", "--"], note: "the Freeze mark binds a knight that the Burn card would move" },
  { pairs: ["card:FireStarter|power:Freeze"], fen: "4k3/8/8/8/n6n/8/8/3BK2R w - - 0 1", mode: "both", kings: kings("Freeze", null), hands: hands([], ["FireStarter"]), pre: ["!F:a4", "--"], note: "the Freeze mark binds a knight that the FireStarter card would move" },
  { pairs: ["card:Rescue|power:Freeze"], fen: "4k3/8/8/n7/8/8/8/R3K3 b - - 0 1", mode: "both", kings: kings("Freeze", null), hands: hands([], ["IceWall", "Rescue"]), pre: ["!W:a5", "--", "Ke1-f1", "!D:a5", "--"], note: "Rescue renews a ward on a5; the Freeze power may mark a5, a capture of a5 waits on the ward" },
  { pairs: ["card:Burn|power:IceWall"], fen: "4k2n/n7/8/4N3/3N4/8/8/4K3 w - - 0 1", mode: "both", kings: kings("IceWall", null), hands: hands([], ["Burn"]), pre: ["!W:d4", "--"], note: "the ward on d4 bars the Burn capture of d4 (engine.ts:2045-2046)" },
  { pairs: ["card:EarthQuake|power:IceWall"], fen: "4k3/8/8/3r4/8/3N4/8/4K3 w - - 0 1", mode: "both", kings: kings("IceWall", null), hands: hands([], ["EarthQuake"]), pre: ["!W:d3", "--"], note: "the ward on d3 bars a capture of d3; a quake still pushes d3" },
  { pairs: ["card:Strike|power:IceWall"], fen: "4k3/8/8/n7/8/8/8/R3K3 w - - 0 1", mode: "both", kings: kings("IceWall", null), hands: hands([], ["Strike"]), lab: { strikeCaptures: true }, pre: ["!W:a1", "--"], note: "the ward on a1 bars the Strike capture of a1 (lab strikeCaptures)" },
  { pairs: ["card:Rescue|power:IceWall"], fen: "4k3/7p/8/8/8/8/7P/1N2K3 b - - 0 1", mode: "both", kings: kings("IceWall", null), hands: hands([], ["Freeze", "Rescue"]), pre: ["!F:b1", "--", "Ke1-f1", "!D:b1", "--"], note: "Rescue renews a freeze on b1; the IceWall power may ward b1" },
  { pairs: ["card:Rescue|power:Strike"], fen: "4k3/8/8/8/8/8/8/1N2K1N1 b - - 0 1", mode: "both", kings: kings("Strike", null), hands: hands([], ["Freeze", "Rescue"]), pre: ["!F:b1", "--", "Ke1-f1", "!D:b1", "--"], note: "Rescue renews a freeze on b1; the knight on b1 loses its Strike moves" },
  { pairs: ["card:Rescue|power:Haste"], fen: "4k3/7p/8/8/8/8/7P/1N2K3 b - - 0 1", mode: "both", kings: kings("Haste", null), hands: hands([], ["Freeze", "Rescue"]), pre: ["!F:b1", "--", "Ke1-f1", "!D:b1", "--"], note: "Rescue renews a freeze on b1; the knight on b1 loses its Haste moves" },
  { pairs: ["card:Rescue|power:Flight"], fen: "4k3/8/8/8/8/8/8/1N2K1N1 b - - 0 1", mode: "both", kings: kings("Flight", null), hands: hands([], ["Freeze", "Rescue"]), pre: ["!F:b1", "--", "Ke1-f1", "!D:b1", "--"], note: "Rescue renews a freeze on b1; the knight on b1 loses its Flight moves" },
  { pairs: ["card:MirrorB|power:Strike"], fen: "4k3/8/8/8/8/8/8/1N2K1N1 b - - 0 1", mode: "both", kings: kings("Strike", null), hands: hands([], ["MirrorB", "Freeze"]), pre: ["!F:b1!Z", "--"], note: "a MirrorB copy of Freeze binds b1; the knight on b1 loses its Strike moves" },
  { pairs: ["card:MirrorB|power:Haste"], fen: "4k3/7p/8/8/8/8/7P/1N2K3 b - - 0 1", mode: "both", kings: kings("Haste", null), hands: hands([], ["MirrorB", "Freeze"]), pre: ["!F:b1!Z", "--"], note: "a MirrorB copy of Freeze binds b1; the knight on b1 loses its Haste moves" },
  { pairs: ["card:MirrorB|power:Flight"], fen: "4k3/8/8/8/8/8/8/1N2K1N1 b - - 0 1", mode: "both", kings: kings("Flight", null), hands: hands([], ["MirrorB", "Freeze"]), pre: ["!F:b1!Z", "--"], note: "a MirrorB copy of Freeze binds b1; the knight on b1 loses its Flight moves" },
  { pairs: ["card:Freeze|power:Sacrifice"], fen: "4k3/8/8/8/8/8/P3P3/4K3 b - - 0 1 lN", mode: "both", kings: kings("Sacrifice", null), hands: hands([], ["Freeze"]), pre: ["!F:a2", "--"], note: "the Freeze card binds a2; the Sacrifice power loses its move on a2" },
  { pairs: ["card:MirrorB|power:Sacrifice"], fen: "4k3/8/8/8/8/8/P3P3/4K3 b - - 0 1 lN", mode: "both", kings: kings("Sacrifice", null), hands: hands([], ["MirrorB", "Freeze"]), pre: ["!F:a2!Z", "--"], note: "a MirrorB copy of Freeze binds a2; the Sacrifice power loses its move on a2" },
  { pairs: ["card:Rescue|power:Sacrifice"], fen: "4k3/8/8/8/8/8/P3P3/4K3 b - - 0 1 lN", mode: "both", kings: kings("Sacrifice", null), hands: hands([], ["Freeze", "Rescue"]), pre: ["!F:a2", "--", "Ke1-f1", "!D:a2", "--"], note: "Rescue renews a freeze on a2; the Sacrifice power loses its move on a2" },
  { pairs: ["card:Rescue|power:Leap"], fen: "4k3/8/8/8/8/8/P6P/R3K2R b - - 0 1", mode: "both", kings: kings("Leap", null), hands: hands([], ["Freeze", "Rescue"]), pre: ["!F:a1", "--", "Ke1-f1", "!D:a1", "--"], note: "Rescue renews a freeze on a1; the rook on a1 loses its Leap moves" },
  { pairs: ["card:Rescue|power:Mercy"], fen: "3rk3/8/8/8/8/2p5/3N4/4K3 w - - 0 1", mode: "both", kings: kings("Mercy", null), hands: hands(["Freeze", "Rescue"], []), pre: ["!F:c3", "--", "Ke8-f8", "!D:c3", "--"], note: "Rescue renews a freeze on the pawn c3; c3xd2 and the rook capture of the sheltered d2 meet on d2" },
  { pairs: ["card:Spawn|power:Darkness"], fen: "4k3/8/8/8/8/3p4/4K3/8 w - - 0 1", mode: "both", kings: kings(null, "Darkness"), hands: hands(["Spawn"], []), note: "the Darkness pawn d3 attacks d2, not e2 (engine.ts:1373-1381): without it e2 is in check and no Spawn drop is legal" },
  { pairs: ["card:SpawnK|power:Darkness"], fen: "4k3/8/8/8/8/3p4/4K3/8 w - - 0 1", mode: "both", kings: kings(null, "Darkness"), hands: hands(["SpawnK"], []), note: "as Spawn: the Darkness pawn spares e2, so the SpawnK drops stay legal" },
  { pairs: ["card:Spawn2|power:Darkness"], fen: "4k3/8/8/8/8/3p4/4K3/8 w - - 0 1", mode: "both", kings: kings(null, "Darkness"), hands: hands(["Spawn2"], []), note: "as Spawn: the Darkness pawn spares e2, so the Spawn2 drops stay legal" },
  { pairs: ["card:Burn|power:Darkness"], fen: "4k3/8/8/3n4/8/3p4/N3K3/8 w - - 0 1", mode: "both", kings: kings(null, "Darkness"), hands: hands(["Burn"], []), note: "as Spawn: the Darkness pawn spares e2, so the Burn of d5 stays legal" },
  { pairs: ["card:Strike|power:DeathTouch"], fen: "8/8/8/8/8/2K1k3/7N/8 w - - 0 1", mode: "both", kings: kings(null, "DeathTouch"), hands: hands(["Strike"], []), pre: ["Nh2-f1", "Ke3-e4", "Nf1-h2", "Ke4-d5", "Nh2-f1", "Kd5-c5"], lab: { deathTouchReach: true }, note: "e3 does not reach c3 sideways (fault deathtouch-mirror); the reach of c5 checks c3 over c4 (engine.ts:1335-1339); only a Strike onto c4 answers it" },
  { pairs: ["card:FireStarter|power:DeathTouch"], fen: "4kr1r/4N3/4K3/8/8/8/8/7N w - - 0 1", mode: "both", kings: kings(null, "DeathTouch"), hands: hands(["FireStarter"], []), lab: { deathTouchReach: true }, note: "the knight e7 blocks the reach of e8 to e6; its FireStarter capture would open it" },
  { pairs: ["card:Mirror|power:DeathTouch"], fen: "8/8/8/2k5/2n5/2K5/8/5N2 b - - 0 1", mode: "both", kings: kings(null, "DeathTouch"), hands: hands(["Mirror"], ["Strike"]), pre: ["Nc4-f4!"], lab: { deathTouchReach: true }, note: "a Black Strike opens the reach check; only a Mirror copy of Strike onto c4 answers it" },
  { pairs: ["card:Rescue|power:DeathTouch"], fen: "4k3/2rN3p/8/8/8/8/8/4K3 w - - 0 1", mode: "both", kings: kings(null, "DeathTouch"), hands: hands(["Freeze", "Rescue"], []), pre: ["!F:c7", "--", "h7-h6", "!D:c7", "--"], note: "Rescue renews a freeze on c7; Rc7xd7 and the touch of d7 meet on d7" },
  { pairs: ["card:Strike|power:March"], fen: "4k3/8/8/8/8/4P3/8/4K3 w - - 0 1", mode: "both", kings: kings("March", null), hands: hands(["Strike"], []), lab: { strikePawns: true }, note: "a Strike of the pawn e3 (lab strikePawns) and its March step act on one pawn" },
  { pairs: ["card:Mirror|power:March"], fen: "4k3/8/3p4/8/8/4P3/8/4K3 b - - 0 1", mode: "both", kings: kings("March", null), hands: hands(["Mirror"], ["MorphP"]), pre: ["!IP:d6=N"], note: "a Mirror copy of MorphP may change the pawn e3 that may march" },
  { pairs: ["card:Spawn2|power:Leap"], fen: "4k3/8/8/4r3/4p3/8/8/4K3 w - - 0 1", mode: "both", kings: kings(null, "Leap"), hands: hands(["Spawn2"], []), lab: { leapUses: 0 }, note: "the always-on Leap rook checks e1 through its pawn (lab leapUses 0); only a Spawn2 on e2 answers it" },
  { pairs: ["card:March|power:Leap"], fen: "4k3/8/8/rp5K/8/5P2/8/8 w - - 0 1", mode: "both", kings: kings(null, "Leap"), hands: hands(["March"], []), lab: { leapUses: 0 }, note: "the always-on Leap rook checks h5 through its pawn; the March step f3-f5 answers it" },
  { pairs: ["card:Mirror|power:Leap"], fen: "4k3/8/8/rpn4K/8/8/8/6N1 b - - 0 1", mode: "both", kings: kings(null, "Leap"), hands: hands(["Mirror"], ["Strike"]), lab: { leapUses: 0 }, pre: ["Nc5-c2!"], note: "a Black Strike opens a Leap check; only Mirror copies of Strike onto the fifth rank answer it" },
  { pairs: ["hook:promotes|card:Mirror"], fen: "4k3/P7/3p4/8/8/8/8/4K3 b - - 0 1", mode: "cards", hands: hands(["Mirror"], ["MorphP"]), pre: ["!IP:d6=N"], note: "a Mirror copy of MorphP may change the pawn a7 that promotes" },
  { pairs: ["hook:firstDoubleStep|card:Mirror"], fen: "4k3/8/3p4/8/8/8/4P3/4K3 b - - 0 1", mode: "cards", hands: hands(["Mirror"], ["MorphP"]), pre: ["!IP:d6=N"], note: "a Mirror copy of MorphP may change the pawn e2 that double-steps" },
  { pairs: ["hook:promotes|card:Firewall"], fen: "4k3/8/8/8/8/8/1p6/B3K3 w - - 0 1", mode: "cards", hands: hands(["Firewall"], []), pre: ["!P", "--"], note: "the Firewall bars the capture-promotion b2xa1" },
  { pairs: ["hook:firstDoubleStep|card:Firewall"], fen: "4k3/3p4/4B3/8/8/8/8/4K3 w - - 0 1", mode: "cards", hands: hands(["Firewall"], []), pre: ["!P", "--"], note: "the Firewall bars d7xe6, and d7 double-steps" },
  { pairs: ["hook:promotes|card:Control"], fen: "1r2k3/P7/2R5/2N5/8/8/8/4K3 w - - 0 1", mode: "cards", hands: hands(["Control"], []), note: "the rook borrows the knight jump c6xb8; a7xb8 promotes on the same victim" },
  { pairs: ["hook:promotes|card:Rescue"], fen: "4k3/8/8/8/8/8/1p6/B3K3 w - - 0 1", mode: "cards", hands: hands(["Freeze", "Rescue"], []), pre: ["!F:b2", "--", "Ke8-f8", "!D:b2", "--"], note: "Rescue renews a freeze on the Black pawn b2 that may promote" },
  { pairs: ["hook:promotes|card:GrowthB"], fen: "4k3/P7/8/8/8/8/8/4K3 w - - 0 1", mode: "cards", hands: hands(["GrowthB", "Haste"], []), piles: [["Freeze"], []], pre: ["!G+"], note: "after GrowthB the free ply bars the Haste copy of a7-a8 (engine.ts:2243)" },
  { pairs: ["hook:shot|card:Rescue"], fen: "4k3/8/8/8/8/1a6/8/1N2K3 w - - 0 1", mode: "cards", hands: hands(["Freeze", "Rescue"], []), pre: ["!F:b3", "--", "Ke8-f8", "!D:b3", "--"], note: "Rescue renews a freeze on the Black archer b3" },
  { pairs: ["hook:jumpsFriends|card:Strike"], fen: "4k3/8/8/3n4/8/3P4/N7/3LK3 w - - 0 1", mode: "cards", hands: hands(["Strike"], []), lab: { strikeCaptures: true }, note: "the paladin jumps d3 to take d5; a Strike capture (lab strikeCaptures) takes d5 too" },
  { pairs: ["hook:jumpsFriends|power:Strike"], fen: "4k3/8/8/3n4/8/3P4/N7/3LK3 w - - 0 1", mode: "powers", kings: kings("Strike", null), lab: { strikeCaptures: true }, note: "the paladin jumps d3 to take d5; a Strike capture (lab strikeCaptures) takes d5 too" },
  { pairs: ["hook:jumpsFriends|card:Leap"], fen: "4k3/8/8/3n4/8/1P1P4/B7/3LK3 w - - 0 1", mode: "cards", hands: hands(["Leap"], []), note: "the paladin jumps d3 to take d5; the bishop leaps b3 to take d5" },
  { pairs: ["hook:swap|card:Curse"], fen: "7k/8/8/8/3n4/3M4/8/7K w - - 0 1", mode: "cards", hands: hands(["Curse"], []), lab: { maesterSwapEnemy: true }, note: "the maester swaps with the enemy knight d4 (lab maesterSwapEnemy); a Curse moves d4" },
  { pairs: ["hook:lob|card:Leap"], fen: "4k3/8/RP1n4/8/8/3p4/8/3CK3 w - - 0 1", mode: "cards", hands: hands(["Leap"], []), note: "the catapult lobs d6 over d3; the rook leaps b6 to take d6" },
  { pairs: ["hook:lob|card:Rescue"], fen: "4k3/1c6/8/1N6/8/8/1R6/4K3 w - - 0 1", mode: "cards", hands: hands(["Freeze", "Rescue"], []), pre: ["!F:b7", "--", "Ke8-f8", "!D:b7", "--"], note: "Rescue renews a freeze on the Black catapult b7" },
  { pairs: ["hook:lob|card:GrowthB"], fen: "4k3/8/3n4/8/8/3p4/8/3CK3 w - - 0 1", mode: "cards", hands: hands(["GrowthB", "Rage"], []), piles: [["Freeze"], []], pre: ["!G+"], note: "after GrowthB the free ply bars the Rage copy of the lob" },
  { pairs: ["hook:afterCaptureStep|card:Rescue"], fen: "4k3/8/8/8/8/1v6/8/2N1K3 w - - 0 1", mode: "cards", hands: hands(["Freeze", "Rescue"], []), pre: ["!F:b3", "--", "Ke8-f8", "!D:b3", "--"], note: "Rescue renews a freeze on the Black reaver b3" },
  { pairs: ["hook:afterCaptureStep|card:GrowthB"], fen: "4k3/8/4p3/8/3V4/8/8/4K3 w - - 0 1", mode: "cards", hands: hands(["GrowthB", "Rage"], []), piles: [["Freeze"], []], pre: ["!G+"], note: "after GrowthB the free ply bars the Rage copy of the capture-step" },
  { pairs: ["hook:zoneMode|card:Strike"], fen: "4k3/6n1/8/8/3T4/8/8/4K1N1 w - - 0 1", mode: "cards", hands: hands(["Strike"], []), lab: { strikeCaptures: true }, note: "the templar on d4 takes g7 as a queen; a Strike capture (lab strikeCaptures) takes g7 too" },
  { pairs: ["hook:zoneMode|power:Strike"], fen: "4k3/6n1/8/8/3T4/8/8/4K1N1 w - - 0 1", mode: "powers", kings: kings("Strike", null), lab: { strikeCaptures: true }, note: "the templar on d4 takes g7 as a queen; a Strike capture (lab strikeCaptures) takes g7 too" },
  { pairs: ["hook:zoneMode|card:Mirror"], fen: "4k2n/8/8/8/3T4/8/8/4K3 b - - 0 1", mode: "cards", hands: hands(["Mirror"], ["Morph"]), pre: ["!I:h8=B"], note: "a Mirror copy of Morph may change the templar on d4" },
  { pairs: ["hook:zoneMode|card:FireStarter"], fen: "3r3k/8/8/N2T4/8/8/8/4K3 w - - 0 1", mode: "cards", hands: hands(["FireStarter"], []), note: "the templar on d5 takes d8 as a queen; the FireStarter knight takes d8 too" },
  { pairs: ["hook:zoneMode|card:Rescue"], fen: "4k3/8/8/3t4/8/8/8/R3K3 w - - 0 1", mode: "cards", hands: hands(["Freeze", "Rescue"], []), pre: ["!F:d5", "--", "Ke8-f8", "!D:d5", "--"], note: "Rescue renews a freeze on the Black templar d5" },
  { pairs: ["hook:zoneMode|card:Growth"], fen: "k7/8/8/8/3T4/8/8/4K3 w - - 0 1", mode: "cards", hands: hands(["Growth"], []), piles: [["Haste"], []], pre: ["!G", "Ka8-b8"], note: "the drawn Haste copies the templar moves; without Growth no card is drawn" },
  { pairs: ["hook:zoneMode|card:GrowthB"], fen: "k7/8/8/8/3T4/8/8/4K3 w - - 0 1", mode: "cards", hands: hands(["GrowthB", "Haste"], []), piles: [["Freeze"], []], pre: ["!G+"], note: "after GrowthB the free ply bars the Haste copies of the templar moves" },
  { pairs: ["hook:promotes|power:Mercy"], fen: "3r4/2P1K3/8/8/8/8/8/k7 w - - 0 1", mode: "powers", kings: kings("Mercy", null), note: "c7xd8 promotes; the Mercy king may not take d8 (canCapture, engine.ts:455)" },
];

/**
 * Found starts (pinned search finds, not deliberate constructions): a start that the block or scatter
 * tier finds on one seed (20261206, 1 or 2) and misses on another, or that a larger budget found. Each
 * one is kept here as a built case (its patch is the product patch of its mode, plus its lab keys), so
 * the coverage does not hang on the seed or the budget. The line before the meeting ply is its `pre`.
 */
export const FOUND: readonly BuiltCase[] = [
  { pairs: ["card:Burn|power:HolyLight"], fen: "8/r7/8/8/3Nk3/8/3P4/4K3 w - - 0 1", mode: "both", kings: [null, {"king": "Spirit", "power": "HolyLight"}], hands: [[], ["Burn"]], pre: ["d2-d3"], note: "a found start, kept so the pair does not hang on the seed (direct + direct)" },
  { pairs: ["card:EarthQuakeB|power:IceWall"], fen: "4k3/8/2n5/8/2NN4/8/8/4K3 w - - 0 1", mode: "both", kings: [{"king": "Frost", "power": "IceWall"}, null], hands: [[], ["EarthQuakeB"]], pre: ["!W:c4", "Nc4-e5"], note: "a found start, kept so the pair does not hang on the seed (direct + intercept)" },
  { pairs: ["card:FireStarter|power:Darkness"], fen: "n3k3/8/P1R5/8/8/8/8/4K3 b - - 0 1", mode: "both", kings: [{"king": "Shadow", "power": "Darkness"}, null], hands: [["FireStarter"], []], pre: ["Na8-b6", "a6-a7", "Nb6-a8"], note: "a found start, kept so the pair does not hang on the seed (direct + intercept)" },
  { pairs: ["card:FireStarter|power:Mercy"], fen: "4k3/8/8/8/8/2r2N2/5K2/N7 b - - 0 1", mode: "both", kings: [{"king": "Spirit", "power": "Mercy"}, null], hands: [[], ["FireStarter"]], note: "a found start, kept so the pair does not hang on the seed (direct + intercept)" },
  { pairs: ["card:Leap|power:Darkness"], fen: "1B2k3/6n1/8/4Nb2/8/n1Ar4/P7/R3K3 w - - 0 1", mode: "both", kings: [{"king": "Shadow", "power": "Darkness"}, null], hands: [["Leap"], []], note: "a found start, kept so the pair does not hang on the seed (direct + intercept)" },
  { pairs: ["card:Leap|power:DeathTouch"], fen: "4k3/4a3/8/3B2A1/2r5/oKp4N/P6P/R5r1 w - - 0 1", mode: "both", kings: [{"king": "Shadow", "power": "DeathTouch"}, null], hands: [["Leap"], []], note: "a found start, kept so the pair does not hang on the seed (direct + intercept)" },
  { pairs: ["card:Leap|power:Mercy"], fen: "r3k3/p7/8/N7/K7/8/8/8 b - - 0 1", mode: "both", kings: [{"king": "Spirit", "power": "Mercy"}, null], hands: [[], ["Leap"]], note: "a found start, kept so the pair does not hang on the seed (direct + intercept)" },
  { pairs: ["card:Mimic|power:DeathTouch"], fen: "8/8/8/8/8/5k2/6R1/1N2K2R b - - 0 1", mode: "both", kings: [null, {"king": "Shadow", "power": "DeathTouch"}], hands: [["Mimic"], []], pre: ["Kf3-e3", "Ke1-f1", "Ke3-f3"], lab: { deathTouchReach: true }, note: "a found start, kept so the pair does not hang on the seed (direct + intercept)" },
  { pairs: ["card:Mirror|power:Darkness"], fen: "4k3/8/3P4/3n4/8/8/1N6/4K3 w - - 0 1", mode: "both", kings: [{"king": "Shadow", "power": "Darkness"}, null], hands: [["Mirror"], ["Freeze"]], pre: ["Nb2-c4", "!F:c4", "Nd5-e7"], note: "a found start, kept so the pair does not hang on the seed (direct + intercept)" },
  { pairs: ["card:MorphB|power:Darkness"], fen: "4k3/8/2p5/2P5/8/8/2Lp4/R3K3 w - - 0 1", mode: "both", kings: [null, {"king": "Shadow", "power": "Darkness"}], hands: [["MorphB"], []], note: "a found start, kept so the pair does not hang on the seed (direct + direct)" },
  { pairs: ["card:Morph|power:Darkness"], fen: "4k3/8/8/8/8/2p5/8/R3K3 b - - 0 1", mode: "both", kings: [null, {"king": "Shadow", "power": "Darkness"}], hands: [["Morph"], []], pre: ["c3-d2"], note: "a found start, kept so the pair does not hang on the seed (direct + direct)" },
  { pairs: ["card:Rescue|power:HolyLight"], fen: "8/8/3nk3/8/3P4/8/8/4K3 w - - 0 1", mode: "both", kings: [null, {"king": "Spirit", "power": "HolyLight"}], hands: [["IceWall", "Rescue"], []], pre: ["!W:d4", "d4-d5", "Nd6-e8"], note: "a found start, kept so the pair does not hang on the seed (direct + intercept)" },
  { pairs: ["card:Sacrifice|power:IceWall"], fen: "4k3/p7/8/8/2N5/8/8/4K3 w - - 0 1 ln", mode: "both", kings: [{"king": "Frost", "power": "IceWall"}, null], hands: [[], ["Sacrifice"]], pre: ["!W:c4", "Nc4-b6"], note: "a found start, kept so the pair does not hang on the seed (direct + intercept)" },
  { pairs: ["card:Salvation|power:Darkness"], fen: "4k3/8/6P1/8/8/8/8/4K3 w - - 0 1 ln", mode: "both", kings: [{"king": "Shadow", "power": "Darkness"}, null], hands: [[], ["Salvation"]], pre: ["g6-f7"], note: "a found start, kept so the pair does not hang on the seed (direct + direct)" },
  { pairs: ["card:SkyLift|power:Mercy"], fen: "n3k2b/8/N7/K7/8/8/8/8 w - - 0 1", mode: "both", kings: [{"king": "Spirit", "power": "Mercy"}, null], hands: [[], ["SkyLift"]], pre: ["Ka5-b5", "Na8-c7", "Kb5-a5"], note: "a found start, kept so the pair does not hang on the seed (direct + intercept)" },
  { pairs: ["card:SpawnK2|power:Leap"], fen: "4k3/8/4r3/4p3/8/8/8/4K3 w - - 0 1", mode: "both", kings: [null, {"king": "Mud", "power": "Leap"}], hands: [["SpawnK2"], []], lab: { leapUses: 0 }, note: "a found start; the always-on Leap (lab leapUses 0) checks through a pawn, as in the Spawn2 case; kept so the pair does not hang on the seed (direct + intercept)" },
  { pairs: ["card:SpawnK|power:Leap"], fen: "4k3/8/8/8/4r3/4p3/8/4K3 w - - 0 1", mode: "both", kings: [null, {"king": "Mud", "power": "Leap"}], hands: [["SpawnK"], []], lab: { leapUses: 0 }, note: "a found start; the always-on Leap (lab leapUses 0) checks through a pawn, as in the Spawn2 case; kept so the pair does not hang on the seed (direct + intercept)" },
  { pairs: ["card:Spawn|power:Leap"], fen: "4k3/8/8/4r3/4p3/8/8/4K3 w - - 0 1", mode: "both", kings: [null, {"king": "Mud", "power": "Leap"}], hands: [["Spawn"], []], lab: { leapUses: 0 }, note: "a found start; the always-on Leap (lab leapUses 0) checks through a pawn, as in the Spawn2 case; kept so the pair does not hang on the seed (direct + intercept)" },
  { pairs: ["card:Strike|power:Darkness"], fen: "n3k3/8/2P5/8/8/8/8/4K3 w - - 0 1", mode: "both", kings: [{"king": "Shadow", "power": "Darkness"}, null], hands: [[], ["Strike"]], pre: ["c6-d7"], note: "a found start, kept so the pair does not hang on the seed (direct + direct)" },
  { pairs: ["card:Strike|power:Mercy"], fen: "8/8/8/8/1k6/1n6/8/N3K3 w - - 0 1", mode: "both", kings: [null, {"king": "Spirit", "power": "Mercy"}], hands: [["Strike"], []], note: "a found start, kept so the pair does not hang on the seed (direct + intercept)" },
  { pairs: ["card:Vault|power:DeathTouch"], fen: "4k3/8/8/8/8/8/p6r/R5K1 b - - 0 1", mode: "both", kings: [{"king": "Shadow", "power": "DeathTouch"}, null], hands: [["Vault"], []], pre: ["Rh2-g2", "Kg1-f1", "Rg2-g1"], note: "a found start, kept so the pair does not hang on the seed (direct + intercept)" },
  { pairs: ["hook:afterCaptureStep|card:Leap"], fen: "r3k3/p7/1v6/8/Q1N5/1P6/p7/4K3 b - - 0 1", mode: "both", kings: [null, null], hands: [[], ["Leap"]], note: "a found start, kept so the pair does not hang on the seed (direct + intercept)" },
  { pairs: ["hook:afterCaptureStep|card:Vault"], fen: "r2okb2/P7/v6B/2B1B3/1N5a/8/P7/4K3 b - - 0 1", mode: "both", kings: [null, null], hands: [[], ["Vault"]], note: "a found start, kept so the pair does not hang on the seed (direct + intercept)" },
  { pairs: ["hook:jumpsFriends|card:Vault"], fen: "r3k3/PA3N2/2o5/Nr4l1/4a1n1/3N3m/8/4K3 b - - 0 1", mode: "both", kings: [null, null], hands: [[], ["Vault"]], note: "a found start, kept so the pair does not hang on the seed (direct + intercept)" },
  { pairs: ["hook:kingSwap|power:HolyLight"], fen: "4k3/5m1S/3P3g/3KM3/8/5n2/8/6A1 b - - 0 1", mode: "both", kings: [null, {"king": "Spirit", "power": "HolyLight"}], hands: [[], []], note: "a found start, kept so the pair does not hang on the seed (direct + intercept)" },
  { pairs: ["hook:lob|card:Firewall"], fen: "4k3/2Bn4/8/r2n4/3C4/8/8/4K3 b - - 0 1", mode: "both", kings: [null, null], hands: [[], ["Firewall"]], pre: ["!P", "Ra5-b5"], note: "a found start, kept so the pair does not hang on the seed (intercepted + intercept)" },
  { pairs: ["hook:lob|card:Vault"], fen: "b3k3/8/7n/2a3P1/1N5n/7C/p7/RSB1K3 w - - 0 1", mode: "both", kings: [null, null], hands: [["Vault"], []], note: "a found start, kept so the pair does not hang on the seed (direct + intercept)" },
  { pairs: ["hook:lob|power:Leap"], fen: "4kc2/5N2/8/5N2/8/5r2/5p2/4K3 w - - 0 1", mode: "both", kings: [null, {"king": "Mud", "power": "Leap"}], hands: [[], []], pre: ["Ke1-d1", "Rf3-f1!L", "Kd1-d2"], note: "a found start, kept so the pair does not hang on the seed (direct + intercept)" },
  { pairs: ["hook:promotes|card:Curse"], fen: "o3k3/1P4a1/8/3p4/5o2/7m/1A6/2Q1K3 w - - 0 1", mode: "both", kings: [null, null], hands: [["Curse"], []], note: "a found start, kept so the pair does not hang on the seed (direct + intercept)" },
  { pairs: ["hook:promotes|card:FireStarter"], fen: "4k2o/8/8/n7/7R/2r5/1pGr4/N3K3 b - - 0 1", mode: "both", kings: [null, null], hands: [[], ["FireStarter"]], note: "a found start, kept so the pair does not hang on the seed (direct + intercept)" },
  { pairs: ["hook:promotes|card:FirewallB"], fen: "4k3/4b3/5r2/2n5/1A1P4/N6S/p7/1Q2K3 b - - 0 1", mode: "both", kings: [null, null], hands: [[], ["FirewallB"]], note: "a found start, kept so the pair does not hang on the seed (direct + intercept)" },
  { pairs: ["hook:promotes|card:Leap"], fen: "4k2a/6P1/5Q2/8/8/7o/P7/R2NK3 w - - 0 1", mode: "both", kings: [null, null], hands: [["Leap"], []], note: "a found start, kept so the pair does not hang on the seed (direct + intercept)" },
  { pairs: ["hook:promotes|card:March"], fen: "4k3/8/3P4/3o4/8/P7/7p/4K3 w - - 0 1", mode: "both", kings: [null, null], hands: [["March"], []], note: "a found start, kept so the pair does not hang on the seed (direct + direct)" },
  { pairs: ["hook:promotes|card:Vault"], fen: "r3k1b1/P7/8/8/2L5/8/1p6/B3K3 b - - 0 1", mode: "both", kings: [null, null], hands: [[], ["Vault"]], note: "a found start, kept so the pair does not hang on the seed (direct + intercept)" },
  { pairs: ["hook:promotes|power:Leap"], fen: "4k3/1P2r3/4p3/8/8/8/8/4K3 w - - 0 1", mode: "both", kings: [null, {"king": "Mud", "power": "Leap"}], hands: [[], []], lab: { leapUses: 0 }, note: "a found start; the always-on Leap (lab leapUses 0) checks through a pawn, as in the Spawn2 case; kept so the pair does not hang on the seed (intercepted + intercept)" },
  { pairs: ["hook:promotes|power:March"], fen: "4k3/8/8/8/4p3/8/5p2/4K3 w - - 0 1", mode: "both", kings: [null, {"king": "Mud", "power": "March"}], hands: [[], []], pre: ["Ke1-f1", "e4-e3", "Kf1-g2"], note: "a found start, kept so the pair does not hang on the seed (intercepted + intercept)" },
  { pairs: ["hook:selfRemove|card:Leap"], fen: "rnl1k3/p7/QL6/8/8/P7/M6N/4K3 b - - 0 1", mode: "both", kings: [null, null], hands: [[], ["Leap"]], note: "a found start, kept so the pair does not hang on the seed (direct + intercept)" },
  { pairs: ["hook:shot|power:Leap"], fen: "4k3/8/1A1Q4/2P5/1nR5/4l3/1A6/4K3 w - - 0 1", mode: "both", kings: [{"king": "Mud", "power": "Leap"}, null], hands: [[], []], note: "a found start, kept so the pair does not hang on the seed (direct + intercept)" },
  { pairs: ["hook:shove|card:Leap"], fen: "r3k3/p7/8/8/1o6/1N6/8/4K3 b - - 0 1", mode: "both", kings: [null, null], hands: [[], ["Leap"]], pre: ["Ob4-a4", "Nb3-a5"], note: "a found start, kept so the pair does not hang on the seed (direct + intercept)" },
  { pairs: ["hook:shove|card:March"], fen: "4k3/8/po6/1N6/8/8/8/4K3 b - - 0 1", mode: "both", kings: [null, null], hands: [[], ["March"]], pre: ["a6xb5", "Ke1-f1"], note: "a found start, kept so the pair does not hang on the seed (direct + intercept)" },
  { pairs: ["hook:shove|card:Sacrifice"], fen: "4k3/5p2/8/4N3/8/8/PnP5/1O2K3 w - - 0 1 lN", mode: "both", kings: [null, null], hands: [["Sacrifice"], []], note: "a found start, kept so the pair does not hang on the seed (direct + intercept)" },
  { pairs: ["hook:zoneMode|card:Leap"], fen: "rn2k3/p7/8/3t4/1N6/8/R7/4K3 b - - 0 1", mode: "both", kings: [null, null], hands: [[], ["Leap"]], note: "a found start, kept so the pair does not hang on the seed (direct + intercept)" },
  { pairs: ["hook:zoneMode|card:Vault"], fen: "4k3/6a1/5q2/5o2/3T4/3A2s1/tB5M/R3K3 w - - 0 1", mode: "both", kings: [null, null], hands: [["Vault"], []], note: "a found start, kept so the pair does not hang on the seed (direct + intercept)" },
  { pairs: ["hook:zoneMode|power:Leap"], fen: "2Gbk1G1/p5o1/6P1/6R1/G2T4/6M1/8/4K3 w - - 0 1", mode: "both", kings: [{"king": "Mud", "power": "Leap"}, null], hands: [[], []], note: "a found start, kept so the pair does not hang on the seed (direct + intercept)" },
  { pairs: ["card:Vault|power:Darkness"], fen: "4k3/8/L2A4/7q/s7/1P6/pO6/R3K3 w - - 0 1", mode: "both", kings: [{"king": "Shadow", "power": "Darkness"}, null], hands: [["Vault"], []], note: "a found start of an earlier, larger budget; kept so the pair does not hang on the budget (intercept + intercept)" },
];

/**
 * The residual constructors of round 3: each case builds the start of a meet that a prover found and an
 * independent refuter confirmed for a pair the composer left uncovered (OUT/proofs/<class>.refute.md
 * or .md). The search finds the meeting ply again from the case; no witness enters the store by hand.
 * Product-first: a lab key joins only where the proof needs it. Two refuted claims stay out: the meets of
 * `hook:jumpsFriends` with March and MorphP start from a FEN mark or drawn token, which no case may seed.
 * Mercy kings may stand side by side (canCapture, engine.ts:455), but `finish` wants the kings two
 * squares apart at the start, so those cases step a king next to the other in the scripted line.
 */
const pass = (sq: number): MoveJson => ({ from: sq, to: sq, captures: [], pass: true });
const tag = (sq: number, power: string, extra: Partial<MoveJson> = {}): MoveJson => ({ from: sq, to: sq, captures: [], power, ...extra } as MoveJson);
const step = (from: number, to: number, captures: number[] = []): MoveJson => ({ from, to, captures });
const MERCY2 = kings('Mercy', 'Mercy');

export const RESIDUAL: readonly BuiltCase[] = [
  // march-power.refute.md: the Freeze off switch clears the free ply, so the helper MorphP moves again.
  { pairs: ['card:Freeze|power:March'], fen: '1n2k3/8/8/8/8/4P3/8/4K3 w - - 0 1', mode: 'both', kings: kings('March', null), hands: hands(['Freeze', 'MorphP'], []), preMoves: [tag(57, 'freeze')], helper: 'MorphP', note: 'on the free ply after a Freeze mark no card moves (engine.ts:2243); the Freeze intercept frees MorphP, and e3 marches' },
  // reserve-drop-card.refute.md
  { pairs: ['card:Salvation|power:Freeze'], fen: 'k6r/8/8/8/8/7N/1R6/4K3 b - - 0 1', mode: 'both', kings: kings(null, 'Freeze'), hands: hands(['Salvation', 'EarthQuake'], []), preMoves: [step(63, 23, [23]), step(4, 5), tag(9, 'freeze'), pass(56)], helper: 'EarthQuake', note: 'the frozen b2 trims the EarthQuake centred on a1 (engine.ts:2016-2020); Salvation drops on a1' },
  { pairs: ['card:Salvation|power:IceWall'], fen: 'k7/7p/8/8/8/8/4b2P/4K3 b - - 0 1', mode: 'both', kings: kings(null, 'IceWall'), hands: hands(['Salvation', 'Growth'], []), piles: [['Salvation'], []], preMoves: [tag(12, 'ward'), pass(56)], helper: 'Growth', note: 'the ward removes Ke1xe2; the Salvation off switch empties the pile, so the Growth move on e1 goes (engine.ts:1835); the two pawns keep the game from a material draw' },
  { pairs: ['hook:kingSwap|card:Sacrifice'], fen: 'k7/8/8/8/8/8/8/3MK3 w - - 0 1', mode: 'cards', hands: hands(['Sacrifice', 'Growth'], []), piles: [['Sacrifice'], []], helper: 'Growth', note: 'the maester swaps with the king on e1; the Sacrifice off switch empties the pile, so the Growth move on e1 goes (engine.ts:1835-1837)' },
  { pairs: ['hook:kingSwap|card:Salvation'], fen: 'k7/8/8/8/8/8/8/3MK3 w - - 0 1', mode: 'cards', hands: hands(['Salvation', 'Growth'], []), piles: [['Salvation'], []], helper: 'Growth', note: 'as the Sacrifice twin: the Salvation off switch shuts the Growth move on the king square' },
  { pairs: ['card:Sacrifice|power:DeathTouch'], fen: '8/8/8/8/8/3nK3/4P3/4k3 w - - 0 1 lN', mode: 'both', kings: kings(null, 'DeathTouch'), hands: hands(['Sacrifice'], []), lab: { deathTouchReach: true }, note: 'the reach of e1 over e2 pins the pawn e2 (engine.ts:1335-1339, 1411); the Sacrifice changes that pawn' },
  { pairs: ['card:Sacrifice|power:Leap'], fen: '4r2k/8/4p3/3n4/4P3/8/8/4K3 w - - 0 1 lN', mode: 'both', kings: kings(null, 'Leap'), hands: hands(['Sacrifice'], []), lab: { leapUses: 0 }, note: 'the always-on Leap rook sees through its pawn and pins e4 (engine.ts:1491); counted Leap is inert beside a hand' },
  { pairs: ['card:Sacrifice|power:Mercy'], fen: '8/8/8/8/8/3k4/P7/4K3 b - - 0 1 lN', mode: 'both', kings: MERCY2, hands: hands(['Sacrifice'], []), preMoves: [step(19, 11)], note: 'two Mercy kings side by side give no check (engine.ts:455); with Mercy off White is in check and the Sacrifice is illegal' },
  { pairs: ['card:Salvation|power:DeathTouch'], fen: '8/8/8/8/8/8/8/K1k5 w - - 0 1 lN', mode: 'both', kings: kings(null, 'DeathTouch'), hands: hands(['Salvation'], []), lab: { deathTouchReach: true, deathTouchReachForwardBack: false }, note: 'the sideways reach of c1 checks a1 over b1; only a drop on b1 answers it (engine.ts:1335-1339)' },
  { pairs: ['card:Salvation|power:Leap'], fen: '1n5k/n7/8/4p3/8/2r5/8/3NK3 w - - 0 1', mode: 'both', kings: kings(null, 'Leap'), hands: hands([], ['Salvation']), lab: { leapUses: 0, secondPlayerDoubleFirstTurn: true }, preMoves: [step(3, 18, [18])], note: 'the first of two opening moves may not give check (engine.ts:2257-2260); R@e8 checks only through the Leap ray' },
  { pairs: ['card:Salvation|power:Mercy'], fen: '8/8/8/8/8/3k4/8/4K3 b - - 0 1 lN', mode: 'both', kings: MERCY2, hands: hands(['Salvation'], []), preMoves: [step(19, 11)], note: 'two Mercy kings side by side; with Mercy off White is in check and no drop answers it (engine.ts:455)' },
  // spawn-pawn-hooks.refute.md
  ...(['Spawn', 'SpawnK', 'Spawn2', 'SpawnK2'] as CardName[]).map((card): BuiltCase => ({ pairs: [`card:${card}|power:Mercy`], fen: '8/8/8/8/4k3/8/3K4/8 b - - 0 1', mode: 'both', kings: MERCY2, hands: hands([card], []), preMoves: [step(28, 20)], note: `two Mercy kings side by side; with Mercy off White is in check and no ${card} drop is legal (engine.ts:455, 2254-2261)` })),
  // leap-mercy-pawn-cards.md
  { pairs: ['card:March|power:Mercy'], fen: '8/8/8/3k4/8/P2K4/8/8 b - - 0 1', mode: 'both', kings: MERCY2, hands: hands(['March'], []), preMoves: [step(35, 27)], note: 'two Mercy kings side by side; with Mercy off White is in check and the March step is illegal (engine.ts:455)' },
  { pairs: ['card:MorphP|power:Mercy'], fen: '8/8/8/3k4/8/P2K4/8/8 b - - 0 1', mode: 'both', kings: MERCY2, hands: hands(['MorphP'], []), preMoves: [step(35, 27)], note: 'two Mercy kings side by side; with Mercy off White is in check and the morph is illegal (engine.ts:455, 1984-1991)' },
  { pairs: ['card:MorphP|power:Leap'], fen: '4r2k/8/8/4p3/8/3b4/4P3/4K3 w - - 0 1', mode: 'both', kings: kings(null, 'Leap'), hands: hands(['MorphP'], []), lab: { leapUses: 0 }, note: 'the always-on Leap rook pins e2 through its pawn (engine.ts:1488-1491); MorphP changes e2' },
  // firstDoubleStep-cards.refute.md
  { pairs: ['hook:firstDoubleStep|power:Mercy'], fen: '8/8/8/3k4/8/3K4/P7/8 b - - 0 1', mode: 'powers', kings: MERCY2, preMoves: [step(35, 27)], note: 'two Mercy kings side by side; with Mercy off White is in check and a2-a4 is illegal (engine.ts:455)' },
  // deathTouch-in-place.md: the reach pins a piece that the card changes or swaps in place.
  ...(['Morph', 'MorphB'] as CardName[]).map((card): BuiltCase => ({ pairs: [`card:${card}|power:DeathTouch`], fen: '4k3/4N3/4K3/8/8/8/8/8 w - - 0 1', mode: 'both', kings: kings(null, 'DeathTouch'), hands: hands([card], []), lab: { deathTouchReach: true }, note: `the reach of e8 over e7 pins the knight e7 (engine.ts:1407-1417); ${card} changes e7 in place` })),
  { pairs: ['card:MorphP|power:DeathTouch'], fen: '8/8/8/8/3bk3/4P3/4K3/8 w - - 0 1', mode: 'both', kings: kings(null, 'DeathTouch'), hands: hands(['MorphP'], []), lab: { deathTouchReach: true }, note: 'the reach of e4 over e3 pins the pawn e3 (engine.ts:1407-1417); MorphP changes e3 in place' },
  ...(['MorphS', 'SkyLift'] as CardName[]).map((card): BuiltCase => ({ pairs: [`card:${card}|power:DeathTouch`], fen: '4k3/4N3/4K3/8/8/8/8/B7 w - - 0 1', mode: 'both', kings: kings(null, 'DeathTouch'), hands: hands([card], []), lab: { deathTouchReach: true }, note: `the reach pins the knight e7; the ${card} swap a1<>e7 keeps the reach blocked` })),
  { pairs: ['card:March|power:DeathTouch'], fen: '8/8/8/4K3/4N3/3Pk3/8/8 w - - 0 1', mode: 'both', kings: kings(null, 'DeathTouch'), hands: hands(['March', 'EarthQuake'], []), helper: 'EarthQuake', lab: { deathTouchReach: true }, note: 'the reach pins e4; the EarthQuake on d4 would push e4 and the March pawn d3, so the power trims it (engine.ts:1860-1878)' },
  // These seven pairs met only over the second square, so their positions name the launch reading (KD-2026-12-27-NEAR).
  { pairs: ['hook:promotes|power:DeathTouch'], fen: '8/1P6/8/8/8/4k3/8/4K3 w - - 0 1', mode: 'powers', kings: kings(null, 'DeathTouch'), lab: { deathTouchReach: true }, note: 'the reach of e3 checks e1 over e2, so b7 cannot promote' },
  { pairs: ['hook:firstDoubleStep|power:DeathTouch'], fen: '4k3/6p1/4K3/8/8/8/8/8 b - - 0 1', mode: 'powers', kings: kings('DeathTouch', null), lab: { deathTouchReach: true }, note: 'the reach of e6 checks e8 over e7, so g7 cannot step twice' },
  { pairs: ['card:Flight|power:DeathTouch'], fen: 'n3k3/8/4K3/8/8/8/8/8 b - - 0 1', mode: 'both', kings: kings('DeathTouch', null), hands: hands([], ['Flight']), lab: { deathTouchReach: true }, note: 'only a Flight onto e7 answers the reach of e6' },
  ...(['Spawn', 'SpawnK'] as CardName[]).map((card): BuiltCase => ({ pairs: [`card:${card}|power:DeathTouch`], fen: '8/8/8/8/8/4k3/8/4K3 w - - 0 1', mode: 'both', kings: kings(null, 'DeathTouch'), hands: hands([card], []), lab: { deathTouchReach: true }, note: `a ${card} drop on e2 answers the reach of e3` })),
  { pairs: ['card:Spawn2|power:DeathTouch'], fen: '4k3/8/4K3/8/8/8/8/8 b - - 0 1', mode: 'both', kings: kings('DeathTouch', null), hands: hands([], ['Spawn2']), lab: { deathTouchReach: true }, note: 'a Spawn2 drop on e7 answers the reach of e6' },
  { pairs: ['card:SpawnK2|power:DeathTouch'], fen: '8/8/8/8/8/4k3/8/4K3 w - - 0 1', mode: 'both', kings: kings(null, 'DeathTouch'), hands: hands(['SpawnK2'], []), lab: { deathTouchReach: true }, note: 'a SpawnK2 drop on e2 answers the reach of e3' },
  // growth-draw.refute.md: a drawn Ice Wall wards a frozen rook.
  { pairs: ['card:Growth|power:Freeze'], fen: '4k3/8/8/8/8/8/8/R3K3 w - - 0 1', mode: 'both', kings: kings(null, 'Freeze'), hands: hands(['Growth'], []), piles: [['IceWall'], []], preMoves: [tag(4, 'growth'), tag(0, 'freeze'), step(60, 59)], helper: 'IceWall', note: 'the Freeze mark binds a1 but not its ward (engine.ts:2042); the Growth draw gives the ward !W:a1' },
  { pairs: ['card:GrowthB|power:Freeze'], fen: '4k3/8/8/8/8/8/8/R3K3 w - - 0 1', mode: 'both', kings: kings(null, 'Freeze'), hands: hands(['GrowthB'], []), piles: [['IceWall'], []], preMoves: [tag(4, 'growthb'), step(4, 3), tag(0, 'freeze'), step(60, 59)], helper: 'IceWall', note: 'as Growth x Freeze; GrowthB holds the turn (engine.ts:1277)' },
  // kingSwap-jumpsFriends.refute.md: a card in the pile keeps the Growth draw open, and Growth names the king square.
  ...(['Curse', 'Leap', 'SpawnK', 'SpawnK2', 'Vault'] as CardName[]).map((card): BuiltCase => ({ pairs: [`hook:kingSwap|card:${card}`], fen: 'k7/8/8/2n5/8/8/P7/KMR5 w - - 0 1', mode: 'cards', hands: hands(['Growth'], ['Haste']), piles: [[card], []], helper: 'Growth', note: `${card} in the pile keeps the Growth move on the king square a1 (engine.ts:1835-1837); the maester swaps with that king` })),
  // unexplained.refute.md
  { pairs: ['hook:zoneMode|card:Burn'], fen: '7k/8/8/4n3/3R4/2T5/8/K7 w - - 0 1', mode: 'cards', hands: hands(['Control', 'Burn'], []), helper: 'Control', note: 'the rook on d4 borrows the templar queen move (a Control lend); the same rook has a Burn of e5 (engine.ts:1027, 1880-1903)' },
  { pairs: ['hook:noCapture|card:Rescue'], fen: 'k7/8/3g4/8/1N6/8/8/4K3 w - - 0 1', mode: 'cards', hands: hands(['Freeze', 'Rescue'], []), preMoves: [tag(43, 'freeze'), pass(4), step(56, 48), tag(43, 'rescue'), pass(4)], note: 'Rescue renews the freeze on the guard d6 (engine.ts:1840-1843); off, the guard steps next to b4, a capture only guardCaptures any allows' },
  { pairs: ['hook:swap|card:Salvation'], fen: 'k7/8/8/8/8/8/8/KM6 w - - 0 1 lN', mode: 'cards', hands: hands(['Salvation', 'Growth', 'March', 'Leap', 'Strike', 'Flight', 'Vault', 'Curse'], []), piles: [['Strike'], []], helper: 'Growth', note: 'a full hand of 8 stops Growth (engine.ts:338, 1835); the Salvation off switch opens the Growth move on a1, where the maester swaps' },
];

const BY_PAIR = new Map<string, BuiltCase[]>();
for (const c of [...BUILT, ...FOUND, ...RESIDUAL]) for (const p of c.pairs) { if (!BY_PAIR.has(p)) BY_PAIR.set(p, []); BY_PAIR.get(p)!.push(c); }

/** The cases of one pair, in list order. */
export const builtCases = (pair: string): readonly BuiltCase[] => BY_PAIR.get(pair) ?? [];
