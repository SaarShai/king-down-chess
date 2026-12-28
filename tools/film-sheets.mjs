// film-sheets.mjs <folder of the packed movements> <folder of the promotion> <folder of the Paladin's second way>   One approved film -> one picture in the game: sheets/film/<film>.png.
// A film is one act of two figures on one clock (src/render/pixel/cast/films.ts plays it): the one who captures, the one who is captured, and what
// flies. All of it stands in one file, so a blow never meets a fall that is not its own, and a file that is lost or late leaves the movement of today.
// Every movement is a folder with movement.json and white/*.png, black/*.png, one pixel for each dot (cast-sheets.mjs says how). No drawing and no time
// is changed here. The times and the ways that the player needs go along with each clip.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { pack } from './cast-sheets.mjs';

// Or: film-sheets.mjs --rows <rows.json> <folder under sheets/> [film ...]   The rows are written as in FILMS, with whole paths.
const rows = process.argv[2] === '--rows' ? process.argv[3] : undefined, OUT = fileURLToPath(new URL(`../src/render/pixel/cast/sheets/${rows ? process.argv[4] : 'film'}/`, import.meta.url)), MOST = 75 * 1024;
const [from, rise, second, ...only] = rows ? ['/', '/', '/', ...process.argv.slice(5)] : process.argv.slice(2); if (!from || !rise || !second) { console.error('usage: film-sheets.mjs <packed movements> <promotion> <second way of the Paladin> [film ...]'); process.exit(2); }
/** Which folders make a film. `more` is what the player has to know and the folder does not say: `there`, when he stands on the square. `leap`: [from, to], in
 * which he comes beside the one he hits when he does not stand there; `leave`, `enter`: where one capture of a chain goes over into the next one. */
const FILMS = rows ? JSON.parse(readFileSync(rows, 'utf8')) : {
  paladin: { a: ['paladin/attack', { there: 1175, medal: 1175, leap: [290, 390] }] },
  // His second way: he levers the other one into the air. One file for each of the two who were drawn with it: one file for both is over the limit.
  'paladin-2': { a: [join(second, 'attack'), { there: 1614, leap: [532, 633] }], 'fall-pawn': [join(second, 'fall-pawn')] },
  'paladin-2-rook': { a: [join(second, 'attack'), { there: 1614, leap: [532, 633] }], 'fall-rook': [join(second, 'fall-rook')], thing: [join(second, 'rook-crown'), { front: 0 }] },
  'paladin-rise': { a: [join(second, 'rise'), { there: 739 }] },
  bishop: { a: ['classic/bishop-attack', { there: 980 }], 'fall-pawn': ['classic/pawn-fall-bishop'] },
  pawn: { a: ['classic/pawn-attack', { there: 974 }], 'fall-pawn': ['classic/pawn-fall-pawn'] },
  knight: { a: ['classic/knight-attack', { there: 1433 }], 'fall-pawn': ['classic/pawn-fall-knight'] },
  rook: { a: ['classic/rook-attack', { there: 819, leap: [14, 201] }], 'fall-pawn': ['classic/pawn-fall-rook'], arm: 'classic/rook-arm' },
  'rook-scoop': { a: ['classic/rook-attack-2', { there: 972 }], 'fall-pawn': ['classic/pawn-fall-rook-2'] },
  // The petals fall on the square of the Pawn, from 34 ms after her touch. Her way to him goes with the drawing.
  'queen-rose': { a: ['queen/attack-2', { there: 966, course: [[0, 0], [296, .1], [313, .2], [330, .37], [347, .58], [364, .79], [380, 1]], held: true }], 'fall-pawn': ['queen/attack-2-pawn'], thing: ['queen/attack-2-petals', { start: 34 }] },
  beast: { a: ['beast-maester/beast-attack', { there: 852, leap: [379, 500] }], 'fall-pawn': ['beast-maester/victims/pawn-fall-beast', { start: -500 }] },
  'beast-2': { a: ['beast-maester/beast-attack-2', { there: 676, leap: [175, 280] }], 'fall-maester': ['beast-maester/victims/maester-fall-beast', { start: -280 }] },
  // The crown lies behind him until 434 ms, then before him. Without a crown the time in which he shakes it off is left out.
  'beast-3': { a: ['beast-maester/beast-attack-3', { there: 606, leap: [131, 265], skip: [748, 1070] }], 'fall-rook': ['beast-maester/victims/rook-fall-beast', { start: -265 }], thing: ['beast-maester/victims/rook-crown-beast', { start: -265, front: 434, vanish: 100 }] },
  maester: { a: ['beast-maester/maester-attack', { there: 2065, leap: [476, 663] }], 'fall-pawn': ['beast-maester/victims/pawn-fall-maester', { start: 0 }] },
  'queen-rise': { a: [rise, { there: 1521, swap: 661 }] },
  // The shot. All her times count from the hit, 83 ms after the bolt leaves her glove. Her folders lie beside the one of the Queen's promotion too.
  archer: { a: [join(rise, '../archer-attack'), { there: 0 }], 'fall-pawn': [join(rise, '../pawn-fall-archer'), { start: 0 }], bolt: [join(rise, '../archer-bolt'), { start: -83.33 }], spark: [join(rise, '../archer-spark'), { start: 0 }] },
  // A Pawn becomes one of the others: their folders lie beside the one of the Queen. Six of them bring light on the stone.
  ...Object.fromEntries(Object.entries({ bishop: 0, rook: 1521, knight: 1521, beast: 1530, guard: 1530, ogre: 1520, archer: 1490, maester: 1500, paladin: 1510 }).map(([name, there]) => { const own = join(rise, '..', `${name}-promote`), floor = `${own}-floor`; return [`${name}-promote`, { a: [own, { there, ...name === 'bishop' && { swap: 511 /* the helmet is a mitre from this drawing on */ } }], ...existsSync(floor) && { floor: [floor] } }]; })),
};
const KEYS = ['medal', 'course', 'courseDown', 'courseLast', 'backUp', 'hold', 'rise', 'low', 'glide', 'vanish', 'back', 'start',
  // From here on nobody of the Pawn is left; what the numbers of a floor picture mean (red, green, blue, strength); the round shade stays away, the floor picture has it.
  'swap', 'codes', 'floor_only',
  // The bolt leaves the bow, and it hits.
  'release', 'hit',
  // The film's own moments: when a beaten king is on the ground.
  'moments',
  // How far the drawings go, and when he is in the air.
  'reach', 'leaves', 'lands'];

const raw = async file => { const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { data, w: info.width, h: info.height }; };
const hex = ({ data }, p) => { if (data[p + 3] % 255) throw new Error('a half clear pixel'); return data[p + 3] ? '#' + data.subarray(p, p + 3).toString('hex') : ''; };
const thin = list => list?.filter((p, i) => !i || String(p.slice(1)) !== String(list[i - 1].slice(1)));

async function film(name, parts) {
  const white = [''], black = [''], pairs = new Map(), made = [], seen = new Map(), clips = {}, marks = {};
  const code = (a, b) => { const key = `${a} ${b}`; let n = pairs.get(key); if (n === undefined) { n = white.push(a) - 1; black.push(b); pairs.set(key, n); } return n; };
  const read = async (folder, file) => {
    const [a, b] = await Promise.all(['white', 'black'].map(army => raw(join(folder, army, file)))); if (a.w !== b.w || a.h !== b.h) throw new Error(`${folder} ${file} has two sizes`);
    const numbers = new Uint8Array(a.w * a.h);
    for (let p = 0; p < numbers.length; p++) { const x = hex(a, p * 4), y = hex(b, p * 4); if (!x !== !y) throw new Error(`${folder} ${file} has another outline in Black`); if (x) numbers[p] = code(x, y); }
    return { numbers, w: a.w, h: a.h };
  };
  const add = cell => { const key = `${cell.w} ${cell.pivot} ${cell.below} ${Buffer.from(cell.numbers).toString('latin1')}`; let n = seen.get(key); if (n === undefined) { seen.set(key, n = made.length); made.push(cell); } return n; };
  const cut = ({ numbers, w, h }, [px, py]) => {
    let l = w, r = -1, t = h, b = -1; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (numbers[y * w + x]) { l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y); }
    if (r < 0) throw new Error('an empty drawing');
    const cell = { w: r - l + 1, h: b - t + 1, pivot: px - l, below: h - py - (h - 1 - b) }; cell.numbers = new Uint8Array(cell.w * cell.h);
    for (let y = 0; y < cell.h; y++) cell.numbers.set(numbers.subarray((t + y) * w + l, (t + y) * w + r + 1), y * cell.w);
    return add(cell);
  };
  for (const [clip, part] of Object.entries(parts)) {
    if (clip === 'arm' || clip === 'show') continue;
    const folder = part[0].startsWith('/') ? part[0] : join(from, part[0]), m = JSON.parse(readFileSync(join(folder, 'movement.json'), 'utf8')), { drawings, end } = m, frames = [], first = drawings[0].at; if (m.looks && m.looks !== 'right') throw new Error(`${name}: ${clip} looks to the left`);
    for (const [i, d] of drawings.entries()) { const next = drawings[i + 1]?.at ?? end; if (!(next > d.at)) throw new Error(`${name}: ${clip} ${d.file} has no time`); frames.push([cut(await read(folder, d.file), d.foot), d.x ?? 0, d.y ?? 0, Math.round((next - d.at) * 1e4) / 1e4]); }
    const own = { ...m.front === 'taken' && { above: 'taken' }, ...Object.fromEntries(KEYS.filter(k => m[k] !== undefined && m[k] !== null).map(k => [k, m[k]])), ...m.chain, ...part[1] };
    if (m.contact != null) own.contact = m.contact;
    if (/changes only with the drawing/.test(m.note ?? '') && m.hold === undefined) own.held = true;
    if (clip.startsWith('fall') || clip === 'thing') own.start ??= -(m.contact ?? 0);
    // `share`: the x of these drawings is the share of the way, and so many dots are the whole of it.
    if (own.share) { own.reach = own.share; own.held = true; own.course = thin(drawings.map(d => [d.at, +(d.x / own.share).toFixed(5), +(d.x / own.share).toFixed(5)])); delete own.share; }
    if (first) own.first = first; // the clock of its drawings begins later
    // The shadow: its width, and where it lies when that is not under his foot.
    const wide = Array.isArray(m.shadow) ? m.shadow : typeof m.shadow === 'string' && existsSync(join(folder, m.shadow)) ? JSON.parse(readFileSync(join(folder, m.shadow), 'utf8')).drawings.map(d => [d.at, d.width]) : drawings.some(d => d.shadow) ? drawings.map(d => [d.at, d.shadow?.[2] ?? 0]) : undefined;
    if (wide) own.shadow = thin(wide);
    const floor = drawings.flatMap(d => d.shadowAt ? [[d.at, ...d.shadowAt]] : d.shadow && (d.shadow[0] !== d.x || d.shadow[1]) ? [[d.at, d.shadow[0], d.shadow[1]]] : []); if (floor.length) own.floor = floor;
    // The shade of a thing that lies beside him: [ms, [x, y, how wide], ...].
    if (drawings.some(d => d.more)) own.more = thin(drawings.map(d => [d.at, ...d.more ?? []]));
    if (typeof m.shade === 'string') own.shade = JSON.parse(readFileSync(join(folder, m.shade), 'utf8')).drawings.map(d => [d.at, d.x, d.half]);
    if (clip === 'a' && own.contact !== undefined && !drawings.some(d => d.at === own.contact)) throw new Error(`${name}: the contact ${own.contact} is on no drawing`);
    clips[clip] = { loop: false, painted: true, frames }; marks[clip] = own;
  }
  if (parts.arm) { // The parts of the Rook's long arm keep their whole size: arm.ts puts them together for any distance.
    const folder = join(from, parts.arm), data = JSON.parse(readFileSync(join(folder, 'arm.json'), 'utf8')), names = new Set(data.stones.flatMap(s => [s, `${s}-low`])); delete data.what; delete data.from;
    for (const d of Object.values(data.drawings)) for (const p of d.pictures) names.add(p.body).add(p.fist);
    const cells = {}; for (const n of names) { const { numbers, w, h } = await read(folder, `${n}.png`); made.push({ numbers, w, h, pivot: 0, below: 0 }); cells[n] = made.length - 1; }
    const ink = '#' + Buffer.from(data.ink).toString('hex'), n = white.indexOf(ink); if (n < 0) throw new Error('the arm has no ink');
    marks.arm = { ...data, ink: n, cells };
  }
  if (parts.show) { // Light, wind, stones: pictures with their own times. The same in both armies, and a dot may be half clear.
    const cells = {}; for (const [n, { file, foot }] of Object.entries(parts.show.pictures)) {
      const { data, w, h } = await raw(file), numbers = new Uint8Array(w * h); for (let p = 0; p < numbers.length; p++) { const at = p * 4, a = data[at + 3], x = a && '#' + data.subarray(at, at + (a < 255 ? 4 : 3)).toString('hex'); if (x) numbers[p] = code(x, x); }
      if (numbers.some(Boolean)) cells[n] = cut({ numbers, w, h }, foot);
    }
    marks.show = parts.show.list.filter(s => s[0] in cells).map(([n, ...s]) => [cells[n], ...s]);
    // A picture that nobody shows is for the code: it gets its name.
    const kept = Object.entries(cells).filter(([n]) => !parts.show.list.some(s => s[0] === n)); if (kept.length) marks.pictures = Object.fromEntries(kept);
  }
  if (white.length > 255) throw new Error(`${name}: ${white.length} colours`);
  // Tall ones first, in rows; the width that gives the smallest file.
  let best;
  for (const w of [256, 384, 512, 768, 1024]) {
    if (made.some(c => c.w > w)) continue; let x = 0, y = 0, tall = 0; const cells = [];
    for (const [i, c] of [...made.entries()].sort(([i, a], [j, b]) => b.h - a.h || i - j)) { if (x + c.w > w) { x = 0; y += tall; tall = 0; } cells[i] = [x, y, c.w, c.h, c.pivot, ...c.below ? [c.below] : []]; x += c.w; tall = Math.max(tall, c.h); }
    const h = y + tall, numbers = new Uint8Array(w * h); made.forEach((c, i) => { for (let j = 0; j < c.h; j++) numbers.set(c.numbers.subarray(j * c.w, (j + 1) * c.w), (cells[i][1] + j) * w + cells[i][0]); });
    const file = pack({ numbers, w, h, data: { mirror: false, rest: (clips.a ?? Object.values(clips)[0]).frames.at(-1)[0], codes: white.length, fx: [], cells, clips, marks: { film: marks }, colours: { white: white.map(c => c || '#000000'), black: black.map(c => c || '#000000') } } });
    if (!best || file.length < best.length) best = file;
  }
  return { file: best, notes: `${Object.entries(clips).map(([k, c]) => `${k} ${c.frames.length}`).join(', ')}, ${made.length} drawings, ${white.length - 1} colours${best.length > MOST ? ' | MORE THAN 75 KB' : ''}` };
}
mkdirSync(OUT, { recursive: true }); let sum = 0;
for (const [name, parts] of Object.entries(FILMS)) if (!only.length || only.includes(name)) try { const { file, notes } = await film(name, parts); writeFileSync(join(OUT, `${name}.png`), file); sum += file.length; console.log(name, (file.length / 1024).toFixed(1), 'KB', notes); } catch (error) { process.exitCode = 1; console.log(name, 'REFUSED:', error.message); }
console.log((sum / 1024).toFixed(0), 'KB');
