import { expect, it } from 'vitest';
import { ACROSS, NEAR, Spring, Wind } from './wind';

const arrival = (x: number, near: number) => {
  const calm = new Wind(), wind = new Wind();
  wind.blow(0, .8);
  for (let t = 0; t < 6000; t += 10) if (wind.at(t, x, near) - calm.at(t, x, near) > .2) return t;
  return Infinity;
};

it('a gust reaches the sky first, then the board, and the right side after the left', () => {
  const sky = arrival(0, 0);
  expect(arrival(0, 1) - sky).toBe(NEAR);
  expect(arrival(1, 0) - sky).toBe(ACROSS);
});

it('the wind is never more than 1, and it dies down to a breeze', () => {
  const wind = new Wind();
  for (let i = 0; i < 9; i++) wind.blow(i, 1);
  for (let t = 0; t < 9000; t += 50) expect(wind.at(t, .5, .5)).toBeLessThanOrEqual(1);
  expect(wind.at(9000, .5, .5)).toBeLessThan(.21);
});

it('a spring swings past the wind, then settles, also after a long pause', () => {
  const spring = new Spring(8, .3);
  let most = 0;
  for (let i = 0; i < 80; i++) most = Math.max(most, spring.follow(1, 100));
  expect(most).toBeGreaterThan(1.1);
  expect(spring.value).toBeCloseTo(1, 2);
  expect(Number.isFinite(spring.follow(0, 60000))).toBe(true);
});
