import { expect, it } from 'vitest';
import { CROWN_OFF_MS, FALLEN_MS, KNEEL_MS, crownFall, kneelFrame } from './PixelKneel';
import { cells } from './PixelGrid';
import { kingFallPlan } from './PaperDefeat';

it('the knee meets the stone on the board\'s own impact, and the crown lies still before the result', () => {
  const plan = kingFallPlan('stratus');
  expect(KNEEL_MS).toBe(plan.impactMs);
  expect(FALLEN_MS).toBeLessThanOrEqual(plan.demiseMs);
  expect(crownFall('king-stratus', FALLEN_MS)).toEqual(crownFall('king-stratus', FALLEN_MS - 100));
});

it.each([['stratus', 3, 52], ['flame', 6, 53], ['frost', 4, 53], ['mud', 10, 52], ['shadow', -4, 56], ['spirit', 1, 56]])('the crown leaves the head of king %s, stays above the ground, moves in whole art pixels and ends on his own square', (name, headX, headY) => {
  const king = `king-${name}`;
  expect(crownFall(king, CROWN_OFF_MS)).toEqual({ x: headX, y: headY, turn: 0 });
  for (let ms = CROWN_OFF_MS; ms <= FALLEN_MS; ms++) {
    const { x, y, turn } = crownFall(king, ms);
    expect([x, y, turn].every(Number.isInteger)).toBe(true);
    expect(y).toBeGreaterThanOrEqual(0);
    expect([0, 1, 2, 3]).toContain(turn);
  }
  expect(crownFall(king, FALLEN_MS).y).toBe(0);
});

it('a king with a drawn fall has every frame of it in both armies', () => {
  const kings = [...new Set(Object.keys(cells).filter(key => key.includes('-kneel-')).map(key => key.split('-kneel-')[0]))];
  expect(kings.length).toBe(6);
  for (const king of kings) for (const army of ['white', 'black']) {
    for (let ms = 0; ms <= FALLEN_MS; ms += 5) {
      expect(cells[kneelFrame(king, army, ms)], `${king} ${army} ${ms}`).toBeDefined();
      if (ms >= CROWN_OFF_MS) expect(cells[`${king}-crown-${crownFall(king, ms).turn}-${army}`]).toBeDefined();
    }
  }
});
