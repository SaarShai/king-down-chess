import { expect, it } from 'vitest';
import { CROWN_OFF_MS, FALLEN_MS, KNEEL_MS, crownFall, kneelFrame } from './PixelKneel';
import { cells } from './PixelGrid';
import { kingFallPlan } from './PaperDefeat';

it('the knee meets the stone on the board\'s own impact, and the crown lies still before the result', () => {
  const plan = kingFallPlan('stratus');
  expect(KNEEL_MS).toBe(plan.impactMs);
  expect(FALLEN_MS).toBeLessThanOrEqual(plan.demiseMs);
  expect(crownFall(FALLEN_MS)).toEqual(crownFall(FALLEN_MS - 100));
});

it('the crown leaves the head, stays above the ground, moves in whole art pixels and ends on his own square', () => {
  expect(crownFall(CROWN_OFF_MS)).toMatchObject({ x: 0, turn: 0 });
  for (let ms = CROWN_OFF_MS; ms <= FALLEN_MS; ms++) {
    const { x, y, turn } = crownFall(ms);
    expect([x, y, turn].every(Number.isInteger)).toBe(true);
    expect(y).toBeGreaterThanOrEqual(0);
    expect([0, 1, 2, 3]).toContain(turn);
  }
  expect(crownFall(FALLEN_MS).y).toBe(0);
});

it('a king with a drawn fall has every frame of it in both armies', () => {
  const kings = [...new Set(Object.keys(cells).filter(key => key.includes('-kneel-')).map(key => key.split('-kneel-')[0]))];
  expect(kings.length).toBeGreaterThan(0);
  for (const king of kings) for (const army of ['white', 'black']) {
    for (let ms = 0; ms <= FALLEN_MS; ms += 5) {
      expect(cells[kneelFrame(king, army, ms)], `${king} ${army} ${ms}`).toBeDefined();
      if (ms >= CROWN_OFF_MS) expect(cells[`${king}-crown-${crownFall(ms).turn}-${army}`]).toBeDefined();
    }
  }
});
