import { expect, it } from 'vitest';
import { bar, beam, brokenCrown, chevron, crown, disc, dots, ENAMEL, frame, glint, grow, medal, oak, plate, tinyCrown, type Cells } from './paint';

/** Pixels of a character along one pixel of the old drawing: 718 x 937, a phone, 1440 x 900, 1920 x 1080. */
const SCREENS = [2, 3, 4 / 3, 2 / 1.318];
const hard = (c: Cells) => { for (let i = 3; i < c.data.length; i += 4) if (c.data[i] !== 0 && c.data[i] !== 255) return false; return true; };

it('draws every part with hard edges at the size that it had', () => {
  for (const r of SCREENS) {
    for (const [cells, w, h] of [[disc(r), 22, 22], [disc(r, true), 22, 22], [beam(r), 48, 5], [oak(r), 128, 128], [dots(r), 11, 11], [crown(r), 35, 21], [brokenCrown(r), 41, 27]] as const) {
      expect([cells.w, cells.h]).toEqual([grow(w, r), grow(h, r)]); expect(hard(cells)).toBe(true);
    }
    for (const part of [plate(r), plate(r, 'down'), plate(r, 'off'), bar(r), bar(r, true), frame(r)]) { expect(part.cells.w).toBeGreaterThan(part.slice * 2); expect(hard(part.cells)).toBe(true); }
    expect(hard(chevron(r)) && hard(glint(r))).toBe(true);
  }
});

it('leaves the middle of the wood free of joints and nails, because words stand there', () => {
  for (const r of SCREENS) {
    const wood = oak(r), from = Math.round(wood.w * .32), to = Math.round(wood.w * .68), dark = new Set(['56250f', '672d15', '602a13']);
    for (let y = 0; y < wood.h; y++) { const row = Array.from({ length: to - from }, (_, i) => dark.has(wood.at(from + i, y))); expect(row.every(Boolean) || !row.some(Boolean)).toBe(true); }
  }
});

it('draws three equal dots for the menu', () => {
  for (const r of SCREENS) {
    const c = dots(r), columns = Array.from({ length: c.w }, (_, x) => Array.from({ length: c.h }, (_, y) => c.at(x, y) ? '#' : '.').join('')), parts = columns.join('|').split(new RegExp(`(?:\\|?\\.{${c.h}}\\|?)+`)).filter(Boolean);
    expect(parts).toHaveLength(3); expect(new Set(parts).size).toBe(1);
  }
});

it('puts the sign of a power in its own colours', () => {
  for (const power of Object.keys(ENAMEL)) { const c = medal(2, power, (x, y) => x > 18 && x < 26 && y > 18 && y < 26); expect(c.at(22, 20)).toBe('fff3e0'); expect(c.at(22, 25)).toBe('d9b099'); expect(ENAMEL[power]).toContain(c.at(14, 14)); }
});

it('draws the crown over a King by hand, the same width in every row', () => {
  const c = tinyCrown(); expect([c.w, c.h]).toEqual([19, 13]); expect(hard(c)).toBe(true);
  for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) expect(Boolean(c.at(x, y)), `${x},${y}`).toBe(Boolean(c.at(c.w - 1 - x, y)));
});

it('breaks the crown of a loss in two, whole inside its picture', () => {
  for (const r of SCREENS) {
    const c = brokenCrown(r), row = Math.round(c.h * .5), drawn = Array.from({ length: c.w }, (_, x) => !!c.at(x, row)), gap = drawn.indexOf(false, Math.round(c.w * .45));
    expect(gap).toBeGreaterThan(0); expect(gap).toBeLessThan(c.w * .62); expect(drawn.slice(gap).some(Boolean)).toBe(true); // paper between the halves
    for (let y = 0; y < c.h; y++) for (const x of [0, c.w - 1]) expect(['', '1c131c']).toContain(c.at(x, y)); // the dark line is not cut off
  }
});
