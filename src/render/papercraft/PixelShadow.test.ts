import { existsSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { arm } from '../pixel/cast/arm';
import { Film } from '../pixel/cast/films';
import { castArt, castNames } from '../pixel/cast/load';
import { pitch, type Cell } from './PixelGrid';
import type { PixelInk } from './PixelInk';
import { PixelShadow } from './PixelShadow';

function sheet(name: string) {
  const painted = new URL(`../pixel/cast/sheets/painted/${name}.png`, import.meta.url);
  const source = existsSync(painted) ? painted : new URL(`../pixel/cast/sheets/${name}.png`, import.meta.url);
  return castArt(new Uint8Array(readFileSync(source)));
}
const pawn = await sheet('pawn');

function dots(shadow: PixelShadow, opacity = 1) {
  const pixels = new Map<string, number>();
  shadow.paint({ block(x: number, y: number, w: number, _h: number, _colour: string, alpha: number) {
    for (let i = x; i < x + w; i++) {
      const key = `${i},${y}`;
      if (pixels.has(key)) throw new Error(`twice at ${key}`);
      pixels.set(key, alpha);
    }
  } } as PixelInk, opacity);
  return pixels;
}

it('uses both soles and the point of the Shadow King’s sword, with lighter steps toward the tip of the cast', async () => {
  const king = await sheet('king-shadow'), shadow = new PixelShadow();
  const cell = king.sheet.cells[king.sheet.rest], [x,y,w,h,pivot] = cell;
  shadow.project(king, cell, 1, 1, 0);
  const ink = dots(shadow);
  const sole = Array.from({length: w}, (_, i) => i).filter(i => king.numbers[(y + h - 1) * king.width + x + i]);
  expect(sole.at(-1)! - pivot).toBeGreaterThan(15);
  for (const i of sole) expect(ink.get(`${i - pivot},-1`)).toBeGreaterThan(.9);
  expect(new Set(ink.values()).size).toBeGreaterThanOrEqual(3);
  expect(Math.min(...ink.values())).toBeLessThan(.4);
});

it('fits every standing pose in the batch with the feet planted in either direction', async () => {
  const names = castNames(), shadow = new PixelShadow();
  expect(names).toContain('king-spirit');
  for (const name of names) {
    const art = await sheet(name), cell = art.sheet.cells[art.sheet.rest];
    const [x,y,w,h,pivot,below = 0] = cell;
    for (const side of [1, -1]) {
      shadow.project(art, cell, side, 1, 0);
      const ink = dots(shadow);
      expect(shadow.runs.length).toBeLessThanOrEqual(128);
      expect(Math.max(shadow.edge(-1), shadow.edge(1))).toBeLessThan(pitch / 2);
      for (let i = 0; i < w; i++) {
        if (!art.numbers[(y + h - below - 1) * art.width + x + i]) continue;
        const at = Math.floor((i - pivot + .5) * side);
        expect(ink.get(`${at},-1`), name).toBeGreaterThan(.9);
      }
    }
  }
});

it('keeps both Rook boots during a long punch and leaves the arm its own strip', async () => {
  const art = await sheet('film/rook'), shadow = new PixelShadow();
  const film = new Film(art.sheet, { by: 'rook', taken: 'pawn', side: 1 });
  const data = film.arm!;
  const { x, y, w, h, n } = arm(data, name => {
    const [x,y,w,h] = art.sheet.cells[data.cells[name]], n = new Uint8Array(w * h);
    for (let i = 0; i < h; i++) {
      const start = (y + i) * art.width + x;
      n.set(art.numbers.subarray(start, start + w), i * w);
    }
    return { w, h, n };
  }, 477, 291);
  for (const side of [1, -1]) {
    shadow.project({ numbers: n, width: w }, [0, 0, w, h, -x, y + h], side, 1, 0);
    const contacts = shadow.runs.filter(([,up,,value]) => up === -1 && value === 5);
    expect(contacts).toHaveLength(2);
    expect(contacts.some(([x,,width]) => x < -21 || x + width > 21)).toBe(true);
    expect(shadow.edge(side)).toBeGreaterThan(21);
    expect(shadow.edge(side)).toBeLessThan(pitch / 2);
  }
});

it('mirrors the pose about the pivot but always casts toward the lower left', () => {
  const shadow = new PixelShadow(), cell: Cell = [0, 0, 17, 60, 8];
  const a = new Uint8ClampedArray(17 * 60);
  a.fill(255, 5, 11); a[59 * 17 + 14] = 255;
  const mask = { w: 17, h: 60, a };
  for (const side of [1, -1]) {
    shadow.project(mask, cell, side, 1, 0);
    const ink = dots(shadow);
    expect(ink.get(side > 0 ? '6,-1' : '-7,-1')).toBeGreaterThan(.9);
    const far = shadow.runs.filter(([,y]) => y < -7);
    expect(far.length).toBeGreaterThan(0);
    expect(far.every(([x,,w]) => x+w < 0)).toBe(true);
  }
});

it('follows a painted idle and a stride, reuses a held drawing and returns to the same print', () => {
  const { cells, rest, clips } = pawn.sheet, shadow = new PixelShadow();
  shadow.project(pawn, cells[rest], 1, 1, 0);
  const standing = dots(shadow), first = shadow.runs[0];
  shadow.project(pawn, cells[rest], 1, 1, 0);
  expect(shadow.runs[0]).toBe(first);
  for (const clip of [clips.idle, clips.step]) {
    const [frame] = clip.frames[Math.floor(clip.frames.length / 2)];
    shadow.project(pawn, cells[frame], 1, 1, 0);
    expect(dots(shadow)).not.toEqual(standing);
  }
  shadow.project(pawn, cells[rest], 1, 1, 0);
  expect(dots(shadow)).toEqual(standing);
});

it('leaves the boots on a lift, fades with the figure and keeps the near lip clear', () => {
  const cell = pawn.sheet.cells[pawn.sheet.rest], shadow = new PixelShadow();
  shadow.project(pawn, cell, 1, 1, 0, 0, 5);
  expect(Math.min(...shadow.runs.map(([,y]) => y))).toBeGreaterThanOrEqual(-5);
  shadow.project(pawn, cell, 1, 1, 10, 0, 5);
  const lifted = dots(shadow), faded = dots(shadow, .4);
  expect(lifted.size).toBeGreaterThan(0);
  expect(Math.max(...lifted.values())).toBeLessThan(.65);
  for (const [key, alpha] of lifted) expect(faded.get(key)).toBeCloseTo(alpha * .4);
});

it('has the same outline on the indexed sheet and a still alpha mask, without reading a canvas', () => {
  const shadow = new PixelShadow(), cell = pawn.sheet.cells[pawn.sheet.rest];
  const [x,y,w,h] = cell, a = new Uint8ClampedArray(w*h);
  for (let i = 0; i < a.length; i++) a[i] = pawn.numbers[(y + Math.floor(i / w)) * pawn.width + x + i % w] ? 255 : 0;
  shadow.project(pawn, cell, 1, 1, 0);
  const ink = dots(shadow);
  shadow.project({w,h,a}, cell, 1, 1, 0);
  expect(dots(shadow)).toEqual(ink);
});
