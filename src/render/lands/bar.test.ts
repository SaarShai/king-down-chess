import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { expect, it } from 'vitest';
import { BARS, barAsked, barOf, type Bar, type Box } from './bar';
import { pair, shorten } from './moves';

const WINDOWS: Record<string, { cols: number; rows: number; dot: number }> = { '718x937': { cols: 718, rows: 937, dot: 1 }, '585x1266': { cols: 585, rows: 1266, dot: 2 / 3 }, '540x960': { cols: 540, rows: 960, dot: 2 / 3 } }, BROAD = { '1440x900': { cols: 1440, rows: 900, dot: 1 }, '1920x1080': { cols: 1920, rows: 1080, dot: 1 } };
const ALL = [...Object.entries(BARS), ...Object.keys(BROAD).flatMap(size => [size, `${size}-hand`]).map(size => [size, barOf(size).bar!] as const)], windowOf = (size: string) => ({ ...WINDOWS, ...BROAD } as typeof WINDOWS)[size.replace('-hand', '')];
const meet = (a: Box, b: Box) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
/** What stands on the table at the same time, with your King down to his ledge. */
function together(bar: Bar): Record<string, Record<string, Box>> {
  const king: Box = [bar.seat[0], bar.seat[1], 192, 122], still = { king, name: bar.name, power: bar.power, log: bar.log };
  return bar.hand ? { turn: { ...still, back: bar.back, hand: bar.hand }, waiting: { ...still, band: bar.band, undo: bar.undo, end: bar.end } }
    : { turn: { ...still, back: bar.back }, waiting: { ...still, back: bar.back, undo: bar.undo, end: bar.end } };
}

it('has a bar for each drawing, with cards and without, and only when it is asked for', () => {
  expect(Object.keys(BARS).sort()).toEqual(Object.keys(WINDOWS).flatMap(size => [size, `${size}-hand`]).sort());
  expect(barAsked('?land=on&pixels=one')).toBe(false); expect(barAsked('?bar=c')).toBe(true);
});

it('keeps every part of the bar inside the window and clear of the others', () => {
  for (const [size, bar] of ALL) {
    const { cols, rows } = windowOf(size);
    for (const [state, parts] of Object.entries(together(bar))) {
      const all = Object.entries(parts);
      for (const [name, [x, y, w, h]] of all) { if (name !== 'king') expect(x, `${size} ${state} ${name}`).toBeGreaterThanOrEqual(0); expect(x + w, `${size} ${state} ${name}`).toBeLessThanOrEqual(cols); expect(y + h, `${size} ${state} ${name}`).toBeLessThanOrEqual(rows); }
      all.forEach(([a, one], i) => { for (const [b, two] of all.slice(i + 1)) expect(meet(one, two), `${size} ${state}: ${a} and ${b}`).toBe(false); });
    }
  }
});

it('has the same bar in the middle of a large screen', () => {
  for (const hand of ['', '-hand']) { const { form, bar } = barOf(`1440x900${hand}`); expect(form).toBe(`718x937${hand}`); expect(bar!.end[0] - BARS[form!].end[0]).toBe(361); expect(bar!.gap).toBe(BARS[form!].gap); }
  expect(barOf('800x600')).toEqual({ form: '800x600', bar: undefined }); expect(barOf(undefined).bar).toBeUndefined();
});

it('gives a finger 44 pixels on every button and card', () => {
  for (const [size, bar] of ALL) {
    const { dot } = windowOf(size), card = bar.hand && [0, 0, (bar.hand[2] - 3 * bar.gap) / 4, bar.hand[3]] as Box;
    for (const [name, box] of Object.entries({ power: bar.power, back: bar.back, undo: bar.undo, end: bar.end, ...card && { card } })) expect(Math.min(box[2], box[3]) * dot, `${size} ${name}`).toBeGreaterThanOrEqual(43.99);
  }
});

it('has three pictures of one size for each King in both armies', async () => {
  for (const king of ['spirit', 'flame', 'frost', 'stratus', 'mud', 'shadow']) for (const army of ['w', 'b']) for (const pose of ['rest', 'awake', 'check']) {
    const file = fileURLToPath(new URL(`../../../public/ui/lands/seats/${king}-${army}-${pose}.webp`, import.meta.url)); expect(existsSync(file), file).toBe(true);
    const { width, height } = await sharp(file).metadata(); expect([width, height], file).toEqual([192, 134]);
  }
});

it('shows the move of the board and the one before it, and lets the figure stand for its name', () => {
  expect(pair([], -1)).toEqual([]); expect(pair([1], -1)).toEqual([1]); expect(pair([1, 2, 3], -1)).toEqual([2, 3]);
  expect(pair([1, 2, 3], 1)).toEqual([1, 2]); expect(pair([1, 2, 3], 0)).toEqual([1]);
  expect(shorten('Pawn e2 to e4', true)).toBe('e2 to e4'); expect(shorten('Knight captures Pawn', true)).toBe('captures Pawn'); expect(shorten('Pawn e2 to e4', false)).toBe('Pawn e2 to e4'); expect(shorten('Castles', true)).toBe('Castles');
});
