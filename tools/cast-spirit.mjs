// node tools/cast-spirit.mjs <movement folder for king-spirit> after cast-stamp.mjs.
// The glove and the robe strike together. Use the same open robe on the 13 standing drawings in both sets.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { lay, pack, unpack } from './cast-sheets.mjs';

const source = process.argv[2], at = file => fileURLToPath(new URL('../src/render/pixel/cast/sheets/' + file + 'king-spirit.png', import.meta.url));
const { figure, drawings, contact, end, footX } = JSON.parse(readFileSync(join(source, 'movement.json'), 'utf8'));
if (figure !== 'king-spirit' || drawings.length < 28 || drawings.length > 36 || contact !== 510 ||
    !drawings.some(d => d.at === contact && d.file) || !Number.isInteger(footX)) throw new Error('Check the Spirit clock');
const read = async (name, codes) => {
  const { data, info: { channels, width: w, height: h } } = await sharp(join(source, name)).raw().toBuffer({ resolveWithObject: true });
  const numbers = Uint8Array.from({ length: w * h }, (_, i) => data[i * channels]);
  if (numbers.some(n => n >= codes)) throw new Error(name + ': unknown colour');
  return { w, h, numbers };
};
const output = [];
for (const folder of ['', 'painted/']) {
  const { data, numbers, w, h } = unpack(readFileSync(at(folder)));
  // The two standing frames used in win and power have separate art in the painted set.
  // Match its repeated rest there without changing the shared win and power cells.
  const stand = data.clips.stand.frames;
  if (stand.length !== 14 || stand[0][0] !== data.rest) throw new Error('Check the standing cycle');
  for (const [n, frame] of stand.slice(0, -1).entries()) {
    const pose = await read('stand/' + String(n).padStart(2, '0') + '.png', data.codes);
    if (n === 9 || n === 10) frame[0] = data.rest;
    const [x, y, width, height] = data.cells[frame[0]];
    if (width !== pose.w || height !== pose.h) throw new Error('Standing pose changed size');
    for (let j = 0; j < height; j++) {
      const line = pose.numbers.subarray(j * width, (j + 1) * width), start = (y + j) * w + x;
      if (n && frame[0] === data.rest && line.some((dot, k) => numbers[start + k] !== dot)) throw new Error('Inconsistent rest');
      numbers.set(line, start);
    }
  }
  if (!folder) { output.push(pack({ data, numbers, w, h })); continue; }
  // Drop the former stamp and only its unshared cells. Preserve all other clips and marks.
  const used = new Map(), made = [], keep = index => {
    if (used.has(index)) return used.get(index);
    const [x, y, width, height, pivot, below] = data.cells[index];
    used.set(index, made.length);
    made.push({ w: width, h: height, pivot, below, numbers: Uint8Array.from({ length: width * height }, (_, n) => numbers[(y + Math.floor(n / width)) * w + x + n % width]) });
    return used.get(index);
  };
  const rest = keep(data.rest);
  for (const [key, clip] of Object.entries(data.clips)) if (key !== 'stamp') for (const f of clip.frames) f[0] = keep(f[0]);
  const frames = [];
  for (const [i, { at, file, foot }] of drawings.entries()) {
    const ms = (drawings[i + 1]?.at ?? end) - at;
    if (!Number.isInteger(ms) || ms <= 0 || !file !== (i === 0 || i === drawings.length - 1)) throw new Error('Check drawing ' + i);
    if (!file) { frames.push([rest, 0, 0, ms]); continue; }
    const pose = await read(file, data.codes);
    if (foot[1] !== pose.h || at === contact && !pose.numbers.subarray(-pose.w)[foot[0] + footX]) throw new Error('Check glove at ' + i);
    frames.push([made.push({ ...pose, pivot: foot[0] }) - 1, 0, 0, ms]);
  }
  data.clips.stamp = { loop: false, frames };
  data.marks.stamp = { plant: [contact], footX };
  const out = lay(made, Object.values(data.clips).flatMap(clip => clip.frames.map(f => f[0])));
  output.push(pack({ ...out, data: { ...data, rest, cells: out.cells } }));
}
if (output.some(png => png.length >= 75 * 1024)) throw new Error('Spirit sheets too heavy');
for (const [i, folder] of ['', 'painted/'].entries()) {
  writeFileSync(at(folder), output[i]);
  console.log(folder + figure, output[i].length, 'bytes');
}
