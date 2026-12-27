import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { gameLayout, panelBox, type Box, type Setup } from './layout';

const sizes = [[390, 844], [360, 640], [844, 390], [820, 1180], [1280, 800], [1440, 900], [812, 752], [1024, 768]] as const;
/** The places of a puzzle and a lesson: one panel under or beside the board. A match has its own table (the tests at the end). */
const puzzle = (w: number, h: number, setup: Setup, fit = 1, line = 0, hasHistory = true) => gameLayout(w, h, setup, fit, line, hasHistory, true);

it('only needs a new reader position for the first Bot turn, even after rotating the board', () => {
  for (const [w, h] of sizes) for (const setup of ['pieces', 'powers', 'cards', 'both'] as const) {
    for (const fit of [1, 2]) {
      const opening = puzzle(w, h, setup, fit, 0, false);
      const played = puzzle(w, h, setup, fit, 0, true);
      expect({ ...opening, readerY: played.readerY }).toEqual(played);
      expect(gameLayout(w, h, setup, fit, 0, false)).toEqual(gameLayout(w, h, setup, fit)); // a match moves nothing at all
    }
  }
});

it.each(sizes)('keeps the board and the dock fixed at %s by %s', (w, h) => {
  const l = puzzle(w, h, 'both');
  expect(puzzle(w, h, 'powers')).toEqual(l);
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
  expect(puzzle(390, 844, 'both')).toMatchObject({ kind: 'stack', board: 374, opp: 60, reader: 76, fin: 56 });
  expect(puzzle(360, 640, 'both')).toMatchObject({ kind: 'stack', board: 352, opp: 48, reader: 60, fin: 48 });
  expect(puzzle(1440, 900, 'both')).toMatchObject({ kind: 'rail', board: 828, col: 420, gap: 60, opp: 64, reader: 82, fin: 58 });
});

it.each([1, 2])('fits a 304 px board above the full action row at 320 × 568 (fit %i)', fit => {
  const l = puzzle(320, 568, 'both', fit, 0, false);
  expect(l).toMatchObject({ board: 304, boardX: 8, fin: 48 });
  expect(l.boardY).toBeGreaterThan(l.railTop + l.opp);
  expect(l.readerY + l.reader).toBeLessThanOrEqual(l.handY);
  expect(l.handY + l.own).toBeLessThan(l.actionY);
  expect(l.actionY + l.fin).toBeLessThanOrEqual(568);
  expect(puzzle(320, 568, 'both', fit).boardY).toBe(l.boardY);
});

it.each([[390, 844], [768, 1024]])('starts the empty portrait reader at the board and keeps the board still when History fills at %i × %i', (w, h) => {
  const opening = puzzle(w, h, 'both', 2, 0, false), played = puzzle(w, h, 'both', 2);
  expect(opening.readerY).toBe(opening.boardY + opening.board + 12);
  expect([opening.board, opening.boardY]).toEqual([played.board, played.boardY]);
});

it('centres the wide controls and keeps the hand and actions fixed as history appears', () => {
  for (const [w, h] of [[800, 640], [1024, 768], [1280, 800], [1440, 900], [1920, 1080]] as const) {
    const l = puzzle(w, h, 'both');
    const opening = puzzle(w, h, 'both', 1, 0, false);
    expect(l).toEqual(opening);
    expect(Math.abs(l.railTop + l.railH / 2 - h / 2)).toBeLessThanOrEqual(.5);
    expect(l.board).toBeGreaterThanOrEqual(8 * 44);
    expect(l.actionY).toBe(l.handY + l.own + 16);
    expect(l.actionY + 44 + l.fin).toBe(l.railTop + l.railH);
    expect(l.boardX + l.board + l.gap + l.col + 24).toBeLessThanOrEqual(w);
    expect(l.readerY + l.reader + 24).toBeLessThanOrEqual(l.handY);
  }
});

it('gives the player row back to the board on a short lesson with no powers or cards', () => {
  const small = puzzle(320, 520, 'pieces', 2, 0, false), normal = puzzle(320, 520, 'cards', 2, 0, false);
  expect(small.board - normal.board).toBe(40);
  expect(small.own).toBe(44);
});

it('keeps the phone and short landscape places', () => {
  expect(puzzle(390, 844, 'both')).toEqual({ kind: 'stack', form: 'tall', W: 390, H: 844, board: 374, col: 358, gap: 0, opp: 60, reader: 76, own: 110, fin: 56, railTop: 47, railH: 844, boardX: 8, boardY: 127, readerY: 554, handY: 648, actionY: 772 });
  expect(puzzle(844, 390, 'both')).toEqual({ kind: 'rail', form: 'compact', W: 844, H: 390, board: 374, col: 380, gap: 22, opp: 48, reader: 60, own: 90, fin: 48, railTop: 12, railH: 374, boardX: 34, boardY: 12, readerY: 70, handY: 238, actionY: 338 });
  expect(puzzle(360, 640, 'both')).toEqual({ kind: 'stack', form: 'compact', W: 360, H: 640, board: 352, col: 336, gap: 0, opp: 48, reader: 60, own: 90, fin: 48, railTop: 2, railH: 640, boardX: 4, boardY: 67, readerY: 425, handY: 488, actionY: 586 });
});

it('opens a panel below its control when 220 px fit above the floor, else above it', () => {
  expect(panelBox(844, 500, 560)).toEqual({ top: 560, height: 276 });
  expect(panelBox(844, 700, 760)).toEqual({ top: 320, height: 380 });
});

it('widens only a phone board for the slim-lip papercraft build (BoardFit.ts 2)', () => {
  const at = (w: number, h: number, fit: number) => puzzle(w, h, 'both', fit);
  expect(at(390, 844, 1)).toEqual(puzzle(390, 844, 'both'));
  expect(at(390, 844, 2).board).toBe(386);
  expect(at(375, 667, 2).board).toBe(371);
  for (const [w, h] of [[1280, 800], [844, 390], [820, 1180]] as const) expect(at(w, h, 2)).toEqual(puzzle(w, h, 'both'));
});

it.each([...sizes, [375, 667], [320, 568], [667, 375], [568, 320]] as const)('gives the guest keep row room at %s by %s', (w, h) => {
  const plain = puzzle(w, h, 'both'), l = puzzle(w, h, 'both', 1, 22);
  expect(l.reader).toBe(plain.reader + 22);
  expect(l.readerY + l.reader).toBeLessThanOrEqual(l.handY);
  expect(l.handY + l.own).toBeLessThan(l.actionY);
  expect(l.actionY + l.fin).toBeLessThanOrEqual(h);
  expect(l.boardY + l.board).toBeLessThanOrEqual(h);
  // The spare space pays first: the board shrinks only by the row that the spare space cannot hold.
  expect(l.board).toBeGreaterThanOrEqual(plain.board - 22);
  if (l.kind === 'stack') expect(l.readerY).toBeGreaterThan(l.boardY + l.board);
});

it('uses the space on a portrait tablet without stretching the controls or shifting the board', () => {
  const start = puzzle(1032, 1212, 'both', 2, 0, false);
  const next = puzzle(1032, 1212, 'both', 2, 0, true);
  expect(start.board).toBeGreaterThanOrEqual(780);
  expect(start.col).toBeLessThanOrEqual(688);
  expect([start.board, start.boardY]).toEqual([next.board, next.boardY]);
  expect(start.boardY + start.board).toBeLessThan(start.readerY);
  expect(start.readerY + start.reader).toBeLessThanOrEqual(start.handY);
});

it('keeps a picked card readable at large text on a phone', () => {
  // The rule, the hand with its power coin, and the reason under it have 58, 52 and 44 px on an iPhone 14 in Safari.
  const table = readFileSync(new URL('./table-game.css', import.meta.url), 'utf8');
  const caps = ['strong', 'span'].map(part => Number(table.match(new RegExp(`\\[data-layout\\]\\[data-form\\] \\.play-turn-slip \\.play-slip-copy ${part} \\{ font-size: [^;]*min\\([.\\d]+rem, (\\d+)px\\)`))?.[1]));
  expect(caps[0] * 1.14 + caps[1] * 1.1).toBeLessThanOrEqual(44);
  // Beside Cancel an iPhone SE leaves 58 px: "Free · You can still move." needs letters that follow the width.
  expect(table).toContain('.play-slip-copy strong { font-size: clamp(14px, 12.4cqw, min(1rem, 19px)); }');
  // A card is armed and the reader shows the rival's power: the next step stays whole, and a long text never loses its first line.
  // The slip always holds the second line, also when it is empty: then "Free · You can still move" must stay.
  expect(table).toMatch(/\.play-turn-slip:has\(\.play-cancel-armed\) \.play-slip-copy \{\s*& strong:has\(\+ span:not\(:empty\)\) \{[^}]*\}\s*& span \{ font-size: min\(\.95rem, 15px\); line-height: 1\.05; \}/);
  expect(table).toMatch(/@container \(max-width: 100px\) \{[^@]*& strong:has\(\+ span:not\(:empty\)\) \{ position: absolute; clip-path: inset\(50%\); \}/);
  expect(table).toContain('.play-game .play-narrator { color: var(--parchment); gap: 8px; align-items: safe center; }');
  expect(table).toMatch(/@container \(max-width: 20rem\) \{\s*:root:not\(#_\) \.play-game\[data-layout=portrait\]\[data-form\]:has\(\.play-turn-slip:not\(\[hidden\]\)\) \.play-own:has\(\.play-hand\) \.play-power-copy small \{\s*position: absolute;/);
  expect(table).toContain('.play-narrator .play-headline { font-size: min(1.1rem, 20px); line-height: 1.07; }');
  expect(table).toContain('.play-narr-copy > :is(p,div):not(.play-headline) { font-size: clamp(15px, 5.45cqw, min(1rem, 18px)); line-height: min(1.12em, 19px); }');
});

// The table of a match: the rival's things above the board, yours below it or beside it (the owner's choice, 25 December).
const matchSizes = [[390, 844], [360, 640], [320, 568], [375, 553], [412, 915], [718, 937], [768, 1024], [1024, 768], [1280, 800], [1440, 900], [1920, 1080], [844, 390], [667, 375]] as const;
const setups = ['pieces', 'powers', 'cards', 'both'] as const;
const over = (a: Box, b: Box) => Math.min(a.x + a.w, b.x + b.w) > Math.max(a.x, b.x) + 1 && Math.min(a.y + a.h, b.y + b.h) > Math.max(a.y, b.y) + 1;
const inside = (a: Box, b: Box) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w + 1 && a.y + a.h <= b.y + b.h + 1;
/** Where the first and the last row of squares lie in the box of the board: slim phone edge, full frame, and the flat board of Painted. */
const rows = (w: number, fit: number) => fit === 1 ? [0, 1] : w <= 500 ? [.063, .872] : [.0985, .851];

it.each(matchSizes)('gives each part of a match its own place, clear of every square, at %s by %s', (w, h) => {
  for (const setup of setups) for (const fit of [1, 2]) for (const line of [0, 22]) for (const timed of [false, true]) {
    const l = gameLayout(w, h, setup, fit, line, true, false, timed), t = l.table!, name = `${setup}, fit ${fit}, line ${line}, clock ${timed}`;
    const { menu, name: rival, medal, cards, foe, power, log, hand, wait, undo, end, list, paper } = t, window = { x: 0, y: 0, w, h }, clock = timed ? t.clock : undefined;
    const parts = Object.entries({ menu, rival, medal, cards, foe, power, log, hand, wait, undo, end, ...clock && { clock } }).filter(([, one]) => one.w && one.h);
    const [first, last] = rows(w, fit), squares = { x: l.boardX, y: l.boardY + first * l.board, w: l.board, h: (last - first) * l.board };
    for (const [part, one] of [...parts, ['list', list], ['paper', paper], ['bust', t.bust], ['face', t.face]] as [string, Box][]) expect(inside(one, window), `${name}: ${part} ${JSON.stringify(one)}`).toBe(true);
    for (const [part, one] of parts) expect(over(one, squares), `${name}: ${part} ${JSON.stringify(one)} on the squares`).toBe(false);
    const apart = (group: [string, Box][]) => group.forEach(([a, one], i) => group.slice(i + 1).forEach(([b, two]) => expect(over(one, two), `${name}: ${a} and ${b}`).toBe(false)));
    apart(parts.filter(([part]) => ['menu', 'rival', 'medal', 'cards'].includes(part)));
    apart(parts.filter(([part]) => ['log', 'hand', 'wait', 'power', 'foe'].includes(part)));
    if (clock) apart([['clock', clock], ['power', power], ['hand', hand]]);
    expect([hand.h > 0, power.h > 0, medal.h > 0], name).toEqual([setup === 'cards' || setup === 'both', setup === 'powers' || setup === 'both', setup === 'powers' || setup === 'both']);
    expect(over(undo, end), name).toBe(false);
    for (const one of [undo, end]) expect(inside(one, wait), name).toBe(true);
    for (const one of [menu, undo, end, ...power.h ? [power, medal] : []]) expect(Math.min(one.w, one.h), `${name}: ${JSON.stringify(one)}`).toBeGreaterThanOrEqual(44);
    expect(rival.w, `${name}: his name`).toBeGreaterThanOrEqual(66);
    expect(t.first.h, `${name}: room for the first words`).toBeGreaterThanOrEqual(90);
    if (l.kind === 'rail') for (const [part, one] of parts) expect(one.x, `${name}: ${part}`).toBeGreaterThanOrEqual(l.boardX + l.board);
  }
});

it.each([[375, 667], [390, 700], [390, 740], [390, 844], [360, 640], [500, 800]])('keeps the disc of the power off the letters of the board at %s by %s', (w, h) => {
  for (const setup of ['powers', 'both'] as const) for (const timed of [false, true]) {
    const l = gameLayout(w, h, setup, 2, 0, true, false, timed), { power } = l.table!;
    expect(power.y, `${setup}, clock ${timed}`).toBeGreaterThanOrEqual(l.boardY + .911 * l.board - 1);
  }
});

it.each(matchSizes)('opens the moves over your scroll and your cards, with room for two or more, at %s by %s', (w, h) => {
  for (const setup of setups) {
    const { log, list, hand, wait, shut, open, row } = gameLayout(w, h, setup, 2).table!;
    expect([shut, open], setup).toEqual([log.h, list.h]);
    expect(shut, setup).toBeGreaterThanOrEqual(44);
    expect(open, setup).toBeGreaterThanOrEqual(52 + 2 * row);
    expect(list.y + list.h, setup).toBeLessThanOrEqual(wait.y); // the foot stays free
    if (hand.h && list.y + list.h > hand.y) expect(list.y + list.h, setup).toBeGreaterThanOrEqual(hand.y + hand.h - 1); // no half of a card looks out
  }
});

it('gives the board the width of the window, and the same board with and without powers or cards', () => {
  for (const setup of setups) for (const line of [0, 22]) for (const timed of [false, true]) {
    const board = (w: number, h: number) => Math.round(gameLayout(w, h, setup, 2, line, true, false, timed).board);
    expect([board(718, 937), board(390, 844), board(1440, 900)]).toEqual([694, 386, 873]);
  }
});

it.each(matchSizes)('folds your cards inside their own band at %s by %s', (w, h) => {
  for (const setup of setups) for (const fit of [1, 2]) {
    const { hand, pile } = gameLayout(w, h, setup, fit).table!;
    expect(pile, setup).toEqual({ ...hand, w: Math.min(160, hand.w) });
    if (hand.h) expect(inside(pile, hand), setup).toBe(true);
  }
});

const crosses = (a: Box, b: Box) => a.h > 0 && b.h > 0 && Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 1;
// Low and odd windows too: Painted needs more height than they have, and its bands shrink there.
const oddSizes = [[320, 480], [360, 560], [390, 568], [584, 670], [600, 520], [750, 610], [840, 680], [860, 690], [960, 800]] as const;
it.each([...matchSizes, ...oddSizes])('no part of a match covers another at %s by %s', (w, h) => {
  for (const setup of setups) for (const fit of [0, 1, 2]) for (const timed of [false, true]) {
    const t = gameLayout(w, h, setup, fit, 0, true, false, timed).table!, rows: Partial<Record<keyof typeof t, Box>> = { menu: t.menu, name: t.name, medal: t.medal, cards: t.cards, foe: t.foe, clock: timed ? t.clock : undefined, power: t.power, log: t.log, hand: t.hand, undo: t.undo, end: t.end };
    const parts = Object.entries(rows).filter((entry): entry is [string, Box] => !!entry[1]);
    expect(parts.flatMap(([a, p], i) => parts.slice(i + 1).filter(([, q]) => crosses(p, q)).map(([b]) => `${a} on ${b}`)), `${setup} ${fit} ${timed}`).toEqual([]);
  }
});

it.each([...matchSizes, ...oddSizes])('the result hangs over the board and its plates stand over the foot at %s by %s', (w, h) => {
  for (const setup of setups) for (const fit of [1, 2]) {
    const l = gameLayout(w, h, setup, fit), { verdict, after, undo, end } = l.table!;
    expect(verdict.h, setup).toBeGreaterThanOrEqual(w < 576 || h < 700 ? 38 : 60); expect(after.h, setup).toBeGreaterThanOrEqual(30);
    if (l.kind === 'stack') expect(verdict.y + verdict.h, setup).toBeLessThanOrEqual(l.boardY + l.board * .1);
    for (const other of [verdict, undo, end]) expect(crosses(after, other), setup).toBe(false);
  }
});

it('gives the medal of a rival its place when only he has a power', () => {
  for (const [w, h] of matchSizes) {
    const plain = gameLayout(w, h, 'pieces', 2), l = gameLayout(w, h, 'pieces', 2, 0, true, false, false, 'powers');
    expect([l.table!.medal.w, l.table!.power.w, l.board]).toEqual([44, 0, plain.board]);
  }
});

it('has no table in a battle over one panel', () => {
  for (const [w, h] of matchSizes) expect(puzzle(w, h, 'both').table).toBeUndefined();
});
