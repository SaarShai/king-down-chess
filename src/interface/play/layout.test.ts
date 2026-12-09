import { expect, it } from 'vitest';
import { gameLayout, historyPanelBox, panelBox } from './layout';

const sizes = [[390, 844], [360, 640], [844, 390], [820, 1180], [1280, 800], [1440, 900], [812, 752], [1024, 768]] as const;

it.each(sizes)('keeps the board and the dock fixed at %s by %s', (w, h) => {
  const l = gameLayout(w, h, 'both');
  expect(gameLayout(w, h, 'pieces')).toEqual(l);
  expect(l.board / 8).toBeGreaterThanOrEqual(44);
  expect(l.boardX).toBeGreaterThanOrEqual(0);
  expect(l.boardX + l.board).toBeLessThanOrEqual(w);
  expect(l.boardY + l.board).toBeLessThanOrEqual(h);
  expect(l.readerY + l.reader).toBeLessThanOrEqual(l.handY);
  expect(l.handY + l.own).toBeLessThan(l.actionY);
  expect(l.actionY + l.fin).toBeLessThanOrEqual(h);
  if (l.kind === 'rail') expect(l.boardX).toBe(Math.round((w - l.board - l.gap - l.col) / 2));
  if (l.kind === 'stack') {
    expect(l.readerY).toBeGreaterThan(l.boardY + l.board);
    expect(l.handY - 21).toBeGreaterThan(l.boardY + l.board);
  }
});

it('uses the normal and compact Daylight rows', () => {
  expect(gameLayout(390, 844, 'both')).toMatchObject({ kind: 'stack', board: 374, opp: 60, reader: 76, fin: 56 });
  expect(gameLayout(360, 640, 'both')).toMatchObject({ kind: 'stack', board: 352, opp: 48, reader: 60, fin: 48 });
  expect(gameLayout(1440, 900, 'both')).toMatchObject({ kind: 'rail', board: 704, col: 380, gap: 56, opp: 60, reader: 76, fin: 56 });
});

it.each([1, 2])('fits a 304 px board above the full action row at 320 × 568 (fit %i)', fit => {
  const l = gameLayout(320, 568, 'both', fit, 0, false);
  expect(l).toMatchObject({ board: 304, boardX: 8, fin: 48 });
  expect(l.boardY).toBeGreaterThan(l.railTop + l.opp);
  expect(l.readerY + l.reader).toBeLessThanOrEqual(l.handY);
  expect(l.handY + l.own).toBeLessThan(l.actionY);
  expect(l.actionY + l.fin).toBeLessThanOrEqual(568);
  expect(gameLayout(320, 568, 'both', fit).boardY).toBe(l.boardY);
});

it.each([[390, 844], [768, 1024]])('starts the empty portrait reader at the board and keeps the board still when History fills at %i × %i', (w, h) => {
  const opening = gameLayout(w, h, 'both', 2, 0, false), played = gameLayout(w, h, 'both', 2);
  expect(opening.readerY).toBe(opening.boardY + opening.board + 12);
  expect([opening.board, opening.boardY]).toEqual([played.board, played.boardY]);
});

it('stacks the wide rail from the board top: History, the hand 18 px later, the tray 16 px below the hand', () => {
  for (const [w, h, board] of [[1280, 800, 688], [1440, 900, 704], [1024, 768, 598], [1920, 1080, 704]] as const) {
    const l = gameLayout(w, h, 'both');
    expect(l).toMatchObject({ form: 'wide', board, railTop: l.boardY, readerY: l.boardY + l.opp + 26 });
    // reading-b.css: the History row starts 32 px after the reader and is 48 px high.
    expect(l.handY).toBe(l.readerY + l.reader + 32 + 48 + 18);
    const opening = gameLayout(w, h, 'both', 1, 0, false);
    expect(opening.handY).toBe(l.handY - 80);
    expect([opening.board, opening.boardY]).toEqual([l.board, l.boardY]);
    expect(l.actionY).toBe(l.handY + l.own + 16);
    expect(l.actionY + l.fin).toBeLessThan(l.boardY + l.board);
  }
  expect(gameLayout(1280, 800, 'both', 1, 0, false)).toMatchObject({ boardY: 56, readerY: 142, handY: 236, actionY: 376 });
  expect(gameLayout(1440, 900, 'both', 1, 0, false)).toMatchObject({ boardY: 98, readerY: 184, handY: 278, actionY: 418 });
});

it('keeps the phone and short landscape places', () => {
  expect(gameLayout(390, 844, 'both')).toEqual({ kind: 'stack', form: 'tall', W: 390, H: 844, board: 374, col: 358, gap: 0, opp: 60, reader: 76, own: 110, fin: 56, railTop: 47, railH: 844, boardX: 8, boardY: 127, readerY: 554, handY: 648, actionY: 772 });
  expect(gameLayout(844, 390, 'both')).toEqual({ kind: 'rail', form: 'compact', W: 844, H: 390, board: 374, col: 380, gap: 22, opp: 48, reader: 60, own: 90, fin: 48, railTop: 12, railH: 374, boardX: 34, boardY: 12, readerY: 70, handY: 238, actionY: 338 });
  expect(gameLayout(360, 640, 'both')).toEqual({ kind: 'stack', form: 'compact', W: 360, H: 640, board: 352, col: 336, gap: 0, opp: 48, reader: 60, own: 90, fin: 48, railTop: 2, railH: 640, boardX: 4, boardY: 67, readerY: 425, handY: 488, actionY: 586 });
});

it('places the phone History list below the turn row at any scroll of the game box', () => {
  // 320x568, a game with powers and cards: the turn row ends at 501 px, the list starts 8 px below it.
  expect(historyPanelBox(568, 501, 0)).toEqual({ top: 509, height: 132 });
  // The same screen scrolled 73 px: the turn row shows at 428 px, and the list keeps its place below it.
  expect(historyPanelBox(568, 428, 73)).toEqual({ top: 509, height: 132 });
  // 390x844: the turn row ends at 669 px; the list takes the room down to 10 px above the bottom.
  expect(historyPanelBox(844, 669, 0)).toEqual({ top: 677, height: 157 });
});

it('opens a panel below its control when 220 px fit above the floor, else above it', () => {
  expect(panelBox(844, 500, 560)).toEqual({ top: 560, height: 276 });
  expect(panelBox(844, 700, 760)).toEqual({ top: 320, height: 380 });
});

it('widens only a phone board for the slim-lip papercraft build (BoardFit.ts 2)', () => {
  const at = (w: number, h: number, fit: number) => gameLayout(w, h, 'both', fit);
  expect(at(390, 844, 1)).toEqual(gameLayout(390, 844, 'both'));
  expect(at(390, 844, 2).board).toBe(386);
  expect(at(375, 667, 2).board).toBe(371);
  for (const [w, h] of [[1280, 800], [844, 390], [820, 1180]] as const) expect(at(w, h, 2)).toEqual(gameLayout(w, h, 'both'));
});

it.each([...sizes, [375, 667], [320, 568], [667, 375], [568, 320]] as const)('gives the guest keep row room at %s by %s', (w, h) => {
  const plain = gameLayout(w, h, 'both'), l = gameLayout(w, h, 'both', 1, 22);
  expect(l.reader).toBe(plain.reader + 22);
  expect(l.readerY + l.reader).toBeLessThanOrEqual(l.handY);
  expect(l.handY + l.own).toBeLessThan(l.actionY);
  expect(l.actionY + l.fin).toBeLessThanOrEqual(h);
  expect(l.boardY + l.board).toBeLessThanOrEqual(h);
  // The spare space pays first: the board shrinks only by the row that the spare space cannot hold.
  expect(l.board).toBeGreaterThanOrEqual(plain.board - 22);
  if (l.kind === 'stack') expect(l.readerY).toBeGreaterThan(l.boardY + l.board);
});
