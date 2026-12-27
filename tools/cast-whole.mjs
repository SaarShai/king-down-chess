// cast-whole.mjs   The Spirit King whole: src/render/pixel/cast/sheets/king-spirit.png -> sheets/painted/king-spirit.png.
// Today's drawings let him dissolve from below into loose dots. On a board he then hangs over his shade as half a man while he is picked
// up, and after a card or on his way only his head is there. A sign of the game says otherwise: who is picked up, or in check, is whole.
// Here every such drawing keeps what it has, down to the first row of loose dots. Below it comes the same row of a whole drawing of his,
// with the feet on the same line, laid where the dots that are left fit best. Where only his head was left, a whole drawing of the same movement stands in its place.
// No new drawing, no other time and no other way: only `stand`, `ready`, `check`, `step` and `power` change. The game asks for this sheet
// only with the switch of cast/painted.ts. After a new bake of his sheet, run this again.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { lay, pack, unpack } from './cast-sheets.mjs';

const at = file => fileURLToPath(new URL(`../src/render/pixel/cast/sheets/${file}`, import.meta.url)), today = unpack(readFileSync(at('king-spirit.png'))), { data } = today;
/** A row begins to dissolve when so many of its dots have no neighbour to the left or right. */
const LOOSE = 5;
/** A drawing by its rows, each dot counted from the foot: `rows.get(up)` is a Map of `x` to its colour number. */
const read = i => { const [cx, cy, w, h, pivot, below = 0] = data.cells[i], rows = new Map(); for (let j = 0; j < h; j++) { const row = new Map(); for (let x = 0; x < w; x++) { const n = today.numbers[(cy + j) * today.w + cx + x]; if (n) row.set(x - pivot, n); } rows.set(h - 1 - j - below, row); } return rows; };
const lone = row => [...row.keys()].filter(x => !row.has(x - 1) && !row.has(x + 1)).length;
/** The highest row of loose dots. */
export const dissolves = rows => { const ups = [...rows].filter(([, row]) => lone(row) >= LOOSE).map(([up]) => up); return ups.length ? Math.max(...ups) : undefined; };
/** `short`: so many rows of his straight robe are left out, for a king who crouches with his feet on the ground. */
const shorter = (rows, short) => new Map([...rows].flatMap(([up, row]) => up >= ROBE + short ? [[up - short, row]] : up < ROBE ? [[up, row]] : []));
const ROBE = 14, notes = [];
function fill(i, whole, crouch = false) {
  const rows = read(i), from = dissolves(rows); if (from === undefined) return rows;
  let best; const ups = [...rows.keys()].filter(up => up <= from + 5);
  for (let short = 0; short <= (crouch ? 16 : 0); short++) { const other = shorter(read(whole), short); for (let dx = -6; dx <= 6; dx++) {
    let same = 0, all = 0; for (const up of ups) for (const [x, n] of rows.get(up)) { all++; same += Number(other.get(up)?.get(x - dx) === n); }
    if (!best || same / all > best.fit) best = { fit: same / all, dx, short, other };
  } }
  for (const up of [...rows.keys()]) if (up <= from) rows.delete(up);
  for (const [up, row] of best.other) if (up <= from) rows.set(up, new Map([...row].map(([x, n]) => [x + best.dx, n])));
  notes.push(`${i}: ${Math.round(best.fit * 100)}% ${best.dx}${best.short ? ` -${best.short}` : ''}`); return rows;
}
const made = [], seen = new Map();
const keep = rows => {
  const ups = [...rows].filter(([, row]) => row.size).map(([up]) => up), xs = ups.flatMap(up => [...rows.get(up).keys()]), l = Math.min(...xs), w = Math.max(...xs) - l + 1, top = Math.max(...ups), low = Math.min(...ups), h = top - low + 1, numbers = new Uint8Array(w * h);
  for (const up of ups) for (const [x, n] of rows.get(up)) numbers[(top - up) * w + x - l] = n;
  const key = `${w} ${l} ${low} ${Buffer.from(numbers).toString('latin1')}`; let n = seen.get(key); if (n === undefined) { seen.set(key, n = made.length); made.push({ w, h, pivot: -l, below: -low, numbers }); } return n;
};
const FOLDED = data.rest, RAISED = 110, cell = (clip, n) => data.clips[clip].frames[n][0], ready = n => fill(cell('ready', n), FOLDED);
/** Only his head is left in these: a whole drawing in the same movement, by its place in its clip. */
const INSTEAD = {
  step: n => n > 3 && n < 13 ? fill(cell('step', n < 9 ? 3 : 13), FOLDED) : undefined,
  power: n => n === 8 || n > 22 && n < 26 ? fill(cell('power', n), RAISED) : n > 2 && n < 8 ? ready([3, 6, 7, 8, 9][n - 3]) : n > 25 && n < 30 ? ready([9, 10, 12, 12][n - 26]) : undefined,
};
const clips = Object.fromEntries(Object.entries(data.clips).map(([name, clip]) => {
  const whole = ['stand', 'ready', 'check', 'step', 'power'].includes(name);
  return [name, { ...clip, ...whole && { whole }, frames: clip.frames.map(([i, ...more], n) => [keep(whole ? INSTEAD[name]?.(n) ?? fill(i, FOLDED, name === 'check') : read(i)), ...more]) }];
}));
const rest = keep(read(data.rest)), { numbers, w, h, cells } = lay(made, Object.values(clips).flatMap(c => c.frames.map(f => f[0])));
const file = pack({ numbers, w, h, data: { ...data, rest, cells, clips } }); writeFileSync(at('painted/king-spirit.png'), file);
console.log('king-spirit', (file.length / 1024).toFixed(1), 'KB,', cells.length, 'drawings |', [...new Set(notes)].join(', '));
