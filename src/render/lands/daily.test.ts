import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { beforeAll, expect, it } from 'vitest';
import * as dots from '../../interface/play/page/dots';
import { open, widthOf } from '../../interface/play/page/letters';
import { pieces, readingText, text } from '../../interface/play/texts';
import { readTask } from '../../interface/play/task';
import { DAILY_SETS } from '../../puzzles/daily-sets';
import { dailyCardRule } from '../../interface/daily-puzzles/card-rule';
import { puzzleGame } from '../../puzzles/play';
import { taskRows } from './task-phone';
import { setPuzzles } from '../../puzzles/daily';
import { CAMPAIGN } from '../../puzzles/campaign';
import { askOf, QUESTION } from './ask';
import { dailyOf, DAILY_PICTURES, DAILY_PLACES, LESSON_PICTURES, lineOf, rowsOf } from './daily';
import { HIS_WINDOW } from './his-hand';
import { inPool, puzzleSigns } from './pool';
import type { Dot, Square } from './signs';
import { PLACES } from './sword';
import { PHONE_HAND } from './sword-phone';

beforeAll(() => open(dots));
const file = (path: string) => fileURLToPath(new URL(`../../../public${path}`, import.meta.url));

it('gives a finger 44 pixels on every button of the Daily, inside the window and clear of the others', () => {
  const { words, again, ...rest } = DAILY_PLACES, boxes = Object.entries(rest);
  for (const [name, [x, y, w, h]] of [...boxes, ['again', again] as const]) { expect(Math.min(w, h), name).toBeGreaterThanOrEqual(44); expect(x, name).toBeGreaterThanOrEqual(0); expect(x + w, name).toBeLessThanOrEqual(718); expect(y + h, name).toBeLessThanOrEqual(937); }
  const meet = (a: readonly number[], b: readonly number[]) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
  for (const together of [['undo', 'end', 'power', 'foe'], ['next', 'power', 'foe']] as const) for (const one of together) { expect(meet(DAILY_PLACES[one], words), one).toBe(false); for (const two of together) if (one !== two) expect(meet(DAILY_PLACES[one], DAILY_PLACES[two]), `${one} and ${two}`).toBe(false); }
});

it('says the side and the last move as in the approved pictures', () => {
  expect(lineOf('You play Black')).toBe('You play Black here.');
  expect(lineOf('Spirit King: Ogre h3 to g2.')).toBe('Ogre h3 to g2');
  expect(lineOf('2 more captures')).toBe('2 more captures');
});

it('has room on the scroll for every goal and every rule, and the goal keeps its place', () => {
  const goals = new Set(DAILY_SETS.flatMap((_, n) => setPuzzles(n + 1).map(puzzle => readTask(puzzle.prompt).goal)));
  const fits = (view: Parameters<typeof rowsOf>[0]) => { const rows = rowsOf(view); rows.forEach(({ text, y, size }, i) => { expect(widthOf(text, size, 'bold'), text).toBeLessThanOrEqual(493); expect(y, text).toBeGreaterThanOrEqual(758); expect(y, text).toBeLessThanOrEqual(805); if (i) expect(y - rows[i - 1].y, text).toBeGreaterThanOrEqual(20); }); return rows; };
  for (const goal of goals) fits({ goal, line: 'A turn without a capture or pawn move is a draw.', told: '' });
  for (const { short } of Object.values(pieces)) expect(fits({ goal: 'Checkmate in 2', line: '', told: short }).length).toBeLessThanOrEqual(2);
  const places = ['You play Black here.', 'Ogre h3 to g2'].map(line => rowsOf({ goal: 'Checkmate in 2', line, told: '' }).map(row => row.y)); expect(places).toEqual([[771, 799], [771, 799]]);
  expect(rowsOf({ goal: 'Capture as many pieces as you can in one turn', line: '', told: '' }).map(row => row.text)).toEqual(['Capture as many pieces', 'as you can in one turn']); // no word alone below a full row
});

it('says what to do in a lesson on one line below its goal', () => {
  const said = (line: string, told = '') => rowsOf({ goal: 'Checkmate in 1', line, told, lesson: 1 }).map(row => row.text);
  expect(said('You play White here.')).toEqual(['Checkmate in 1', 'You play White here.']);
  expect(said('You play Black here.|Checkmate in 2 turns.')).toEqual(['Checkmate in 1', 'You play Black here. Checkmate in 2 turns.']);
  // White is the usual side: it gives its room to a long line.
  expect(said('You play White here.|Your Paladin jumps over your rook, captures and disappears.')).toEqual(['Checkmate in 1', 'Your Paladin jumps over your rook, captures and disappears.']);
  expect(said('You play White here.', 'It shoots from here. End turn to shoot.')).toEqual(['Checkmate in 1', 'It shoots from here. End turn to shoot.']);
  expect(rowsOf({ goal: 'Not this move.', line: '', told: '', lesson: 1 }).map(({ text, y }) => [text, y])).toEqual([['Not this move.', 784]]);
  for (const { cheer } of CAMPAIGN) for (const { text, size } of rowsOf({ goal: 'Checkmate', line: cheer, told: '', lesson: 1 })) { expect(widthOf(text, size, 'bold'), text).toBeLessThanOrEqual(493); expect(size, text).toBeGreaterThanOrEqual(16); }
});

it('has an open book for each lesson, in the window and on a phone', () => {
  for (const path of LESSON_PICTURES) expect(existsSync(file(path)), path).toBe(true);
  for (const size of ['window', 'phone']) for (let n = 1; n <= 22; n++) expect(existsSync(file(`/ui/lands/learn/${size}/book-${n}.webp`)), `${size} ${n}`).toBe(true);
});

it('has its pictures, one row of coins for each puzzle', async () => {
  for (const path of DAILY_PICTURES) expect(existsSync(file(path)), path).toBe(true);
  const { width, height } = await sharp(file('/ui/lands/daily/trays.webp')).metadata(); expect([width! % 228, height]).toEqual([0, 3 * 78]);
});

/** A board of eight squares by eight, 40 dots each, all of one grey. */
const board = () => { const data = new Uint8Array(320 * 320 * 4).fill(150); return { width: 320, height: 320, data }; };
const at = (square: number): Square => { const x = (square & 7) * 40, y = (7 - (square >> 3)) * 40; return { points: [[x, y], [x + 40, y], [x + 40, y + 40], [x, y + 40]] as Dot[], foot: [x + 20, y + 30] }; };
const ink = (data: Uint8Array, x: number, y: number) => [...data.slice((y * 320 + x) * 4, (y * 320 + x) * 4 + 4)];

it('lights the squares round the pieces and leaves what is no square alone', () => {
  const ground = board(); ground.data[3] = 0; const { data } = inPool(ground, [[40, 40], [80, 80]]), sum = (x: number, y: number) => ink(data, x, y).slice(0, 3).reduce((a, b) => a + b, 0);
  expect(sum(60, 60)).toBeGreaterThan(450); expect(sum(310, 310)).toBeLessThan(330); expect(ink(data, 0, 0)).toEqual([150, 150, 150, 0]); expect(ground.data[4]).toBe(150);
});

it('marks a check in red and gold, a guard only at its lower corners, and nothing without a sign', () => {
  const draw = (signs: Parameters<typeof puzzleSigns>[1], miss?: { square: number; part: number }) => { const stone = board(), data = new Uint8Array(320 * 320 * 4); puzzleSigns({ width: 320, height: 320, data, stone }, signs, at, miss); return data; };
  expect(draw({ last: [], lines: [] }).some(Boolean)).toBe(false);
  const data = draw({ last: [], check: 0, lines: [{ from: 27, to: 0, arc: false }], guards: [7] }), [r, g, b] = ink(data, 8, 300), [r2, g2, b2] = ink(data, 128, 188);
  expect(r).toBeGreaterThan(g + 60); expect(r).toBeGreaterThan(b + 60); expect(g2).toBeGreaterThan(b2 + 40); expect(r2).toBeGreaterThan(150);
  expect(ink(data, 290, 317)).toEqual([0xef, 0x89, 0x23, 255]); expect(ink(data, 290, 283)).not.toEqual([0xef, 0x89, 0x23, 255]);
  expect(ink(draw({ last: [], lines: [] }, { square: 9, part: 1 }), 60, 260)[3]).toBe(255);
  expect(ink(draw({ last: [], lines: [], walks: [{ from: 9, to: 11 }] }), 60, 249)).toEqual([0xd3, 0xfa, 0xff, 255]);
  // A chain of captures: an arrow for each of them, and its number on the square that it reached.
  const chain = draw({ last: [], lines: [], walks: [{ from: 0, to: 18, by: [9, 18] }] }), arrow = (n: number) => { const [x, y] = at(n).foot; return ink(chain, Math.round(x), Math.round(y) - 21); }, seal = (n: number) => { const [x, y] = at(n).points[3]; return ink(chain, Math.round(x) + 12 - 8, Math.round(y) - 12); };
  expect([arrow(0), arrow(9)]).toEqual([[0xd3, 0xfa, 0xff, 255], [0xd3, 0xfa, 0xff, 255]]); expect(arrow(18)[3]).toBe(0); expect([seal(9), seal(18)]).toEqual([[0x46, 0x1c, 0x2b, 255], [0x46, 0x1c, 0x2b, 255]]); expect(seal(0)[3]).toBe(0);
});

it('hides only what the canvas draws: the words stay for a listener', () => {
  const css = readFileSync(new URL('./sword.css', import.meta.url), 'utf8'), rule = css.slice(css.indexOf('/* THE DAILY'), css.indexOf('/* A card in the finger'));
  expect(rule).toMatch(/:is\(\.task-goal, \.task-line, \.trap-why\) \{ opacity: 0/); expect(rule).not.toMatch(/(task-goal|task-line|trap-why)[^}]*(display: none|visibility: hidden)/);
});

it('asks "Capture or push?" on every scroll with a real Cancel, and the two answers fit on the blade', () => {
  const part = (textContent: string) => ({ textContent }), found: Record<string, unknown> = { '.play-reader .play-title': part(readingText.capturePush), '.play-reader .play-choice-cancel': part(text.cancel) };
  const game = (answers: string[], state = 'choice') => ({ dataset: { state }, querySelector: (what: string) => found[what] ?? null, querySelectorAll: () => answers.map(part) }) as unknown as HTMLElement, ask = askOf(game(['Capture', 'Push']))!;
  expect(ask).toEqual({ title: 'Capture or push?', cancel: 'Cancel', answers: ['Capture', 'Push'] });
  expect(askOf(game(['Queen', 'Rook', 'Bishop']))).toBeUndefined(); expect(askOf(game(['Capture', 'Push'], 'ready'))).toBeUndefined();
  for (const answer of ask.answers) expect(widthOf(answer, 24, 'bold')).toBeLessThanOrEqual(106);
  for (const [, , wide] of [DAILY_PLACES.words, PLACES.words, HIS_WINDOW.words, PHONE_HAND.words]) { const room = Math.round(wide * QUESTION) - 12; expect(widthOf(ask.title, wide > 400 ? 26 : 18, 'strong')).toBeLessThanOrEqual(room); expect(widthOf(ask.cancel, 17, 'strong')).toBeLessThanOrEqual(wide - room - 22); expect(wide * (1 - QUESTION)).toBeGreaterThanOrEqual(44); }
  expect(readFileSync(new URL('./sword.css', import.meta.url), 'utf8')).toContain(`calc(var(--s-words-x) + ${`${QUESTION}`.slice(1)} * var(--s-words-w))`);
});

it('keeps the solved Daily explanation under Checkmate through the fall and until Next puzzle', () => {
  const line = setPuzzles(28)[1].explanation;
  const copy: Record<string, string> = {
    '.task-goal': 'Checkmate', '.task-line': line, '.kd-daily-next-puzzle': 'Next puzzle',
    '.play-reader .play-quiet-count': 'A turn without a capture or pawn move is a draw.',
  };
  for (const falling of [true, false]) {
    const game = { dataset: { puzzle: 'daily', state: 'result' }, hasAttribute: () => falling, querySelectorAll: () => [],
      querySelector: (name: string) => copy[name] ? { textContent: copy[name] } : null } as unknown as HTMLElement;
    const view = dailyOf(game, [])!;
    expect(rowsOf(view).map(row => row.text).join(' ')).toBe('Checkmate ' + line);
    expect(view.steps.map(step => step.text)).toEqual(falling ? [] : ['Next puzzle']);
  }
});

it('fits every Daily finish on the scroll without losing a word', () => {
  for (const [n] of DAILY_SETS.entries()) for (const { explanation } of setPuzzles(n + 1)) {
    const rows = rowsOf({ goal: 'Checkmate', line: explanation, told: '', solved: true });
    expect(rows.map(row => row.text).join(' ')).toBe('Checkmate ' + explanation);
    rows.forEach(({ text, size, y }, i) => {
      expect(widthOf(text, size, 'bold'), text).toBeLessThanOrEqual(493);
      expect(y, text).toBeGreaterThanOrEqual(758);
      expect(y, text).toBeLessThanOrEqual(805);
      if (i) expect(y - rows[i - 1].y, text).toBeGreaterThanOrEqual(size);
    });
  }
});

it('keeps each Daily card rule with the goal on both scrolls', () => {
  let rook = false;
  for (const [n] of DAILY_SETS.entries()) for (const puzzle of setPuzzles(n + 1)) {
    const rule = dailyCardRule(puzzleGame(puzzle));
    if (!rule) continue;
    if (puzzle.id === 'the-vacant-room') rook = rule.includes('Rook');
    const goal = readTask(puzzle.prompt).goal;
    const copy: Record<string, string> = { '.task-goal': goal, '.task-line': 'You play White', '.play-reader .play-daily-rule': rule };
    const game = { dataset: { puzzle: 'daily', state: 'ready' }, hasAttribute: () => false, querySelectorAll: () => [],
      querySelector: (name: string) => copy[name] ? { textContent: copy[name] } : null } as unknown as HTMLElement;
    const view = dailyOf(game, [])!;
    delete copy['.play-reader .play-daily-rule'];
    copy['.play-card[aria-pressed=true]'] = 'Card';
    copy['.play-reader .learn-short'] = rule;
    expect(dailyOf(game, [])?.line).toBe(rule);
    for (const [rows, room, bottom] of [[rowsOf(view), 493, 810], [taskRows(view), 412, 1090]] as const) {
      expect(rows.map(row => row.text).join(' '), puzzle.id).toBe(goal + ' ' + rule);
      for (const row of rows) {
        expect(widthOf(row.text, row.size, 'bold'), row.text).toBeLessThanOrEqual(room);
        expect(row.y, puzzle.id).toBeLessThanOrEqual(bottom);
      }
    }
  }
  expect(rook).toBe(true);
});
