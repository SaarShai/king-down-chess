import { statSync } from 'node:fs';
import { expect, it } from 'vitest';
import { KINGS } from '../../rules/engine';
import { details } from './details';
import { kingSizes, layOut } from './Land';
import { landLight, setLight } from './light';
import { landAsked, landOf, LANDS_ON, type LandName, winAsked } from './pick';
import { PLACES } from './places';

const LANDS = Object.keys(PLACES) as LandName[];
const block = (_x: number, _y: number, _w: number, _h: number, _colour: string) => {};

it('stays off until the address asks for a land', () => {
  expect(LANDS_ON).toBe(false);
  expect(landAsked('')).toBeUndefined();
  expect(landAsked('?land=moon')).toBeUndefined();
  expect(landAsked('?land=on')).toBe('rival');
  expect(landAsked('?custom=1&land=frost')).toBe('frost');
});

it('lets the winner take the board unless the address says no', () => {
  expect(winAsked('')).toBe(true);
  expect(winAsked('?land=on')).toBe(true);
  expect(winAsked('?land=on&win=off')).toBe(false);
});

it('gives each of the six kings a land of his own', () => {
  const lands = Object.keys(KINGS).map(king => landOf(king.toLowerCase()));
  expect(new Set(lands).size).toBe(6);
  expect([...lands].sort()).toEqual([...LANDS].sort());
  expect(landOf(undefined)).toBeUndefined();
});

it('keeps each painting at 60 KB or less', () => {
  for (const land of LANDS) for (const { file } of [PLACES[land].strip, PLACES[land].wide]) {
    expect(statSync(`public/ui/lands/${file}.webp`).size, file).toBeLessThanOrEqual(60_000);
  }
});

// The screens as the game lays them out: the open place for the landmark, from the king or the board to the menu or the panel.
const SCREENS = [
  { width: 390, height: 844, phone: true, board: { x: 2, y: 121, side: 386 }, open: [243, 335] },
  { width: 320, height: 568, phone: true, board: { x: 2, y: 62, side: 316 }, open: [182, 268] },
  { width: 820, height: 1180, phone: false, board: { x: 25, y: 86, side: 770 }, open: [440, 710] },
  { width: 1280, height: 800, phone: false, board: { x: 62, y: 60, side: 690 }, open: [752, 985] },
  { width: 1440, height: 900, phone: false, board: { x: 66, y: 36, side: 828 }, open: [894, 1057] },
  { width: 1920, height: 1080, phone: false, board: { x: 286, y: 106, side: 868 }, open: [1154, 1317] },
];
it('puts the landmark in the open place and leaves no empty edge', () => {
  for (const { open, ...screen } of SCREENS) for (const land of LANDS) {
    const art = screen.phone ? PLACES[land].strip : PLACES[land].wide, at = layOut(screen, art), middle = at.x + art.mark * at.w;
    expect(middle, `${land} ${screen.width}`).toBeGreaterThan(open[0]);
    expect(middle, `${land} ${screen.width}`).toBeLessThan(open[1]);
    // One mirror on each side, and one below, fill the rest. Below stays a narrow band.
    expect(at.x - at.w).toBeLessThanOrEqual(0);
    expect(at.x + 2 * at.w).toBeGreaterThanOrEqual(screen.width);
    if (!screen.phone && screen.width > screen.height) expect(at.y + at.h).toBeGreaterThanOrEqual(screen.height * .85);
  }
});

it('draws with at most 32 colours, and each mood changes only parts that the land has', () => {
  for (const land of LANDS) {
    const { inks, group, moods } = PLACES[land], colours = inks.split(' ');
    expect(colours.length).toBeLessThanOrEqual(32);
    const parts = new Set(colours.map(hex => group(parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4), 16))));
    if (PLACES[land].strip.disc) parts.add('disc');
    for (const [mood, change] of Object.entries(moods)) for (const part of Object.keys(change!)) expect(parts, `${land} ${mood}`).toContain(part);
    expect(Object.keys(moods)).toEqual(expect.arrayContaining(['check', 'brink', 'won', 'lost']));
  }
});

it('ends each hidden event by itself within ten seconds', () => {
  for (const land of LANDS) for (const pixel of [false, true]) for (const wide of [false, true]) {
    let t = 0, drawn = 0;
    while (details[land](t, (...a) => { block(...a); drawn++; expect(a[4], land).toMatch(/^#[0-9a-f]{6}$/); }, wide, pixel)) t += .08;
    expect(t).toBeLessThan(10);
    expect(drawn).toBeGreaterThan(20);
  }
});

it('leaves the evening alone for the Earth king, and changes the light for the others', () => {
  setLight(PLACES.frost.light);
  expect(landLight.uLand.value).toBe(1);
  expect(landLight.uLandPale.value).toEqual(PLACES.frost.light!.pale);
  setLight(PLACES.earth.light);
  expect(landLight.uLand.value).toBe(0);
});

it('gives the King opposite only heights of whole screen pixels', () => {
  for (const ratio of [.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.625, 2.75, 3, 3.5, 4]) {
    const { full, small, low } = kingSizes(ratio);
    for (const height of [full, small, low]) expect(height * ratio / 112).toBeCloseTo(Math.round(height * ratio / 112), 6);
    expect(full).toBeGreaterThan(70); expect(full).toBeLessThan(130);
    expect(small).toBeLessThanOrEqual(90); expect(low).toBe(small || full);
  }
  expect(kingSizes(1)).toEqual({ full: 112, small: 0, low: 112 }); // this screen has no smaller one
  expect(kingSizes(2)).toEqual({ full: 112, small: 56, low: 56 });
});
