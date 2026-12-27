import { expect, it } from 'vitest';
import { DEFAULT_OPTIONS } from '../match/setup';
import { featureNames, ruleNames } from './features';

it('names the Lineup order value in the words, the badges and the lobby key', () => {
  // Only Player shows the feature; its value tells a joiner that each player sorts their own back rank.
  expect(featureNames.find(([field]) => field === 'arrangement')?.[2]).toBe('Lineup order: Manual');
  expect(ruleNames({ ...DEFAULT_OPTIONS, arrangement: true })).toBe('Fairy pieces, Lineup order: Manual');
  expect(ruleNames({ ...DEFAULT_OPTIONS, arrangement: false })).toBe('Fairy pieces');
});
