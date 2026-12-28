import { expect, it } from 'vitest';
import { Game } from '../game';
import { beginEdition, editionOf, EDITIONS, keepEdition, likelyEdition, TODAYS_EDITION, type Edition } from './editions';
import { TODAYS_READING, POWER_READINGS } from './readings';
import { DEFAULT_RULES, POWERS_BALANCED } from './rules';

// If this fails, a rule changed. Add the next edition with its reading, and give each power and card with a new effect a higher revision.
it('numbers the rules of the launch and of each change since', () => {
  const list = Object.entries(EDITIONS) as [string, Edition][];
  expect(list).toEqual([['1', { reading: 'wall', revisions: {} }], ['2', { reading: 'near', revisions: { 'power/DeathTouch': 2 } }]]);
  expect(Number(list.at(-1)![0])).toBe(TODAYS_EDITION);
  expect(EDITIONS[TODAYS_EDITION].reading).toBe(TODAYS_READING);
  list.slice(1).forEach(([, { revisions }], i) => { for (const [id, n] of Object.entries(list[i][1].revisions)) expect(revisions[id as keyof typeof revisions] ?? 0, id).toBeGreaterThanOrEqual(n!); });
});

it('gives a new match the number of today, and a saved match its own or none', () => {
  const game = new Game(undefined, POWERS_BALANCED);
  expect(editionOf(game)).toBeUndefined();
  beginEdition(game); expect(editionOf(game)).toBe(TODAYS_EDITION);
  for (const [saved, kept] of [[1, 1], [7, 7], [undefined, undefined], ['2', undefined], [0, undefined], [1.5, undefined]] as const) { keepEdition(game, saved); expect(editionOf(game)).toBe(kept); }
});

it('tells the edition of an older match by its power rules', () => {
  const of = (powers: object) => likelyEdition({ ...DEFAULT_RULES, ...powers });
  expect([of(POWER_READINGS.october), of(POWER_READINGS.wall), of(POWERS_BALANCED), of({})]).toEqual([undefined, 1, 2, undefined]);
});
