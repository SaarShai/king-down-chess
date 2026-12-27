import sharp from 'sharp';
import { expect, test } from 'vitest';
import { EARTH_ACROSS, earthFrame } from './earth-turn';
import { KingTurn } from './king-turn';

test('Earth has distinct, opaque-edged drawings and lands on the original painting', async () => {
  const path = 'public/ui/lands/kings/mud/';
  const { data, info } = await sharp(path + 'turn.webp').ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const rest = await sharp(path + 'loom-rest.webp').ensureAlpha().raw().toBuffer();
  const w = 200, h = 210, row = w * 4;
  expect(info.width).toBe(EARTH_ACROSS * w);
  expect(info.height).toBe(Math.ceil(55 / EARTH_ACROSS) * h);
  const pictures = new Set<string>();
  for (let i = 0; i < 55; i++) {
    const drawing = Buffer.alloc(row * h);
    for (let y = 0; y < h; y++) {
      const at = ((Math.floor(i / EARTH_ACROSS) * h + y) * info.width + i % EARTH_ACROSS * w) * 4;
      data.copy(drawing, row * y, at, at + row);
    }
    if (!i) expect(drawing.equals(rest)).toBe(true);
    expect(drawing.some((value, at) => at % 4 === 3 && value !== 0 && value !== 255)).toBe(false);
    pictures.add(drawing.toString('latin1'));
  }
  expect(pictures.size).toBe(55);
});

test('every full turn moves both ways at 60 Hz and comes to rest from any point in the breath', () => {
  const turn = new KingTurn(false);
  turn.set(true, 0);
  const rise = (ms: number) => earthFrame(0, true, turn.at(ms));
  expect(Array.from({ length: 31 }, (_, i) => rise(i * 1000 / 60))).toEqual(Array.from({ length: 31 }, (_, i) => i));
  expect([500, 1300, 2100, 2900].map(rise)).toEqual([30, 54, 30, 54]);
  const breath = Array.from({ length: 96 }, (_, n) => rise(500 + Math.round(n * 1000 / 60)));
  for (let n = 0; n < breath.length; n += 2) {
    expect(breath[n]).toBe(breath[n + 1]);
    expect(Math.abs(breath[n] - breath[(n + 2) % breath.length])).toBe(1);
  }
  for (let from = 30; from <= 54; from++) {
    const back = new KingTurn(true);
    back.set(false, 0);
    const cells = Array.from({ length: 31 }, (_, i) => earthFrame(from, false, back.at(i * 1000 / 60)));
    expect(cells[0]).toBe(from);
    expect(cells.at(-1)).toBe(0);
    expect(new Set(cells).size).toBeGreaterThanOrEqual(24);
    expect(cells.every((cell, i) => !i || cell < cells[i - 1])).toBe(true);
  }
});

test('a tap during the rise turns him back at that pose and meets the shortened light deadline', () => {
  for (let ms = 1; ms < 360; ms++) {
    const turn = new KingTurn(false);
    turn.set(true, 0);
    const cell = earthFrame(0, true, turn.at(ms));
    turn.set(false, ms);
    expect(earthFrame(cell, false, turn.at(ms))).toBe(cell);
    expect(earthFrame(cell, false, turn.at(400))).toBe(0);
  }
});
