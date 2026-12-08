/**
 * The rule base of a simulated game: the rules that a spec's own rule keys go on top of.
 * - 'product': gameConfig('play').rules of the mode that the kings and the hands imply (the game that players play).
 * - 'defaults': DEFAULT_RULES, the legacy base. A spec with no `ruleBase` is a legacy record and resolves the same way.
 * An explicit rule key of the spec (a `--rule` flag) wins over the base: that is the opt-in for a lab override.
 * `playGame` (game.ts) refuses a king or a hand with no declared base, so a new caller cannot play a king power or a hand
 * on DEFAULT_RULES by omission.
 */
import { gameConfig, modeOf } from '../rules/game-config';
import type { Rules } from '../rules/rules';

export type RuleBase = 'product' | 'defaults';
export const RULE_BASES: readonly RuleBase[] = ['product', 'defaults'];

/** True when the patch gives a side a king power or a hand. */
export const playsKingOrHand = (rules: Partial<Rules> = {}): boolean =>
  !!rules.kings?.some(Boolean) || !!rules.hands?.some(h => h.length > 0);

/** Throw when the patch gives a king power or a hand and the spec declares no base: playGame, run() and runAb refuse the same way. */
export function refuseUndeclaredBase(spec: { id: string; rules?: Partial<Rules>; ruleBase?: RuleBase }): void {
  if (spec.ruleBase === undefined && playsKingOrHand(spec.rules)) {
    throw new Error(`[${spec.id}] the rules give a king power or a hand, but the spec declares no ruleBase: set ruleBase 'product' (the Play rules of the mode) or 'defaults' (DEFAULT_RULES, the legacy base)`);
  }
}

/** The patch that `setRules` gets: the base of `ruleBase` under the spec's own keys. Absent or 'defaults': the patch itself. */
export function resolvedPatch(rules: Partial<Rules> = {}, ruleBase?: RuleBase): Partial<Rules> {
  if (ruleBase !== undefined && !RULE_BASES.includes(ruleBase)) throw new Error(`ruleBase "${ruleBase}": use ${RULE_BASES.join(' or ')}`);
  if (ruleBase !== 'product') return rules;
  const kings = rules.kings ?? [null, null], hands = rules.hands ?? [[], []];
  const mode = modeOf(kings.some(Boolean), hands.some(h => h.length > 0));
  return { ...gameConfig('play').rules(mode, kings, hands), ...rules };
}
