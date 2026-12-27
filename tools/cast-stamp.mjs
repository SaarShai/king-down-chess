// cast-stamp.mjs <folder>   The figures of the approved Firewall film -> sheets/painted: the stamp of the King who plays it (the clip `stamp` of king-spirit and king-shadow),
// and the enemy Paladin beside the fire, who turns his face from the heat (the clip `heat` of paladin).
// <folder> holds firewall.json (its `people`: grid, and time, width, height and foot of every drawing) and king-spirit.webp, king-shadow.webp, paladin.webp: colour numbers of
// the figure's own sheet as grey, one dot inside each box. A row with a time alone is his standing drawing. The Shadow King has no painted sheet yet: his is today's with this clip in it.
// The game asks for these sheets only with the switch of cast/painted.ts. After a new bake of one of these sheets (or cast-whole.mjs), run this again.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { lay, pack, unpack } from './cast-sheets.mjs';

const folder = process.argv[2], { people } = JSON.parse(readFileSync(join(folder, 'firewall.json'), 'utf8')), at = file => fileURLToPath(new URL(`../src/render/pixel/cast/sheets/${file}`, import.meta.url));
/** A sheet has room for so much. Two are nearly full. The Shadow King leaves out every second drawing before the knee is up and after the stamp, the Paladin on his way there and back. */
const SLOW = { 'king-shadow': ([time]) => time < -300 || time > 350, paladin: ([time]) => time > 270 && time < 430 || time > 640 };
for (const [{ bank, file, grid: [wide, tall], strip: all }, act] of [[people.spirit, 'stamp'], [people.shadow, 'stamp'], [people.foe, 'heat']]) {
  const own = at(`painted/${bank}.png`), sheet = unpack(readFileSync(existsSync(own) ? own : at(`${bank}.png`))), { data } = sheet, { data: dots, info } = await sharp(join(folder, file)).raw().toBuffer({ resolveWithObject: true });
  const made = data.cells.map(([x, y, w, h, pivot, below = 0]) => ({ w, h, pivot, below, numbers: Uint8Array.from({ length: w * h }, (_, i) => sheet.numbers[(y + (i / w | 0)) * sheet.w + x + i % w]) }));
  const across = info.width / wide; let n = -1;
  const strip = all.map(row => row.length > 1 ? [...row, ++n] : row).filter((row, i) => !SLOW[bank]?.(row) || row.length === 1 || i % 2 === 0);
  const frames = strip.map(([time, w, h, footX, footY, k], i) => {
    const ms = i + 1 < strip.length ? strip[i + 1][0] - time : 40; if (w === undefined) return [data.rest, 0, 0, ms];
    const left = k % across * wide + 1, top = (k / across | 0) * tall + 1;
    const numbers = Uint8Array.from({ length: w * h }, (_, d) => { const p = ((top + (d / w | 0)) * info.width + left + d % w) * info.channels; return info.channels > 3 && !dots[p + 3] ? 0 : dots[p]; });
    if (numbers.some(v => v >= data.codes)) throw new Error(`${bank}: a number without a colour`);
    made.push({ w, h, pivot: footX, below: h - footY, numbers }); return [made.length - 1, 0, 0, ms];
  });
  const clips = { ...data.clips, [act]: { loop: false, frames } }, used = new Map(), keep = i => used.get(i) ?? (used.set(i, used.size), used.get(i));
  const next = Object.fromEntries(Object.entries(clips).map(([name, clip]) => [name, { ...clip, frames: clip.frames.map(([i, ...more]) => [keep(i), ...more]) }])), rest = keep(data.rest), order = [...used.keys()].map(i => made[i]);
  // His sole is on the stone at 0 of the film: the fire comes out of it.
  const out = lay(order, Object.values(next).flatMap(clip => clip.frames.map(f => f[0]))), png = pack({ numbers: out.numbers, w: out.w, h: out.h, data: { ...data, cells: out.cells, clips: next, rest, marks: { ...data.marks, ...act === 'stamp' && { stamp: { plant: [-strip[0][0]] } } } } });
  writeFileSync(own, png); console.log(bank, (png.length / 1024).toFixed(1), 'KB,', out.cells.length, 'drawings,', frames.length, 'in', act);
}
