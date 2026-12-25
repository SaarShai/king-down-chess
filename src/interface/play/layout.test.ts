import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { dailyBarRoom, gameLayout, panelBox, type Box, type Setup } from './layout';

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
    const l = gameLayout(w, h, 'both');
    const opening = gameLayout(w, h, 'both', 1, 0, false);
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

it('keeps the board of a Daily puzzle in its place under a longer header', () => {
  // The box below the whole header: 390x844 and 320x568, a one-line goal (114 px) and a two-line goal with the count (146 px).
  for (const [w, h] of [[390, 844], [820, 1180]]) for (const full of [80, 114, 146]) expect(dailyBarRoom(full, w, h - full)).toBe(82);
  for (const [w, h] of [[320, 568], [375, 553], [375, 667], [390, 664]]) {
    for (const full of [67, 80, 114, 144]) {
      const room = dailyBarRoom(full, w, h - full);
      const game = gameLayout(w, h - room, 'powers', 2, 0, false, true);
      expect(room + game.boardY).toBeGreaterThanOrEqual(full);
      expect(game.board).toBeGreaterThanOrEqual(Math.min(w - 4, h - 221 - full));
    }
  }
  // The board box starts below the header: at most the 12 px above the drawn board are shared.
  const full = 144, bar = dailyBarRoom(full, 320, 568 - full), l = gameLayout(320, 568 - bar, 'pieces', 2, 0, false, true);
  expect(bar + l.boardY).toBeGreaterThanOrEqual(full - 12);
  // An opponent with a power or cards keeps the 44 px of that row below the header.
  for (const [w, h] of [[390, 844], [320, 568]]) for (const header of [98, 114, 146]) {
    const room = dailyBarRoom(header, w, h - header, true), game = puzzle(w, h - room, 'powers', 2);
    expect(room + game.railTop + game.opp - 44, `${w}x${h} ${header}`).toBeGreaterThanOrEqual(header - 2);
  }
  // Large text: a header past the row moves the game down. A rail has its header above the whole game.
  expect(dailyBarRoom(260, 390, 844 - 260)).toBe(198);
  expect(dailyBarRoom(56, 1440, 844)).toBe(56);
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

it('gives the empty player row of a Daily to the board when only the rival has a power', () => {
  // Safari on an iPhone SE and an iPhone 14, and Chrome on a 360 px Android, under a one-line goal (67 px).
  for (const [w, h, least] of [[375, 553, 246], [390, 664, 357], [360, 640, 333]]) {
    const room = dailyBarRoom(67, w, h - 67, true);
    expect(gameLayout(w, h - room, 'pieces', 2, 0, false, true).board, `${w}x${h}`).toBeGreaterThanOrEqual(least);
  }
  const main = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');
  expect(main).toContain("const setup = dailyBar && !game.context.rules.kings[player] && !cards(player) ? 'pieces' : gameType(game.context.rules);");
});

// The table of a match: the rival's things above the board, yours below it or beside it (the owner's choice, 25 December).
const matchSizes = [[390, 844], [360, 640], [320, 568], [375, 553], [718, 937], [768, 1024], [1280, 800], [1440, 900], [844, 390]] as const;
const setups = ['pieces', 'powers', 'cards', 'both'] as const;
const over = (a: Box, b: Box) => Math.min(a.x + a.w, b.x + b.w) > Math.max(a.x, b.x) && Math.min(a.y + a.h, b.y + b.h) > Math.max(a.y, b.y);
const inside = (a: Box, b: Box) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w + 1 && a.y + a.h <= b.y + b.h + 1;

it.each(matchSizes)('gives each part of a match its own place at %s by %s', (w, h) => {
  for (const setup of setups) for (const fit of [1, 2]) for (const line of [0, 22]) {
    const l = gameLayout(w, h, setup, fit, line), t = l.table!, name = `${setup}, fit ${fit}, line ${line}`;
    const { menu, name: rival, cards, face, foe, bust, power, guide, log, hand, wait, undo, end } = t, window = { x: 0, y: 0, w, h };
    for (const [part, box] of Object.entries({ menu, rival, cards, face, foe, bust, power, guide, log, hand, wait, undo, end }))
      expect(inside(box, window), `${name}: ${part} ${JSON.stringify(box)}`).toBe(true);
    // Your things: the log, the hand, the words (they stand in the place of End turn), the power and the Guide.
    const mine = Object.entries({ log, hand, wait, guide, power }).filter(([, box]) => box.w && box.h);
    mine.forEach(([a, one], i) => mine.slice(i + 1).forEach(([b, two]) => expect(over(one, two), `${name}: ${a} and ${b}`).toBe(false)));
    expect(hand.h > 0, name).toBe(setup === 'cards' || setup === 'both');
    expect(over(undo, end), name).toBe(false);
    if (hand.h && l.form === 'compact') expect(over(rival, cards), name).toBe(false); // his name ends where his cards begin
    if (l.form === 'compact' && setup === 'powers') expect([t.power, guide].some(disc => over(disc, t.first)), `${name}: the first words stand under the discs`).toBe(false);
    expect(t.first.h, `${name}: room for the first words`).toBeGreaterThanOrEqual(44);
    for (const box of [undo, end]) expect(inside(box, wait), name).toBe(true);
    for (const box of [menu, guide, undo, end]) expect(Math.min(box.w, box.h), `${name}: ${JSON.stringify(box)}`).toBeGreaterThanOrEqual(44);
    if (l.kind === 'rail') for (const [part, box] of mine) expect(box.x, `${name}: ${part}`).toBeGreaterThanOrEqual(l.boardX + l.board);
    else {
      // A tablet board is drawn a twelfth shorter than its box: it lies in perspective.
      const wood = l.boardY + l.board * (w >= 576 ? 11 / 12 : 1);
      expect(t.top, name).toBeGreaterThanOrEqual(wood);
      for (const [part, box] of mine) expect(box.y, `${name}: ${part}`).toBeGreaterThanOrEqual(t.top);
      expect(menu.y + 44, name).toBeLessThanOrEqual(l.boardY);
    }
  }
});

it.each(matchSizes)('opens the log inside the window, and keeps it open where no hand needs the room, at %s by %s', (w, h) => {
  for (const setup of setups) {
    const { table } = gameLayout(w, h, setup, 2), t = table!;
    expect(t.shut, setup).toBeGreaterThanOrEqual(38);
    if (t.stands) expect(t.log.h, setup).toBeGreaterThanOrEqual(t.shut + 2 * t.row); // two moves or more
    else {
      expect(t.log.h, setup).toBe(t.shut);
      expect(t.open, setup).toBeGreaterThanOrEqual(t.shut + 2 * t.row);
      expect(t.log.y + t.open, setup).toBeLessThanOrEqual(h);
    }
  }
});

it.each([[390, 844], [360, 640], [375, 553]])('leaves the wood at most a third of a phone at %s by %s', (w, h) => {
  for (const setup of setups) expect((h - gameLayout(w, h, setup, 2).table!.top) / h, setup).toBeLessThanOrEqual(1 / 3);
});

it('has no table in a puzzle', () => {
  for (const [w, h] of matchSizes) expect(puzzle(w, h, 'both').table).toBeUndefined();
});
