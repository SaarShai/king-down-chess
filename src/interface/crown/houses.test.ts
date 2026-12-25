import { it, expect } from 'vitest';
import { fragment } from './houses';
import { endingPace, impact, bounce } from './beats';

it('stone hits the floor twice, while fire and spirit keep rising', () => {
  const at = (t: number) => fragment('Mud', 1, t).y;
  expect(at(.33)).toBeLessThan(at(.83));
  expect(at(.83)).toBeLessThan(at(.66));
  expect(at(.66)).toBeCloseTo(at(1));
  for (const house of ['Spirit', 'Flame'] as const) {
    expect(fragment(house, 3, .5).y).toBeGreaterThan(fragment(house, 3, 1).y);
  }
});

it('feathers drift back to the ground and the ice lands sooner', () => {
  for (const house of ['Shadow', 'Stratus'] as const) {
    const y = (t: number) => fragment(house, 0, t).y;
    expect(y(.4)).toBeLessThan(y(0));
    expect(y(.4)).toBeLessThan(y(1));
    expect(fragment('Frost', 0, .8).y).toBeGreaterThan(y(.8));
  }
});

it('shortens a repeat without losing the pause after the second impact', () => {
  for (const won of [true, false]) {
    for (const fast of [true, false]) {
      const repeat = endingPace(won, fast, true);
      expect(repeat).toBeLessThan(endingPace(won, fast, false));
      expect((bounce - impact) * repeat).toBeGreaterThan(150);
      expect((3370 - bounce) * repeat).toBeGreaterThan(400);
    }
  }
  expect(4740 * endingPace(false, false, false)).toBeLessThan(5000);
});
