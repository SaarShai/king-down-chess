import { expect, it } from 'vitest';
import { Sheath } from './sheath';

it('passes the tip and both straps in time, eases into the guard and dips the grip only once', () => {
  const turn = new Sheath();
  turn.at('drawn', -10, false);
  const steps = Array.from({ length: 30 }, (_, tick) => {
    const pose = turn.at('rival', tick * 1000 / 60, false);
    if (!pose || 'fade' in pose) throw Error('missing slide');
    return pose;
  });
  expect(steps[0].slide + 131).toBeGreaterThan(585 - 38);
  expect([steps[3].slide + 131, steps[5].slide + 184, steps[14].slide + 396]).toEqual([497, 497, 497]);
  for (const [i, { slide, dip, crown }] of steps.entries()) {
    expect(Number.isInteger(slide) && slide >= 0).toBe(true);
    if (i > 0) expect(slide).toBeLessThanOrEqual(steps[i - 1].slide);
    if (i > 6) expect(steps[i - 1].slide - slide).toBeLessThanOrEqual(steps[i - 2].slide - steps[i - 1].slide);
    if (i < 22) expect(crown).toBe(0);
    expect(dip).toBe(i >= 25 && i <= 28 ? 1 : 0);
  }
  expect(steps[23].slide).toBeGreaterThan(0);
  expect(steps[24]).toMatchObject({ slide: 0, crown: 1 });
  expect(turn.at('rival', 500, false)).toBeUndefined();
  expect(turn.at('rival', 501, false)).toBeUndefined();
});

it('ignores reload, Undo and repeated presses, and releases the blade for an early reply', () => {
  const turn = new Sheath();
  expect(turn.at('rival', 0, false)).toBeUndefined();
  turn.at('drawn', 1, false);
  expect(turn.at('other', 2, false)).toBeUndefined();
  expect(turn.at('rival', 3, false)).toBeUndefined();
  turn.at('drawn', 4, false);
  turn.at('rival', 10, false);
  expect(turn.at('rival', 110, false)).toMatchObject({ slide: 285 });
  expect(turn.at('rival', 110, false)).toMatchObject({ slide: 285 });
  expect(turn.at('drawn', 135, false)).toBeUndefined();
  expect(turn.at('rival', 136, false)).toMatchObject({ slide: 417 });
  expect(turn.at('rival', 3000, false)).toBeUndefined();
});

it('uses just one short fade for reduced motion and stops a slide if the preference changes', () => {
  const turn = new Sheath();
  turn.at('drawn', 0, true);
  expect(turn.at('rival', 10, true)).toEqual({ fade: 0 });
  expect(turn.at('rival', 60, true)).toEqual({ fade: .5 });
  expect(turn.at('rival', 110, true)).toBeUndefined();
  turn.at('drawn', 130, false);
  turn.at('rival', 140, false);
  expect(turn.at('rival', 180, true)).toBeUndefined();
  expect(turn.at('rival', 200, false)).toBeUndefined();
});

it('counts the work between handover and first paint and ignores a duplicate signal', () => {
  const turn = new Sheath();
  turn.at('drawn', 500, false);
  turn.pass(600);
  turn.pass(610);
  expect(turn.at('rival', 650, false)).toMatchObject({ slide: 366 });
  turn.pass(800);
  expect(turn.at('rival', 1000, false)).toMatchObject({ slide: 0, dip: 0 });
  expect(turn.at('rival', 1100, false)).toBeUndefined();
  turn.at('drawn', 1200, false);
  turn.pass(1250);
  expect(turn.at('rival', 2500, false)).toBeUndefined();
});

it('cues the recording once with the missing lead time and skips it on a fade', () => {
  const turn = new Sheath();
  turn.at('drawn', 20, false);
  turn.pass(100);
  expect(turn.at('rival', 136, false)).toMatchObject({ onset: 36 });
  expect(turn.at('rival', 136, false)).toMatchObject({ onset: undefined });
  expect(turn.at('rival', 180, false)).toMatchObject({ onset: undefined });
  turn.at('drawn', 200, true);
  expect(turn.at('rival', 210, true)).toEqual({ fade: 0 });
});
