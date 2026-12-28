import { expect, it } from 'vitest';
import { Game } from '../game';
import { DEFAULT_RULES, POWERS_BALANCED, RULES_2017, type Rules } from './rules';
import { toLan } from './setup';
import { POWER_READINGS, readingOf, TODAYS_READING } from './readings';

const change = (from: Partial<Rules>, to: Partial<Rules>) => Object.fromEntries(Object.entries({ ...from, ...to }).filter(([key]) => from[key as keyof Rules] !== to[key as keyof Rules]));

// If this fails, a power changed. Write out the set of before in readings.ts, then give the new set a name: old matches keep theirs.
it('writes out each set of power rules that a match can have begun with', () => {
  expect(Object.keys(POWER_READINGS)).toEqual(['october', 'wall', 'near']);
  expect({ ...DEFAULT_RULES, ...POWER_READINGS.october }).toMatchObject({ iceWallUses: 2, mercyCaptures: false, mercyAuraPawns: false });
  expect(change(POWER_READINGS.october, POWER_READINGS.wall)).toEqual({ iceWallUses: 1 });
  expect(change(POWER_READINGS.wall, POWER_READINGS.near)).toEqual({ deathTouchReach: false });
});

it('puts up one wall in a turn, and only a match that began with two has another later', () => {
  const walls = (powers: Partial<Rules>) => {
    const game = new Game(undefined, { ...DEFAULT_RULES, ...powers, kings: [{ king: 'Frost', power: 'IceWall' }, null], hands: [[], []] });
    game.load(game.context.fromFen('4k3/8/8/2PP4/2s1P3/8/8/4K3 w - - 0 1'));
    const ready = () => game.legal.filter(move => toLan(game.pos, move).startsWith('!W:')).length;
    const seen = [ready()];
    for (const lan of ['!W:d5', 'Ke1-f1', 'Ke8-f8']) { expect(game.playLan([lan]), lan).toBe(1); if (lan !== 'Ke1-f1') seen.push(ready()); }
    return seen;
  };
  expect(walls(POWER_READINGS.october)).toEqual([3, 0, 3]);
  expect(walls(POWERS_BALANCED)).toEqual([3, 0, 0]);
});

it('plays the last set in a new match, and names the set of each match', () => {
  expect(Object.keys(POWER_READINGS).at(-1)).toBe(TODAYS_READING);
  expect(POWER_READINGS[TODAYS_READING]).toEqual(POWERS_BALANCED);
  for (const [name, powers] of Object.entries(POWER_READINGS)) expect(readingOf({ ...DEFAULT_RULES, ...powers })).toBe(name);
  expect(readingOf({ ...DEFAULT_RULES })).toBeUndefined();
  expect(readingOf({ ...DEFAULT_RULES, ...POWERS_BALANCED, ...RULES_2017 })).toBeUndefined();
});
