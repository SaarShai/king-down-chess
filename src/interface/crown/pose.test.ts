import { expect, it } from 'vitest';
import { keyPose } from './pose';
import { crownFlight } from '../../render/papercraft/PaperKingFall';

it('registers the blade and the two crown halves at the same point for both armies', () => {
  const land = .5 + crownFlight(1).x;
  expect(keyPose('Shadow', true, true).x + 1423 / 1024).toBeCloseTo(land);
  expect(keyPose('Frost', false, true).x + 1408 / 1024).toBeCloseTo(land);
});

it('keeps each uncrowned pose inside its own half of the painting', () => {
  for (const king of ['Spirit', 'Shadow', 'Mud', 'Flame', 'Frost', 'Stratus'] as const) {
    for (const dark of [true, false]) {
      const a = keyPose(king, dark, false), b = keyPose(king, dark, true);
      expect(a.split).toBe(b.split);
      expect(a.x + a.split * 1.5).toBeLessThan(1);
      expect(b.x + b.split * 1.5).toBeGreaterThan(0);
      expect(Math.max(a.y, b.y)).toBeLessThan(.08);
    }
  }
});
