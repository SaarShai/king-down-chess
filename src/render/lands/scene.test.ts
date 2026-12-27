import { statSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { LandName } from './pick';
import { PLACES } from './places';
import { layTiles, moveLife, SIZE, type TileName } from './scene';
import { SCENES, SCENE_LIVES } from './scenes';

const LANDS = Object.keys(SCENES) as LandName[], TILES = Object.keys(SIZE) as TileName[];

it('keeps each drawing small, and one balcony for each king', () => {
  for (const land of LANDS) {
    for (const tile of TILES) expect(statSync(`public/ui/lands/pixel/${land}-${tile}.webp`).size, `${land} ${tile}`).toBeLessThanOrEqual(60_000);
    expect(statSync(`public/ui/lands/pixel/seat-${land}.webp`).size, land).toBeLessThanOrEqual(12_000);
  }
});

/** Only the paintings have these. The drawn castle in the sky keeps the colours of its stone in every mood, and the drawn tree has no dead wood. */
const PAINTED = ['sky rock', 'spirit dead'];

it('names a part of the land for every colour, and a mood changes only parts that are drawn', () => {
  for (const land of LANDS) {
    const { inks, parts } = SCENES[land]!, colours = inks.split(' '), own = new Set(parts.split(' '));
    expect(new Set(colours).size, land).toBe(colours.length);
    expect(parts.split(' ').length, land).toBe(colours.length);
    expect(colours.length, land).toBeLessThanOrEqual(56);
    for (const [mood, change] of Object.entries(PLACES[land].moods)) for (const part of Object.keys(change!)) if (part !== 'disc' && !PAINTED.includes(`${land} ${part}`)) expect(own, `${land} ${mood}`).toContain(part);
  }
});

// The screens in blocks of the scenery (the shown size divided by the size of one block).
const SCREENS = [
  { cols: 260, rows: 563, board: { x: 1, y: 89, side: 257 } }, { cols: 240, rows: 427, board: { x: 1, y: 52, side: 237 } },
  { cols: 390, rows: 844, board: { x: 2, y: 133, side: 386 } }, { cols: 718, rows: 937, board: { x: 22, y: 60, side: 674 } },
  { cols: 820, rows: 1180, board: { x: 25, y: 86, side: 770 } }, { cols: 1280, rows: 800, board: { x: 62, y: 60, side: 690 } },
  { cols: 1920, rows: 1080, board: { x: 286, y: 106, side: 868 } }, { cols: 2560, rows: 1440, board: { x: 480, y: 120, side: 1200 } }, { cols: 844, rows: 390, board: { x: 200, y: 10, side: 360 } },
];
it('leaves no gap between the drawings on any screen', () => {
  for (const land of LANDS) for (const room of SCREENS) {
    const laid = layTiles(room, SCENES[land]!), [first] = laid, foot = first.y + SIZE[first.tile][1];
    expect(first.tile).toBe(room.cols < 600 ? 'main' : 'wide');
    const row = laid.filter(l => l.tile === 'side' || l === first).map(l => [l.x, l.x + SIZE[l.tile][0]]).sort((a, b) => a[0] - b[0]);
    let reach = 0; for (const [from, to] of row) { expect(from, `${land} ${room.cols}`).toBeLessThanOrEqual(reach); reach = Math.max(reach, to); }
    expect(reach, `${land} ${room.cols}`).toBeGreaterThanOrEqual(room.cols);
    for (const tile of ['up', 'down'] as const) {
      const band = laid.filter(l => l.tile === tile).map(l => l.x).sort((a, b) => a - b);
      if (tile === 'up' ? first.y <= 0 : foot >= room.rows) continue;
      expect(band[0], `${land} ${room.cols} ${tile}`).toBeLessThanOrEqual(0);
      band.slice(1).forEach((x, i) => expect(x - band[i]).toBe(SIZE[tile][0]));
      expect(band.at(-1)! + SIZE[tile][0]).toBeGreaterThanOrEqual(room.cols);
    }
  }
});

it('starts the land in front right below the landmark, over rows that are only ground', () => {
  for (const land of LANDS) {
    const scene = SCENES[land]!, [first, ...rest] = layTiles(SCREENS[5], scene), foot = first.y + SIZE[first.tile][1], fronts = rest.filter(l => l.tile === 'down');
    expect(scene.cut, land).toBeGreaterThan(0);
    expect(scene.lift, land).toBeGreaterThanOrEqual(scene.cut);
    expect(scene.lift, land).toBeLessThan(40);
    expect(fronts.length, land).toBeGreaterThan(0);
    for (const front of fronts) expect(front.y, land).toBe(foot - scene.lift);
  }
});

it('keeps what moves inside its own drawing', () => {
  for (const land of LANDS) for (const [tile, lives] of Object.entries(SCENE_LIVES[land] ?? {})) for (const life of lives) for (const [x, y] of life.area) {
    const [w, h] = SIZE[tile as TileName]; expect(x, `${land} ${tile}`).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(w); expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(h);
  }
  const moved = moveLife({ area: [[1, 2]], slide: 9 }, 10, 20, 540);
  expect(moved.area).toEqual([[549, 22]]);
});
