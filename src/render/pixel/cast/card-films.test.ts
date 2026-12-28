import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GameRules } from '../../../game-rules';
import { parseKings, POWERS_BALANCED } from '../../../rules/rules';
import { powerName } from '../power-name';
import { CardFilm, cardFilm, cardNames, THROWN, type CardMove } from './card-films';
import { blocksOf, castArt, castWhole, type CastArt } from './load';
import { Track } from './films';

const at = (path: string) => new Uint8Array(readFileSync(new URL(path, import.meta.url)));
const names = readdirSync(new URL('./sheets/card/', import.meta.url)).filter(f => f.endsWith('.png')).map(f => f.slice(0, -4));
const all = await Promise.all(names.map(async name => { const file = at(`./sheets/card/${name}.png`); return { name, size: file.length, art: await castArt(file) }; }));
/** Who is drawn in each clip. */
const WHO: Record<string, Record<string, string>> = { 'hop-queen': { a: 'queen', under: 'pawn' }, lift: { a: 'knight', bishop: 'bishop' }, mercy: { a: 'king-spirit', under: 'pawn' }, darkness: { a: 'king-shadow' }, 'haste-1': { a: 'queen' }, 'haste-2': { a: 'queen' }, quake: { pawn: 'pawn', bishop: 'bishop', king: 'king-mud', 'king-black': 'king-mud' } };
/** The figure whose landing ends the film. */
const lead = (name: string) => name === 'quake' ? 'bishop' : 'a';
/** The Earth King was drawn once for each army. */
const armies = (clip: string) => clip === 'king' ? ['white'] as const : clip === 'king-black' ? ['black'] as const : ['white', 'black'] as const;
const stands = Object.fromEntries(await Promise.all([...new Set(Object.values(WHO).flatMap(w => Object.values(w)))].map(async who => [who, await castArt(at(`./sheets/${who}.png`))] as const)));
/** Every dot of a drawing with its colour, from the foot. */
const dots = (art: CastArt, cell: number, army: 'white' | 'black') => { const out: string[] = []; for (const [x, y, w, h, colour] of blocksOf(art, cell, army)) for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) out.push(`${x + i} ${y + j} ${colour.toLowerCase()}`); return out.sort(); };
/** The ways on which a film can play, in squares to the right and up. */
const WAYS: Record<string, [number, number][]> = { 'hop-queen': [[2, 0], [-2, 0], [0, 2], [0, -2], [2, 2], [6, 0]], lift: [[1, 0], [-1, 0], [2, 1], [0, 1], [3, -3]], mercy: [[2, 2], [-2, 0], [0, 2], [0, -2], [2, -2]], darkness: [[2, 0], [-2, 0], [3, 0]], 'haste-1': [[1, 0], [-1, 0]], 'haste-2': [[0, 2]], quake: [[1, 0], [-1, 0], [1, 1], [-1, 1], [0, 1], [0, -1], [1, -1], [-1, -1]] };

it('has a sheet for every film that a card or a power asks for, and no other one', () => {
  const everything = cardNames(new Set(['Vault', 'SkyLift', 'Mercy', 'Darkness', 'Haste', 'EarthQuake']), new Set(Object.keys(stands))); expect(names.map(n => `card/${n}`).sort()).toEqual(everything.sort());
  expect(cardNames(new Set(['Freeze']), new Set(Object.keys(stands)))).toEqual([]); expect(cardNames(new Set(['SkyLift']), new Set(['knight', 'queen']))).toEqual([]);
});
it('lays the shadow of each drawing where the painter laid it', () => {
  let places = 0;
  for (const { name, art: { sheet } } of all) for (const clip of Object.keys(sheet.clips)) { const track = new Track(sheet, clip); for (const [at, x, y] of track.marks.floor ?? []) { places++; const spot = track.place(at + .05, track.marks.reach ?? 76, 0, 76); expect([spot.floorX + 0, spot.floorY + 0], `${name} ${clip} ${at}`).toEqual([x + 0, y + 0]); } }
  expect(places).toBeGreaterThan(250);
});
it('plays only for the figure and the way that were drawn', () => {
  const ask = (id: string, by: string, dx: number, dy: number, more: Partial<CardMove> = {}) => cardFilm({ id, index: 0, by, dx, dy, takes: 0, over: [], ...more });
  expect(ask('Vault', 'queen', 2, 0, { over: ['pawn'], at: .5 })).toEqual({ name: 'hop-queen', under: 'under' }); expect(ask('Vault', 'queen', 2, 0, { over: ['rook'], at: .5 })).toEqual({ name: 'hop-queen', under: undefined });
  expect(ask('Vault', 'rook', 2, 0, { over: ['pawn'], at: .5 })).toBeUndefined(); expect(ask('Vault', 'queen', 2, 0, { over: ['pawn'], at: .5, takes: 1 })).toBeUndefined();
  expect(ask('Vault', 'queen', 6, 0, { over: ['pawn', undefined], at: 1 / 6 }), 'too low over the first one').toBeUndefined(); expect(ask('Vault', 'queen', 3, 0, { over: ['pawn', undefined], at: 1 / 3 })).toEqual({ name: 'hop-queen', under: undefined });
  expect(ask('SkyLift', 'knight', 1, 0, { other: 'bishop' })).toEqual({ name: 'lift', me: 'a', other: 'bishop' }); expect(ask('SkyLift', 'bishop', 1, 0, { other: 'knight' })).toEqual({ name: 'lift', me: 'bishop', other: 'a' }); expect(ask('SkyLift', 'knight', 1, 0, { other: 'rook' })).toBeUndefined();
  expect(ask('MercyHop', 'king-spirit', 2, 2, { over: ['pawn'] })).toEqual({ name: 'mercy', under: 'under' }); expect(ask('Mercy', 'king-spirit', 1, 0)).toBeUndefined();
  expect(ask('DarkSink', 'king-shadow', 2, 0)).toEqual({ name: 'darkness' }); expect(ask('DarkSink', 'king-shadow', 0, 2)).toBeUndefined(); expect(ask('Darkness', 'pawn', 1, 1)).toBeUndefined();
  expect(ask('Haste', 'queen', -1, 0)).toEqual({ name: 'haste-1' }); expect(ask('Haste', 'queen', 0, 2, { index: 1 })).toEqual({ name: 'haste-2' }); expect(ask('Haste', 'queen', 0, -2, { index: 1 }), 'she never runs backwards').toBeUndefined(); expect(ask('Haste', 'queen', 0, 2)).toBeUndefined();
});
it('answers to the name that the real rules give to each move', () => {
  const plays: [film: string, by: string, other: string | undefined, hand: string, kings: string, fen: string, from: number, to: number][] = [
    ['hop-queen', 'queen', undefined, 'Vault', '', '6k1/8/8/8/3QP3/8/8/6K1 w - - 0 9', 27, 29], ['lift', 'knight', 'bishop', 'SkyLift', '', '6k1/8/8/8/3NB3/8/8/6K1 w - - 0 9', 27, 28],
    ['mercy', 'king-spirit', undefined, '', 'Spirit:Mercy,none', '6k1/8/8/4P3/3K4/8/8/8 w - - 0 9', 27, 45], ['darkness', 'king-shadow', undefined, '', 'Shadow:Darkness,none', '6k1/8/8/8/3K4/8/8/8 w - - 0 9', 27, 29], ['haste-1', 'queen', undefined, 'Haste', '', '7k/8/8/8/3Q4/8/8/6K1 w - - 0 9', 27, 28]];
  for (const [film, by, other, hand, kings, fen, from, to] of plays) {
    const cards = hand ? [hand] : [], rules = new GameRules({ ...POWERS_BALANCED, ...(kings ? { kings: parseKings(kings) } : {}), hands: [cards, cards] } as ConstructorParameters<typeof GameRules>[0]), before = rules.fromFen(fen);
    const move = rules.legalMoves(before).find(m => m.from === from && m.to === to && (!hand || !!m.power)), name = move && powerName(rules, before, move); expect(name, film).toBeTruthy();
    expect(cardFilm({ id: name!.id, index: name!.index, by, other, dx: (to & 7) - (from & 7), dy: (to >> 3) - (from >> 3), takes: move!.captures.length, over: ['pawn'], at: .5 })?.name, `${film} ${name!.id}`).toBe(film);
  }
});
describe.each(all)('$name',({ name, size, art }) => {
  it('is whole and not too heavy', () => { expect(castWhole(art)).toBe(true); expect(size).toBeLessThan(75 * 1024); });
  it('begins and ends with each figure as it stands on the board, in both armies', () => {
    for (const [clip, who] of Object.entries(WHO[name])) for (const army of armies(clip)) {
      const film = new CardFilm(art.sheet, 1, lead(name)), rest = dots(stands[who], stands[who].sheet.rest, army), way = { x: 152, up: 0 };
      for (const t of [0, Infinity]) expect(dots(art, film.act(clip, t, way, 3).cell!, army), `${clip} ${army} at ${t}`).toEqual(rest);
    }
  });
  it('begins on the first square and ends on the last one, near and far, to both sides, and never jumps', () => {
    for (const wide of [68, 77]) for (const [dx, dy] of WAYS[name]) for (const [clip] of Object.entries(WHO[name])) {
      if (clip === 'under' || clip.startsWith('king')) continue; const thrown = name === 'quake' ? THROWN[clip] : undefined, ahead = !!thrown || clip === 'a', side = (thrown ?? (clip === 'a' ? 1 : -1)) * Math.sign(dx) || 1, way = ahead ? { x: dx * wide, up: dy * 64 } : { x: -dx * wide, up: -dy * 64 }, film = new CardFilm(art.sheet, thrown || clip === 'a' ? side : -side, thrown ? clip : 'a');
      const a = film.act(clip, 0, way, 3), b = film.act(clip, Infinity, way, 3), there = film.act(clip, film.there + .1, way, 3), text = `${clip} ${dx} ${dy} ${wide}`;
      expect([a.x + 0, a.y + 0], text).toEqual([0, 0]); expect([b.x + 0, b.y + 0], text).toEqual([way.x + 0, way.up + 0]); expect([Math.abs(there.x - way.x) <= (dx || name !== 'hop-queen' ? 3 : 12), there.floorY + 0], text).toEqual([true, way.up + 0]);
      let x = 0, y = 0; for (let t = 0; t < film.end; t += 1000 / 60) { const now = film.act(clip, t, way, 3); expect(Math.hypot(now.x - x, now.y - y), `${text} at ${t.toFixed(0)}`).toBeLessThan(.36 * Math.max(Math.hypot(way.x, way.up), 76)); x = now.x; y = now.y; }
    }
  });
  it('goes straight up and down the board without a swing to the side', () => {
    for (const [dx, dy] of WAYS[name]) if (!dx) for (const clip of Object.keys(WHO[name])) {
      if (clip === 'under' || clip.startsWith('king')) continue; const film = new CardFilm(art.sheet, 1, name === 'quake' ? clip : 'a'); let last = film.act(clip, 0, { x: 0, up: dy * 64 }, 3).floorX, was = 0;
      const middle = ({ x, cell }: { x: number; cell?: number }) => { let n = 0, sum = 0; for (const [bx, , w, h] of blocksOf(art, cell!, 'white')) { n += w * h; sum += (bx + w / 2) * w * h; } return x + sum / n; };
      for (let t = 0; t < film.end; t += 1000 / 60) { const { floorX } = film.act(clip, t, { x: 0, up: dy * 64 }, 3); expect(Math.abs(floorX), `${clip} ${dy} at ${t.toFixed(0)}`).toBeLessThan(20); expect(Math.abs(floorX - last), `${clip} ${dy} at ${t.toFixed(0)}`).toBeLessThan(16); last = floorX; const body = middle(film.act(clip, t, { x: 0, up: dy * 64 }, 3)); expect(Math.abs(body), `body of ${clip} ${dy} at ${t.toFixed(0)}`).toBeLessThan(12); expect(Math.abs(body - was), `body of ${clip} ${dy} at ${t.toFixed(0)}`).toBeLessThan(12); was = body; }
    }
  });
  it('has pictures beside the figures that fit in one layer, and none of them stays', () => {
    const film = new CardFilm(art.sheet, -1, lead(name)), full = new Map<number, number>();
    for (let t = 0; t <= film.end + 50; t += 1000 / 60) { const now = new Map<number, number>(); for (const s of film.shows(t)) now.set(s.order, (now.get(s.order) ?? 0) + blocksOf(art, s.cell, 'white').length); for (const [order, n] of now) full.set(order, Math.max(full.get(order) ?? 0, n)); }
    for (const [order, n] of full) expect(n, `${name} layer ${order}`).toBeLessThan(500); expect([...film.shows(film.end + 1)]).toEqual([]);
  });
});
