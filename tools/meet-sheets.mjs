// meet-sheets.mjs <folder with out-<name>/, out-meet/ and meetings.json>   The meetings of two characters -> the game.
// Writes, in the format of cast-sheets.mjs (whose sheets must be there first):
//   src/render/pixel/cast/sheets/meet/<name>.png   the drawings that a meeting needs and the character's own sheet does not have
//   src/render/pixel/cast/sheets/meet/props.png    what somebody loses: one clip for each thing, twelve turns of 30 degrees
//   src/render/pixel/cast/meetings.json            who meets whom and how, without the words for the team
// Where a clip comes from: out-meet/<name>-own, then the character's own sheet (then it is not written again), then out-meet/<name>.
// A clip that a meeting asks for and nobody has is a fault, and nothing is written.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import sharp from 'sharp';
import { NAMES, pack } from './cast-sheets.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url)), CAST = join(ROOT, 'src/render/pixel/cast'), OUT = join(CAST, 'sheets/meet');
const FOLDER = { beast: 'out2' }, WIDE = 1024;
const base = name => name.startsWith('king') ? 'king' : name;
const json = file => JSON.parse(readFileSync(file, 'utf8'));
const raw = async file => { const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { data, w: info.width, h: info.height }; };

/** The two pictures of a sheet, one for each army. A colour is the pair of what the two show at a pixel. */
async function art(file) {
  const white = await raw(`${file}-white.webp`), black = await raw(`${file}-black.webp`);
  if (white.w !== black.w || white.h !== black.h) throw new Error(`${file}: the two armies have another size`);
  return { w: white.w, h: white.h, pair(x, y) {
    const p = (y * white.w + x) * 4, hex = d => '#' + d.subarray(p, p + 3).toString('hex');
    if (white.data[p + 3] !== black.data[p + 3] || white.data[p + 3] % 255) throw new Error(`${file}: pixel ${x},${y} is not whole in both armies`);
    return white.data[p + 3] ? `${hex(white.data)} ${hex(black.data)}` : '';
  } };
}
class Colours {
  list = [''];
  codes = new Map([['', 0]]);
  code(pair) { let n = this.codes.get(pair); if (n === undefined) { n = this.list.push(pair) - 1; this.codes.set(pair, n); } return n; }
  get armies() { if (this.list.length > 255) throw new Error('too many colours'); const of = i => this.list.map(p => p ? p.split(' ')[i] : '#000000'); return { white: of(0), black: of(1) }; }
}
const sheetData = (cells, clips, colours) => ({ mirror: false, rest: 0, codes: colours.list.length, fx: [], cells, clips, marks: {}, colours: colours.armies });

/** The movements of a sheet that is already in the game. */
function inGame(name) {
  const file = readFileSync(join(CAST, `sheets/${name}.png`)); let sheet, w, h; const packed = [];
  for (let at = 8; at + 12 <= file.length;) {
    const size = file.readUInt32BE(at), type = file.toString('latin1', at + 4, at + 8), body = file.subarray(at + 8, at + 8 + size); at += size + 12;
    if (type === 'IHDR') { w = body.readUInt32BE(0); h = body.readUInt32BE(4); }
    if (type === 'tEXt') sheet = JSON.parse(body.toString('utf8', 5)); if (type === 'zTXt') sheet = JSON.parse(inflateSync(body.subarray(6)).toString('utf8')); if (type === 'IDAT') packed.push(body);
  }
  const rows = inflateSync(Buffer.concat(packed));
  return { sheet, at: (x, y) => rows[y * (w + 1) + 1 + x], w, h };
}

/** Every clip that a meeting can ask of a character. */
export function asked(meetings, name) {
  const all = new Set(['see', 'hit', 'nod', 'bow', 'stand', 'fall']), me = base(name), own = meetings.figures[me];
  for (const clip of [own.brace?.clip, own.after?.clip]) if (clip) all.add(clip);
  for (const { attacker, victim, stories = [] } of meetings.pairs) for (const { beats, friend = [] } of stories) {
    for (const b of beats) if (b.do === 'clip' && (b.who === 'a' ? attacker : victim) === me) all.add(b.clip);
    if (me === 'king') for (const [, list] of friend) for (const b of list) if (b.do === 'clip') all.add(b.clip);
  }
  return all;
}

async function figure(from, name, meetings) {
  const parts = {}, game = inGame(name), maker = json(join(from, FOLDER[name] ?? `out-${name}`, `${name}.json`)), notes = [];
  for (const [key, file] of [['own', `${name}-own`], ['base', name]]) {
    const at = join(from, 'out-meet', file); if (existsSync(`${at}.json`)) parts[key] = { data: json(`${at}.json`), art: await art(at), key };
    if (parts[key]?.data.foot) throw new Error(`${file}: a foot line other than 0`);
  }
  const wanted = asked(meetings, name), has = (part, clip) => !!parts[part]?.data.clips[clip];
  if (has('own', 'fall-bare')) for (const clip of ['fall-bare', 'hit-bare']) wanted.add(clip);
  const source = new Map();
  for (const clip of wanted) {
    const part = has('own', clip) ? 'own' : game.sheet.clips[clip] ? '' : has('base', clip) ? 'base' : undefined;
    if (part === undefined) throw new Error(`nobody has the clip ${clip}`);
    if (part) source.set(clip, parts[part]);
  }
  // The copy tool may have moved the foot of the maker's drawings by a column. His other drawings go with them.
  const shift = game.sheet.cells[0][4] - maker.cells[0][4]; if (Math.abs(shift) > 1) throw new Error(`the foot is ${shift} columns off`);
  if (shift) notes.push(`foot moved by ${shift}`);
  // In the approved drawings, and so in out-meet/<name>, these two look to the left. Here everybody looks to the right.
  const turned = part => part.key === 'base' && game.sheet.mirror;
  const colours = new Colours(), cells = [], kept = new Map(), clips = {};
  const take = (part, i) => {
    const [x, y, w, h, pivot, below = 0] = part.data.cells[i], flip = turned(part), numbers = new Uint8Array(w * h);
    if (x < 0 || y < 0 || x + w > part.art.w || y + h > part.art.h) throw new Error(`cell ${i} is outside the picture`);
    for (let j = 0; j < h; j++) for (let k = 0; k < w; k++) numbers[j * w + (flip ? w - 1 - k : k)] = colours.code(part.art.pair(x + k, y + j));
    const cell = { w, h, pivot: flip ? w - pivot : pivot + (part.key === 'own' ? shift : 0), below, numbers }, key = `${w} ${cell.pivot} ${below} ${numbers}`;
    if (!kept.has(key)) kept.set(key, cells.push(cell) - 1);
    return kept.get(key);
  };
  for (const [clip, part] of source) {
    const { loop, frames } = part.data.clips[clip];
    if (!frames.length || frames.some(([i, x, y, ms]) => !part.data.cells[i] || !(ms > 0) || !Number.isFinite(x + y))) throw new Error(`a bad frame in ${clip}`);
    clips[clip] = { loop: !!loop, frames: frames.map(([i, x, y, ms]) => [take(part, i), turned(part) ? -x || 0 : x, y, ms]) };
  }
  // What a figure wears here and never in his own sheet: a wrong colour would show the moment he changes over.
  const { white, black } = game.sheet.colours, known = new Set(white.map((c, i) => `${c} ${black[i]}`)), other = colours.list.filter(p => p && !known.has(p));
  if (other.length) notes.push(`colours that his own sheet does not have: ${other.join(', ')}`);
  // `nod` and `bow` begin as he stands. Then his foot is on the same column in both sheets.
  const [rx, ry, rw, rh, rp, rb = 0] = game.sheet.cells[game.sheet.rest], stood = (x, up) => { const px = x + rp, py = rh - rb - 1 - up; return px >= 0 && py >= 0 && px < rw && py < rh && !!game.at(rx + px, ry + py); };
  for (const clip of ['nod', 'bow']) {
    if (!clips[clip]) continue; const c = cells[clips[clip].frames[0][0]];
    const off = by => { let n = 0; for (let x = -70; x < 70; x++) for (let up = 0; up < 90; up++) { const px = x + by + c.pivot, py = c.h - c.below - 1 - up; if (stood(x, up) !== (px >= 0 && py >= 0 && px < c.w && py < c.h && !!c.numbers[py * c.w + px])) n++; } return n; };
    const [left, here, right] = [-1, 0, 1].map(off); if (here > left || here > right) throw new Error(`${clip} begins a column beside his foot`);
    if (here > 60) notes.push(`${clip} begins ${here} pixels beside his rest`);
  }
  return { notes, clips, ...place(cells), colours };
}
/** The cells in rows, the highest first, in the width that gives the smallest picture. */
function place(cells) {
  const order = cells.map((_, i) => i).sort((a, b) => cells[b].h - cells[a].h || cells[b].w - cells[a].w), widest = Math.max(...cells.map(c => c.w));
  const lay = wide => { let x = 0, y = 0, high = 0; const at = []; for (const i of order) { const { w, h } = cells[i]; if (x + w > wide) { x = 0; y += high; high = 0; } at[i] = [x, y]; x += w; high = Math.max(high, h); } return { wide, high: y + high, at }; };
  let best; for (let wide = Math.max(widest, 256); wide <= WIDE; wide += 8) { const one = lay(wide); if (!best || one.wide * one.high < best.wide * best.high) best = one; }
  const { wide: w, high: h, at } = best, numbers = new Uint8Array(w * h);
  cells.forEach((c, i) => { for (let j = 0; j < c.h; j++) numbers.set(c.numbers.subarray(j * c.w, (j + 1) * c.w), (at[i][1] + j) * w + at[i][0]); });
  return { w, h, numbers, cells: cells.map((c, i) => [...at[i], c.w, c.h, c.pivot, c.below]) };
}
async function props(from) {
  const { things } = json(join(from, 'out-meet/props.json')), picture = await art(join(from, 'out-meet/props')), { w, h } = picture, colours = new Colours(), numbers = new Uint8Array(w * h), cells = [], clips = {};
  for (const [name, thing] of Object.entries(things)) {
    if (thing.cells.length !== 12) throw new Error(`${name} has ${thing.cells.length} turns`);
    clips[name] = { loop: false, frames: thing.cells.map(cell => {
      const [x, y, cw, ch] = cell; if (x < 0 || y < 0 || x + cw > w || y + ch > h) throw new Error(`a turn of ${name} is outside the picture`);
      for (let j = y; j < y + ch; j++) for (let i = x; i < x + cw; i++) numbers[j * w + i] = colours.code(picture.pair(i, j));
      return [cells.push(cell) - 1, 0, 0, 1];
    }) };
  }
  return { w, h, numbers, cells, clips, colours, notes: [] };
}

/** What the game adds to a story: the Beast gets up from the grave through his own bow, not in one picture. */
const MORE = { 'beast paladin': { end: 1565, beats: [{ who: 'a', do: 'move', at: 1329, x: -21, ms: 1 }, { who: 'a', do: 'clip', at: 1330, clip: 'bow', from: 766 }] } };
/** What the game reads. The words, and what only the films need, stay with the team. */
export function data(meetings, things) {
  const some = object => Object.fromEntries(Object.entries(object).filter(([, v]) => v !== undefined && v !== null)), without = (o, ...keys) => o && Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
  const story = (p, { ...s }) => { const more = MORE[`${p.attacker} ${p.victim}`]; if (more) { s.end = more.end; s.beats = [...s.beats, ...more.beats]; } return some({ id: `${p.attacker} ${p.victim}`, ...Object.fromEntries(['before', 'attack', 'silent', 'rule', 'nothing', 'last', 'leaves', 'hold', 'end'].map(k => [k, s[k]])), friend: s.friend?.flatMap(([, beats]) => beats), beats: s.beats }); };
  return {
    push: { at: meetings.push.at, ms: meetings.push.ms },
    things: Object.fromEntries(Object.entries(things).map(([name, { at }]) => [name, at])),
    figures: Object.fromEntries(Object.entries(meetings.figures).map(([name, { brace, after }]) => [name, some({ brace: without(brace, 'how'), after: without(after, 'how') })])),
    grammar: meetings.grammar,
    pairs: Object.fromEntries(meetings.pairs.filter(p => p.kind !== 'never').map(p => [`${p.attacker} ${p.victim}`, some({ kind: p.kind, blow: p.blow, weight: p.weight, prop: p.prop, propBy: p.propBy, leaves: p.attackerLeaves, only: p.only, blowByKing: p.blowByKing, propByKing: p.propByKing, stories: p.stories?.map(s => story(p, s)) })])),
  };
}
/** One line for each pair and each cell of the grammar, so that a change shows. */
const lines = (value, deep) => deep && value && typeof value === 'object' && !Array.isArray(value) ? `{\n${Object.entries(value).map(([k, v]) => `${JSON.stringify(k)}:${lines(v, deep - 1)}`).join(',\n')}\n}` : JSON.stringify(value);

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [from] = process.argv.slice(2); if (!from) { console.error('usage: meet-sheets.mjs <folder with out-meet/ and meetings.json>'); process.exit(2); }
  const meetings = json(join(from, 'meetings.json')), files = new Map(); let bad = 0, sum = 0;
  for (const name of [...NAMES, 'props']) try {
    const made = name === 'props' ? await props(from) : await figure(from, name, meetings), file = pack({ ...made, data: sheetData(made.cells, made.clips, made.colours) });
    files.set(name, file); sum += file.length;
    console.log(name, 'ok', (file.length / 1024).toFixed(1) + ' KB', `${made.w}x${made.h}`, `${made.cells.length} cells`, `${made.colours.list.length} colours`, Object.keys(made.clips).join(' '), made.notes.length ? '| ' + made.notes.join(' | ') : '');
  } catch (error) { bad++; console.log(name, 'REFUSED:', error.message); }
  if (bad) { console.log(`${bad} faults, nothing written`); process.exit(1); }
  mkdirSync(OUT, { recursive: true });
  for (const [name, file] of files) writeFileSync(join(OUT, `${name}.png`), file);
  const text = lines(data(meetings, json(join(from, 'out-meet/props.json')).things), 2) + '\n'; writeFileSync(join(CAST, 'meetings.json'), text);
  console.log(`${(sum / 1024).toFixed(0)} KB, meetings.json ${(text.length / 1024).toFixed(0)} KB`);
}
