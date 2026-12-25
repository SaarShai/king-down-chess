import { expect, it } from 'vitest';
import { footing, helmetFit } from './helm';
import { visor } from './visor';

it('tracks the crown from the standing pose to the bowed helmet', () => {
  expect(visor('Shadow', true, 0)).toEqual({ x: 180, y: 60, angle: 0 });
  expect(visor('Shadow', true, 21)).toEqual({ x: 247, y: 188, angle: 47 });
  expect(visor('Spirit', false, 2)).toEqual({ x: 201.5, y: 72.5, angle: 5 });
});

it('lands on the same Earth helmet despite a shorter black animation', () => {
  expect(visor('Mud', true, 19)).toEqual(visor('Mud', false, 20));
  expect(visor('Mud', true, 19)).not.toEqual(visor('Mud', false, 19));
});

it('uses the standing half of each painting and follows the same joint as the removed band', () => {
  const bank = { body: 320, pivot: [192, 350] as [number, number] };
  for (const king of ['Spirit', 'Shadow', 'Mud', 'Flame', 'Frost', 'Stratus'] as const) {
    for (const dark of [false, true]) {
      for (const i of [0, 5, 13, 16]) {
        const mask = helmetFit(king, dark, i, bank);
        const band = visor(king, dark, i);
        expect(mask.left + mask.width).toBeLessThan(640);
        expect(mask.top + mask.height).toBeLessThan(170);
        expect(mask.x * bank.body + bank.pivot[0]).toBeCloseTo(band.x);
        expect(mask.y * bank.body + bank.pivot[1]).toBeCloseTo(band.y);
        expect(mask.angle).toBe(band.angle);
      }
    }
  }
});

it('seats Flame’s bracing boot and keeps the sword tip planted through the bend', () => {
  // Coordinates measured in the original 384 px animation cells.
  expect(338 + footing('Flame', 12).y).toBe(350);
  const firstTip = 308 + footing('Shadow', 1).x;
  const lastTip = 303 + footing('Shadow', 20).x;
  expect(Math.abs(lastTip - firstTip)).toBeLessThan(5);
});
