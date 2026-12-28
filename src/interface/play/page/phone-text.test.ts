import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import guide from 'virtual:field-guide';
import { firstState, setPuzzles } from '../../../puzzles/daily';
import { DAILY_SETS } from '../../../puzzles/daily-sets';
import { startBox } from '../../daily-puzzles/hall-box';
import { ownerWords } from '../../gauntlet/view-types';
import { hallGuide, lineOf } from '../field-guide/hall-guide';
import { settingsPage } from '../hall/settings-page';
import * as dots from './dots';
import type { Line, View } from './frame';
import { drop, fit, line, open } from './letters';

beforeAll(() => open(dots));
beforeEach(() => {
  vi.stubGlobal('document', { documentElement: { hasAttribute: () => true } });
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('390px') || query.includes('reduced-motion') }));
});
afterEach(() => vi.unstubAllGlobals());

function at(px: number, make: () => View) {
  vi.stubGlobal('getComputedStyle', () => ({ fontSize: px + 'px' }));
  const view = make();
  expect(view.phone).toBe(true);
  return view;
}
const controls = (view: View) => view.keys.map(({ id, text, name, marks, at }) => ({ id, text, name, marks, at }));
const key = (view: View, id: string) => view.keys.find(key => key.id === id)!.word!;
const rows = ({ text, word }: Line) => text.split('\n').map((row, i) => {
  const { width, at } = line(row, word.size, word.face);
  const base = word.y + i * word.step! + drop(word.size);
  return { width, top: base - Math.max(...at.map(([, c]) => c.top)), bottom: base + Math.max(...at.map(([, c]) => c.h - c.top)) };
});

test('Settings keeps the switches and fits the long label above the links', () => {
  const noop = () => {};
  const make = () => settingsPage(() => ({
    coords: true, danger: true, sound: true, voices: true, music: true, crowd: true, vibration: false, thinkPause: false, pieceView: 'figures',
    setCoords: noop, setDanger: noop, setSound: noop, setVoices: noop, setMusic: noop, setCrowd: noop, setVibration: noop, setThinkPause: noop, setPieceView: noop,
  }), () => undefined, noop).first();
  const normal = at(16, make), large = at(32, make);
  expect(controls(large)).toEqual(controls(normal));
  expect([key(normal, 'coords').size, key(large, 'coords').size]).toEqual([24, 36]);
  const pause = large.keys.find(key => key.id === 'pause')!, word = pause.word!;
  const made = fit(pause.text, word.size, word.room!, word.most);
  expect(made.lines).toEqual(['Pause before', 'Bot moves']);
  expect(made.size + word.step!).toBeLessThanOrEqual(pause.at[3]);
});

test('at double text the Daily keeps the whole goal on the lid, clear of the divider', () => {
  const make = (set = 28, puzzleIndex: 0 | 1 | 2 = 0) =>
    startBox({ state: { ...firstState(set), puzzleIndex }, puzzles: setPuzzles(set) }, { onBegin() {}, onEarlier() {} }).first();
  const normal = at(16, make), large = at(32, make);
  expect(controls(large)).toEqual(controls(normal));
  expect([normal.words![3].word.size, large.words![3].word.size]).toEqual([24, 32]);
  DAILY_SETS.forEach((_, i) => {
    for (const index of [0, 1, 2] as const) {
      const goal = make(i + 1, index).words![3];
      expect(goal.text.replaceAll('\n', ' ')).toBe(ownerWords(setPuzzles(i + 1)[index].prompt));
      for (const row of rows(goal)) {
        expect(row.width).toBeLessThanOrEqual(306);
        expect(row.top).toBeGreaterThan(444);
        expect(row.bottom < 525 || row.top > 534).toBe(true);
        expect(row.bottom).toBeLessThan(605);
      }
    }
  });
});

test('the Guide fits all twelve piece rules between the name and the board at double text', () => {
  for (const piece of guide.entries.filter(e => e.section === 'piece')) {
    const make = () => hallGuide({ section: 'New pieces', entry: piece.id }, { go() {} }).first();
    const normal = at(16, make), large = at(32, make), rule = large.words![2];
    expect(controls(large)).toEqual(controls(normal));
    expect(rule.text.replaceAll('\n', ' ')).toBe(lineOf(piece));
    expect(rule.word.size).toBeGreaterThan(normal.words![2].word.size);
    for (const row of rows(rule)) {
      expect(row.width).toBeLessThanOrEqual(212);
      expect(row.top).toBeGreaterThan(418);
      expect(row.bottom).toBeLessThan(667);
    }
  }
});
