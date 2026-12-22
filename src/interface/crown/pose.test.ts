import { expect, it } from 'vitest';
import { keyPose } from './pose';
import { kneelingCard } from '../../render/papercraft/PaperKneel';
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

it('keeps a bare head and plants the figure on the same foot across the cut to the board', () => {
  for (const king of ['Spirit', 'Shadow', 'Mud', 'Flame', 'Frost', 'Stratus'] as const) {
    for (const dark of [true, false]) {
      const pose = keyPose(king, dark, true);
      const card = kneelingCard(king, dark, 126);
      expect(card.pivot[1] / card.canvasSize[1]).toBeCloseTo(1 - pose.y);
      expect(card.canvasSize[0] / 384).toBeCloseTo(1 - pose.split);
      expect(card.registrationHeightPx * card.boardScale!).toBeCloseTo(126);
      expect(card.army).toBe(dark ? 'black' : 'white');
    }
  }
});
