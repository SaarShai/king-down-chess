import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { expect, test } from 'vitest';
import { loadDrawing } from './gold';

test('the light holds at the greatest confirmed drawing, then the keys come at 30 Hz', () => {
  let frame = 0;
  expect([0, .024, 1 / 36, .5, .5, .25, .9, 1].map(f => frame = loadDrawing(frame, f))).toEqual([0, 0, 1, 18, 18, 18, 32, 35]);
  expect([0, 32, 34, 298, 300, 1000].map(t => loadDrawing(frame, 1, t))).toEqual([36, 36, 37, 44, 45, 45]);
});

test.each([
  ['light', 718, 937, 46],
  ['phone/hall/light', 585, 1266, 37],
  ['a/cloud', 718, 383, 100],
  ['dust', 290, 400, 100],
  ['phone/a/cloud', 585, 354, 100],
  ['phone/hall/dust', 180, 240, 100],
] as const)('%s has a whole, seekable drawing at each instant', async (path, w, h, count) => {
  const read = (name: string) => sharp(readFileSync(new URL(`../../../../public/ui/lands/home/${path}-${name}.webp`, import.meta.url))).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const map = await read('map'), ink = await read('ink');
  expect(map.info).toMatchObject({ width: w, height: h, channels: 3 });
  let changed = 0;
  for (let offset = 0; offset < map.data.length; offset += 3) {
    const first = map.data.readUInt16LE(offset) * count * 3, last = first + (count - 1) * 3;
    if (last + 3 > ink.data.length) throw new Error('Missing colour');
    if (count === 100 && ink.data.readUIntLE(first, 3) !== ink.data.readUIntLE(last, 3)) throw new Error('Visible seam');
    if (ink.data.readUIntLE(first, 3) !== ink.data.readUIntLE(first + Math.floor(count / 2) * 3, 3)) changed++;
  }
  expect(changed).toBeGreaterThan(500);
});
