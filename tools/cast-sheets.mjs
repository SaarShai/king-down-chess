// cast-sheets.mjs <folder with out-<name>/> [name ...]   A drawn figure's movements -> one picture in the game.
// Reads out-<name>/<name>.json, <name>-index.png and the two <name>-<army>.webp, checks them, and writes
// src/render/pixel/cast/sheets/<name>.png: colour numbers as grey (1 byte for each pixel), with the cells, times,
// moments and the colours of both armies in the picture's own text (`cast`). One file, so the two can never be of different ages.
// A figure that fails a check is not written. A new figure is only its folder: no code names it.
// What his blow does to the other one comes from tools/cast-bursts.png (cast-bursts.py), as the clip `burst`: its cells count
// from the foot of the one who is hit, and marks.burst.from is its start before (-) the contact. A folder with its own `burst` keeps it.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import sharp from 'sharp';

const ROOT = fileURLToPath(new URL('..', import.meta.url)), OUT = join(ROOT, 'src/render/pixel/cast/sheets');
export const NAMES = ['pawn', 'knight', 'bishop', 'rook', 'queen', 'guard', 'archer', 'maester', 'ogre', 'beast', 'paladin',
  'king-shadow', 'king-frost', 'king-flame', 'king-stratus', 'king-mud', 'king-spirit'];
const FOLDER = { beast: 'out2' };
/** The moments of the two figures that were made before the sheets had a field for them (their clip files name the same frames). */
const MARKS = { beast: { attack: { contact: [333, 1033, 1700] } }, paladin: { attack: { contact: [390] } } };
const MOST = 75 * 1024, ARMIES = ['white', 'black'];

const raw = async file => { const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { data, w: info.width, h: info.height }; };
const atlas = JSON.parse(readFileSync(join(ROOT, 'src/render/pixel/atlas.json'), 'utf8'));
const bursts = JSON.parse(readFileSync(join(ROOT, 'tools/cast-bursts.json'), 'utf8'));
let approved, burstArt;

/** The sheet with the effect of his blow under it. The colours are the same in both armies. */
async function addBurst(name, sheet) {
  const burst = bursts.bursts[name]; if (!burst || sheet.data.clips.burst) return sheet;
  burstArt ??= await raw(join(ROOT, 'tools/cast-bursts.png'));
  const { data } = sheet, { white, black } = data.colours, own = new Map(), at = burst.frames.map(([cell]) => bursts.cells[cell]);
  const code = colour => { let n = own.get(colour); if (n === undefined) { n = white.findIndex((c, i) => i && c === colour && black[i] === colour); if (n < 0) { n = white.push(colour) - 1; black.push(colour); } own.set(colour, n); } return n; };
  let x = 0, y = sheet.h, tall = 0; const places = at.map(([, , w, h]) => { if (x + w > sheet.w) { x = 0; y += tall; tall = 0; } const place = [x, y]; x += w; tall = Math.max(tall, h); return place; });
  const numbers = new Uint8Array(sheet.w * (y + tall)); numbers.set(sheet.numbers);
  at.forEach(([sx, sy, w, h], k) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const p = ((sy + j) * burstArt.w + sx + i) * 4; if (burstArt.data[p + 3]) numbers[(places[k][1] + j) * sheet.w + places[k][0] + i] = code('#' + burstArt.data.subarray(p, p + 3).toString('hex')); } });
  data.clips.burst = { loop: false, frames: burst.frames.map(([, ms], k) => [data.cells.length + k, 0, 0, ms]) };
  data.cells.push(...at.map(([, , w, h, pivot, below], k) => [...places[k], w, h, pivot, below]));
  data.marks.burst = { from: burst.from }; data.codes = white.length;
  if (data.codes > 255) throw new Error('too many colours');
  return { ...sheet, numbers, h: y + tall };
}

/** Read a made folder. Throws at the first fault; returns the sheet and what the eye should know. */
export async function readFigure(folder, name) {
  const at = file => join(folder, `${name}${file}`), json = JSON.parse(readFileSync(at('.json'), 'utf8')), notes = [];
  const index = await raw(at('-index.png')), { w, h } = index, codes = json.codes.length;
  if (w > 1024) notes.push(`${w} pixels wide`);
  if (json.foot) throw new Error('a foot line other than 0');
  // The picture's palette stores number i as (7i, 13i, 29i): 183 is the inverse of 7 for whole bytes.
  const numbers = new Uint8Array(w * h);
  for (let i = 0; i < numbers.length; i++) {
    const [r, g, b] = index.data.subarray(i * 4, i * 4 + 3), n = numbers[i] = r * 183 & 255;
    if (n >= codes || (n * 13 & 255) !== g || (n * 29 & 255) !== b) throw new Error(`pixel ${i % w},${i / w | 0} has no colour number`);
  }
  const colours = {};
  for (const army of ARMIES) {
    const art = await raw(at(`-${army}.webp`)); if (art.w !== w || art.h !== h) throw new Error(`the ${army} picture has another size`);
    const list = Array(codes).fill('');
    for (let i = 0; i < numbers.length; i++) {
      const p = i * 4, colour = art.data[p + 3] ? '#' + art.data.subarray(p, p + 3).toString('hex') : 'clear';
      if (art.data[p + 3] % 255) throw new Error(`a half clear pixel in ${army}`);
      if (list[numbers[i]] && list[numbers[i]] !== colour) throw new Error(`colour number ${numbers[i]} has two colours in ${army}`);
      list[numbers[i]] = colour;
    }
    if (list[0] !== 'clear') throw new Error('number 0 is not clear');
    colours[army] = list;
  }
  // A number without a colour is a hole in the drawing. The picture shows it as clear, so it becomes number 0.
  const holes = colours.white.flatMap((c, i) => i && c === 'clear' ? [i] : []);
  if (colours.black.some((c, i) => i && (c === 'clear') !== holes.includes(i))) throw new Error('a colour is clear in one army only');
  if (holes.length) { let n = 0; numbers.forEach((v, i) => { if (holes.includes(v)) { numbers[i] = 0; n++; } }); notes.push(`${n} pixels without a colour`); }
  for (const army of ARMIES) colours[army] = colours[army].map(c => c === 'clear' || !c ? '#000000' : c);
  const { cells, clips } = json;
  cells.forEach(([x, y, cw, ch], i) => { if (!(x >= 0 && y >= 0 && cw > 0 && ch > 0 && x + cw <= w && y + ch <= h)) throw new Error(`cell ${i} is outside the picture`); });
  for (const [clip, { frames }] of Object.entries(clips)) if (!frames.length || frames.some(([c, dx, dy, ms]) => !cells[c] || !(ms > 0) || !Number.isFinite(dx + dy))) throw new Error(`a bad frame in ${clip}`);
  if (!clips.stand?.loop) throw new Error('no stand');
  // A king may float a little over his square; nobody walks off it.
  if (clips.stand.frames.some(f => Math.abs(f[1]) > 2 || f[2] < 0 || f[2] > 6)) throw new Error('stand leaves its foot');

  // At rest a figure is the approved drawing, pixel by pixel. Two of them look to the left in the approved picture and to
  // the right here (`mirror`). The foot of a turned drawing can be counted one column off: every cell gets the approved foot.
  approved ??= await raw(join(ROOT, 'src/render/pixel/atlas.webp'));
  const other = (army, mirror, shift, cell = clips.stand.frames[0][0], pairs) => {
    const [ax, ay, aw, ah, ap, ab = 0] = atlas.frames[`${name}-${army}-0`], [cx, cy, cw, ch, cp, cb = 0] = cells[cell]; let n = 0;
    for (let x = -80; x < 80; x++) for (let up = -20; up < 100; up++) {
      const px = (mirror ? -1 - x : x) + ap, py = ah - ab - 1 - up, p = ((ay + py) * approved.w + ax + px) * 4, qx = x + cp + shift, qy = ch - cb - 1 - up;
      const want = px >= 0 && py >= 0 && px < aw && py < ah && approved.data[p + 3] > 127 ? '#' + approved.data.subarray(p, p + 3).toString('hex') : '';
      const q = qx >= 0 && qy >= 0 && qx < cw && qy < ch ? numbers[(cy + qy) * w + cx + qx] : 0;
      if (want !== (q ? colours[army][q] : '')) n++;
      pairs?.push([q, want]);
    }
    return n;
  };
  const best = [[false, 0], [true, 0], [true, 1], [true, -1], [false, 1], [false, -1]].map(([mirror, shift]) => ({ mirror, shift, n: other('white', mirror, shift) })).sort((a, b) => a.n - b.n)[0];
  const { mirror, shift } = best; let rest = clips.stand.frames[0][0];
  if (best.n) {
    // A loop with swinging ends can begin beside the approved drawing. Then another movement starts from it: that cell is
    // the rest, and the loop is turned round so that it begins with its nearest picture.
    const found = Object.values(clips).map(c => c.frames[0][0]).find(c => !other('white', mirror, shift, c));
    if (found !== undefined) {
      const far = clips.stand.frames.map(f => other('white', mirror, shift, f[0])), start = far.indexOf(Math.min(...far));
      clips.stand.frames = [...clips.stand.frames.slice(start), ...clips.stand.frames.slice(0, start)];
      rest = found; notes.push(`stand begins ${far[start]} pixels beside the approved drawing`);
    }
  }
  // The shape is right to the pixel and only a colour is not: then the approved drawing gives the colour of that number.
  // It must give the same one at every pixel, in both armies.
  const inRest = new Set();
  for (const army of ARMIES) {
    const pairs = [], says = new Map(); other(army, mirror, shift, rest, pairs); let clear = true;
    for (const [q, want] of pairs) { if (q) inRest.add(q); if (!q !== !want || q && (says.get(q) ?? want) !== want) clear = false; else if (q) says.set(q, want); }
    const wrong = [...says].filter(([q, want]) => colours[army][q] !== want);
    if (clear && wrong.length) { for (const [q, want] of wrong) colours[army][q] = want; notes.push(`${wrong.length} ${army} colours from the approved drawing`); }
  }
  const left = Math.max(other('white', mirror, shift, rest), other('black', mirror, shift, rest));
  if (left) throw new Error(`the first picture of stand differs from the approved drawing in ${left} pixels`);
  if (shift) { for (const cell of cells) cell[4] += shift; notes.push(`foot moved by ${shift}`); }

  // The painters keep these colour codes for stars, lines and dust: such a clip needs no second star from the game.
  // (A colour that the figure wears at rest is not one of them.)
  const paint = new Set(json.codes.flatMap((code, i) => code >= 73 && code <= 78 && !inRest.has(i) ? [i] : []));
  const painted = cells.map(([x, y, cw, ch]) => { for (let j = y; j < y + ch; j++) for (let i = x; i < x + cw; i++) if (paint.has(numbers[j * w + i])) return true; return false; });
  const fx = Object.entries(clips).filter(([, c]) => c.frames.some(f => painted[f[0]])).map(([k]) => k);
  const marks = { ...MARKS[name], ...json.marks }, starts = clip => clips[clip].frames.map((s => f => { const t = s; s += f[3]; return t; })(0));
  if (clips.attack) {
    const { contact, release } = marks.attack ?? {};
    if (!contact?.length && release == null) throw new Error('attack has no contact');
    // A contact is the start of its frame, whatever the rounding of the frame times.
    const on = ms => starts('attack').reduce((best, t) => Math.abs(t - ms) < Math.abs(best - ms) ? t : best);
    if (contact) marks.attack = { ...marks.attack, contact: contact.map(ms => { const t = on(ms); if (Math.abs(t - ms) > 20) throw new Error(`contact ${ms} is on no frame`); return Math.round(t * 10) / 10; }) };
  }
  for (const clip of ['step', 'leap']) if (clips[clip] && !(clips[clip].frames.at(-1)[1] > 60)) throw new Error(`${clip} ends at ${clips[clip].frames.at(-1)[1]}`);
  for (const clip of ['ready', 'attack', 'hit', 'fall']) if (!clips[clip]) notes.push(`no ${clip}`);
  if (!clips.step && !clips.leap) notes.push('no step');
  return { numbers, w, h, notes, data: { mirror, rest, codes, fx, cells, clips: Object.fromEntries(Object.entries(clips).map(([k, { loop, frames }]) => [k, { loop, frames: frames.map(f => f.slice(0, 4)) }])), marks, colours } };
}

const chunk = (type, body) => { const head = Buffer.alloc(8), tail = Buffer.alloc(4); head.writeUInt32BE(body.length); head.write(type, 4, 'latin1'); tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body]))); return Buffer.concat([head, body, tail]); };
export function pack({ numbers, w, h, data }) {
  const head = Buffer.alloc(13), rows = Buffer.alloc((w + 1) * h);
  head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head.set([8, 0, 0, 0, 0], 8); // 8 bit grey
  for (let y = 0; y < h; y++) rows.set(numbers.subarray(y * w, y * w + w), y * (w + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('tEXt', Buffer.from('cast\0' + JSON.stringify(data), 'latin1')),
    chunk('IDAT', deflateSync(rows, { level: 9, memLevel: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [from, ...only] = process.argv.slice(2); let bad = 0, sum = 0;
  if (!from) { console.error('usage: cast-sheets.mjs <folder with out-<name>/> [name ...]'); process.exit(2); }
  mkdirSync(OUT, { recursive: true });
  for (const name of only.length ? only : NAMES) {
    const folder = join(from, FOLDER[name] ?? `out-${name}`); if (!NAMES.includes(name)) { console.log(name, 'UNKNOWN NAME'); bad++; continue; }
    if (!existsSync(join(folder, `${name}.json`))) { if (only.length) { console.log(name, 'NOT MADE YET'); bad++; } continue; }
    try {
      const figure = await addBurst(name, await readFigure(folder, name)), file = pack(figure), size = readFileSync(join(folder, `${name}-index.png`)).length;
      if (size > MOST) figure.notes.push(`${Math.round(size / 1024)} KB, more than 75`);
      writeFileSync(join(OUT, `${name}.png`), file); sum += file.length;
      console.log(name, 'ok', Math.round(file.length / 1024) + ' KB', `${figure.w}x${figure.h}`, 'contact', figure.data.marks.attack?.contact?.join(' ') ?? '-', 'effects', figure.data.fx.join(' ') || '-', figure.notes.length ? '| ' + figure.notes.join(', ') : '');
    } catch (error) { bad++; console.log(name, 'REFUSED:', error.message); }
  }
  console.log(Math.round(sum / 1024), 'KB'); process.exitCode = bad ? 1 : 0;
}
