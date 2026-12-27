import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { expect, it, vi } from 'vitest';
import { gameLayout, type Setup } from '../../interface/play/layout';
import type { LandName } from './pick';

/** The three windows that have drawings: their size, one drawn pixel in CSS pixels, and where the near edge of the squares lies on the board (0 to 1 from the top; the camera gives it). */
const WINDOWS = [{ w: 718, h: 937, cols: 718, rows: 937, dot: 1, near: .851 }, { w: 390, h: 844, cols: 585, rows: 1266, dot: 2 / 3, near: .872 }, { w: 360, h: 640, cols: 540, rows: 960, dot: 2 / 3, near: .872 }];
const LANDS: LandName[] = ['flame', 'sky', 'frost', 'spirit', 'shadow', 'earth'], SETUPS: Setup[] = ['pieces', 'powers', 'cards', 'both'];
const file = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** The first row of the picture under its squares. */
async function lastRow(land: LandName, size: string): Promise<number> {
  const { data, info } = await sharp(file(`../../../public/ui/lands/boards/${land}/${size}/squares.webp`)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let y = info.height - 1; y >= 0; y--) for (let x = 0; x < info.width; x++) if (data[(y * info.width + x) * 4 + 3] > 127) return y + 1;
  return 0;
}
/** The table as main.ts sets it, without a page. */
function table(boardY: number, hand: number) {
  const own = new Map([['--board-y', `${boardY}px`], ['--t-hand-h', `${hand}px`]]), dataset: Record<string, string> = {};
  return { own, dataset, game: { dataset, style: { getPropertyValue: (n: string) => own.get(n) ?? '', setProperty: (n: string, v: string) => void own.set(n, v) }, getBoundingClientRect: () => ({ x: 0, y: 0 }) } as unknown as HTMLElement };
}

for (const boards of ['new', 'lower']) it(`puts the squares of the match on the squares of all six drawings, with and without cards (boards=${boards})`, async () => {
  vi.stubGlobal('location', { search: `?land=on&pixels=one&boards=${boards}` }); vi.resetModules();
  const { settle } = await import('./table');
  for (const { w, h, cols, rows, dot, near } of WINDOWS) for (const land of LANDS) {
    const drawn = await lastRow(land, `${cols}x${rows}`) * dot;
    for (const setup of SETUPS) for (const timed of [false, true]) {
      const l = gameLayout(w, h, setup, 2, 0, true, false, timed), { game, own, dataset } = table(l.boardY, l.table!.hand.h), drop = settle(game, land, cols, rows, dot), name = `${land} ${w}x${h} ${setup}${timed ? ' with a clock' : ''}`;
      expect(drop, name).toBeTypeOf('number');
      // Without a word from `settle` the board stays where main.ts puts it.
      const top = dataset.table ? parseFloat(own.get('--drawn-y')!) : l.boardY;
      expect(Math.abs(top + near * l.board - drawn - drop! * dot), name).toBeLessThan(1.2);
    }
  }
  vi.unstubAllGlobals();
});

it('moves the board of a match by the place that the drawing gives', () => {
  expect(readFileSync(file('./lands.css'), 'utf8')).toContain('.play-game[data-table] { --board-y: var(--drawn-y) !important; }');
});

it('keeps either hand on the painted Daily and leaves the card exercise on its own page', async () => {
  vi.stubGlobal('location', { search: '?bar=sword' });
  try {
    const { canFit } = await import('./table'), { matchFit } = await import('./fit');
    for (const [w, h] of [[390, 844], [1440, 900]]) for (const own of [true, false]) {
      const { game, dataset } = table(0, own ? 100 : 0);
      Object.assign(game, { querySelector: () => own ? null : {} });
      dataset.puzzle = 'daily';
      expect(canFit(game, matchFit(w, h, 1)!)).toBe(true);
      dataset.puzzle = 'lesson';
      expect(canFit(game, matchFit(w, h, 1)!)).toBe(false);
    }
  } finally { vi.unstubAllGlobals(); }
});
