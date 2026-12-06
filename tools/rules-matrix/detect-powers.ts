/**
 * The `direct` detectors and the off switches of the 12 king powers (SPEC 3.3, scout/powers.md).
 *
 * Two readings. A tagged power (Freeze, IceWall, Strike, Haste, Flight, Sacrifice, and March or Leap
 * at a use count above 0) acts by its own move: the tag, no hand on the mover's side and the
 * mover's king power (scout/powers.md finding 1, SPEC 10 decision 5). A Haste follow-up, a free move
 * after a mark and the bind of a mark are not the power's own move: the intercept test of `off()`
 * finds them. An always-on power (HolyLight, Mercy, DeathTouch, Darkness, and March or Leap at 0
 * uses) has no move of its own: `direct` runs the differential of `off()` on the executed move. It
 * is true when the move is absent from the legal set with the power off, or its result differs.
 * A carrier tag on that move (a Haste card copy of a March step) is accepted by construction.
 *
 * `off()` sets `kings[c] = null` for each side that holds the power and keeps the position, except
 * the position state that belongs to a tagged power of a side with no hand:
 * - `used[c]` goes to 0 (the uses that the power spent);
 * - Freeze and IceWall: the side's mark `marks[c]` goes, and `free` goes when it is that side's turn
 *   (the free move after its mark);
 * - Haste: `haste` goes when it is that side's turn and no card set it (`rage` unset).
 * - Sacrifice: the reserve `lost` goes when no card of either deck draws on it any more (the engine
 *   keeps no reserve then: `keepsLost`). A Sacrifice or Salvation card, or a Mirror beside one, keeps it.
 * Every other field stays: the other side's uses and marks, the played-card bits, `drawn`, `last`.
 * An always-on power has no position state, so the position stays as it is.
 */
import type { CardName, KingChoice, KingName, PowerName, Rules } from '../../src/rules/rules';
import type { PowerTag } from '../../src/rules/engine';
import { drawsOnLostOf, fullRules } from './detect-cards';
import { withRules } from './detect-hooks';
import { canon, findLegal, type Api, type Color, type Detector, type Move, type Ply, type Position } from './types';

/** The tag of each power's own move. */
export const POWER_TAG: Readonly<Partial<Record<PowerName, PowerTag>>> = Object.freeze({
  Freeze: 'freeze', IceWall: 'ward', Strike: 'strike', Haste: 'haste', Flight: 'flight', Sacrifice: 'sacrifice', March: 'march', Leap: 'leap',
});

/** The king that carries each power (rules.ts KINGS). */
export const KING_OF: Readonly<Record<PowerName, KingName>> = Object.freeze({
  Freeze: 'Frost', IceWall: 'Frost', Strike: 'Flame', Haste: 'Flame', Flight: 'Stratus', Sacrifice: 'Stratus',
  March: 'Mud', Leap: 'Mud', HolyLight: 'Spirit', Mercy: 'Spirit', DeathTouch: 'Shadow', Darkness: 'Shadow',
});

export const kingChoice = (power: PowerName): KingChoice => ({ king: KING_OF[power], power });

const ALWAYS: readonly PowerName[] = ['HolyLight', 'Mercy', 'DeathTouch', 'Darkness'];
const USES_KEY: Readonly<Partial<Record<PowerName, keyof Rules>>> = { March: 'marchUses', Leap: 'leapUses' };

/** Is `power` always on under the rule values `uses` (a full Rules or a patch over `DEFAULT_RULES`)? */
export function alwaysOn(api: Api, power: PowerName, rules: Partial<Rules> = api.RULES): boolean {
  if (ALWAYS.includes(power)) return true;
  const key = USES_KEY[power];
  return !!key && ((rules[key] ?? api.DEFAULT_RULES[key]) as number) === 0;
}

const sidesWith = (kings: Rules['kings'] | undefined, power: PowerName): Color[] =>
  ([0, 1] as Color[]).filter(c => kings?.[c]?.power === power);

/** `kings` with the power removed from each side in `sides`. */
const withoutPower = (kings: Rules['kings'], sides: Color[]): Rules['kings'] =>
  [sides.includes(0) ? null : kings[0], sides.includes(1) ? null : kings[1]] as Rules['kings'];

/** The position with the state of a tagged power of side `c` removed (see the module comment). */
function clearState(power: PowerName, pos: Position, c: Color): Position {
  const out: Position = { ...pos };
  if (pos.used) { const u: [number, number] = [pos.used[0], pos.used[1]]; u[c] = 0; if (u[0] || u[1]) out.used = u; else delete out.used; }
  if ((power === 'Freeze' || power === 'IceWall') && pos.marks?.[c]) {
    const m: [MarkSlot, MarkSlot] = [pos.marks[0], pos.marks[1]];
    m[c] = undefined;
    out.marks = m[0] || m[1] ? m : undefined;
    if (pos.free && pos.turn === c) out.free = undefined;
  }
  if (power === 'Haste' && pos.haste !== undefined && pos.rage === undefined && pos.turn === c) out.haste = undefined;
  return out;
}
type MarkSlot = NonNullable<Position['marks']>[number];

/**
 * The off switch of `power` (SPEC 3.3 intercept): the rules with each holder's king power removed,
 * and the position with the power's own state removed. Null when no side holds the power.
 */
export function powerOff(api: Api, power: PowerName, rules: Partial<Rules>, pos: Position): { rules: Partial<Rules>; pos: Position } | null {
  const kings = rules.kings ?? [null, null];
  const sides = sidesWith(kings, power);
  if (!sides.length) return null;
  let out = pos;
  if (!alwaysOn(api, power, rules)) for (const c of sides) if (!(rules.hands?.[c]?.length)) out = clearState(power, out, c);
  const offRules: Partial<Rules> = { ...rules, kings: withoutPower(kings, sides) };
  // The reserve is the Sacrifice power's own field when no card draws on it: then the engine keeps none (keepsLost).
  if (power === 'Sacrifice' && out.lost) {
    const after = fullRules(api, offRules);
    if (!drawsOnLostOf(after, 0) && !drawsOnLostOf(after, 1)) { out = { ...out }; delete out.lost; }
  }
  return { rules: offRules, pos: out };
}

/** The differential of an always-on power on one executed move, with the live rules in force. */
function differential(api: Api, ply: Ply, sides: Color[]): boolean {
  const kings = withoutPower(api.RULES.kings, sides);
  return withRules(api, { kings }, () => {
    const twin = findLegal(api.legalMoves(ply.before), ply.move);
    return !twin || canon(api.makeMove(ply.before, twin)) !== canon(ply.after);
  });
}

function powerDetector(power: PowerName): Detector {
  const tag = POWER_TAG[power];
  return {
    item: { factor: 'power', id: power },
    direct(api: Api, ply: Ply): boolean {
      const sides = sidesWith(api.RULES.kings, power);
      if (!sides.length) return false;
      if (tag && !alwaysOn(api, power)) {
        const c = ply.before.turn, m: Move = ply.move;
        return m.power === tag && !m.via && api.handOf(c).length === 0 && api.powerOf(c) === power;
      }
      return differential(api, ply, sides);
    },
    off: (api, rules, pos) => powerOff(api, power, rules, pos),
  };
}

export const POWER_NAMES: readonly PowerName[] = ['Freeze', 'IceWall', 'Strike', 'Haste', 'Flight', 'Sacrifice', 'March', 'Leap', 'HolyLight', 'Mercy', 'DeathTouch', 'Darkness'];

/** The detectors, one per power, in `POWERS_LIST` order. */
export const POWER_DETECTORS: Readonly<Record<PowerName, Detector>> = Object.freeze(
  Object.fromEntries(POWER_NAMES.map(p => [p, powerDetector(p)])) as Record<PowerName, Detector>,
);

/** A hand of one card for side `c` and none for the other (for tests and blocks). */
export const handFor = (c: Color, cards: CardName[]): Rules['hands'] => (c === 0 ? [cards, []] : [[], cards]) as Rules['hands'];
