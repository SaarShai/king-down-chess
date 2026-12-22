import { readdirSync } from 'node:fs';
import { beforeEach, expect, it, vi } from 'vitest';
import { GameRules } from '../../game-rules';
import { parseKings } from '../../rules/rules';
import type { Move } from '../../rules/engine';
import type { MountOptions } from '../../interface/board-api';

const sound = vi.hoisted(() => ({ stop: vi.fn(), cue: { start: vi.fn(), contact: vi.fn(), finish: vi.fn() } }));
vi.mock('../sounds', () => ({ boardSounds: () => ({ stop: sound.stop, move: () => sound.cue }) }));
vi.mock('../sfx', () => ({ snd: { check: vi.fn() } }));
import { mountPixelBoard, warmPixelBoard } from './PixelBoard';

/** A canvas that writes down each drawing call. The board's own canvas is the first one. */
interface Canvas { id: number; width: number; height: number; style: Record<string, string>; dataset: Record<string, string>; calls: string[]; getContext(): unknown }
let canvases: Canvas[] = [], frames: (() => void)[] = [], listeners = new Map<string, Set<() => void>>(), page: { hidden: boolean };
function canvas(): Canvas {
  const calls: string[] = [], show = (v: unknown) => typeof v === 'object' && v ? `#${(v as Canvas).id ?? 'art'}` : String(v);
  const made: Canvas = { id: canvases.length, width: 0, height: 0, style: {}, dataset: {}, calls, getContext: () => context };
  const context = new Proxy({} as Record<string, unknown>, {
    get: (_t, key: string) => (...args: unknown[]) => { if (key === 'clearRect') calls.length = 0; calls.push(`${key}(${args.map(show)})`); if (key === 'getImageData') return { data: new Uint8ClampedArray(4 * (args[2] as number) * (args[3] as number)).fill(200) }; },
    set: (_t, key: string, value) => { calls.push(`${key}=${show(value)}`); return true; },
  });
  canvases.push(made); return made;
}
const frame = () => { const now = frames; frames = []; now.forEach(run => run()); };
/** Everything that the board draws in one picture. */
const picture = () => { frame(); return canvases[0].calls.join('\n'); };
const hide = (hidden: boolean) => { page.hidden = hidden; listeners.get('visibilitychange')?.forEach(run => run()); };

beforeEach(() => {
  vi.clearAllMocks(); canvases = []; frames = []; listeners = new Map(); page = { hidden: false };
  vi.stubGlobal('document', { get hidden() { return page.hidden; }, createElement: canvas,
    addEventListener: (type: string, run: () => void) => { listeners.set(type, (listeners.get(type) ?? new Set()).add(run)); }, removeEventListener: (type: string, run: () => void) => listeners.get(type)?.delete(run) });
  vi.stubGlobal('window', { setInterval: () => 0 });
  vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('Image', class { id = 'art'; onload = () => {}; set src(_url: string) { queueMicrotask(() => this.onload()); } });
  vi.stubGlobal('requestAnimationFrame', (run: (now: number) => void) => frames.push(() => run(performance.now())));
  vi.stubGlobal('cancelAnimationFrame', () => {});
});
const rules = new GameRules();
async function mount(options: MountOptions = {}) {
  const element = { clientWidth: 960, clientHeight: 1024, dataset: {} as Record<string, string>, append: vi.fn(), replaceChildren: vi.fn(), getBoundingClientRect: () => ({ left: 0, top: 0, width: 960, height: 1024 }) };
  const board = mountPixelBoard(element as unknown as HTMLElement, undefined, options); await board.ready();
  return { board, element };
}
/** Let the promises run, with no new frame. */
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

it('clears a shown mark: the board draws the position as before, and the position itself never changes', async () => {
  // Dark can freeze: only then does a frozen mark exist.
  const rules = new GameRules({ kings: parseKings('none,Frost:Freeze') }), { board } = await mount(), at = rules.fromFen('7k/8/8/8/8/8/8/KN6 w - - 0 1');
  board.setPosition(at, rules); const before = picture();
  board.showEffect('frozen', 1, 2); expect(picture()).not.toBe(before);
  board.clearEffect(1); expect(picture()).toBe(before);
  board.showEffect('frozen', 1); expect(picture()).not.toBe(before);
  board.clearEffect(); expect(picture()).toBe(before);
  // The next move starts from the true position: after it, the board draws the same as that position alone.
  board.setMotion('off'); board.showEffect('frozen', 1, 2);
  const move = rules.legalMoves(at).find(m => m.from === 1)!; await board.play(move); board.clearEffect(); const after = picture();
  board.setPosition(rules.makeMove(at, move), rules); expect(picture()).toBe(after);
});

it('a skipped fall leaves the mated King on the ground until the position changes', async () => {
  const onKingImpact = vi.fn(), { board } = await mount({ sceneHooks: { onKingImpact } as unknown as MountOptions['sceneHooks'] });
  const mate = rules.fromFen('R5k1/5ppp/8/8/8/8/8/K7 b - - 0 1'); expect(rules.legalMoves(mate)).toEqual([]);
  board.setPosition(mate, rules); expect(picture()).not.toContain('rotate(');
  const playing = board.play({ kind: 'fall', square: 62 }); await settle(); frame(); board.skip();
  expect((await playing).skipped).toBe(true); expect(picture()).toContain('rotate(');
  board.setPosition(mate, rules); expect(picture()).toContain('rotate('); // the same end again
  board.flip(true); expect(picture()).toContain('rotate(');
  board.setPosition(rules.fromFen('6k1/5ppp/8/8/8/8/8/K7 b - - 0 1'), rules); expect(picture()).not.toContain('rotate(');
  // On a hidden page the King falls at once, with no frame.
  hide(true); board.setPosition(mate, rules); expect((await board.play({ kind: 'fall', square: 62 })).skipped).toBe(false);
  expect(onKingImpact.mock.lastCall).toEqual([62, false]); expect(picture()).toContain('rotate(');
});

it('a page that becomes hidden ends the walk and its sound, and a move on a hidden page needs no frame', async () => {
  const onCaptureContact = vi.fn(() => true), { board } = await mount({ sceneHooks: { onCaptureContact } as unknown as MountOptions['sceneHooks'] });
  const at = rules.fromFen('k7/8/8/8/3p4/8/8/K2R4 w - - 0 1'), move = rules.legalMoves(at).find(m => m.from === 3 && m.to === 11)!, end = rules.makeMove(at, move);
  board.setPosition(at, rules); sound.stop.mockClear();
  const playing = board.play(move); await settle(); frame(); expect(sound.cue.start).toHaveBeenCalledOnce(); expect(sound.stop).not.toHaveBeenCalled();
  hide(true); expect(sound.stop).toHaveBeenCalled();
  expect((await playing).skipped).toBe(true); expect(sound.cue.finish).toHaveBeenCalledOnce();
  const shown = picture(); board.setPosition(end, rules); expect(picture()).toBe(shown);
  const reply = rules.legalMoves(end).find(m => m.from === 56)!; // the king steps, and the pawn stays to be taken
  board.setPosition(rules.makeMove(end, reply), rules);
  const take = rules.legalMoves(rules.makeMove(end, reply)).find(m => m.captures.includes(27))!;
  expect((await board.play(take)).skipped).toBe(false);
  expect(onCaptureContact.mock.calls).toEqual([[27, false, false]]); expect(sound.cue.contact).toHaveBeenCalledWith(true);
});

it.each([['Motion speed Off', 'off', false], ['reduced motion', 'normal', true]] as const)('%s during a move ends the move at once; the same setting again does not', async (_name, speed, less) => {
  const { board } = await mount(), at = rules.fromFen('k7/8/8/8/3p4/8/8/K2R4 w - - 0 1'), move = rules.legalMoves(at).find(m => m.from === 3 && m.to === 11)!, end = rules.makeMove(at, move);
  board.setMotion('normal', false); board.setPosition(at, rules);
  let ended = false; const playing = board.play(move).finally(() => { ended = true; }); await settle(); frame();
  board.setMotion('normal', false); await settle(); expect(ended).toBe(false);
  board.setMotion(speed, less); await settle(); expect(ended).toBe(true); expect((await playing).skipped).toBe(true);
  const shown = picture(); board.setPosition(end, rules); expect(picture()).toBe(shown);
});

const powerGame = new GameRules({ kings: parseKings('Frost:Freeze,Frost:Freeze') });
const POWERS = [
  ['Freeze', '4k3/8/8/3r4/8/2N5/8/4K3 w - - 0 1', { from: 35, to: 35, captures: [], power: 'freeze' }, 0],
  ['Burn', '4k3/8/8/4r3/8/8/1B6/4K3 w - - 0 1', { from: 9, to: 36, captures: [36], power: 'burn' }, 1],
  ['Burn by a Paladin, who leaves the board', '4k3/8/8/4r3/8/8/1L6/4K3 w - - 0 1', { from: 9, to: 36, captures: [36], power: 'burn', selfRemove: true }, 1],
  ['Earth Quake', '4k3/8/8/3pq3/4R3/8/8/K7 w - - 0 1', { from: 28, to: 28, captures: [], power: 'quake', pushes: [{ from: 35, to: 42 }, { from: 36, to: 44 }] }, 1],
] as const;
it.each(POWERS)('%s plays to the end, strikes one time and leaves the picture of the new position; a skip gives the same picture', async (_name, fen, action, blows) => {
  const { board } = await mount(), at = powerGame.fromFen(fen), move = action as unknown as Move, end = powerGame.makeMove(at, move);
  board.setPosition(end, powerGame); const target = picture();
  board.setPosition(at, powerGame); expect(picture()).not.toBe(target);
  // The clock of the test: each frame is 50 ms later.
  let now = performance.now(); const clock = vi.spyOn(performance, 'now').mockImplementation(() => now), middle: string[] = [];
  let done = false; const playing = board.play(move).then(result => { done = true; return result; });
  for (let i = 0; i < 80 && !done; i++) { await settle(); now += 50; middle.push(picture()); }
  expect(done).toBe(true); expect((await playing).skipped).toBe(false); clock.mockRestore();
  expect(middle.some(shown => shown.split('\n').length > target.split('\n').length)).toBe(true);
  expect(sound.cue.contact.mock.calls.length).toBeGreaterThanOrEqual(blows); expect(picture()).toBe(target);
  board.setPosition(at, powerGame); const again = board.play(move); await settle(); frame(); board.skip();
  expect((await again).skipped).toBe(true); expect(picture()).toBe(target);
});

it('a figure whose ice ends with a move is free after it', async () => {
  const { board } = await mount(), at = powerGame.fromFen('4k3/8/8/3r4/8/2N5/8/4K3 w - - 0 1'), cold = powerGame.makeMove(at, { from: 35, to: 35, captures: [], power: 'freeze' } as unknown as Move);
  // Light and then Dark make an ordinary move; the mark ends with one of them, and the board shows no ice after it.
  let pos = cold; const ice = () => picture().split('\n').length, drawn: number[] = [];
  for (let i = 0; i < 2; i++) {
    const walk = powerGame.legalMoves(pos).find(m => !m.power && !m.captures.length && m.from !== 35)!; board.setMotion('off'); board.setPosition(pos, powerGame); drawn.push(ice()); await board.play(walk);
    pos = powerGame.makeMove(pos, walk); const shown = picture(); board.setPosition(pos, powerGame); expect(picture()).toBe(shown); drawn.push(ice());
  }
  expect(drawn.at(-1)).toBeLessThan(drawn[0]);
});

it('dispose takes the board and its listeners away', async () => {
  const { board, element } = await mount(); expect(element.dataset.engine).toBe('pixel');
  expect(listeners.get('visibilitychange')?.size).toBe(1); board.dispose();
  expect(listeners.get('visibilitychange')?.size).toBe(0); expect(element.dataset.engine).toBeUndefined(); expect(element.replaceChildren).toHaveBeenCalled();
});

it('fetches its code, its sheet and each still picture for play without a connection', async () => {
  const load = vi.fn(async (_url: string) => new Response('')); vi.stubGlobal('fetch', load);
  await warmPixelBoard(); const urls = load.mock.calls.map(([url]) => url);
  expect(urls.filter(url => url.startsWith('/ui/')).sort()).toEqual(readdirSync('public/ui/pixel').map(file => `/ui/pixel/${file}`).sort());
  expect(urls.filter(url => !url.startsWith('/ui/')).map(url => url.replace(/^.*\/|\?.*$/g, ''))).toEqual(['PixelBoard.ts', 'atlas.webp']);
});
