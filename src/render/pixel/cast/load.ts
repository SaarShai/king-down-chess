// The sheets of the living figures (clips.ts), one picture for each character (tools/cast-sheets.mjs). They are not in the
// offline install: a match asks for its own characters after the board can be played, one after the other, and keeps them.
// A sheet that does not come, or comes wrong, is no fault: that figure stays the still one of today.
import { slowLink } from '../../slow-link';
import { swordAsked } from '../../lands/bar-asked';
import type { CastCell, CastFrame, CastSheet } from './clips';
import { cardNames } from './card-films';
import { endingNames } from './endings';
import { FILMS_OF, RISES } from './films';
import { PAINTED_MS, paintedAsked } from './painted';

const named = (files: Record<string, string>) => Object.entries(files).map(([file, url]) => [/^\.\/sheets\/(.+)\.png$/.exec(file)![1], url]);
const own = Object.fromEntries(named(import.meta.glob<string>('./sheets/*.png', { query: '?url', import: 'default', eager: true })));
/** `meet/<name>`: what the figure needs when he meets another one, and `meet/props`: what somebody loses (tools/meet-sheets.mjs).
 * The small ones stay files too: a match without them must not carry them. */
const urls: Record<string, string> = { ...own, ...Object.fromEntries(named(import.meta.glob<string>('./sheets/meet/*.png', { query: '?url&no-inline', import: 'default', eager: true }))),
  // `film/<name>`: an approved film (films.ts). Nobody asks for one without the switch of painted.ts.
  ...Object.fromEntries(named(import.meta.glob<string>('./sheets/film/*.png', { query: '?url&no-inline', import: 'default', eager: true }))),
  // `end/<king>-win`, `end/<king>-lose`: how he ends a match (endings.ts).
  ...Object.fromEntries(named(import.meta.glob<string>('./sheets/end/*.png', { query: '?url&no-inline', import: 'default', eager: true }))),
  // `card/<name>`: a card or a power on the board (card-films.ts).
  ...Object.fromEntries(named(import.meta.glob<string>('./sheets/card/*.png', { query: '?url&no-inline', import: 'default', eager: true }))) };
/** The sheet of today with painted movements in it, for the figures that have some. */
const painted = Object.fromEntries(named(import.meta.glob<string>('./sheets/painted/*.png', { query: '?url&no-inline', import: 'default', eager: true })).map(([name, url]) => [name.slice(8), url]));
// Stamp strips are small additions to the large king sheets, loaded only on the board that plays them.
const stamps = Object.fromEntries(named(import.meta.glob<string>('./sheets/stamp/*.png', { query: '?url&no-inline', import: 'default', eager: true })).map(([name, url]) => [name.slice(6), url]));
export interface CastArt {
  sheet: CastSheet; width: number; height: number; numbers: Uint8Array<ArrayBuffer>;
  /** If the group missed its deadline, only the quiet acts can still join this match. */
  quiet?: Promise<CastArt | undefined>;
}
export const castNames = () => Object.keys(own);
/** The films that this figure can need in a match. */
export const filmNames = (name: string): string[] => paintedAsked() ? (FILMS_OF[name] ?? []).map(film => `film/${film}`).filter(film => urls[film]) : [];

/** The endings of this king that are drawn. */
export const endingsOf = (king: string): string[] => paintedAsked() ? endingNames(king).filter(name => urls[name]) : [];

/** The films of the cards and the powers that this match can have. */
export const cardsOf = (powers: ReadonlySet<string>, figures: ReadonlySet<string>): string[] => paintedAsked() ? cardNames(powers, figures).filter(name => urls[name]) : [];

/** The films in which a Pawn becomes another figure, of the figures that this match has. */
export const riseNames = (has: (name: string) => boolean = () => true): string[] => paintedAsked() ? Object.entries(RISES).filter(([name]) => has(name)).map(([, film]) => `film/${film}`).filter(film => urls[film]) : [];

/** The movements and the colour numbers of a sheet. The numbers come straight from the file: a browser that draws a grey
 *  picture may change them (Safari gives grey another profile). The copy tool writes one grey byte for each pixel, unfiltered. */
export async function castArt(file: Uint8Array<ArrayBuffer>): Promise<CastArt> {
  const unpack = async (parts: Uint8Array<ArrayBuffer>[]) => new Uint8Array(await new Response(new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength), packed: Uint8Array<ArrayBuffer>[] = []; let sheet: CastSheet | undefined, width = 0, height = 0;
  for (let at = 8; at + 12 <= file.length;) {
    const size = view.getUint32(at), type = String.fromCharCode(...file.subarray(at + 4, at + 8)), body = file.subarray(at + 8, at + 8 + size);
    if (type === 'IHDR') { width = view.getUint32(at + 8); height = view.getUint32(at + 12); if (body[8] !== 8 || body.subarray(9, 13).some(Boolean)) throw new Error('not a grey picture'); }
    if (type === 'tEXt' && String.fromCharCode(...body.subarray(0, 5)) === 'cast\0') sheet = JSON.parse(new TextDecoder().decode(body.subarray(5))) as CastSheet;
    if (type === 'zTXt' && String.fromCharCode(...body.subarray(0, 6)) === 'cast\0\0') sheet = JSON.parse(new TextDecoder().decode(await unpack([body.subarray(6)]))) as CastSheet;
    if (type === 'IDAT') packed.push(body);
    at += size + 12;
  }
  if (!sheet) throw new Error('no movements in the picture');
  const rows = await unpack(packed), numbers = new Uint8Array(width * height);
  if (rows.length !== (width + 1) * height) throw new Error('a short picture');
  for (let y = 0; y < height; y++) { const at = y * (width + 1); if (rows[at]) throw new Error('a filtered picture'); numbers.set(rows.subarray(at + 1, at + 1 + width), y * width); }
  return { sheet, width, height, numbers };
}
/** Every number has a colour and every cell is in the picture, or the sheet is not used. */
export function castWhole({ sheet, width, height, numbers }: CastArt): boolean {
  const { cells, clips, codes, colours, rest } = sheet;
  return numbers.length === width * height && !!cells[rest] && colours.white.length === codes && colours.black.length === codes
    && cells.every(([x, y, w, h]) => x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= width && y + h <= height)
    && Object.values(clips).every(c => c.frames.length > 0 && c.frames.every(f => !!cells[f[0]] && f[3] > 0)) && numbers.every(n => n < codes);
}

/** A cell as few whole blocks of one colour: [x, y, w, h, colour], from its foot, y upwards. */
export type Blocks = readonly (readonly [x: number, y: number, w: number, h: number, colour: string])[];
export function blocksOf({ sheet, numbers, width }: CastArt, index: number, army: 'white' | 'black'): Blocks {
  const [cx, cy, w, h, pivot, below = 0] = sheet.cells[index], left = Array.from({ length: h }, (_, j) => numbers.slice((cy + j) * width + cx, (cy + j) * width + cx + w)), blocks: [number, number, number, number, string][] = [];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const n = left[j][i]; if (!n) continue;
    let wide = 1, high = 1; while (i + wide < w && left[j][i + wide] === n) wide++;
    while (j + high < h && left[j + high].subarray(i, i + wide).every(v => v === n)) high++;
    for (let k = j; k < j + high; k++) left[k].fill(0, i, i + wide);
    blocks.push([i - pivot, h - j - high - below, wide, high, sheet.colours[army][n]]);
  }
  return blocks;
}

async function read(url: string): Promise<CastArt> {
  const answer = await fetch(url, { priority: 'low' } as RequestInit);
  if (!answer.ok) throw new Error(`${answer.status} ${url}`);
  const art = await castArt(new Uint8Array(await answer.arrayBuffer()));
  if (!castWhole(art)) throw new Error(`a wrong sheet: ${url}`);
  return art;
}
/** The painted sheets of one match: all of them come in time, or everybody takes the one of today. So a painted blow and today's fall
 * do not meet because one file was slow. `all`: the answer, when somebody asked for it. */
interface Group { arts: Map<string, Promise<CastArt | undefined>>; all?: Promise<boolean> }
let group: Group = { arts: new Map() };
/** Ask for the painted sheet of a figure, and for what he needs to meet somebody, before he is on the board: his first capture can come at once. */
export function paintEarly(name: string): void {
  if (!paintedAsked() || slowLink()) return;
  if (painted[name] && !kept.has(name)) {
    if (group.all) group = { arts: new Map() };
    if (!group.arts.has(name)) { group.arts.set(name, read(painted[name]).catch(() => undefined)); for (const more of [`meet/${name}`, 'meet/props']) void loadCast(more); }
  }
  for (const film of filmNames(name)) void loadCast(film);
}
/** Say no after PAINTED_MS. A page that stood still meanwhile, because it drew its first board, gets one second more: the files are there, but it has not read them yet. */
export function overdue(say: () => void): () => void {
  const began = performance.now(); let timer = setTimeout(() => { if (performance.now() - began > PAINTED_MS + 200) timer = setTimeout(say, 1000); else say(); }, PAINTED_MS);
  return () => clearTimeout(timer);
}
/** The painted sheet of a figure when it comes in time and whole; else the one of today, so that he never stands without his acts. */
async function best(name: string): Promise<CastArt> {
  const url = paintedAsked() ? painted[name] : undefined; if (!url) return read(urls[name]);
  const own: Group = group.arts.has(name) ? group : { arts: new Map([[name, read(url).catch(() => undefined)]]) }, art = own.arts.get(name)!;
  own.all ??= new Promise(done => { const stop = overdue(() => done(false)); void Promise.all(own.arts.values()).then(come => { stop(); done(come.every(Boolean)); }); });
  if (await own.all) return (await art)!;
  void art.then(come => { if (come) kept.set(name, Promise.resolve(come)); else kept.delete(name); });
  const fallback = await read(urls[name]);
  fallback.quiet = art.then(come => come?.sheet.clips.idle ? come : undefined);
  return fallback;
}
// Stack two indexed pictures without altering any existing cell. Use the king's own standing cell at both ends.
function withStamp(king: CastArt, strip: CastArt): CastArt {
  const { sheet } = king, { sheet: extra } = strip, stamp = extra.clips.stamp, mark = extra.marks.stamp;
  const width = Math.max(king.width, strip.width), height = king.height + strip.height;
  if (!stamp || !mark?.plant?.length || sheet.clips.stamp || height > 2048 || width > 2048 ||
      sheet.mirror !== extra.mirror || JSON.stringify(sheet.colours) !== JSON.stringify(extra.colours)) return king;
  const numbers = new Uint8Array(width * height);
  for (const art of [king, strip]) {
    const top = art === king ? 0 : king.height;
    for (let j = 0; j < art.height; j++) numbers.set(art.numbers.subarray(j * art.width, (j + 1) * art.width), (top + j) * width);
  }
  const cells = sheet.cells.concat(extra.cells.map(([x, y, ...rest]): CastCell => [x, y + king.height, ...rest]));
  const frames = stamp.frames.map(([i, ...rest]): CastFrame => [i === extra.rest ? sheet.rest : sheet.cells.length + i, ...rest]);
  return { numbers, width, height, quiet: king.quiet, sheet: { ...sheet, cells, clips: { ...sheet.clips, stamp: { ...stamp, frames } }, marks: { ...sheet.marks, stamp: mark } } };
}

async function figure(name: string): Promise<CastArt> {
  const king = best(name), url = stamps[name];
  if (!url || !paintedAsked() || !swordAsked()) return king;
  // A missing or slow stamp leaves the ordinary power available.
  const extra = new Promise<CastArt | undefined>(resolve => {
    const stop = overdue(() => resolve(undefined));
    void read(url).catch(() => undefined).then(art => { stop(); resolve(art); });
  });
  const [art, strip] = await Promise.all([king, extra]);
  return strip ? withStamp(art, strip) : art;
}
const kept = new Map<string, Promise<CastArt | undefined>>();
let turn: Promise<unknown> = Promise.resolve();
/** The sheet of a character, or undefined. It never throws. A lost one is asked for again by the next match. */
export function loadCast(name: string): Promise<CastArt | undefined> {
  const known = kept.get(name); if (known) return known;
  if (!urls[name] || slowLink()) return Promise.resolve(undefined);
  // The painted figures, and what they need to meet somebody, do not wait for the others.
  const first = paintedAsked() && (name.startsWith('film/') || name === 'meet/props' || !!painted[name.replace('meet/', '')]);
  const art = (first ? figure(name) : turn.then(() => figure(name))).catch(() => { kept.delete(name); return undefined; });
  kept.set(name, art); if (!first) turn = art;
  return art;
}
// On a first visit the offline worker takes over after the pictures came: let it keep them too.
navigator.serviceWorker?.addEventListener('controllerchange', () => { if (slowLink()) return; for (const name of kept.keys()) void fetch(paintedAsked() && painted[name] || urls[name], { priority: 'low' } as RequestInit).catch(() => {}); });
