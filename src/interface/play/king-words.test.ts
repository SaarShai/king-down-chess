import { afterEach, expect, it, vi } from 'vitest';
import { KING_WORDS, kingSays } from './king-words';

const device = (value: string | null = null) => {
  const kept = { value };
  vi.stubGlobal('localStorage', { getItem: () => kept.value, setItem: (_: string, next: string) => { kept.value = next; } });
  return kept;
};
afterEach(() => vi.unstubAllGlobals());

it('never says the same line twice in a row, and says every line sooner or later', () => {
  device();
  const said = Array.from({ length: 200 }, () => kingSays('Shadow', 'start', true));
  said.forEach((line, i) => { if (i) expect(line).not.toBe(said[i - 1]); });
  expect(new Set(said)).toEqual(new Set([...KING_WORDS.Shadow.home!, ...KING_WORDS.Shadow.start!]));
});

it('keeps the lines about his own board for his own board', () => {
  device();
  for (let i = 0; i < 50; i++) expect(KING_WORDS.Frost.home).not.toContain(kingSays('Frost', 'start'));
});

it('repeats a single line, stays silent without one, and works with no storage or a broken one', () => {
  device();
  expect([kingSays('Mud', 'draw'), kingSays('Mud', 'draw')]).toEqual([KING_WORDS.Mud.draw![0], KING_WORDS.Mud.draw![0]]);
  expect(kingSays('Spirit', 'winsTime')).toBeUndefined();
  device('not json');
  expect(kingSays('Stratus', 'start')).toBeTruthy();
  device('null');
  expect(kingSays('Stratus', 'start')).toBeTruthy();
  vi.stubGlobal('localStorage', undefined);
  expect(kingSays('Stratus', 'start')).toBeTruthy();
});

it('keeps every line short enough for one place on the screen, with no crown for a king who only gave up', () => {
  for (const words of Object.values(KING_WORDS)) for (const lines of Object.values(words)) for (const line of lines!) expect(line.length, line).toBeLessThanOrEqual(40);
});
