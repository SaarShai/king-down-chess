import { afterEach, expect, test, vi } from 'vitest';
import { K, N, P, Q, R } from '../../../rules/engine';
import type { Page } from '../page/frame';
import { MATCHES_KEY } from './matches';
import { type Numbers, numbersPage, ownNumbers } from './numbers-page';
import { ownRecord } from './open';

const none: Numbers = { matches: 0, wins: 0, kings: [0, 0, 0, 0, 0, 0], moved: [], daily: 0 };
const page = (numbers: Partial<Numbers>, play = vi.fn()) => { const made = numbersPage({ numbers: () => ({ ...none, ...numbers }), play }), back = vi.fn(); made.open({ back } as unknown as Page); return { view: made.first(), back, play }; };
afterEach(() => vi.unstubAllGlobals());

test('The court counts on this device: each King opposite, the three pieces that moved most without the King, and the Daily puzzles', () => {
  const data = new Map([['kingdown.rivals', JSON.stringify({ scores: { 'Flame King': { you: 5, king: 2, draws: 1 }, 'Shadow King': { you: 0, king: 3, draws: 0 } } })], [MATCHES_KEY, JSON.stringify({ matches: [], moves: { [P]: 7, [N]: 9, [K]: 90, [Q]: 8, [R]: 2 } })]]);
  vi.stubGlobal('localStorage', { getItem: (key: string) => data.get(key) ?? null, setItem: () => {} });
  expect(ownNumbers()).toEqual({ matches: 11, wins: 5, crowns: [0, 0, 0, 0, 0, 0], kings: [0, 0, 5, 0, 0, 0], moved: [{ piece: 'knight', moves: 9 }, { piece: 'queen', moves: 8 }, { piece: 'pawn', moves: 7 }], daily: 0 });
});
test('Without a match the page has a way to play and a way out; with one it has Done', () => {
  const first = page({ daily: 2 }); expect(first.view.words![0].text).toBe('No matches yet'); expect(first.view.keys.map(({ text }) => text)).toEqual(['Play', 'Close']);
  first.view.keys[0].press(); expect(first.play).toHaveBeenCalledOnce(); first.view.keys[1].press(); expect(first.back).toHaveBeenCalledOnce();
  const one = page({ matches: 1, wins: 1, kings: [1, 0, 0, 0, 0, 0], daily: 1 }); expect(one.view.words![0].text).toBe('1 win in 1 match'); expect(one.view.words!.at(-1)!.text).toBe('1 Daily puzzle solved'); expect(one.view.keys.map(({ text }) => text)).toEqual(['Done']);
  expect(page({ matches: 3 }).view.words![0].text).toBe('3 matches');
});

test('flags distinguish ordinary scores from a crown and its ghosts, including on an older device', () => {
  const data = new Map([
    ['kingdown.rivals', JSON.stringify({ scores: { 'Shadow King': { you: 3 } } })],
    ['kingdown.crowns', JSON.stringify({ won: [{ king: 'Stratus', power: 'Flight', at: 1 }], ghosts: { Stratus: { times: 2, at: 3 } } })],
  ]);
  vi.stubGlobal('localStorage', { getItem: (key: string) => data.get(key) ?? null });
  const numbers = ownNumbers();
  expect(ownRecord().totals.won).toBe(6);
  expect(numbers.crowns).toEqual([0, 0, 0, 0, 3, 0]);
  expect(numbers.kings).toEqual([0, 0, 0, 0, 3, 3]);
  expect(page(numbers).view.words!.map(line => line.text)).toContain('Sky King: 3 wins, crown won');
});
