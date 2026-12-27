// The sheets of the living figures (clips.ts), one picture for each character (tools/cast-sheets.mjs). They are not in the
// offline install: a match asks for its own characters after the board can be played, one after the other, and keeps them.
// A sheet that does not come, or comes wrong, is no fault: that figure stays the still one of today.
import type { CastSheet } from './clips';
import { FILMS_OF, RISES } from './films';
import { PAINTED_MS, paintedAsked } from './painted';

const named = (files: Record<string, string>) => Object.entries(files).map(([file, url]) => [/^\.\/sheets\/(.+)\.png$/.exec(file)![1], url]);
const own = Object.fromEntries(named(import.meta.glob<string>('./sheets/*.png', { query: '?url', import: 'default', eager: true })));
/** `meet/<name>`: what the figure needs when he meets another one, and `meet/props`: what somebody loses (tools/meet-sheets.mjs).
 * The small ones stay files too: a match without them must not carry them. */
const urls: Record<string, string> = { ...own, ...Object.fromEntries(named(import.meta.glob<string>('./sheets/meet/*.png', { query: '?url&no-inline', import: 'default', eager: true }))),
  // `film/<name>`: an approved film (films.ts). Nobody asks for one without the switch of painted.ts.
  ...Object.fromEntries(named(import.meta.glob<string>('./sheets/film/*.png', { query: '?url&no-inline', import: 'default', eager: true }))) };
/** The sheet of today with painted movements in it, for the figures that have some. */
const painted = Object.fromEntries(named(import.meta.glob<string>('./sheets/painted/*.png', { query: '?url&no-inline', import: 'default', eager: true })).map(([name, url]) => [name.slice(8), url]));
export interface CastArt { sheet: CastSheet; width: number; height: number; numbers: Uint8Array<ArrayBuffer> }
export const castNames = () => Object.keys(own);
/** The films that this figure can need in a match. */
export const filmNames = (name: string): string[] => paintedAsked() ? (FILMS_OF[name] ?? []).map(film => `film/${film}`).filter(film => urls[film]) : [];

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
const saves = () => !!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
/** Ask for the painted sheet of a figure, and for what he needs to meet somebody, before he is on the board: his first capture can come at once. */
export function paintEarly(name: string): void {
  if (!paintedAsked() || saves()) return;
  if (painted[name] && !kept.has(name)) {
    if (group.all) group = { arts: new Map() };
    if (!group.arts.has(name)) { group.arts.set(name, read(painted[name]).catch(() => undefined)); for (const more of [`meet/${name}`, 'meet/props']) void loadCast(more); }
  }
  for (const film of filmNames(name)) void loadCast(film);
}
/** The painted sheet of a figure when it comes in time and whole; else the one of today, so that he never stands without his acts. */
async function best(name: string): Promise<CastArt> {
  const url = paintedAsked() ? painted[name] : undefined; if (!url) return read(urls[name]);
  const own: Group = group.arts.has(name) ? group : { arts: new Map([[name, read(url).catch(() => undefined)]]) }, art = own.arts.get(name)!;
  own.all ??= new Promise(done => { const timer = setTimeout(done, PAINTED_MS, false); void Promise.all(own.arts.values()).then(come => { clearTimeout(timer); done(come.every(Boolean)); }); });
  if (await own.all) return (await art)!;
  void art.then(come => { if (come) kept.set(name, Promise.resolve(come)); else kept.delete(name); });
  return read(urls[name]);
}
const kept = new Map<string, Promise<CastArt | undefined>>();
let turn: Promise<unknown> = Promise.resolve();
/** The sheet of a character, or undefined. It never throws. A lost one is asked for again by the next match. */
export function loadCast(name: string): Promise<CastArt | undefined> {
  const known = kept.get(name); if (known) return known;
  if (!urls[name] || saves()) return Promise.resolve(undefined);
  // The painted figures, and what they need to meet somebody, do not wait for the others.
  const first = paintedAsked() && (name.startsWith('film/') || name === 'meet/props' || !!painted[name.replace('meet/', '')]);
  const art = (first ? best(name) : turn.then(() => best(name))).catch(() => { kept.delete(name); return undefined; });
  kept.set(name, art); if (!first) turn = art;
  return art;
}
// On a first visit the offline worker takes over after the pictures came: let it keep them too.
navigator.serviceWorker?.addEventListener('controllerchange', () => { for (const name of kept.keys()) void fetch(paintedAsked() && painted[name] || urls[name], { priority: 'low' } as RequestInit).catch(() => {}); });
