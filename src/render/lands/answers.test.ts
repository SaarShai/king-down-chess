import { beforeAll, describe, expect, it, vi } from 'vitest';
import { askStrip, fitAnswerPage } from '../../interface/play/ask-strip';
import { ready } from '../../interface/play/page/letters';
import { answerCells, railCells, isLong, SHEETS, type Answers } from './answers';
import { matchFit } from './fit';

const wideOf = (text: string, size: number) => text.length * size * .55;
const cellsOf = (ask: Answers, sheet: keyof typeof SHEETS, finger: number) => answerCells(ask, SHEETS[sheet], finger, wideOf);
const FINGER = { match: 44, long: 44, short: 66, low: 44, daily: 44, task: 66 } as const;
const push: Answers = { prompt: 'Capture or push?', answers: ['Capture', 'Push'] };
const back: Answers = { prompt: 'Choose the piece that returns.', answers: ['Rook', 'Archer', 'Ogre'] };
const ways: Answers = { prompt: 'Choose one.', answers: ['Capture b4', 'Capture c4, then b4', 'Capture c4, then d5', 'Shoot b4'] };

describe('a question on the scroll', () => {
  beforeAll(ready);
  it('the answers that say the question stand alone, side by side, on one line', () => {
    for (const sheet of Object.keys(SHEETS) as (keyof typeof SHEETS)[]) {
      const { cells, ask, lines } = cellsOf(push, sheet, FINGER[sheet]);
      expect(ask, sheet).toBeUndefined(); expect(new Set(cells.map(cell => cell.y)).size, sheet).toBe(1); expect(lines, sheet).toHaveLength(1);
      for (const { place } of cells) { expect(place[2], sheet).toBeGreaterThanOrEqual(FINGER[sheet]); expect(place[3], sheet).toBeGreaterThanOrEqual(FINGER[sheet]); }
    }
  });
  it('another question is written above its answers where the paper has room', () => {
    expect(cellsOf(back, 'long', 44).ask!.y).toBeLessThan(cellsOf(back, 'long', 44).cells[0].y - 20);
    for (const sheet of ['match', 'low'] as const) expect(cellsOf(back, sheet, 44).ask).toBeUndefined();
    expect([push, back, ways].map(isLong)).toEqual([false, true, true]);
  });
  it('long answers stand two and two, no place lies on another one and no word leaves its place', () => {
    for (const ask of [push, back, ways, { ...ways, answers: ways.answers.slice(0, 3) }]) for (const sheet of ['long', 'short', 'daily', 'task'] as const) {
      const { cells } = cellsOf(ask, sheet, FINGER[sheet]); expect(cells).toHaveLength(ask.answers.length);
      cells.forEach(({ text, size, place: [x, y, w, h] }, i) => { expect(wideOf(text, size) <= w || size === 14, `${text} on ${sheet}`).toBe(true); for (const { place: [a, b, c, d] } of cells.slice(i + 1)) expect(x + w <= a + 1 || a + c <= x + 1 || y + h <= b + 1 || b + d <= y + 1, `${text} on ${sheet}`).toBe(true); });
    }
  });
});

it('the choice rail keeps the final name and both arrows clear of one another on every scroll', () => {
  for (const key of Object.keys(SHEETS) as (keyof typeof SHEETS)[]) {
    const sheet = SHEETS[key], finger = FINGER[key];
    for (const answers of [['Paladin', 'Maester'], ['Knight']]) {
      const { arrows, cells } = railCells({ prompt: back.prompt, answers, first: 4 }, sheet, finger);
      expect(arrows[0].x + finger / 2).toBeLessThanOrEqual(cells[0].place[0] + .5);
      expect(arrows[1].x - finger / 2).toBeGreaterThanOrEqual(cells.at(-1)!.place[0] + cells.at(-1)!.place[2] - .5);
      for (const { place } of cells) expect(Math.min(place[2], place[3])).toBeGreaterThanOrEqual(finger);
    }
  }
});

it('pages four returns, forwards only visible choices and keeps the focused answer across a resize', () => {
  class Control extends EventTarget {
    children: Control[] = []; dataset = {}; hidden = false; ariaLabel = ''; ariaDisabled = '';
    setAttribute() {}
    append(...parts: Control[]) { this.children.push(...parts); }
    click() { this.dispatchEvent(new Event('click')); }
  }
  const doc = { createElement: () => new Control(), activeElement: null as HTMLButtonElement | null };
  vi.stubGlobal('document', doc);
  try {
    const pressed: string[] = [];
    const button = (textContent: string) => ({ textContent, click() { pressed.push(textContent); } }) as HTMLButtonElement;
    const strip = askStrip(back.prompt, ['Knight', 'Bishop', 'Rook', 'Queen'].map(button), button('Cancel'))!;
    const [knight, bishop, rook, queen, previous, next, cancel] = [...strip.children] as HTMLButtonElement[];
    const visible = () => [knight, bishop, rook, queen].filter(b => !b.hidden).map(b => b.ariaLabel);
    previous.click(); expect(visible()).toEqual(['Knight', 'Bishop']);
    knight.click(); bishop.click(); next.click(); next.click();
    expect(visible()).toEqual(['Rook', 'Queen']);
    knight.click(); rook.click(); queen.click();
    doc.activeElement = queen;
    fitAnswerPage(strip, false); expect(visible()).toEqual(['Queen']);
    fitAnswerPage(strip, true); expect(visible()).toEqual(['Rook', 'Queen']);
    previous.click(); cancel.click();
    expect(pressed).toEqual(['Knight', 'Bishop', 'Rook', 'Queen', 'Cancel']);
  } finally { vi.unstubAllGlobals(); }
});

it.each([[360, 640], [390, 664], [718, 937], [1440, 900]])('separates both names and both arrows at %i by %i', (w, h) => {
  const fit = matchFit(w, h, 2)!, dot = fit.lower.dot, finger = Math.ceil(44 / dot);
  const { cells, arrows } = railCells({ ...back, answers: ['Knight', 'Bishop'], first: 0 }, fit.cols === 585 ? SHEETS.short : SHEETS.low, finger);
  expect(arrows[0].x + finger / 2).toBe(cells[0].place[0]);
  expect(arrows[1].x - finger / 2).toBe(cells[1].place[0] + cells[1].place[2]);
  for (const { place } of cells) expect(Math.min(place[2], place[3]) * dot).toBeGreaterThanOrEqual(44);
});
