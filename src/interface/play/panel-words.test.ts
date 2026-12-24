import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const css = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
/** The value of a length in px at 16 px text: `calc`, `max`, sums and rem only. */
const px = (value: string): number => {
  const plain = value.replace(/calc/g, '').replace(/([\d.]+)rem/g, (_, n: string) => String(+n * 16)).replace(/([\d.]+)px/g, '$1').replace(/max/g, 'Math.max');
  return Function(`return ${plain}`)() as number;
};

it('starts the words below the metal rail of the panel on every phone and tablet, and lets them grow downwards', () => {
  const oak = css('./oak/match.css'), shared = css('./reading-b.css'), table = css('./table-game.css');
  const [phone, short, tablet] = [...oak.matchAll(/--drop: ([^;]+);/g)].map(m => px(m[1]));
  const corner = px(oak.match(/--c: (25px);/)![1]), wide = px(oak.match(/\[data-form=tall\] \{\s*--c: (\d+px);/)![1]);
  const words = shared.match(/--words: ([^;]+);/)![1];
  // The frame starts `--drop` below the box of the board. Its rail takes about a quarter of the corner.
  for (const [drop, c] of [[phone, corner], [tablet, wide]]) {
    const start = px(words.replace('var(--drop, -16px)', `(${drop})`).replace('var(--c, 25px)', String(c)));
    expect(start - drop - c * .25, `${c}`).toBeGreaterThanOrEqual(8);
    expect(start - drop - c * .25, `${c}`).toBeLessThanOrEqual(12);
  }
  // A short phone has no room to spare: its own rule starts the words closer, and still below the rail.
  const tight = table.match(/\.play-reader\[data-has-live-info=true\]:not\(\[data-floating=true\]\) \{\s*top: calc\(var\(--board-y\) \+ var\(--board\) \+ (\d+px)\);/)![1];
  expect(px(tight) - short - corner * .25).toBeGreaterThanOrEqual(4);
  const tall = table.match(/\[data-form=tall\]\[data-reading=normal\]:not\(\[data-history-open=true\],\[data-state=result\]\) > \.play-reader:not\(\[data-floating=true\]\) \{([^}]*)\}/)![1];
  expect(tall).toMatch(/inset: calc\(var\(--board-y\) \+ var\(--board\) \+ var\(--words\)\)/);
  expect(tall).toContain('justify-content: flex-start');
  // A solved Daily puzzle, a choice and every other state of the panel take the same start.
  expect(shared).toMatch(/:not\(\[data-reading='result'\]\) \.play-reader:not\(\[data-floating='true'\]\) \{ top: calc\(var\(--board-y\) \+ var\(--board\) \+ var\(--words\)\);/);
  expect(table).toContain('--pick-y: calc(var(--board-y) + var(--board) + var(--words));');
});
