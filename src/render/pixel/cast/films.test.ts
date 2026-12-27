import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { blocksOf, castArt, castWhole } from './load';
import { arm, armFoot, type Part } from './arm';
import { Film, FILMS_OF, filmFor, RISES, Track, turned, twoWays, type Ground, type Take } from './films';

const FOLDER = new URL('./sheets/film/', import.meta.url), names = readdirSync(FOLDER).filter(f => f.endsWith('.png')).map(f => f.slice(0, -4));
const all = await Promise.all(names.map(async name => { const file = new Uint8Array(readFileSync(new URL(`${name}.png`, FOLDER))); return { name, size: file.length, art: await castArt(file) }; }));
const one = (name: string) => all.find(a => a.name === name)!.art, by = (name: string) => Object.entries(FILMS_OF).find(([, films]) => films.includes(name))![0];
const VICTIM: Record<string, string> = { 'beast-2': 'maester', 'beast-3': 'rook', 'paladin-2-rook': 'rook' }, take = (name: string, side = 1, more: Partial<Take> = {}): Take => ({ by: by(name), taken: VICTIM[name] ?? 'pawn', side, ...more });
/** A captured one `files` to the right and `rows` up the board, on the smallest and on a usual board. */
const lies = (files: number, rows: number, wide = 69): Ground => ({ x: files * wide, up: rows * 64, square: wide, row: 64 });
const strikes = all.filter(a => !/-(rise|promote)$/.test(a.name)), captures = strikes.filter(a => !a.name.startsWith('archer')) /* she stays on her square */, REACH: Record<string, [number, number][]> = {
  knight: [[2, 1], [1, 2], [2, -1], [1, -2]], pawn: [[1, 1], [1, -1]], bishop: [[1, 1], [3, 3], [1, -1], [5, -5]], rook: [[1, 0], [5, 0], [0, 3], [0, -4]], paladin: [[1, 0], [0, 1], [1, -1]], 'rook-scoop': [[1, 0]], 'queen-rose': [[1, 0]],
};
const reach = (name: string): [number, number][] => REACH[name] ?? [[1, 0], [0, 1], [0, -1], [1, 1], [1, -1]];

it('has a sheet for every film that a figure can need, and no other one', () => { expect(names.sort()).toEqual([...new Set([...Object.values(FILMS_OF).flat(), ...Object.values(RISES)])].sort()); });
it('has the times that the films have', () => {
  const contact = Object.fromEntries(strikes.map(a => [a.name, new Track(a.art.sheet, 'a').marks.contact]));
  expect(contact).toEqual({ paladin: 390, 'paladin-2': 633, 'paladin-2-rook': 633, bishop: 366, pawn: 340, knight: 961, rook: 360, 'rook-scoop': 360, 'queen-rose': 380, beast: 500, 'beast-2': 280, 'beast-3': 265, maester: 737, archer: 650,
    'archer-up': 650, 'archer-down': 650, 'archer-corner-up': 650, 'archer-corner-down': 650 });
});
describe.each(all)('the film $name', ({ name, size, art }) => {
  it('is whole and not too heavy', () => { expect(castWhole(art)).toBe(true); expect(size).toBeLessThan(75 * 1024); });
  it('has a drawing for both armies at every moment', () => { for (const clip of Object.values(art.sheet.clips)) for (const [cell, , , ms] of clip.frames) { expect(ms).toBeGreaterThan(0); expect(blocksOf(art, cell, 'white').length).toBeGreaterThan(0); expect(blocksOf(art, cell, 'black').length).toBeGreaterThan(0); } });
});
describe.each(captures)('the capture $name', ({ name, art }) => {
  const film = (side = 1, more: Partial<Take> = {}) => new Film(art.sheet, take(name, side, more));
  it('begins on his own square and ends on the square of the captured one, to both sides, near and far', () => {
    for (const wide of [68, 77]) for (const side of [1, -1]) for (const [files, rows] of reach(name)) {
      const g = lies(files * side, rows, wide), f = film(side), a = f.winner(0, g), end = f.winner(f.to, g);
      expect([Math.abs(a.x) <= 1, a.y], `${files} ${rows}`).toEqual([true, 0]); expect([end.x, end.y, end.floorY], `${files} ${rows} ${side}`).toEqual([g.x, g.up, g.up]); expect(Math.abs(end.floorX - g.x)).toBeLessThan(4); expect(end.face).toBe(side);
    }
  });
  it('goes on without a jump: from one picture to the next he moves less than half a square', () => {
    for (const [files, rows] of reach(name)) { if (Math.abs(files) + Math.abs(rows) > 3) continue; const g = lies(files, rows), f = film(); let x = 0, y = 0;
      for (let t = 0; t <= f.to; t += 1000 / 120) { const at = f.winner(t, g); if (at.arm) { x = at.floorX; continue; } expect(Math.hypot(at.x - x, at.y - y), `${files} ${rows} at ${t.toFixed(0)}`).toBeLessThan(name === 'queen-rose' || name.startsWith('rook') ? 46 : 38); x = at.x; y = at.y; } }
  });
  it('shows the fall of the captured one until he is gone, and the medal waits for it', () => {
    const f = film(), g = lies(1, 0); if (name === 'paladin') { expect(f.fall).toBeUndefined(); expect(f.medal).toBe(1175); return; } // the Pawn has his own painted fall
    expect(f.fall, 'the fall').toBeDefined(); expect(f.taken(f.gone - 1, g)!.gone).toBeGreaterThan(.9); expect(f.taken(0, g)!.gone).toBe(0); expect(f.medal).toBeLessThanOrEqual(Math.max(f.to, f.gone)); expect(f.there).toBeGreaterThan(f.contact); expect(f.there).toBeLessThanOrEqual(f.to);
  });
});
it('a far punch of the Rook has his long arm, and the near one ends on the same picture', () => {
  const sheet = one('rook'), data = (sheet.sheet.marks as unknown as { film: { arm: Film['arm'] } }).film.arm!, part = (n: string): Part => { const [x, y, w, h] = sheet.sheet.cells[data.cells[n]], out = new Uint8Array(w * h); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) out[j * w + i] = sheet.numbers[(y + j) * sheet.width + x + i]; return { w, h, n: out }; };
  const wide = (t: number, d: number) => { const a = arm(data, part, t, d); return a.x + a.w; };
  expect(wide(360, 69 * 4) - wide(360, 69)).toBeCloseTo(69 * 3, -1); for (const d of [69, 138, 483]) { expect(armFoot(data, 330, d).x).toBe(0); expect(Math.abs(armFoot(data, 818.9, d).x - d)).toBeLessThan(3); }
  const f = new Film(sheet.sheet, take('rook')); expect(f.winner(400, lies(4, 0)).arm?.d).toBe(276); expect(f.winner(400, lies(0, 4)).arm?.d).toBe(76); expect(f.winner(100, lies(4, 0)).arm).toBeUndefined();
});
it('the shade that a film draws on the floor goes as far as he does', () => {
  const f = new Film(one('rook').sheet, take('rook')), under = (t: number, files: number, rows: number) => { const { shade, x } = f.winner(t, lies(files, rows)); return shade && shade.x - x; };
  for (const t of [830, 850, 900, 950, 1050, 1200]) { expect(under(t, 1, 0)).toBeDefined(); expect(under(t, 4, 0), `at ${t}`).toBe(under(t, 1, 0)); expect(under(t, 0, 4), `up at ${t}`).toBe(under(t, 1, 0)); }
});
it('a chain of the Beast goes from one bite into the next one on the square where he stands', () => {
  const names_ = ['beast', 'beast-2', 'beast-3'], g = lies(1, 0);
  for (const [i, name] of names_.entries()) { const f = new Film(one(name).sheet, take(name, 1, { enters: i > 0, leaves: i < 2 })); expect(f.from > 0, name).toBe(i > 0); const last = f.winner(f.to, g); expect(Math.abs(last.x - g.x), name).toBeLessThan(12); if (i < 2) expect(f.to).toBeLessThan(new Film(one(name).sheet, take(name)).to); }
});
describe('the shot of the Archer', () => {
  const film = (side = 1, taken = 'pawn') => new Film(one('archer').sheet, { by: 'archer', taken, side }), far = (files: number, rows: number): Ground => ({ x: files * 76, up: rows * 64, square: 76, row: 64 });
  it('is her film in every direction and for everybody, and she stays on her square', () => {
    for (const [dx, dy] of [[2, 0], [-2, 0], [0, 2], [0, -2], [2, 2], [-2, 2]]) { for (const taken of ['pawn', 'queen']) expect(filmFor('archer', taken, dx, dy, 0, false)).toMatch(/^archer(?:-|$)/); expect(twoWays('archer', 'pawn', dx, dy)).toBe(false);
      const side = dx < 0 ? -1 : 1, f = film(side), g = far(dx, dy); for (let t = 0; t <= f.to; t += 50) { const { x, y, face } = f.winner(t, g); expect([Math.abs(x), y, face]).toEqual([0, 0, side]); } }
    expect(Film.needs(one('archer').sheet)).toBeUndefined();
  });
  it('hits when the bolt comes, and the Pawn falls from then on', () => {
    const f = film(), g = far(2, 0); expect(f.contact).toBeCloseTo(733.33); expect(f.taken(733, g)!.cell).toBeUndefined(); expect(f.taken(734, g)!.cell).toBeDefined(); expect(f.medal).toBeCloseTo(1433.33); expect(f.gone).toBeCloseTo(1563.33); expect(film(1, 'queen').fall).toBeUndefined();
  });
  it('has the painted bolt along the row, from her glove to ten dots before his foot, over any distance and to both sides', () => {
    const f = film(), at = (t: number, wide: number, side = 1) => film(side).shoots(t, { x: wide * side, up: 0, square: 76, row: 64 }); expect(f.shoots(640, far(2, 0))).toBeUndefined();
    expect([651, 670, 685, 700, 720].map(t => at(t, 145)!.x)).toEqual([72, 88, 103, 119, 135]); // as in the film, where the Pawn stood 145 dots away
    for (const wide of [138, 152]) { const last = at(733, wide)!; expect([last.of, last.x, last.to]).toEqual(['winner', wide - 10, undefined]); expect(at(733, wide, -1)).toMatchObject({ x: 10 - wide, left: true }); }
    const spark = at(740, 152)!; expect([spark.of, spark.x, spark.y, spark.left]).toEqual(['taken', -10, 36, true]); expect(at(740, 152, -1)).toMatchObject({ x: 10, y: 36, left: false }); // where the bolt came in, on her side expect(at(834, 152)).toBeUndefined(); expect(f.flown).toBeCloseTo(833.33);
  });
  it('shoots from the painted glove in all four poses and both reflections', () => {
    expect(filmFor('archer', 'rook', -2, 0, 0, false)).toBe('archer');
    for (const [name, dx, dy, x, y] of [
      ['archer-up', 0, 2, 4, 83], ['archer-down', 0, -2, 0, 9],
      ['archer-corner-up', 2, 2, 28, 72], ['archer-corner-down', 2, -2, 33, 20],
    ] as const) for (const side of [1, -1]) {
      expect(filmFor('archer', 'pawn', dx * side, dy, 0, false)).toBe(name);
      const f = new Film(one(name).sheet, { by: 'archer', taken: 'pawn', side }), g = far(dx * side, dy);
      expect(f.by.sheet.clips.a.frames).toHaveLength(62);
      expect(f.by.end).toBe(1582);
      expect(f.by.marks).toMatchObject({ release: 650, hit: 733 });
      const pose = f.winner(650, g);
      expect([Math.abs(pose.x), pose.y, pose.face]).toEqual([0, 0, dx ? -side : 1]);
      const a = f.shoots(651, g)!, b = f.shoots(732, g)!, spark = f.shoots(740, g)!;
      expect(a).toMatchObject({ of: 'winner', x: dx ? x * side : x ? -x : 0, y, way: 0 });
      expect(b.way).toBe(1);
      expect(spark.of).toBe('taken');
      expect([b.x + b.to![0], b.y + b.to![1]]).toEqual([g.x + spark.x || 0, g.up + spark.y]);
    }
  });
  it('turns the painted bolt to every other way, at the same times: up, down and to the corner', () => {
    for (const [dx, dy] of [[0, 2], [0, -2], [2, 2], [-2, 2]]) { const side = dx < 0 ? -1 : 1, g = far(dx, dy), f = film(side), a = f.shoots(651, g)!, b = f.shoots(733.2, g)!; expect([a.x, a.y]).toEqual([46 * side, 36]); expect(b.way).toBe(1); expect(a.way * Math.hypot(...a.to!)).toBeCloseTo(26); expect([a.cell, b.cell]).toEqual([f.shoots(651, far(2 * side, 0))!.cell, f.shoots(733.2, far(2 * side, 0))!.cell]); // the same drawings as along the row, and its first one 26 dots before her glove
      expect(Math.abs(b.x + b.to![0] - g.x)).toBeLessThanOrEqual(10); expect(b.to![1]).toBe(g.up); expect(f.shoots(740, g)).toMatchObject({ of: 'taken' }); }
  });
  it('turns a drawing round its point, whole and with its upper side above', () => {
    const bolt = [[-6, 0, 6, 1, 'light'], [-6, -1, 6, 1, 'dark']] as const, dots = (ux: number, uy: number) => [...turned(bolt, ux, uy)].flatMap(([x, y, w, h, c]) => { expect(h).toBe(1); return Array.from({ length: w }, (_, i) => [x + i, y, c] as const); });
    expect([...turned(bolt, 1, 0)]).toEqual([[-6, -1, 6, 1, 'dark'], [-6, 0, 6, 1, 'light']]);
    expect([...turned(bolt, -1, 0)]).toEqual([[0, -1, 6, 1, 'dark'], [0, 0, 6, 1, 'light']]);
    for (const [ux, uy] of [[0, 1], [0, -1], [.6, .8], [-.8, .6], [.8, -.6]]) { const all = dots(ux, uy); expect(Math.abs(all.length - 12)).toBeLessThanOrEqual(2); for (const [x, y] of all) { const along = (x + .5) * ux + (y + .5) * uy; expect(along).toBeGreaterThanOrEqual(-6); expect(along).toBeLessThan(0); } }
  });
});
it('without a crown the Beast does not shake one off', () => { const a = new Film(one('beast-3').sheet, take('beast-3')), b = new Film(one('beast-3').sheet, { ...take('beast-3'), taken: 'pawn' }); expect(b.fall).toBeUndefined(); expect(a.to - b.to).toBeCloseTo(322); });

describe.each(Object.entries(RISES))('a Pawn becomes a %s', (name, sheet) => {
  const { art } = all.find(a => a.name === sheet)!, still: Ground = { x: 0, up: 0, square: 76, row: 76 }, film = (side: number) => new Film(art.sheet, { by: 'pawn', taken: '', side });
  it('stays on his square, on both halves of the board, and the new figure has a shade of his own size', () => {
    for (const side of [1, -1]) { const f = film(side), { swap } = f.by.marks; expect(swap).toBeDefined(); expect(swap).toBeLessThan(f.by.end); expect(f.by.end).toBeGreaterThan(1200);
      for (const t of [0, swap!, f.by.end]) { const act = f.winner(t, still); expect(Math.abs(act.x) + Math.abs(act.y), `${t}`).toBeLessThan(12); expect(act.face).toBe(side); }
      expect(f.winner(f.by.end, still).wide).toBe(1); }
  });
  it('lights the stone as the film does', () => {
    const f = film(1), { light } = f, own = ['paladin', 'archer', 'maester'].includes(name), glows = own || ['guard', 'ogre', 'beast'].includes(name); expect(!!light).toBe(glows); if (!light) return;
    const at = (t: number) => f.winner(t, still).light!; expect(at(300).cell).toBeDefined(); expect(at(300).alone).toBe(own); expect(at(100).cell !== undefined).toBe(own); expect(at(f.by.end - 1).cell !== undefined).toBe(own); // the round shade is in the picture of three of them
    const codes = Object.values(light.marks.codes!); expect(codes.length).toBeGreaterThan(4); for (const c of codes) expect(c).toMatch(/^rgba\((\d+,){3}\d+\)$/);
    for (const [cell] of art.sheet.clips.floor.frames) { const blocks = blocksOf(art, cell, 'white'); expect(blocks.length).toBeLessThan(450); for (const [,,,, n] of blocks) expect(light.marks.codes![parseInt(n.slice(1, 3), 16)]).toBeDefined(); } // PixelInk has room for 512
  });
});
describe('which film a capture gets', () => {
  it('the Paladin has two ways for everybody, and his Rook falls in his own', () => {
    expect([['pawn', false], ['pawn', true], ['rook', true], ['queen', true]].map(([taken, second]) => filmFor('paladin', taken as string, 0, 1, 0, second as boolean))).toEqual(['paladin', 'paladin-2', 'paladin-2-rook', 'paladin-2']);
    expect(twoWays('paladin', 'pawn', 1, 1)).toBe(true); const rise = new Track(one('paladin-rise').sheet, 'a'); expect(rise.end).toBeCloseTo(781);
  });
  it('the Rook and the Queen have two ways only for a Pawn on the next square of the same row', () => {
    expect([twoWays('rook', 'pawn', 1, 0), twoWays('rook', 'pawn', -1, 0), twoWays('rook', 'pawn', 2, 0), twoWays('rook', 'pawn', 0, 1), twoWays('rook', 'knight', 1, 0), twoWays('queen', 'pawn', -1, 0), twoWays('queen', 'pawn', 1, 1), twoWays('knight', 'pawn', 1, 2)]).toEqual([true, true, false, false, false, true, false, false]);
    expect(filmFor('queen', 'rook', 3, 0, 0, true)).toBeUndefined(); expect(filmFor('ogre', 'pawn', 1, 1, 0, false)).toBeUndefined();
  });
  it('the Beast bites each one in the way that was drawn for him, and never three times in the same way', () => {
    expect(['pawn', 'maester', 'rook'].map((v, i) => filmFor('beast', v, 1, 0, 2 - i, false))).toEqual(['beast', 'beast-2', 'beast-3']);
    const done: string[] = []; for (let i = 0; i < 3; i++) done.push(filmFor('beast', 'pawn', 1, 0, i, false, done)!); expect(new Set(done).size).toBeGreaterThan(1);
    expect([0, 1, 2].map(i => filmFor('beast', 'knight', 1, 0, i, false))).toEqual(['beast', 'beast-2', 'beast-3']);
  });
});
describe('the files', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });
  const ask = async (search: string) => { const asked: string[] = []; vi.stubGlobal('location', { search }); vi.stubGlobal('fetch', async (url: string) => { asked.push(String(url)); return new Response(null, { status: 404 }); }); vi.resetModules(); const load = await import('./load'); load.paintEarly('rook'); load.paintEarly('knight'); await new Promise(r => setTimeout(r, 20)); return { asked, names: ['rook', 'knight', 'king'].flatMap(n => load.filmNames(n)) }; };
  it('nobody asks for a film without the switch', async () => { const { asked, names: n } = await ask(''); expect(asked).toEqual([]); expect(n).toEqual([]); });
  it('with the switch they come before the board', async () => { const { asked, names: n } = await ask('?painted=1'); expect(n).toEqual(['film/rook', 'film/rook-scoop', 'film/knight']); expect(asked.filter(a => /film/.test(a)).length).toBeGreaterThanOrEqual(3); });
});
