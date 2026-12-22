import { expect, it } from 'vitest';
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
