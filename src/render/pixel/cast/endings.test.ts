import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Ending, endingNames, oval } from './endings';
import { blocksOf, castArt, castWhole, type CastArt } from './load';

const at = (path: string) => new Uint8Array(readFileSync(new URL(path, import.meta.url)));
const names = readdirSync(new URL('./sheets/end/', import.meta.url)).filter(f => f.endsWith('.png')).map(f => f.slice(0, -4));
const all = await Promise.all(names.map(async name => { const file = at(`./sheets/end/${name}.png`), king = name.replace(/-(win|lose)$/, ''); return { name, king, wins: name.endsWith('-win'), size: file.length, art: await castArt(file), own: await castArt(at(`./sheets/${king}.png`)) }; }));
/** Every dot of a drawing with its colour, from his foot. */
const dots = (art: CastArt, cell: number, army: 'white' | 'black') => { const out: string[] = []; for (const [x, y, w, h, colour] of blocksOf(art, cell, army)) for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) out.push(`${x + i} ${y + j} ${colour.toLowerCase()}`); return out.sort(); };

it('has the eight approved endings, each under the name that a match asks for', () => {
  expect(names.sort()).toEqual(['king-flame-lose', 'king-frost-lose', 'king-frost-win', 'king-mud-win', 'king-shadow-lose', 'king-shadow-win', 'king-spirit-win', 'king-stratus-win']);
  for (const { name, king } of all) expect(endingNames(king)).toContain(`end/${name}`);
  expect(endingNames('queen')).toEqual([]);
});
describe.each(all)('$name', ({ wins, size, art, own }) => {
  const film = new Ending(art.sheet);
  it('is whole and not too heavy', () => { expect(castWhole(art)).toBe(true); expect(size).toBeLessThan(75 * 1024); });
  it('begins with the king as he stands on the board, and a winner ends so', () => {
    for (const army of ['white', 'black'] as const) {
      const stands = dots(own, own.sheet.rest, army);
      expect(dots(art, film.pose(-300).cell, army)).toEqual(stands); expect(dots(art, film.pose(0).cell, army)).toEqual(stands);
      if (wins) expect(dots(art, film.pose(film.end).cell, army)).toEqual(stands); else expect(dots(art, film.pose(film.end).cell, army)).not.toEqual(stands);
    }
  });
  it('keeps its last drawing, and a beaten king is on the ground before the end', () => {
    expect(film.pose(Infinity).cell).toBe(film.pose(film.end - 1).cell);
    if (wins) { expect(film.end).toBeLessThanOrEqual(2500); expect(film.down).toBe(film.end); } else { expect(film.end).toBe(2200); expect(film.down).toBeGreaterThan(800); expect(film.down).toBeLessThanOrEqual(900); }
  });
  it('gives the fallen crown a shade beside him from the moment when it is low', () => {
    if (wins) { expect(film.shades(Infinity)).toEqual([]); return; }
    expect(film.shades(700)).toEqual([]);
    const [[x, y, wide]] = film.shades(Infinity); expect([x >= 27 && x <= 28, y]).toEqual([true, -5]); expect(wide).toBeGreaterThanOrEqual(12); expect(oval(wide)).toHaveLength(2 * (wide >> 1) + 1); expect(oval(13)).toEqual([1, 2, 3, 3, 4, 4, 4, 4, 4, 3, 3, 2, 1]);
  });
});
