import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { PLACES } from './sword';

const css = readFileSync(new URL('./sword.css', import.meta.url), 'utf8');

it('writes the goal of an exercise and what to do now on the scroll, clear of the drawing', () => {
  const rule = css.slice(css.indexOf('/* AN EXERCISE'), css.indexOf('/* What you ask about the rival'));
  const [, , wide, high] = PLACES.words, number = (text: RegExp) => Number(text.exec(rule)![1]);
  const draw = number(/--draw: (\d+)px/), top = number(/top: calc\(var\(--s-words-y\) \+ (\d+)px\) !important/), line = number(/\/(\d+)px var\(--font-reading\); text-align: left/);
  expect(rule).toContain('&:not([data-words=none]) > .play-reader'); // the match hides its reader while nobody asks: an exercise always asks
  expect(3 + number(/18px\/(\d+)px/)).toBeLessThanOrEqual(top); expect(top + 2 * line).toBeLessThanOrEqual(high); // one line of goal, two lines of what to do
  expect(wide - draw).toBeGreaterThanOrEqual(290); // "Stay put and shoot the Queen with the Archer." takes one line
});
