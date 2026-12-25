import { expect, it } from 'vitest';
import { ALL_CARDS, type CardName } from '../../rules/rules';
import { ENDINGS, LEFT, endingOf } from './cards';
import { POSE, STEP, TIMES } from './times';

it('gives every card an ending that fits what it does', () => {
  for (const name of ALL_CARDS) expect(Object.keys(ENDINGS), name).toContain(endingOf(name));
  const all = (names: CardName[]) => [...new Set(names.map(endingOf))];
  expect(all(['Strike', 'Burn', 'FireStarter', 'Firewall', 'EarthQuake', 'Curse', 'Sacrifice'])).toEqual(['burn']);
  expect(all(['Freeze', 'IceWall'])).toEqual(['freeze']);
  expect(all(['March', 'Haste', 'Rally'])).toEqual(['fall']);
  expect(all(['Flight', 'SkyLift', 'Leap', 'Vault'])).toEqual(['rise']);
  expect(all(['Mimic', 'Control', 'Mirror', 'MirrorB'])).toEqual(['turn']);
  expect(all(['Salvation', 'Rescue'])).toEqual(['light']);
});

it('keeps each ending in 5 to 7 poses, and the fire eats more of the card each time', () => {
  for (const [name, { poses }] of Object.entries(ENDINGS)) {
    expect(poses, name).toBeGreaterThanOrEqual(5); expect(poses * POSE, name).toBeLessThanOrEqual(TIMES.spend.pixel);
  }
  expect(LEFT.every((part, i) => !i || part < LEFT[i - 1])).toBe(true); expect(LEFT.at(-1)).toBe(0);
});

it('deals four cards inside the time of the table', () => {
  expect(3 * POSE + 6 * STEP).toBeLessThanOrEqual(TIMES.deal.pixel);
});
