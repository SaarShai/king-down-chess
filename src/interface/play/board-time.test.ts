import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { boardTime } from './board-time';

const MINUTE = 60_000, HOUR = 60 * MINUTE;
function tab(hidden = false) {
  let at = 1000, change = () => {};
  const page = { hidden, addEventListener: (_: string, run: () => void) => { change = run; } };
  const time = boardTime(page as unknown as Document, () => at);
  return { time, wait: (ms: number) => { at += ms; }, turn: (away: boolean) => { page.hidden = away; change(); }, show: () => { page.hidden = false; } };
}

it('leaves the hours of a hidden page out of the match length', () => {
  const t = tab(), start = t.time();
  t.wait(10 * MINUTE); t.turn(true); t.wait(8 * HOUR);
  expect(t.time() - start, 'a save on a hidden page').toBe(10 * MINUTE);
  t.turn(false); t.wait(5 * MINUTE);
  expect(t.time() - start).toBe(15 * MINUTE);
  // The page may say the same state two times.
  t.turn(false); t.turn(true); t.wait(HOUR); t.turn(true); t.wait(HOUR); t.turn(false);
  expect(t.time() - start).toBe(15 * MINUTE);
});

it('runs again when the page is back with no event', () => {
  const t = tab(), start = t.time();
  t.wait(MINUTE); t.turn(true); t.wait(HOUR);
  t.show(); t.time();
  t.wait(2 * MINUTE);
  expect(t.time() - start).toBe(3 * MINUTE);
});

it('counts from the first look when the page opens hidden', () => {
  const t = tab(true), start = t.time();
  t.wait(HOUR); t.turn(false); t.wait(MINUTE);
  expect(t.time() - start).toBe(MINUTE);
});

it('is the only clock of the match length', () => {
  const main = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');
  expect(main).toContain('const elapsedGame = () => playedMs + (enteredAt === undefined ? 0 : boardNow() - enteredAt);');
  const starts = main.match(/enteredAt = (?!undefined)[^;]+;/g)!;
  expect(starts).toHaveLength(2);
  expect(new Set(starts)).toEqual(new Set(['enteredAt = boardNow();']));
});
