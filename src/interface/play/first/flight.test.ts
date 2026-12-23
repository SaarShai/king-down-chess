import { it, expect } from 'vitest';
import { flightGuides, flightMs } from '../../../render/papercraft/vfx/Arrow';
import { bowFlight, firstFlight, shotCurve } from './flight';

it('hands the dotted path to the moving bow once, only when its dots are visible', () => {
  let dots = 0, handovers = 0;
  const bow = bowFlight(() => handovers++);
  const air = { spot() { dots++; }, quad() {}, streak() {} };
  const frame = (ms: number) => bow.trace(air, { x: 0, y: -2 }, { x: 0, y: 0 }, ms, 0, 1);
  frame(-480);
  expect([dots, handovers]).toEqual([0, 0]);
  frame(-434);
  expect(dots).toBeGreaterThan(0);
  expect(handovers).toBe(0);
  frame(-410);
  frame(-320);
  expect(handovers).toBe(1);
});

it('keeps the match release unchanged and shares the same timing with the lesson bow and its cue', () => {
  const lesson = {} as HTMLCanvasElement, game = {} as HTMLCanvasElement;
  flightGuides.set(lesson, firstFlight);
  expect(flightMs(35, 51, lesson)).toBe(firstFlight.duration);
  expect(flightMs(35, 51, game)).toBe(184);
  flightGuides.delete(lesson);
  expect(flightMs(35, 51, lesson)).toBe(184);
});

it('clears the intervening file and follows the preview on both lines of fire', () => {
  for (const x of [0, 2]) {
    const paper = shotCurve({ x: 0, y: 0 }, { x, y: 2 }, 1, true);
    const phone = shotCurve({ x: 0, y: 100 }, { x: 50*x, y: 0 }, 50);
    for (let i = 0; i <= 20; i++) {
      const t = i / 20;
      expect(paper.x(t)*50).toBeCloseTo(phone.x(t));
      expect(100-paper.y(t)*50).toBeCloseTo(phone.y(t));
    }
    if (!x) expect(paper.x(.5)).toBeLessThan(-.5);
    expect(paper.x(1)).toBe(x);
    expect(paper.y(1)).toBe(2);
  }
});
