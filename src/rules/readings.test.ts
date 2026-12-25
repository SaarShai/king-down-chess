import { expect, it } from 'vitest';
import { DEFAULT_RULES, POWERS_BALANCED, RULES_2017, type Rules } from './rules';
import { POWER_READINGS, readingOf, TODAYS_READING } from './readings';

const change = (from: Partial<Rules>, to: Partial<Rules>) => Object.fromEntries(Object.entries({ ...from, ...to }).filter(([key]) => from[key as keyof Rules] !== to[key as keyof Rules]));

// If this fails, a power changed. Write out the set of before in readings.ts, then give the new set a name: old matches keep theirs.
it('writes out each set of power rules that a match can have begun with', () => {
  expect(Object.keys(POWER_READINGS)).toEqual(['october', 'wall']);
  expect({ ...DEFAULT_RULES, ...POWER_READINGS.october }).toMatchObject({ iceWallUses: 2, mercyCaptures: false, mercyAuraPawns: false });
  expect(change(POWER_READINGS.october, POWER_READINGS.wall)).toEqual({ iceWallUses: 1 });
});

it('plays the last set in a new match, and names the set of each match', () => {
  expect(Object.keys(POWER_READINGS).at(-1)).toBe(TODAYS_READING);
  expect(POWER_READINGS[TODAYS_READING]).toEqual(POWERS_BALANCED);
  for (const [name, powers] of Object.entries(POWER_READINGS)) expect(readingOf({ ...DEFAULT_RULES, ...powers })).toBe(name);
  expect(readingOf({ ...DEFAULT_RULES })).toBeUndefined();
  expect(readingOf({ ...DEFAULT_RULES, ...POWERS_BALANCED, ...RULES_2017 })).toBeUndefined();
});
