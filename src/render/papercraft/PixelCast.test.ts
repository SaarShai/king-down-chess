import { Vector3 } from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { lineupNames, nextIdlers, nextQuiet, PixelCast, slowDevice, type CastFigure, type CastTextures } from './PixelCast';
import type { CastPlayer } from '../pixel/cast/clips';
import type { MeetFigure } from './PixelMeet';
import { loadCast } from '../pixel/cast/load';
import { idleMatch } from '../pixel/cast/idle';
import { tellSpeech } from '../sfx';

vi.mock('../pixel/cast/load', () => {
  const frame = (cell: number) => [cell, 0, 0, 200] as const;
  const sheet = { mirror: false, rest: 0, codes: 2, fx: [], cells: [[0, 0, 1, 1, 0], [0, 0, 1, 1, 0]], clips: { stand: { loop: true, frames: [frame(0), frame(1)] } }, marks: {}, colours: { white: ['#000000', '#ffffff'], black: ['#000000', '#102030'] } };
  const own = { ...sheet, clips: { ...sheet.clips, idle: { loop: false, painted: true, frames: [frame(0), ...Array.from({ length: 11 }, () => frame(1))] }, ready: { loop: false, frames: [frame(1)] } } }; // painted: a quiet moment of 2400 ms
  return { blocksOf: () => [], filmNames: () => [], riseNames: (has = (_name: string) => true) => ['film/queen-rise', 'film/rook-promote'].filter(film => has(film.slice(5).split('-')[0])), castNames: () => ['pawn', 'queen', 'rook', 'bishop', 'ogre', 'king-frost'], loadCast: vi.fn(async (name: string) => name === 'queen' ? undefined : { sheet: ['rook', 'bishop', 'ogre'].includes(name) ? own : sheet, width: 1, height: 1, numbers: new Uint8Array([1]) }),
    cardsOf: (powers: ReadonlySet<string>) => [...powers].map(power => `card/${power}`), endingsOf: (king: string) => king.startsWith('king-') ? [`end/${king}-win`, `end/${king}-lose`] : [] };
});

beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout })); vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false, querySelector: () => null })); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
class One implements CastFigure {
  free = true; lowUntil?: number; player?: CastPlayer; art?: CastTextures; meets?: CastTextures; role?: MeetFigure['role'];
  root = { position: new Vector3(), visible: true }; square = 0; pieceCode = 1; looks = 1;
  constructor(readonly castName: string) {}
  join(art: CastTextures, player: CastPlayer) { this.art = art; this.player = player; }
  learn(art: CastTextures) { this.meets = art; }
  requestRender() {}
}
const host = (figures: One[]) => ({ figures: new Set(figures), upload: vi.fn(), active: vi.fn(() => true), still: vi.fn(() => false), hurried: vi.fn(() => false), phone: () => false, idleAllowed: vi.fn(() => true), breathe: vi.fn(), tick: () => () => {} });

it('gives a figure its sheet, and leaves the one without a sheet as it is', async () => {
  const pawn = new One('pawn'), queen = new One('queen'), odd = new One('clown'), h = host([pawn, queen, odd]), cast = new PixelCast(h);
  for (const f of h.figures) cast.add(f);
  await vi.advanceTimersByTimeAsync(1);
  expect(pawn.player).toBeDefined(); expect(queen.player).toBeUndefined(); expect(odd.player).toBeUndefined();
  expect([...pawn.art!.colours.image.data!.subarray(257 * 4, 258 * 4)]).toEqual([0x10, 0x20, 0x30, 255]); // the black army, number 1
  // The figures come first, then what the pawn needs to meet another one. Each sheet is two textures, and comes one time.
  const late = new One('pawn'); cast.add(late); expect(late.player).toBeDefined(); expect(late.meets).toBeDefined(); expect(h.upload).toHaveBeenCalledTimes(6);
  expect(vi.mocked(loadCast).mock.calls.map(([name]) => name)).toEqual(['pawn', 'queen', 'meet/pawn', 'meet/props']);
  cast.dispose();
});
it('asks for the films of cards and then of the endings last, one after the other, never while a move runs, and finds an ending when it is here', async () => {
  const king = new One('king-frost'), h = Object.assign(host([king]), { powers: () => new Set(['Lift']) }), waiting: (() => void)[] = [], usual = vi.mocked(loadCast).getMockImplementation()!; vi.mocked(loadCast).mockClear();
  vi.mocked(loadCast).mockImplementation(async name => { const art = await usual(name); if (/^(card|end)\//.test(name)) await new Promise<void>(done => waiting.push(done)); return art; });
  const cast = new PixelCast(h), films = () => vi.mocked(loadCast).mock.calls.map(([name]) => name).filter(name => /^(card|end)\//.test(name)), next = async () => { waiting.shift()!(); await vi.advanceTimersByTimeAsync(4000); };
  cast.add(king); await vi.advanceTimersByTimeAsync(1); expect(films(), 'the figures come first').toEqual([]);
  h.active.mockReturnValue(false); await vi.advanceTimersByTimeAsync(4000); expect(films(), 'a move runs').toEqual([]); h.active.mockReturnValue(true);
  await vi.advanceTimersByTimeAsync(4000); expect(films()).toEqual(['card/Lift']); await vi.advanceTimersByTimeAsync(9000); expect(films(), 'the line is busy').toEqual(['card/Lift']);
  await next(); expect(films()).toEqual(['card/Lift', 'end/king-frost-win']); expect(cast.ending('king-frost', 'win')).toBeUndefined();
  await next(); await next(); expect(films()).toEqual(['card/Lift', 'end/king-frost-win', 'end/king-frost-lose']); expect(cast.card('Lift')).toBeDefined();
  await vi.advanceTimersByTimeAsync(9000); expect(films()).toHaveLength(3); vi.mocked(loadCast).mockImplementation(usual); cast.dispose();
});
it('asks for the films in which a Pawn becomes another figure when one has half of his way behind him, one time', async () => {
  const pawn = Object.assign(new One('pawn'), { square: 12 }), black = Object.assign(new One('pawn'), { square: 52, pieceCode: 17 }), h = host([pawn, black]), cast = new PixelCast(h), films = () => vi.mocked(loadCast).mock.calls.map(([name]) => name).filter(name => name.startsWith('film/'));
  vi.mocked(loadCast).mockClear(); cast.add(pawn); await vi.advanceTimersByTimeAsync(3000); expect(films()).toEqual([]); expect(cast.film('rook-promote')).toBeUndefined();
  black.square = 28; await vi.advanceTimersByTimeAsync(3000); expect(films()).toEqual(['film/queen-rise', 'film/rook-promote']); expect(cast.film('rook-promote')).toBeDefined();
  pawn.square = 44; await vi.advanceTimersByTimeAsync(6000); expect(films()).toHaveLength(2); cast.dispose();
  // A saved match opens with him there: they come at once.
  vi.mocked(loadCast).mockClear(); const again = new PixelCast(h); again.add(pawn); await vi.advanceTimersByTimeAsync(1); expect(films()).toHaveLength(2); again.dispose();
});
it('a Queen-free lineup never requests her promotion, even at half way', async () => {
  const pawn = Object.assign(new One('pawn'), { square: 12 });
  const h = Object.assign(host([pawn]), { promotes: () => 'lineup:RNAOKBLR:RNAOKBLR' });
  vi.mocked(loadCast).mockClear();
  const cast = new PixelCast(h); cast.add(pawn); await vi.advanceTimersByTimeAsync(3000);
  const asked = () => vi.mocked(loadCast).mock.calls.map(([name]) => name);
  expect(asked().filter(name => name.includes('queen') || name.includes('promote'))).toEqual([]);
  pawn.square = 44; await vi.advanceTimersByTimeAsync(3000);
  expect(asked()).toContain('film/rook-promote'); expect(asked().some(name => name.includes('queen'))).toBe(false);
  cast.dispose();
});
it('asks also for the figures of the lineup that have left the board: a Pawn can still become one', async () => {
  expect(lineupNames('standard')).toEqual([]); expect(lineupNames('lineup:RNAQKBLO:RNAQKBPO')).toEqual(['rook', 'knight', 'archer', 'queen', 'bishop', 'paladin', 'ogre']);
  const pawn = Object.assign(new One('pawn'), { square: 44 }), h = Object.assign(host([pawn]), { promotes: () => 'lineup:RNAQKBLO:RNAQKBLO' }); vi.mocked(loadCast).mockClear();
  const cast = new PixelCast(h); cast.add(pawn); await vi.advanceTimersByTimeAsync(1); expect(vi.mocked(loadCast).mock.calls.map(([name]) => name)).toContain('ogre'); cast.dispose();
});
it('does not bring a sheet to the board in the middle of a move', async () => {
  const pawn = new One('pawn'), h = host([pawn]), cast = new PixelCast(h); h.active.mockReturnValue(false);
  cast.add(pawn); await vi.advanceTimersByTimeAsync(900); expect(h.upload).not.toHaveBeenCalled();
  h.active.mockReturnValue(true); await vi.advanceTimersByTimeAsync(600); expect(pawn.player).toBeDefined(); cast.dispose();
});
it('asks for nothing and wakes nobody while motion is off, and begins when it comes on', async () => {
  const pawn = new One('pawn'), h = host([pawn]); h.active.mockReturnValue(false); h.still.mockReturnValue(true); vi.mocked(loadCast).mockClear();
  const cast = new PixelCast(h); cast.add(pawn); await vi.advanceTimersByTimeAsync(4000);
  expect(loadCast).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
  h.active.mockReturnValue(true); h.still.mockReturnValue(false); window.dispatchEvent(new Event('pointerdown')); await vi.advanceTimersByTimeAsync(3000);
  expect(pawn.player).toBeDefined(); cast.dispose(); expect(vi.getTimerCount()).toBe(0);
});
it('ends a calm loop when motion goes off', async () => {
  const pawn = new One('pawn'), h = host([pawn]), cast = new PixelCast(h); cast.add(pawn); await vi.advanceTimersByTimeAsync(1); pawn.player!.stand(); expect(pawn.player!.idling).toBe(true);
  h.active.mockReturnValue(false); h.still.mockReturnValue(true); await vi.advanceTimersByTimeAsync(3000);
  expect(pawn.player!.idling).toBe(false); expect(pawn.player!.pose()!.cell).toBe(0); expect(vi.getTimerCount()).toBe(0); cast.dispose();
});
it('does nothing on a hidden page', async () => {
  const pawn = new One('pawn'), h = host([pawn]), cast = new PixelCast(h); cast.add(pawn); (document as unknown as { hidden: boolean }).hidden = true;
  await vi.advanceTimersByTimeAsync(5000); expect(vi.getTimerCount()).toBe(0);
  (document as unknown as { hidden: boolean }).hidden = false; document.dispatchEvent(new Event('visibilitychange')); expect(vi.getTimerCount()).toBe(1); cast.dispose();
});
it('moves a few figures at a time, rests between them, and stops when nobody is there', async () => {
  const all = Array.from({ length: 12 }, () => new One('pawn')), h = host(all), cast = new PixelCast(h);
  for (const f of all) cast.add(f);
  await vi.advanceTimersByTimeAsync(600);
  expect(all.filter(f => f.player!.idling)).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(200); expect(h.breathe).toHaveBeenCalled(); expect(all.some(f => f.player!.idling)).toBe(false);
  await vi.advanceTimersByTimeAsync(120_000); h.breathe.mockClear();
  await vi.advanceTimersByTimeAsync(60_000); expect(h.breathe).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
  window.dispatchEvent(new Event('pointerdown')); await vi.advanceTimersByTimeAsync(4000); expect(h.breathe).not.toHaveBeenCalled();
  window.dispatchEvent(new Event('pointerup')); await vi.advanceTimersByTimeAsync(4000); expect(h.breathe).toHaveBeenCalled();
  cast.dispose(); expect(vi.getTimerCount()).toBe(0);
});
it('knows a slow device only from what the browser says for sure', () => {
  expect(slowDevice({ hardwareConcurrency: 4 })).toBe(false); // every iPhone
  expect(slowDevice({ deviceMemory: 2, hardwareConcurrency: 8 })).toBe(true); expect(slowDevice({ deviceMemory: 8, hardwareConcurrency: 4 })).toBe(true); expect(slowDevice({ deviceMemory: 8, hardwareConcurrency: 8 })).toBe(false);
});
it('gives every figure its turn', () => {
  for (const n of [1, 2, 5, 16, 24, 32]) { const free = Array.from({ length: n }, (_, i) => i), seen = new Set<number>(); for (let turn = 0; turn < 40; turn++) { const now = nextIdlers(free, turn, 3); expect(new Set(now).size).toBe(now.length); expect(now.length).toBeLessThanOrEqual(3); now.forEach(i => seen.add(i)); } expect(seen.size).toBe(n); }
});

/** A board with painted figures, and who has a quiet moment when: [start, end, figure]. `look` is asked every 100 ms. */
async function court(names: string[], set: (h: ReturnType<typeof host>) => void = () => {}) {
  const all = names.map(name => new One(name)), h = host(all); set(h); const cast = new PixelCast(h); for (const f of all) cast.add(f); await vi.advanceTimersByTimeAsync(1);
  const began: { at: number; one: number }[] = []; let was = -1, now = 0;
  const watch = async (ms: number, look: (at: number) => void = () => {}) => { for (let t = 0; t < ms; t += 100) { look(now); await vi.advanceTimersByTimeAsync(100); now += 100; const busy = all.flatMap((f, i) => f.player?.musing ? [i] : []); expect(busy.length).toBeLessThanOrEqual(1); if (busy.length && busy[0] !== was) began.push({ at: now, one: busy[0] }); was = busy[0] ?? -1; for (const f of all) if (f.player && !f.player.musing) f.player.update(100); } };
  return { all, h, cast, began, watch };
}
const press = (type: string) => window.dispatchEvent(new Event(type));
it('has a quiet moment seldom: the first after eight still seconds, then after 12 to 20, one figure at a time and never the same twice in a row', async () => {
  const { all, cast, began, watch } = await court(['rook', 'rook', 'bishop', 'pawn', 'ogre']);
  await watch(170_000, at => { if (at && at % 40_000 === 0) press('keydown'); }); // somebody is there
  expect(began[0].at).toBeGreaterThanOrEqual(8000); expect(began[0].at).toBeLessThan(12_000); expect(began.length).toBeGreaterThan(6);
  for (const [i, b] of began.entries()) if (i) { const gap = b.at - began[i - 1].at - 2400; expect(gap).toBeGreaterThanOrEqual(11_500); const touched = Math.floor(b.at / 40_000) > Math.floor(began[i - 1].at / 40_000); expect(gap).toBeLessThan(touched ? 28_500 : 21_500); /* a key counts the eight still seconds anew */ expect(b.one).not.toBe(began[i - 1].one); expect(all[b.one].castName).not.toBe(all[began[i - 1].one].castName); }
  expect(new Set(began.map(b => b.one)).size).toBe(4); expect(began.some(b => all[b.one].castName === 'pawn')).toBe(false); // everybody who has one; the pawn has none here
  cast.dispose(); expect(vi.getTimerCount()).toBe(0);
});
it('has no quiet moment while a hand, a low clock, a voice, a film or a move is there, and counts the still seconds anew', async () => {
  let low = true; const hands = [
    { on: () => press('pointerdown'), off: () => press('pointerup') },
    { on: () => press('pointermove'), off: () => {} , again: true },
    { on: () => tellSpeech(14), off: () => {} },
  ];
  for (const { on, off, again } of hands) { const { cast, began, watch } = await court(['rook', 'bishop']); on(); await watch(14_000, () => { if (again) on(); }); expect(began).toEqual([]); off(); await watch(7000); expect(began).toEqual([]); await watch(3000); expect(began).toHaveLength(1); cast.dispose(); }
  const clock = await court(['rook', 'bishop'], h => h.hurried.mockImplementation(() => low)); await clock.watch(20_000); expect(clock.began).toEqual([]); low = false; await clock.watch(7000); expect(clock.began).toEqual([]); await clock.watch(3000); expect(clock.began).toHaveLength(1); clock.cast.dispose();
  const move = await court(['rook', 'bishop']); move.h.active.mockReturnValue(false); await move.watch(15_000); expect(move.began).toEqual([]); move.h.active.mockReturnValue(true); await move.watch(7000); expect(move.began).toEqual([]); await move.watch(3000); expect(move.began).toHaveLength(1); move.cast.dispose();
  const film = await court(['rook', 'bishop']); film.all[0].role = {} as never; await film.watch(15_000); expect(film.began).toEqual([]); film.all[0].role = undefined; await film.watch(10_000); expect(film.began).toHaveLength(1); film.cast.dispose();
  const held = await court(['rook', 'bishop']); held.all[0].player!.ready(true); await held.watch(15_000); expect(held.began).toEqual([]); held.cast.dispose(); // one of them is chosen
});
it('ends a quiet moment at once for a finger and for a move', async () => {
  for (const end of [(_c: PixelCast) => { press('pointerdown'); press('pointerup'); }, (c: PixelCast) => c.hush()]) {
    const { all, h, cast, began, watch } = await court(['rook', 'bishop']); while (!began.length) await watch(500); h.breathe.mockClear(); end(cast); expect(all.some(f => f.player!.musing)).toBe(false); expect(h.breathe).toHaveBeenCalled(); await watch(7500); expect(began).toHaveLength(1); cast.dispose();
  }
});
it('has no quiet moment with less motion, on a hidden page, on a slow device or when nobody is there', async () => {
  const still = await court(['rook', 'bishop'], h => h.still.mockReturnValue(true)); await still.watch(30_000); expect(still.began).toEqual([]); still.cast.dispose();
  const off = await court(['rook', 'bishop']); while (!off.began.length) await off.watch(500); off.h.still.mockReturnValue(true); off.h.active.mockReturnValue(false); await off.watch(500); expect(off.all.some(f => f.player!.musing)).toBe(false); off.cast.dispose(); // it goes off in the middle of one
  const away = await court(['rook', 'bishop']); (document as unknown as { hidden: boolean }).hidden = true; await away.watch(30_000); expect(away.began).toEqual([]); away.cast.dispose(); (document as unknown as { hidden: boolean }).hidden = false;
  const slow = await court(['rook', 'bishop']); (slow.cast as unknown as { half: boolean }).half = true; await slow.watch(30_000); expect(slow.began).toEqual([]); slow.cast.dispose();
  const alone = await court(['rook', 'bishop']); await alone.watch(70_000); const { length } = alone.began; expect(length).toBeGreaterThan(1); await alone.watch(60_000); expect(alone.began).toHaveLength(length); expect(vi.getTimerCount()).toBe(0); alone.cast.dispose();
});
it('chooses another kind of figure than the last one, and nobody when only the last one is there', () => {
  const [a, b, c] = ['rook', 'rook', 'ogre'].map(castName => ({ castName })); expect(nextQuiet([a, b, c], [a])).toBe(c); expect(nextQuiet([a, b], [a])).toBe(b); expect(nextQuiet([a], [a])).toBeUndefined(); expect(nextQuiet([a], [])).toBe(a);
});

it('only plays on a visible live board, excluding puzzles, previews, replays and staged positions', () => {
  const game = { isConnected: true, style: { visibility: '' }, dataset: { state: 'ready', armed: '' }, matches: (selector: string) => selector.includes(attribute) };
  const board = { style: { visibility: '' }, closest: (name: string) => name === '.play-game' ? game : board } as unknown as HTMLElement;
  let attribute = 'none';
  expect(idleMatch(board)).toBe(true);
  expect(idleMatch({ closest: () => null } as unknown as HTMLElement)).toBe(false);
  game.style.visibility = 'hidden'; expect(idleMatch(board)).toBe(false); game.style.visibility = '';
  game.dataset.state = 'draft'; expect(idleMatch(board)).toBe(false); game.dataset.state = 'ready';
  for (attribute of ['data-puzzle', 'data-look-shelf', 'data-looking', 'data-replaying', 'data-waits']) expect(idleMatch(board)).toBe(false);
});

it('staggers the standing drawings on a painted board and reuses the textures through a quiet act', async () => {
  const { all, h, cast, watch, began } = await court(['rook', 'bishop', 'ogre', 'pawn']);
  const uploads = h.upload.mock.calls.length, seen = new Set<number>();
  const frozen = all[2]; frozen.free = false;
  await watch(7500, () => {
    const low = all.filter(f => f.player!.pose()!.cell !== 0);
    expect(low.length).toBeLessThanOrEqual(1);
    expect(low).not.toContain(frozen);
    for (const f of low) seen.add(all.indexOf(f));
  });
  expect(seen.size).toBe(3);
  expect(began).toHaveLength(0);
  expect(h.breathe.mock.calls.length).toBeLessThan(20);
  await watch(1000); expect(began).toHaveLength(1);
  const actor = all[began[0].one];
  expect(actor.free).toBe(true);
  h.breathe.mockClear();
  const others = new Set<One>();
  await watch(1700, () => {
    for (const f of all) if (f !== actor && f.player!.pose()!.cell !== 0) others.add(f);
  });
  expect(actor.player!.musing).toBe(true);
  expect(others.size).toBeGreaterThan(0);
  expect(others.has(frozen)).toBe(false);
  expect(h.breathe.mock.calls.length).toBeLessThanOrEqual(4);
  await watch(700);
  expect(actor.player!.musing).toBe(false);
  expect(h.upload).toHaveBeenCalledTimes(uploads);
  cast.dispose();
});

it('interrupts a breath synchronously, respects a staged position and resumes on a live board', async () => {
  const { all, h, cast, watch, began } = await court(['rook', 'bishop']);
  await watch(600);
  expect(all.some(f => f.player!.standing)).toBe(true);
  press('pointerdown');
  expect(all.every(f => f.player!.pose()!.cell === 0 && !f.player!.standing)).toBe(true);
  h.idleAllowed.mockReturnValue(false); press('pointerup'); h.breathe.mockClear();
  await watch(15_000); expect(h.breathe).not.toHaveBeenCalled(); expect(began).toEqual([]);
  h.idleAllowed.mockReturnValue(true); await watch(4000); expect(h.breathe).toHaveBeenCalled();
  await watch(5000); expect(began).toHaveLength(1);
  (document as unknown as { hidden: boolean }).hidden = true;
  document.dispatchEvent(new Event('visibilitychange'));
  expect(all.some(f => f.player!.musing || f.player!.standing)).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
  cast.dispose();
});

it('can learn just the idle reel after a timeout, including for a new figure of the same kind', async () => {
  const base = (await loadCast('pawn'))!, painted = (await loadCast('bishop'))!;
  let arrive!: (art: typeof painted) => void;
  vi.mocked(loadCast).mockResolvedValueOnce({ ...base, quiet: new Promise(resolve => { arrive = resolve; }) });
  const { all, h, cast, watch, began } = await court(['pawn']);
  const first = all[0].player!;
  expect(first.has('idle')).toBe(false);
  h.active.mockReturnValue(false); arrive(painted);
  await watch(500); expect(first.has('idle')).toBe(false);
  h.active.mockReturnValue(true); await watch(1000);
  const another = new One('pawn'); cast.add(another);
  for (const f of [...all, another]) {
    expect(f.player!.sheet).toBe(base.sheet);
    expect(f.player!.has('idle')).toBe(true);
    expect(f.player!.has('ready')).toBe(false);
    expect(f.art!.quiet?.art).toBe(painted);
  }
  await watch(12_000); expect(began).toHaveLength(1);
  cast.dispose();
});

it('does not draw a held act again when every bystander is still', async () => {
  const { all, h, cast, watch, began } = await court(['rook']);
  while (!began.length) await watch(100);
  await watch(350);
  h.breathe.mockClear();
  await watch(1700);
  expect(all[0].player!.musing).toBe(true);
  expect(h.breathe).not.toHaveBeenCalled();
  cast.dispose();
});

it('keeps a focused board alive at a lower rate during a long think and sleeps on blur', async () => {
  Object.assign(document, { hasFocus: () => true });
  const { h, cast, watch, began } = await court(['rook', 'bishop', 'pawn', 'ogre']);
  await watch(70_000);
  const acts = began.length;
  h.breathe.mockClear();
  await watch(24_000);
  expect(began.length).toBe(acts);
  expect(h.breathe.mock.calls.length).toBeGreaterThan(1);
  expect(h.breathe.mock.calls.length).toBeLessThan(12);
  press('blur');
  h.breathe.mockClear();
  await watch(10_000);
  expect(h.breathe).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
  press('focus');
  await watch(10_000);
  expect(began.length).toBeGreaterThan(acts);
  cast.dispose();
});

it('staggers both ranks from the first seconds even when only the offline atlas is available', async () => {
  const all = Array.from({ length: 32 }, () => new One('queen')), h = host(all);
  h.phone = () => true;
  const cast = new PixelCast(h);
  for (const f of all) cast.add(f);
  const seen = new Set<One>();
  for (let i = 0; i < 320; i++) {
    await vi.advanceTimersByTimeAsync(100);
    const now = all.filter(f => f.lowUntil);
    expect(now.filter(f => !seen.has(f)).length).toBeLessThanOrEqual(1);
    for (const f of now) seen.add(f);
    if (i === 24) expect(seen.size).toBeGreaterThanOrEqual(3);
  }
  expect(seen.size).toBe(all.length);
  expect(h.breathe.mock.calls.length).toBeLessThan(100);
  press('pointerdown');
  expect(all.every(f => !f.lowUntil)).toBe(true);
  cast.dispose();
});
