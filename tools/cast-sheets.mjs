// cast-sheets.mjs <folder with out-<name>/> [name ...]   A drawn figure's movements -> one picture in the game.
// Reads out-<name>/<name>.json, <name>-index.png and the two <name>-<army>.webp, checks them, and writes
// src/render/pixel/cast/sheets/<name>.png: colour numbers as grey (1 byte for each pixel), with the cells, times,
// moments and the colours of both armies in the picture's own text (`cast`). One file, so the two can never be of different ages.
// A figure that fails a check is not written. A new figure is only its folder: no code names it.
// What his blow does to the other one comes from tools/cast-bursts.png (cast-bursts.py), as the clip `burst`: its cells count
// from the foot of the one who is hit, and marks.burst.from is its start before (-) the contact. A folder with its own `burst` keeps it.
//
// cast-sheets.mjs --painted <folder>   Painted movements (28 to 40 drawings with their own times) -> sheets/painted/<figure>.png.
// <folder> holds one folder for each movement: movement.json and white/*.png, black/*.png, one pixel for each dot, clear or full.
//   { "figure": "queen", "act": "attack", "looks": "right", "contact": 470, "end": 1390,
//     "drawings": [{ "file": "01.png", "at": 0, "x": 0, "y": 0, "foot": [22, 66] }, ...] }
// `at` is the start in ms. `x` is the way of the foot along his look, 76 for one square, `y` its height over the ground. `foot` is
// the point of the drawing that stands there: its column, and the first row under the soles. Drawings that look to the left say so.
// The game owns the time to the contact (the Queen: 340 ms). A longer wind-up is hurried up to the drawing that is farthest back, so the held
// pose keeps its time. In the last drawing of that pose he leaves the ground: up, down and across the board he leaps from there.
// The effect of the old blow (the clip `burst`) goes away with it; "burst": true keeps it.
// An army may be missing: then every colour changes as in today's sheet, or the tool names the colour that it cannot change.
// The new sheet is today's one with these movements in the place of the old ones; the old drawings that nobody needs stay out.
// All movements of a figure must be in <folder> together. The game reads the file only with the switch of cast/painted.ts.
// cast-sheets.mjs --painted <folder> --onto   The same, on the painted sheet that is there already: its other painted movements stay.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync, inflateSync } from 'node:zlib';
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
  // The movements are packed too (zTXt). The loader reads both kinds.
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('zTXt', Buffer.concat([Buffer.from('cast\0\0'), squeeze(Buffer.from(JSON.stringify(data)))])),
    chunk('IDAT', squeeze(rows)), chunk('IEND', Buffer.alloc(0))]);
}

/** The other way round: the sheet of a file that `pack` wrote. */
export function unpack(file) {
  let w, h, data; const body = [];
  for (let at = 8; at < file.length;) {
    const size = file.readUInt32BE(at), type = file.toString('latin1', at + 4, at + 8), part = file.subarray(at + 8, at + 8 + size); at += size + 12;
    if (type === 'IHDR') { w = part.readUInt32BE(0); h = part.readUInt32BE(4); } else if (type === 'tEXt') data = JSON.parse(part.toString('utf8', 5)); else if (type === 'zTXt') data = JSON.parse(inflateSync(part.subarray(6)).toString('utf8')); else if (type === 'IDAT') body.push(part);
  }
  const rows = inflateSync(Buffer.concat(body)), numbers = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) numbers.set(rows.subarray(y * (w + 1) + 1, (y + 1) * (w + 1)), y * w);
  return { numbers, w, h, data };
}

/** The acts that end on the floor. */
const FLOOR = new Set(['fall', 'faint', 'lose']);
/** `attack-2` and `fall-archer` are other ways of the same act. */
const kindOf = act => act.split('-')[0];
const SQUARE = 76, SLOW = 45;
/** A painted fall begins with the light of a blow. Who gives himself up, or falls in a story that was written for the fall of today (meetings.json), keeps that one as the clip `leave`. */
const LEAVES = new Set(['paladin', 'bishop', 'archer', 'maester', 'guard']);
/** The lightest of some ways to pack the same bytes. */
const squeeze = bytes => [5, 6, 7, 8, 9].flatMap(memLevel => [0, 1].map(strategy => deflateSync(bytes, { level: 9, memLevel, strategy }))).sort((a, b) => a.length - b.length)[0];
/** Above this a sheet is near the limit: then every width near the best one is tried too. */
const HEAVY = 70 * 1024;
/** The drawings on one picture. No dot changes, only the places: like drawings lie side by side in the order of the acts, because a packer finds again
 * what it saw a short time ago. Of some widths the lightest picture is taken; 2048 is the height that every graphics chip can hold. */
export function lay(made, order) {
  const blocks = new Map(), own = made.map(c => { const key = `${c.w} ${Buffer.from(c.numbers).toString('latin1')}`; let b = blocks.get(key); if (!b) blocks.set(key, b = { ...c, n: blocks.size }); return b; });
  const acts = [...new Set([...order, ...made.keys()])].map(i => own[i]), tall = [...new Set(own)].sort((a, b) => b.h - a.h), widest = Math.max(...made.map(c => c.w)); let best;
  // Each next one is the drawing that has the most in common with the last two: pieces of six dots in a row.
  const bits = b => { const all = new Set(); for (let j = 0; j < b.h; j++) for (let i = 0; i + 6 <= b.w; i++) { let v = 0; for (let k = 0; k < 6; k++) v = v * 37 + b.numbers[j * b.w + i + k] | 0; if (v) all.add(v); } return all; };
  const left = new Map([...new Set(acts)].map(b => [b, bits(b)])), alike = [], common = (a, b) => { let n = 0; for (const v of a) if (b.has(v)) n++; return n; }; let last = [];
  while (left.size) { let next, most = -1; for (const [b, own] of left) { const n = last.reduce((sum, l, i) => sum + common(own, l) / (i + 1), 0) / (own.size + 200); if (n > most) { most = n; next = b; } } alike.push(next); last = [left.get(next), ...last].slice(0, 2); left.delete(next); }
  const lie = (list, wide) => {
    const w = Math.max(wide, widest), at = []; let x = 0, y = 0, high = 0;
    for (const b of list) { if (x + b.w > w) { x = 0; y += high; high = 0; } at[b.n] = [x, y]; x += b.w; high = Math.max(high, b.h); }
    const h = y + high; if (h > 2048 && wide < 1024) return;
    const numbers = new Uint8Array(w * h), rows = Buffer.alloc((w + 1) * h); for (const b of list) for (let j = 0; j < b.h; j++) numbers.set(b.numbers.subarray(j * b.w, (j + 1) * b.w), (at[b.n][1] + j) * w + at[b.n][0]);
    for (let j = 0; j < h; j++) rows.set(numbers.subarray(j * w, j * w + w), j * (w + 1) + 1);
    const size = deflateSync(rows, { level: 9, memLevel: 5, strategy: 1 }).length; if (!best || size < best.size) best = { size, numbers, w, h, at, list };
  };
  for (const list of [[...new Set(acts)], alike, tall]) for (const wide of [256, 320, 384, 448, 512, 576, 640, 768, 1024]) lie(list, wide);
  if (best.size > HEAVY) { const { list, w } = best; for (let wide = w - 60; wide <= w + 60; wide += 3) lie(list, wide); }
  const { numbers, w, h } = best;
  return { numbers, w, h, cells: made.map((c, i) => [...best.at[own[i].n], c.w, c.h, c.pivot, ...c.below ? [c.below] : []]) };
}
/** Today's sheet with painted movements in it. `movements`: movement.json, and `draw(army, file)`: { data, w, h } or undefined. */
export async function paintMovements(today, movements) {
  const base = today.data, notes = [], white = [...base.colours.white], black = [...base.colours.black], clips = { ...base.clips }, marks = { ...base.marks }, made = [], seen = new Map();
  let fx = base.fx;
  const hex = ({ data }, p) => { if (data[p + 3] % 255) throw new Error('a half clear pixel'); return data[p + 3] ? '#' + Buffer.from(data.subarray(p, p + 3)).toString('hex') : ''; };
  const pairs = new Map(white.map((c, i) => [`${c} ${black[i]}`, i]).filter(([, i]) => i).reverse());
  const code = (w, b) => { const key = `${w} ${b}`; let n = pairs.get(key); if (n === undefined) { n = white.push(w) - 1; black.push(b); pairs.set(key, n); } return n; };
  /** The colour of the other army, when only one army is painted. */
  const other = (own, from, to) => { const all = new Set(own.flatMap((c, i) => i && c === from ? [to[i]] : [])); if (all.size !== 1) throw new Error(`${from} has ${all.size} colours in the other army: give the drawings of both`); return [...all][0]; };
  /** One drawing, cut to its own size: as numbers, and where the foot is in it. */
  const keep = (numbers, w, h, pivot, below) => {
    let l = w, r = -1, t = h, b = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (numbers[y * w + x]) { l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y); }
    if (r < 0) throw new Error('an empty drawing');
    const cell = { w: r - l + 1, h: b - t + 1, pivot: pivot - l, below: below - (h - 1 - b) }; cell.numbers = new Uint8Array(cell.w * cell.h);
    for (let y = 0; y < cell.h; y++) cell.numbers.set(numbers.subarray((t + y) * w + l, (t + y) * w + r + 1), y * cell.w);
    const key = `${cell.w} ${cell.pivot} ${cell.below} ${Buffer.from(cell.numbers).toString('latin1')}`; let n = seen.get(key);
    if (n === undefined) { seen.set(key, n = made.length); made.push(cell); }
    return n;
  };
  const old = i => { const [x, y, w, h, pivot, below = 0] = base.cells[i], numbers = new Uint8Array(w * h); for (let j = 0; j < h; j++) numbers.set(today.numbers.subarray((y + j) * today.w + x, (y + j) * today.w + x + w), j * w); return keep(numbers, w, h, pivot, below); };
  const rest = old(base.rest);
  /** The standing figure turned round: who stands with the back to the way (`turns`) begins and ends a walk with it. */
  const about = () => { const { w, h, pivot, below, numbers } = made[rest], other = numbers.map((_, p) => numbers[p - p % w + w - 1 - p % w]); return keep(other, w, h, w - pivot, below); };
  // What only the painters and the checks read stays out of the sheet (`note`, `from`, `parts`, ...).
  for (const { act, looks = 'right', contact, end, medal, effects = false, burst = false, drawings, draw, figure, note, from, sha256, shade, drawn_in, film_looks, filmed, parts, loop: again, shadowAt, then: next_, after, effect_of: of, squares = 1, square, away, off, still, ...rules } of movements) {
    if (!base.clips[act]) notes.push(`${act} is a new movement: the game must ask for it`);
    const turn = looks === 'left', frames = [];
    for (const [i, { file, at, x = 0, y = 0, foot }] of drawings.entries()) {
      const next = drawings[i + 1]?.at ?? end, art = { white: await draw('white', file), black: await draw('black', file) }, one = art.white ?? art.black;
      if (!one) throw new Error(`${act}: no drawing ${file}`);
      if (i === 0 && at !== 0 || !(next > at)) throw new Error(`${act}: ${file} has no time`);
      if (art.white && art.black && (art.white.w !== art.black.w || art.white.h !== art.black.h)) throw new Error(`${act}: ${file} has two sizes`);
      const { w, h } = one, numbers = new Uint8Array(w * h);
      for (let p = 0; p < w * h; p++) {
        const a = art.white && hex(art.white, p * 4), b = art.black && hex(art.black, p * 4); if (!(a ?? b)) { if (a !== b && art.white && art.black) throw new Error(`${act}: ${file} has another outline in Black`); continue; }
        if (a === '' || b === '') throw new Error(`${act}: ${file} has another outline in Black`);
        const q = p % w, to = turn ? p - q + w - 1 - q : p;
        numbers[to] = code(a ?? other(black, b, white), b ?? other(white, a, black));
      }
      frames.push([keep(numbers, w, h, turn ? w - foot[0] : foot[0], h - foot[1]), x, y, Math.round((next - at) * 1e4) / 1e4]);
    }
    const strikes = kindOf(act) === 'attack' && !of, starts = drawings.map(d => d.at), far = frames.at(-1)[1];
    // A movement begins and ends with the figure of today, or he jumps there.
    // A fall that begins with the blow itself (`contact` 0): before it he stands in the drawing of today.
    const struck = !of && act === 'fall' && contact === 0, stands = rules.turns ? about() : rest;
    if (rules.turns && !(rules.turns[0] < rules.arrive && rules.turns[1] >= rules.arrive && rules.turns.every(t => starts.includes(t)))) throw new Error(`${act}: turns ${rules.turns} do not lie round the way`);
    if (!of && !after && !struck && frames[0][0] !== stands) throw new Error(`${act}: the first drawing is not the standing figure of today`);
    if (!of && !next_ && !FLOOR.has(kindOf(act)) && frames.at(-1)[0] !== stands) throw new Error(`${act}: the last drawing is not the standing figure of today`);
    if (strikes && !starts.includes(contact)) throw new Error(`the contact ${contact} is on no drawing`);
    if (strikes && far && far !== SQUARE * squares) throw new Error(`${act} ends ${far} dots away and not on its square (${SQUARE * squares})`);
    const long = frames.filter(([, x], i) => i && i < frames.length - 1 && frames[i][3] > SLOW && x !== frames[i - 1][1]).length;
    if (long) notes.push(`${act}: ${long} drawings are longer than ${SLOW} ms while he goes`);
    if (medal !== undefined && !(medal >= (contact ?? 0) && medal <= end)) throw new Error(`${act}: the medal leaves at ${medal}, outside of the movement`);
    if (struck && LEAVES.has(figure) && base.clips.fall && !base.clips.fall.painted) { clips.leave = base.clips.fall; marks.leave = base.marks.fall; }
    clips[act] = { loop: false, ...of ? { effect: true } : { painted: true }, ...medal !== undefined && { medal }, frames };
    const walks = !of && /^(step|leap)$/.test(kindOf(act));
    marks[act] = { ...!of && strikes ? { contact: [contact] } : walks ? { squares } : marks[act], ...rules, ...of && { of }, ...next_ && { then: next_ }, ...after && { after } }; // the times, the way and the layer that the player needs
    // Nothing of the old fall: its moments (`cut`, `plant`, `ground`) and its side belong to the old drawings.
    if (struck) { const { ground, shadow, ...own } = rules; marks[act] = { contact, ...own, ...!own.back && { from: 'front' }, ...shadow && { shadow } }; }
    if (act === 'attack' && !burst) { delete clips.burst; delete marks.burst; } // the effect of the old blow is not in the painted one
    fx = effects ? [...new Set([...fx, act])] : fx.filter(k => k !== act);
  }
  if (white.length > 255) throw new Error('too many colours');
  for (const [name, clip] of Object.entries(clips)) if (Object.values(base.clips).includes(clip)) clips[name] = { ...clip, frames: clip.frames.map(([cell, ...more]) => [old(cell), ...more]) };
  const { numbers, w, h, cells } = lay(made, Object.values(clips).flatMap(c => c.frames.map(f => f[0])));
  return { numbers, w, h, notes, data: { ...base, rest, codes: white.length, fx, cells, clips, marks, colours: { white, black } } };
}
/** The movements in a folder, by figure. */
export function readMovements(from) {
  const all = new Map();
  for (const name of readdirSync(from).sort()) {
    const folder = join(from, name), file = join(folder, 'movement.json'); if (!existsSync(file)) continue;
    const movement = JSON.parse(readFileSync(file, 'utf8')), draw = async (army, art) => { const at = join(folder, army, art); return existsSync(at) ? raw(at) : undefined; };
    if (!NAMES.includes(movement.figure) && !/^fx-/.test(movement.figure)) throw new Error(`${name}: no figure ${movement.figure}`);
    all.set(movement.figure, [...all.get(movement.figure) ?? [], { ...movement, draw }]);
  }
  return all;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url) && process.argv[2] === '--painted') {
  if (!process.argv[3]) { console.error('usage: cast-sheets.mjs --painted <folder with a folder for each movement>'); process.exit(2); }
  mkdirSync(join(OUT, 'painted'), { recursive: true });
  for (const [figure, movements] of readMovements(process.argv[3])) try {
    // `fx-lift`: a sheet of effects alone, for a card that any figure can use. It has no figure of today: one clear dot.
    const fx = /^fx-/.test(figure), today = fx ? Buffer.alloc(0) : readFileSync(join(OUT, process.argv[4] === '--onto' && existsSync(join(OUT, 'painted', `${figure}.png`)) ? 'painted' : '', `${figure}.png`)), empty = { numbers: Uint8Array.of(1), w: 1, h: 1, data: { mirror: false, rest: 0, codes: 1, fx: [], cells: [[0, 0, 1, 1, 0]], clips: {}, marks: {}, colours: { white: ['', '#000000'], black: ['', '#000000'] } } };
    const made = await paintMovements(fx ? empty : unpack(today), movements), file = pack(made);
    if (file.length > MOST) made.notes.push(`${Math.round(file.length / 1024)} KB, more than 75`);
    writeFileSync(join(OUT, 'painted', `${figure}.png`), file);
    console.log(figure, 'ok', (file.length / 1024).toFixed(1), 'KB, before', (today.length / 1024).toFixed(1), 'KB,', movements.map(m => `${m.act} ${m.drawings.length} drawings ${m.end} ms${m.contact === undefined ? '' : ` contact ${m.contact}`}`).join(', '), made.notes.length ? '| ' + made.notes.join(', ') : '');
  } catch (error) { process.exitCode = 1; console.log(figure, 'REFUSED:', error.message); }
} else if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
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
