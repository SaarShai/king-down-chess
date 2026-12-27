import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { matchFit } from '../../render/lands/fit';
import { gameLayout, type Box, type Setup } from './layout';

/**
 * The owner's fixed rule (25 December): nothing may ever make the board or the pieces smaller. board-floor.json holds the board of
 * commit fb0ded6b3 in every kind of window: upright, square and wide, from 320 to 1920 px. Never write these numbers again from a
 * newer layout: a smaller board is a fault in the layout, not in this file. The drawing of the board follows its box, so a box as
 * large as before gives squares and pieces as large as before.
 */
interface Row { w: number; /** 2: the slim edge of a phone (BoardFit.ts), 1: the full frame. */ fit: 1 | 2; plain: number[]; cards: number[]; /** The board over one panel, without the table of a match. */ panel: number[]; panelCards: number[] }
const floor = JSON.parse(readFileSync(new URL('./board-floor.json', import.meta.url), 'utf8')) as { heights: number[]; rows: Row[] };
/** Wider than a phone every look had the same board, so there both kinds of edge have the same floor. The line for a guest takes nothing from a match. */
const smaller = (row: Row, setup: Setup, puzzle: boolean, today: number[]) => floor.heights.flatMap((h, i) => (row.w > 500 ? [1, 2] : [row.fit]).flatMap(fit => (puzzle ? [0] : [0, 22]).flatMap(line => {
  const { board } = gameLayout(row.w, h, setup, fit, line, true, puzzle);
  return board >= today[i] - .01 ? [] : [`${row.w}x${h} fit ${fit} line ${line} ${setup}: ${Math.round(board * 10) / 10}, was ${today[i]}`];
})));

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

it('keeps the minimum when the painting replaces a portrait match layout', () => {
  const failures: string[] = [];
  for (const { w, plain, cards } of floor.rows) for (const [i, h] of floor.heights.entries()) {
    if (w > h) continue; // The laptop has its own composition.
    for (const dpr of [1, 1.25, 2, 2.625, 3]) {
      const fit = matchFit(w, h, dpr);
      const minimum = Math.max(plain[i], cards[i]);
      if (fit && fit.board < minimum - .01) failures.push(`${w}x${h} at ${dpr}: ${fit.board} < ${minimum}`);
    }
  }
  expect(failures.slice(0, 5)).toEqual([]);
});

/**
 * A board of the same size is still smaller when something lies on it. So in every window no scroll, card, button or wood covers a
 * square. `fit` 1 is also the flat board of Painted: its squares fill the whole box, so there the whole box must stay free.
 * The open list, the goal of a puzzle and the folded cards count too.
 */
const squaresOf = (w: number, fit: number) => fit === 1 ? [0, 1] : w <= 500 ? [.063, .872] : [.0985, .851];
interface Cover { part: string; w: number; h: number; setup: Setup; fit: number; px: number }
function covers(): Cover[] {
  const found: Cover[] = [];
  for (const row of floor.rows) for (const fit of row.w > 500 ? [1, 2] : [row.fit]) for (const h of floor.heights) for (const setup of ['pieces', 'powers', 'cards', 'both'] as const)
    for (const line of [0, 22]) for (const timed of [false, true]) {
      const { w } = row, l = gameLayout(w, h, setup, fit, line, true, false, timed), { top, open: _open, shut: _shut, row: _row, stands: _stands, face: _face, bust: _bust, clock, ...boxes } = l.table!;
      const [first, last] = squaresOf(w, fit), parts: Record<string, Box> = { ...boxes, ...timed && { clock }, ...l.kind === 'stack' && { wood: { x: 0, y: top, w, h: h - top } } };
      for (const [part, one] of Object.entries(parts)) {
        const px = Math.min(one.x + one.w, l.boardX + l.board) - Math.max(one.x, l.boardX) > 1 && one.h ? Math.min(one.y + one.h, l.boardY + last * l.board) - Math.max(one.y, l.boardY + first * l.board) : 0;
        if (px > 1) found.push({ part, w, h, setup, fit, px });
      }
    }
  return found;
}
it('lets no scroll, card, button or wood cover a square, in any window', () => {
  const all = covers();
  expect(all).toEqual([]);
}, 30_000);
