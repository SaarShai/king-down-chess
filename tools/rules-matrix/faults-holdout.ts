/**
 * The blind holdout faults (SPEC section 6, section 12 note 8).
 *
 * A separate author wrote these twelve faults without reading the planted fault suite, the invariants,
 * the walk or the composer. Each fault is one small programmer error where two or more mechanics
 * meet. It lives only in an in-memory bundle (`loadEngine` with `mutations`); no file on disk changes.
 *
 * Each `probe` is a scenario that shows the fault is not an equivalent mutant: under `probe.rules`,
 * from `probe.fen`, play `probe.moves` on the clean engine and on the mutant. The two engines then
 * differ in what `differs` names:
 * - `legal-set`: the legal list after the last move (or at the start when `moves` is empty);
 * - `result`: the position after the last move;
 * - `key`: `positionKey` of the position after the last move;
 * - `search`: the search's own make step (`probeApply`) of the last move, played from the position
 *   before it.
 * The lead runs this set once (SPEC 12 note 8); the report gives that first run as it is.
 */
import type { CardName, KingChoice, Rules } from '../../src/rules/rules';
import type { MoveJson, SourceMutation } from './types';

export interface HoldoutFault {
  id: string;
  mechanics: { factor: 'hook' | 'power' | 'card' | 'status'; id: string }[];
  what: string;
  mutation: SourceMutation;
  probe: { rules: Partial<Rules>; fen: string; moves: MoveJson[]; differs: 'legal-set' | 'result' | 'key' | 'search' };
}

const ENGINE = 'src/rules/engine.ts';

/** `POWERS_BALANCED` of src/rules/rules.ts, written out so this file reads no engine module. */
const BALANCED: Partial<Rules> = {
  markFree: true, freezeUses: 1, hasteCaptures: false, strikePawns: false, strikeCaptures: false,
  mercyAura: true, mercyAuraPawnsTake: true, mercyTakesPawns: true, marchUses: 0, holyLightTakesPawns: true,
  holyLightShelter: true, holyLightShelterOrtho: true, darknessMoves: true, darknessKingStep2: true,
  deathTouchReach: true, deathTouchReachOrtho: true, deathTouchReachForwardBack: true,
  iceWallUses: 1,
};

/** The product patch of the Play page for a game with king powers and no cards (`gameConfig('play').rules('powers', …)`). */
const powers = (white: KingChoice | null, black: KingChoice | null): Partial<Rules> =>
  ({ ...BALANCED, kings: [white, black], hands: [[], []] });

/** The product patch for a game with cards and no king powers (`gameConfig('play').rules('cards', …)`): one shared hand of four. */
const cards = (hand: CardName[]): Partial<Rules> =>
  ({ ...BALANCED, kings: [null, null], hands: [hand, hand] });

export const HOLDOUT_FAULTS: readonly HoldoutFault[] = [
  {
    id: 'holdout-shove-drops-mark',
    mechanics: [{ factor: 'hook', id: 'shove' }, { factor: 'power', id: 'Freeze' }, { factor: 'status', id: 'frozen' }],
    what: 'followSq forgets the shove: a Freeze mark stays on the square an Ogre shoved its piece from, so it lands on the Ogre.',
    mutation: { file: ENGINE, from: '  if (m.shove?.from === s) return m.shove.to;\n', to: '' },
    probe: {
      rules: powers({ king: 'Frost', power: 'Freeze' }, null),
      fen: '4k3/8/8/3n4/3O4/8/8/4K3 w - - 0 1',
      moves: [
        { from: 35, to: 35, captures: [], power: 'freeze' },
        { from: 27, to: 35, captures: [], shove: { from: 35, to: 43 } },
      ],
      differs: 'result',
    },
  },
  {
    id: 'holdout-kamikaze-not-lost',
    mechanics: [{ factor: 'hook', id: 'selfRemove' }, { factor: 'power', id: 'Sacrifice' }, { factor: 'status', id: 'lostReserve' }],
    what: 'loseInto forgets the self-removing Paladin: it never joins its side\'s reserve, so Sacrifice cannot bring it back.',
    mutation: { file: ENGINE, from: '  if (m.selfRemove) out[colorOf(mover) * 16 + typeOf(mover)]++;\n', to: '' },
    probe: {
      rules: powers({ king: 'Stratus', power: 'Sacrifice' }, null),
      fen: '4k3/8/8/n7/8/8/7P/L3K3 w - - 0 1',
      moves: [{ from: 0, to: 32, captures: [32], selfRemove: true }],
      differs: 'result',
    },
  },
  {
    id: 'holdout-haste-burns-mark',
    mechanics: [{ factor: 'power', id: 'Haste' }, { factor: 'power', id: 'Freeze' }, { factor: 'status', id: 'hasted' }],
    what: 'makeMove counts a turn of the opponent\'s mark on a move that holds the turn: a Haste\'s first move ends a Freeze.',
    mutation: { file: ENGINE, from: 'if (theirs && !hold) {', to: 'if (theirs) {' },
    probe: {
      rules: powers({ king: 'Frost', power: 'Freeze' }, { king: 'Flame', power: 'Haste' }),
      fen: '1n2k3/7p/8/8/8/8/8/R3K3 w - - 0 1',
      moves: [
        { from: 57, to: 57, captures: [], power: 'freeze' },
        { from: 0, to: 8, captures: [] },
        { from: 55, to: 47, captures: [], power: 'haste' },
      ],
      differs: 'result',
    },
  },
  {
    id: 'holdout-mirrorb-spends-copied',
    mechanics: [{ factor: 'card', id: 'MirrorB' }, { factor: 'card', id: 'Flight' }, { factor: 'status', id: 'usedPowers' }],
    what: 'spend knows the Mirror but not the MirrorB: a MirrorB that plays as Flight spends the Flight card and keeps itself.',
    mutation: {
      file: ENGINE,
      from: "const card = via === 'mirror' ? 'Mirror' : via === 'mirrorb' ? 'MirrorB' : TAG_POWER[tag];",
      to: "const card = via === 'mirror' ? 'Mirror' : TAG_POWER[tag];",
    },
    probe: {
      rules: cards(['MirrorB', 'Flight', 'Burn', 'Vault']),
      fen: '4k3/8/8/8/8/8/8/1N2K3 w - - 0 1',
      moves: [{ from: 1, to: 18, captures: [], power: 'flight', via: 'mirrorb' }],
      differs: 'result',
    },
  },
  {
    id: 'holdout-control-keeps-lender-selfremove',
    mechanics: [{ factor: 'card', id: 'Control' }, { factor: 'hook', id: 'selfRemove' }],
    what: 'Control keeps the lender\'s selfRemove flag: a Knight that borrows a Paladin\'s capture leaves the board after it.',
    mutation: { file: ENGINE, from: 'const { selfRemove: _, ...move } = m;', to: 'const move = m;' },
    probe: {
      rules: cards(['Control', 'Freeze', 'Strike', 'Flight']),
      fen: '7k/8/2r5/8/8/2NL4/8/4K3 w - - 0 1',
      moves: [],
      differs: 'legal-set',
    },
  },
  {
    id: 'holdout-power-captures-skip-shelter',
    mechanics: [{ factor: 'power', id: 'Leap' }, { factor: 'power', id: 'HolyLight' }],
    what: 'genPowerMoves drops its shelter pass: a counted Leap takes a piece that the Holy Light king shelters.',
    mutation: { file: ENGINE, from: '  if (shelters()) dropSheltered(board, out, start);\n', to: '' },
    probe: {
      rules: powers({ king: 'Mud', power: 'Leap' }, { king: 'Spirit', power: 'HolyLight' }),
      fen: '8/nk6/8/8/8/8/P7/R3K3 w - - 0 1',
      moves: [],
      differs: 'legal-set',
    },
  },
  {
    id: 'holdout-rally-second-swaps-first',
    mechanics: [{ factor: 'card', id: 'Rally' }, { factor: 'hook', id: 'swap' }, { factor: 'status', id: 'rallying' }],
    what: 'The Rally follow-up forgets the swap: a Maester\'s swap moves the piece that made the Rally\'s first move again.',
    mutation: { file: ENGINE, from: '!(m.swap && m.to === at) && ', to: '' },
    probe: {
      rules: cards(['Rally', 'Freeze', 'Strike', 'Flight']),
      fen: '4k3/8/8/8/3M4/8/8/1N2K3 w - - 0 1',
      moves: [{ from: 1, to: 18, captures: [], power: 'rally' }],
      differs: 'legal-set',
    },
  },
  {
    id: 'holdout-ward-misses-shots',
    mechanics: [{ factor: 'hook', id: 'shot' }, { factor: 'power', id: 'IceWall' }, { factor: 'status', id: 'warded' }],
    what: 'An Ice Wall tests the landing square, not the captures: an Archer shot (to === from) takes the warded piece.',
    mutation: { file: ENGINE, from: 'else blocked = m.captures.includes(mark) ||', to: 'else blocked = m.to === mark ||' },
    probe: {
      rules: powers({ king: 'Frost', power: 'IceWall' }, null),
      fen: '7k/8/3a4/8/3N4/8/8/K6R w - - 0 1',
      moves: [
        { from: 27, to: 27, captures: [], power: 'ward' },
        { from: 7, to: 6, captures: [] },
      ],
      differs: 'legal-set',
    },
  },
  {
    id: 'holdout-salvation-returns-guard',
    mechanics: [{ factor: 'card', id: 'Salvation' }, { factor: 'hook', id: 'immune' }, { factor: 'hook', id: 'royal' }],
    what: 'returnable forgets the Guard: after a king takes the immune Guard, Salvation brings a second Guard back.',
    mutation: { file: ENGINE, from: 't !== P && t !== K && t !== G;', to: 't !== P && t !== K;' },
    probe: {
      rules: cards(['Salvation', 'Freeze', 'Strike', 'Flight']),
      fen: '8/8/8/4k3/4G3/8/8/K7 b - - 0 1',
      moves: [{ from: 36, to: 28, captures: [28] }],
      differs: 'legal-set',
    },
  },
  {
    id: 'holdout-march-skips-promotion',
    mechanics: [{ factor: 'power', id: 'March' }, { factor: 'hook', id: 'promotes' }, { factor: 'hook', id: 'firstDoubleStep' }],
    what: 'The pawn double step skips pawnPush: an always-on March double step from the sixth rank reaches the last rank unpromoted.',
    mutation: {
      file: ENGINE,
      from: 'pawnPush(out, from, s2, EMPTY_CAPS, lastRank);\n        }\n      }\n      // **C4**',
      to: 'out.push({ from, to: s2, captures: [] });\n        }\n      }\n      // **C4**',
    },
    probe: {
      rules: powers({ king: 'Mud', power: 'March' }, null),
      fen: '7k/8/P7/8/8/8/8/4K3 w - - 0 1',
      moves: [],
      differs: 'legal-set',
    },
  },
  {
    id: 'holdout-key-forgets-card-reserve',
    mechanics: [{ factor: 'card', id: 'Salvation' }, { factor: 'status', id: 'lostReserve' }],
    what: 'positionKey hashes the reserve only for a counted power: with a Salvation card, two positions that differ in the reserve share one key.',
    mutation: {
      file: 'src/rules/position-key.ts',
      from: 'if (pos.lost && drawsOnLost(c as Color)) {',
      to: 'if (pos.lost && powerUses(c as Color) > 0) {',
    },
    probe: {
      rules: cards(['Salvation', 'Freeze', 'Strike', 'Flight']),
      fen: '7k/n7/8/8/8/8/R7/K7 w - - 0 1',
      moves: [{ from: 8, to: 48, captures: [48] }],
      differs: 'key',
    },
  },
  {
    id: 'holdout-search-firewall-unwarded',
    mechanics: [{ factor: 'card', id: 'Firewall' }, { factor: 'status', id: 'firewalled' }],
    what: 'The search sets a Firewall mark without its ward flag: its incremental key drifts from positionKey, and its mark filter no longer bars captures.',
    mutation: {
      file: 'src/ai/search.ts',
      from: "(m.power === 'ward' || m.power === 'firewall') && handAt[c].length > 0",
      to: "m.power === 'ward' && handAt[c].length > 0",
    },
    probe: {
      rules: cards(['Firewall', 'Freeze', 'Strike', 'Flight']),
      fen: '3rk3/8/8/8/3N4/8/7P/4K3 w - - 0 1',
      moves: [{ from: 4, to: 4, captures: [], power: 'firewall' }],
      differs: 'search',
    },
  },
];
