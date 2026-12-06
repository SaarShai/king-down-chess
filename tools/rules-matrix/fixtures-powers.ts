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
import type { Color } from './types';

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
  fx('DeathTouch.reach', 'DeathTouch', '4k3/8/8/8/8/4r3/8/4K3 w - - 0 1', ['Ke1*e3'], 'The touch reaches two squares ahead.'),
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
