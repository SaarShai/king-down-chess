import { expect, it } from 'vitest';
import { Wind } from '../living/wind';
import { Alive, TICK, type Stage } from './alive';
import { LIVES, type Life } from './lives';
import type { LandName } from './pick';
import { PLACES } from './places';

const LIGHT = [10, 40, 80, 120, 200], COLS = 60, ROWS = 40;
/** A small painting in five colours: four of water, one of a tower. */
const stage = (seen: Stage['seen'] = () => true): Stage => ({
  cells: Uint8Array.from({ length: COLS * ROWS }, (_, i) => (i * 7 + (i / COLS | 0) * 3) % 4), cols: COLS, rows: ROWS, x: 0, y: 0, w: COLS, h: ROWS, size: [COLS, ROWS], light: LIGHT, group: ['water', 'water', 'water', 'water', 'tower'], seen,
});
const all = [[0, 0], [COLS, 0], [COLS, ROWS], [0, ROWS]] as const;
const KINDS: Life[] = [{ area: all, slide: 9 }, { area: all, slide: 9, to: [30, 20] }, { area: all, flow: [[30, 0], [30, 40]], over: 0 }, { area: all, flow: [[30, 20]], over: 0 }, { area: all, curtain: 4, only: 'water' },
  { area: all, mist: 1 }, { area: all, rise: 2, beat: 2, limbs: [{ area: [[30, 0], [60, 0], [60, 40], [30, 40]], root: [30, 20], swing: 3, long: 20 }] }];
/** Plays some seconds with a gust, and gives every pixel that ever changed. */
function play(one: Alive, from: Uint8Array): Set<number> {
  const wind = new Wind(), moved = new Set<number>(); wind.blow(0, 1);
  for (let n = 1; n <= 60; n++) { one.tick(n * TICK, wind); one.out.forEach((c, i) => { if (c !== from[i]) moved.add(i); }); }
  return moved;
}

it('moves each kind of life with the colours of its own material', () => {
  for (const life of KINDS) {
    const s = stage(), one = new Alive(s, [life]);
    expect(play(one, s.cells).size, Object.keys(life).join()).toBeGreaterThan(50);
    expect(one.out.includes(4), Object.keys(life).join()).toBe(false); // the tower's colour never runs into the water
  }
});
it('sends the clouds the way the wind of their land blows', () => {
  const cells = Uint8Array.from({ length: COLS * ROWS }, (_, i) => Math.abs(i % COLS - COLS / 2) < 4 ? 2 : 0), middle = (left?: true) => {
    const one = new Alive({ ...stage(), cells }, [{ area: all, slide: 9, left }]); play(one, cells);
    let sum = 0, n = 0; one.out.forEach((c, i) => { if (c === 2) { sum += i % COLS; n++; } }); return sum / n - COLS / 2;
  };
  expect(middle()).toBeGreaterThan(1); expect(middle(true)).toBeLessThan(-1);
});
it('keeps gold and moss out of falling water', () => {
  // Colour 2 is gold of the same material: the water steps over it, and a golden pixel stays as it is.
  const s: Stage = { ...stage(), warm: [false, false, true, false, false] }, one = new Alive(s, [{ area: all, flow: [[30, 0], [30, 40]], over: 0, only: 'cool' }]), gold = (cells: Uint8Array) => cells.reduce((sum, c, i) => sum + (c === 2 ? i : 0), 0);
  const before = gold(s.cells);
  expect(play(one, s.cells).size).toBeGreaterThan(50);
  expect(gold(one.out)).toBe(before);
});
it('never moves a pixel that is kept, that lies outside, or that the board hides', () => {
  for (const life of KINDS) {
    const s = stage(x => x < 40), one = new Alive(s, [{ area: [[0, 0], [12, 0], [12, 40], [0, 40]], keep: true }, { ...life, area: [[0, 0], [60, 0], [60, 30], [0, 30]] } as Life]);
    for (const i of play(one, s.cells)) { expect(i % COLS).toBeGreaterThanOrEqual(12); expect(i % COLS).toBeLessThan(40); expect(i / COLS).toBeLessThan(30); }
  }
});
it('names only materials that the land has, and stays on its painting', () => {
  for (const name of Object.keys(LIVES) as LandName[]) for (const view of ['strip', 'wide'] as const) {
    const { inks, group } = PLACES[name], groups = new Set(inks.split(' ').map(hex => group(parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4), 16))));
    expect(LIVES[name][view].some(life => !('keep' in life)), name).toBe(true);
    for (const life of LIVES[name][view]) {
      if ('only' in life && life.only && !('flow' in life && life.only === 'cool')) expect(groups, `${name} ${view}`).toContain(life.only);
      for (const [x, y] of life.area) { expect(x).toBeGreaterThanOrEqual(-2); expect(y).toBeGreaterThanOrEqual(-6); expect(x).toBeLessThanOrEqual(1082); expect(y).toBeLessThanOrEqual(722); }
    }
  }
});
