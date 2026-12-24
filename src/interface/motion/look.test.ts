import { expect, it } from 'vitest';
import { squares } from './look';

const count = (path: string) => (path.match(/M\d+ \d+h/g) ?? []).length;

it('opens more squares at each pose, first at the finger and at last on the whole page', () => {
  const at = (part: number) => squares(390, 844, 350, 700, part, 48), all = Math.ceil(390 / 48) * Math.ceil(844 / 48);
  const steps = [0, 1, 2, 3, 4, 5, 6, 7].map(i => count(at(i / 7)));
  expect(steps[0]).toBe(0);
  expect(steps.every((n, i) => !i || n > steps[i - 1])).toBe(true);
  expect(steps[7]).toBe(all);
  expect(at(1 / 7)).toContain('M336 672h48v48h-48z');
});
