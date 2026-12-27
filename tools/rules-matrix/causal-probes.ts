/**
 * Built scenarios of the second measurement (SPEC 14): the probes of empty pairs (regrade task point 9)
 * and the built controls of causal.test.ts. Each one is a rule patch, a board-only start and a LAN
 * line; the last move is the test ply.
 */
import type { Rules } from '../../src/rules/rules';
import type { CausalScenario } from './causal';
import { moveToJson, type Api, type MoveJson } from './types';

export interface BuiltCase { name: string; pair: string; rules: Partial<Rules>; fen: string; lans: string[]; note: string }

/** A scenario from LAN: every move must be legal under the patch. */
export function buildScenario(api: Api, rules: Partial<Rules>, fen: string, lans: readonly string[]): CausalScenario {
  api.setRules(JSON.parse(JSON.stringify(rules)));
  let pos = api.fromFen(fen);
  const moves: MoveJson[] = [];
  for (const l of lans) {
    const m = api.legalMoves(pos).find(x => api.toLan(pos, x) === l);
    if (!m) throw new Error(`${l} is not legal in ${api.toFen(pos)}`);
    moves.push(moveToJson(m));
    pos = api.makeMove(pos, m);
  }
  return { rules, fen, prefix: moves.slice(0, -1), test: moves[moves.length - 1] };
}

const NO_KINGS: Rules['kings'] = [null, null];
const LEAP_BLACK = (uses: number): Partial<Rules> => ({ hands: [[], []], kings: [null, { king: 'Mud', power: 'Leap' }], leapUses: uses });

/** The probes of point 9: is a hook-card or hook-power pair with an empty first-measurement row really empty? */
export const PROBES: readonly BuiltCase[] = [
  {
    name: 'jumpsFriends x Haste: a Haste copy of a paladin jump over a friend',
    pair: 'hook:jumpsFriends|card:Haste', rules: { hands: [['Haste'], []], kings: NO_KINGS },
    fen: '7k/8/8/8/8/8/3P4/3LK3 w - - 0 1', lans: ['Ld1-d3!H'],
    note: 'The paladin on d1 jumps the own d2 pawn as the first move of a Haste turn.',
  },
  {
    name: 'chain x Flight: Flight puts the beast next to a pawn pair, then the beast chains',
    pair: 'hook:chain|card:Flight', rules: { hands: [['Flight'], []], kings: NO_KINGS },
    fen: '7k/8/8/3p4/3p4/8/8/1S2K3 w - - 0 1', lans: ['Sb1~d3', 'Kh8-g8', 'Sd3xd4xd5'],
    note: 'Flight relocates the beast at ply 0; the chain capture follows at the test ply.',
  },
  {
    name: 'chain x Flight: a chain clears the own half, then a Flight lands there',
    pair: 'hook:chain|card:Flight', rules: { hands: [['Flight'], []], kings: NO_KINGS },
    fen: '7k/8/8/8/3p4/3p4/8/2S1K3 w - - 0 1', lans: ['Sc1-c2', 'Kh8-g8', 'Sc2xd3xd4', 'Kg8-h8', 'Sd4~d3'],
    note: 'The chain at ply 2 removes two pawns; the Flight at the test ply lands on a freed square.',
  },
  {
    name: 'shot x Leap: an always-on Leap checks over its own pawn; the archer shot must wait',
    pair: 'hook:shot|power:Leap', rules: LEAP_BLACK(0),
    fen: 'r6k/8/p2p4/8/3A4/8/8/K7 w - - 0 1', lans: ['Ka1-b1'],
    note: 'Ad4*d6 is legal only with Leap off: the Leap ray over a6 checks the a1 king.',
  },
  {
    name: 'shot x Leap: a counted Leap brings the rook into the archer line',
    pair: 'hook:shot|power:Leap', rules: LEAP_BLACK(1),
    fen: 'r6k/8/p7/8/8/8/8/A6K b - - 0 1', lans: ['Ra8-a3!L', 'Kh1-g1'],
    note: 'The Leap at ply 0 moves the rook to a3, where the a1 archer may shoot it.',
  },
];

/** Built controls of causal.test.ts (positions the stored witnesses do not hold). */
export const CONTROLS = {
  /** A Leap ray over the own a6 pawn pins the a3 knight to the a1 king (a pin by a non-royal X). */
  pinByLeap: { rules: { hands: [['Flight'], []], kings: [null, { king: 'Mud', power: 'Leap' }], leapUses: 0 } as Partial<Rules>, fen: 'r6k/8/p7/8/8/N7/8/K7 w - - 0 1', lans: ['Ka1-b2'] },
  /** A Haste turn: the follow-up promotes; a second pawn could promote only on a new turn (tempo). */
  hasteFollowUp: { rules: { hands: [['Haste'], []], kings: NO_KINGS } as Partial<Rules>, fen: '7k/6P1/1P6/8/8/8/8/4K3 w - - 0 1', lans: ['b6-b7!H', 'b7-b8=Q'] },
  /** Haste promotion with the card itself (own-tag). */
  ownTag: { rules: { hands: [[], ['Haste']], kings: NO_KINGS } as Partial<Rules>, fen: 'r3k3/8/8/8/8/8/1p6/4K3 b - - 0 1', lans: ['Ke8-f8'] },
  /** Morph makes the archer that then shoots (sequence, creates-or-changes). */
  morph: { rules: { hands: [['Morph'], []], kings: NO_KINGS } as Partial<Rules>, fen: '7k/p7/3p4/8/3N4/8/8/4K3 w - - 0 1', lans: ['!I:d4=A', 'Kh8-h7', 'Ad4*d6'] },
  /** A maester swaps with its own king (king-swap under the swap switch). */
  kingSwapHaste: { rules: { hands: [[], ['Haste']], kings: NO_KINGS } as Partial<Rules>, fen: 'km6/8/8/8/8/8/8/4K3 b - - 0 1', lans: ['Mb8<>a8!H'] },
};
