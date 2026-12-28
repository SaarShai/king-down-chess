// node tools/cast-four.mjs <folder> [bank ...]
// The four other Firewall stamps. Each movement.json names the indexed drawings and their foot points.
// Keep this strip beside the king. Some king sheets already exceed the painted sheet limit on their own.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { lay, pack, unpack } from './cast-sheets.mjs';

const [, , folder, ...only] = process.argv;
const sheets = fileURLToPath(new URL('../src/render/pixel/cast/sheets/', import.meta.url));
const banks = ['king-frost', 'king-flame', 'king-stratus', 'king-mud'];
mkdirSync(join(sheets, 'stamp'), { recursive: true });
for (const name of only.length ? only : banks) {
  if (!banks.includes(name)) throw new Error('Unknown stamp');
  const source = join(folder, name);
  const { figure, drawings, contact, end, footX } = JSON.parse(readFileSync(join(source, 'movement.json'), 'utf8'));
  const { data, w: width, numbers } = unpack(readFileSync(join(sheets, name + '.png')));
  const [x, y, w, h, pivot] = data.cells[data.rest];
  const made = [{ w, h, pivot, numbers: Uint8Array.from({ length: w * h }, (_, i) => numbers[(y + Math.floor(i / w)) * width + x + i % w]) }];
  const frames = [];
  if (figure !== name || drawings.length < 28 || drawings.length > 36 || drawings[0].at !== 0 ||
      !drawings.some(d => d.at === contact && d.file) || !Number.isInteger(footX)) throw new Error(name + ': check the clock and heel');
  for (const [i, { at, file, foot }] of drawings.entries()) {
    const ms = (drawings[i + 1]?.at ?? end) - at;
    if (!Number.isInteger(ms) || ms <= 0 || !file !== (i === 0 || i === drawings.length - 1)) throw new Error(name + ': check drawing ' + i);
    if (!file) { frames.push([0, 0, 0, ms]); continue; }
    const { data: dots, info } = await sharp(join(source, file)).raw().toBuffer({ resolveWithObject: true });
    const { width: w, height: h } = info;
    const numbers = Uint8Array.from({ length: w * h }, (_, i) => dots[i * info.channels]);
    if (numbers.some(n => n >= data.codes) || foot[1] !== h || !numbers.subarray(-w).some(Boolean)) throw new Error(name + ': bad colour or ground line ' + i);
    if (at === contact && !numbers.subarray(-w)[foot[0] + footX]) throw new Error(name + ': light misses the heel');
    made.push({ w, h, pivot: foot[0], numbers });
    frames.push([made.length - 1, 0, 0, ms]);
  }
  const out = lay(made, frames.map(f => f[0]));
  const png = pack({ ...out, data: { mirror: data.mirror, rest: 0, colours: data.colours, codes: data.codes, fx: [], cells: out.cells,
    clips: { stamp: { frames, loop: false } }, marks: { stamp: { plant: [contact], footX } } } });
  if (png.length >= 75 * 1024 || out.h > 1024) throw new Error(name + ': too large');
  writeFileSync(join(sheets, 'stamp', name + '.png'), png);
  console.log(name, frames.length, 'drawings, contact at', contact, 'of', end, 'ms,', png.length, 'bytes');
}
