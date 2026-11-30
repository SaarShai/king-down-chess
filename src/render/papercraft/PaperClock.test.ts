// The papercraft loop's clock (PaperBoardScene.advanceClock): a slow frame moves the board by the real time.
import { describe, expect, it } from 'vitest';
import { advanceClock, MAX_FRAME_S, STEP_S } from './PaperBoardScene';
import { Spring } from './lib/paper-motion.js';

const steps = (seconds: number, moving = (_: number) => true) => {
  const list: number[] = [];
  const active = advanceClock(seconds, dt => { list.push(dt); return moving(list.length); });
  return { list, active, total: list.reduce((a, b) => a + b, 0) };
};

describe('the papercraft loop clock', () => {
  it('a 60 Hz frame is one step of its own time', () => {
    const { list, active } = steps(1 / 60);
    expect(list).toEqual([1 / 60]);
    expect(active).toBe(true);
  });

  it('a slow frame (300 ms, software rendering) moves the clock 0.25 s in steps of at most 0.05 s', () => {
    const { list, total } = steps(0.3);
    expect(list.length).toBe(5);
    expect(Math.max(...list)).toBeLessThanOrEqual(STEP_S + 1e-9);
    expect(total).toBeCloseTo(MAX_FRAME_S, 9);
  });

  it('stops stepping when the board comes to rest', () => {
    const { list, active } = steps(0.25, n => n < 2);
    expect(list.length).toBe(2);
    expect(active).toBe(false);
  });

  it('a spring at 3 frames a second settles in a few frames, not in many', () => {
    const frames = (seconds: number) => {
      const s = new Spring({ hz: 6, zeta: 0.8 }); s.set(1);
      let n = 0;
      while (n < 200 && advanceClock(seconds, dt => { s.step(dt); return Math.abs(s.x - 1) > 2e-4 || Math.abs(s.v) > 2e-3; })) n++;
      return n + 1;
    };
    const fast = frames(1 / 60), slow = frames(0.3);
    expect(slow).toBeLessThan(fast / 8);
  });
});
