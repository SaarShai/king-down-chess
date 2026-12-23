import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const css = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
/** The value of a length in px at 16 px text: `calc`, `max`, sums and rem only. */
const px = (value: string): number => {
  const plain = value.replace(/calc/g, '').replace(/([\d.]+)rem/g, (_, n: string) => String(+n * 16)).replace(/([\d.]+)px/g, '$1').replace(/max/g, 'Math.max');
  return Function(`return ${plain}`)() as number;
};

it('starts the words below the metal rail of the panel on every phone, and lets them grow downwards', () => {
  const oak = css('./oak/match.css'), shared = css('./reading-b.css'), table = css('./table-game.css');
  const drops = [...oak.matchAll(/--drop: ([^;]+);/g)].map(m => m[1]);
  expect(drops.length).toBe(3); // phones, short phones, tablets
  const words = shared.match(/--words: ([^;]+);/)![1];
  for (const drop of drops) {
    // The frame starts `--drop` below the box of the board, and its rail is about 8 px high.
    const room = px(words.replace(/var\(--drop, -8px\)/, `(${drop})`)) - px(drop);
    expect(room, drop).toBeGreaterThanOrEqual(16);
    expect(room, drop).toBeLessThanOrEqual(18);
  }
  const tall = table.match(/\[data-form=tall\]\[data-reading=normal\]:not\(\[data-history-open=true\],\[data-state=result\]\) > \.play-reader:not\(\[data-floating=true\]\) \{([^}]*)\}/)![1];
  expect(tall).toMatch(/inset: calc\(var\(--board-y\) \+ var\(--board\) \+ var\(--words\)\)/);
  expect(tall).toContain('justify-content: flex-start');
  // A solved Daily puzzle, a choice and every other state of the panel take the same start.
  expect(shared).toMatch(/:not\(\[data-reading='result'\]\) \.play-reader:not\(\[data-floating='true'\]\) \{ top: calc\(var\(--board-y\) \+ var\(--board\) \+ var\(--words\)\);/);
  expect(table).toContain('--pick-y: calc(var(--board-y) + var(--board) + var(--words));');
});
