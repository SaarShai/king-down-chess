import type { Rules } from './rules';

/** Only for existing games. Before the cap was recorded, enabled Beast chains were unlimited. */
export const recordedRules = (rules?: Partial<Rules>): Partial<Rules> =>
  rules && Object.hasOwn(rules, 'beastChainMax') ? rules : { ...rules, beastChainMax: 0 };
