import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { gameLayout, type Setup } from './layout';

/**
 * The owner's fixed rule (25 December): nothing may ever make the board or the pieces smaller. board-floor.json holds the board of
 * commit fb0ded6b3 in every kind of window: upright, square and wide, from 320 to 1920 px. Never write these numbers again from a
 * newer layout: a smaller board is a fault in the layout, not in this file. The drawing of the board follows its box, so a box as
 * large as before gives squares and pieces as large as before.
 */
interface Row { w: number; /** 2: the slim edge of a phone (BoardFit.ts), 1: the full frame. */ fit: 1 | 2; plain: number[]; cards: number[]; /** The board over one panel, without the table of a match. */ panel: number[]; panelCards: number[] }
const floor = JSON.parse(readFileSync(new URL('./board-floor.json', import.meta.url), 'utf8')) as { heights: number[]; rows: Row[] };
const smaller = (row: Row, setup: Setup, puzzle: boolean, today: number[]) => floor.heights.flatMap((h, i) => {
  const { board } = gameLayout(row.w, h, setup, row.fit, 0, true, puzzle);
  return board >= today[i] - .01 ? [] : [`${row.w}x${h} fit ${row.fit} ${setup}: ${Math.round(board * 10) / 10}, was ${today[i]}`];
});

it('knows every width from 320 to 1920 in steps of 20 px or less, and upright, square and wide windows', () => {
  const widths = floor.rows.map(row => row.w);
  expect([widths[0], widths.at(-1)]).toEqual([320, 1920]);
  widths.slice(1).forEach((w, i) => expect(w - widths[i]).toBeLessThanOrEqual(20));
  for (const row of floor.rows) for (const kind of ['plain', 'cards', 'panel', 'panelCards'] as const) expect(row[kind]).toHaveLength(floor.heights.length);
});
it.each(['pieces', 'powers', 'cards', 'both'] as const)('never makes the board of a match smaller than today (%s)', setup => {
  const cards = setup === 'cards' || setup === 'both';
  expect(floor.rows.flatMap(row => smaller(row, setup, false, cards ? row.cards : row.plain))).toEqual([]);
});
it('never makes the board over one panel smaller than today', () => {
  expect(floor.rows.flatMap(row => [...smaller(row, 'pieces', true, row.panel), ...smaller(row, 'both', true, row.panelCards)])).toEqual([]);
});
