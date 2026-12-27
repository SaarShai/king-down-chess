import { readdirSync } from 'node:fs';
import { beforeEach, expect, it, vi } from 'vitest';
import { GameRules } from '../../game-rules';
import { POWERS_BALANCED, parseKings } from '../../rules/rules';
import { RELEASED_CARDS } from '../../content/cards';
import { SHARED_MECHANICS } from '../../../tools/fixtures/shared-mechanics';
import type { CardName, Move, Position } from '../../rules/engine';
import type { MountOptions } from '../../interface/board-api';

const sound = vi.hoisted(() => ({ stop: vi.fn(), cue: { start: vi.fn(), contact: vi.fn(), finish: vi.fn() } }));
vi.mock('../sounds', () => ({ boardSounds: () => ({ stop: sound.stop, move: () => sound.cue, kingElement() {}, promote() {} }) }));
vi.mock('../sfx', () => ({ snd: { check: vi.fn() } }));
// The sheet has its own tests (PixelBoardSheet.test.ts).
vi.mock('./PixelBoardSheet', async original => ({ ...await original<object>(), pixelSheet: async () => ({ sheet: { id: 'art' } }), loadPixelArt: async () => ({ id: 'art' }) }));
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
  vi.stubGlobal('window', { setInterval: () => 0, addEventListener() {}, removeEventListener() {} });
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

/** Play `move` on a clock where each frame is 50 ms later. The end is the picture of the new position, and a skip gives the same picture. */
async function plays(context: GameRules, at: Position, move: Move): Promise<{ middle: string[]; target: string }> {
  const { board } = await mount(), end = context.makeMove(at, move), middle: string[] = [];
  board.setPosition(end, context); const target = picture(); board.setPosition(at, context); picture(); sound.cue.contact.mockClear();
  let now = performance.now(), done = false; const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
  const playing = board.play(move).then(result => { done = true; return result; });
  for (let i = 0; i < 160 && !done; i++) { await settle(); now += 50; middle.push(picture()); }
  clock.mockRestore(); expect(done).toBe(true); expect((await playing).skipped).toBe(false); expect(picture()).toBe(target);
  expect(sound.cue.contact.mock.calls.length).toBeGreaterThanOrEqual(move.captures.length || 1);
  board.setPosition(at, context); const again = board.play(move); await settle(); frame(); board.skip(); await again; expect(picture()).toBe(target);
  board.dispose(); return { middle, target };
}
const CARDS = RELEASED_CARDS.map(card => SHARED_MECHANICS.find(row => row.id === card.fixtureId)!);
const cardGame = (hand: CardName[], kings?: string) => new GameRules({ ...POWERS_BALANCED, ...(kings ? { kings: parseKings(kings) } : {}), hands: [hand, hand] });
it.each([
  ['CrashLanding', '6k1/3q4/4a1a1/8/8/8/8/KN6 w - - 13 8', 'Nb1-f6!CL', '#ffc25b'],
  ['GiftRing', '7k/8/8/8/1r6/2Pn4/8/1R5K w - - 0 1', '!GR:c3', '#44d8e0'],
] as const)('%s shows the effect, settles and skips to the same position', async (id, fen, lan, colour) => {
  const context = cardGame([id]), at = context.fromFen(fen);
  const move = context.legalMoves(at).find(m => context.toLan(at, m) === lan)!;
  const { middle, target } = await plays(context, at, move);
  expect(middle.some(frame => frame.includes(colour))).toBe(true);
  expect(target).not.toContain(colour);
});

it.each(CARDS.map(row => [row.id, row] as const))('%s: each action plays to the picture of the new position', async (_id, row) => {
  const context = cardGame(row.setup.hand as CardName[], row.setup.kings); let at = context.fromFen(row.setup.fen!);
  for (const lan of row.actions) { const move = context.legalMoves(at).find(m => context.toLan(at, m) === lan)!; expect(move, lan).toBeDefined(); await plays(context, at, move); at = context.makeMove(at, move); }
});
it.each(CARDS.filter(row => row.id !== 'card-mirrorb').map(row => [row.id, row] as const))('Mirror played as %s', async (_id, row) => {
  const own = cardGame(row.setup.hand as CardName[], row.setup.kings), at = own.fromFen(row.setup.fen!), first = own.legalMoves(at).find(m => own.toLan(at, m) === row.actions[0])!;
  const context = new GameRules({ ...own.rules, hands: [['MirrorB', ...row.setup.hand as CardName[]], []] }), same = (m: Move) => JSON.stringify([m.power, m.from, m.to, m.promo, m.drop, m.captures, m.pushes]);
  const move = context.legalMoves(at).find(m => m.via === 'mirrorb' && same(m) === same(first))!; expect(move).toBeDefined(); await plays(context, at, move);
});

/** One move of each shape: the piece, a capture, a chain, a figure that leaves the board, Mirror. */
const shapes = (context: GameRules, at: Position) => [...new Map(context.legalMoves(at).filter(m => m.power).map(m => [[m.power, m.via, at.board[m.from] & 15, m.captures.length, m.selfRemove, m.promo, m.from === m.to].join(), m])).values()];
it.each(CARDS.map(row => [row.id, row] as const))('%s: each shape of move in a full position ends right for both armies, also on a turned board and with less motion', async (_id, row) => {
  const card = row.setup.hand![0] as CardName, context = cardGame(card === 'MirrorB' ? ['MirrorB', 'Control', 'Burn', 'FireStarter', 'SkyLift'] : [card]);
  const { board } = await mount(); let turned = false, seen = 0;
  for (const fen of ['r2qk2r/pl3pop/2nb1a2/3Ps3/2S1pN2/2BM1A2/PL3POP/R2QK2R w - - 0 1 lQRNqrn', 'r2qk2r/pl3pop/2nb1a2/3Ps3/2S1pN2/2BM1A2/PL3POP/R2QK2R b - - 0 1 lQRNqrn', '7k/P5sP/1b2p3/2S2n2/1p1L4/6m1/5a2/K6R w - - 0 1 lQ', '1n2k2r/8/8/8/8/8/8/R2QK3 w - - 0 1', 'r2qk3/8/8/8/8/8/8/1N2K2R b - - 0 1']) {
    const at = context.fromFen(fen);
    for (const move of shapes(context, at)) {
      board.flip(turned = !turned); board.setMotion('normal', false); const end = context.makeMove(at, move); board.setPosition(at, context);
      let now = performance.now(), done = false; const clock = vi.spyOn(performance, 'now').mockImplementation(() => now), playing = board.play(move).then(() => { done = true; });
      for (let i = 0; i < 160 && !done; i++) { await settle(); now += 100; frame(); }
      clock.mockRestore(); expect(done, context.toLan(at, move)).toBe(true); await playing; const shown = picture(); board.setPosition(end, context); expect(picture() === shown, context.toLan(at, move)).toBe(true); seen++;
      board.setMotion('normal', true); board.setPosition(at, context); const quiet = board.play(move); await settle(); board.skip(); await quiet; const calm = picture(); board.setPosition(end, context); expect(picture() === calm).toBe(true);
    }
  }
  expect(seen).toBeGreaterThan(0);
}, 20000);

it('ice goes with a frozen figure that is pushed, and does not break', async () => {
  const context = cardGame(['Freeze']), start = context.fromFen('k7/8/8/8/3r4/3O4/8/K7 w - - 0 1');
  const at = context.makeMove(start, context.legalMoves(start).find(m => m.power === 'freeze' && m.to === 27)!), push = context.legalMoves(at).find(m => m.shove?.from === 27)!; expect(push).toBeDefined();
  // In the still pictures, the lines that differ between a frozen and a free figure are the ice. No picture of the push may lose them.
  const { board } = await mount(), count = (pos: Position) => { board.setPosition(pos, context); return picture().split('\n').filter(line => line.startsWith('drawImage')).length; }, cold = count(at);
  const { middle } = await plays(context, at, push); for (const shown of middle) expect(shown.split('\n').filter(line => line.startsWith('drawImage')).length).toBeGreaterThanOrEqual(cold);
});

it('the end of Firewall draws the board one time for each frame, and a change of piece view shows the right mark at once', async () => {
  const context = cardGame(['Firewall']), start = context.fromFen('4k3/8/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1'), at = context.makeMove(start, context.legalMoves(start).find(m => m.power === 'firewall')!), rest = context.makeMove(at, context.legalMoves(at).find(m => m.pass)!);
  const { board } = await mount(); board.setPosition(rest, context); const fire = picture(), plain = { complete: false, naturalWidth: 0 } as HTMLImageElement;
  board.setSymbols(() => plain); const signs = picture(); board.setPosition(rest, context); expect(picture()).toBe(signs); board.setSymbols(undefined); expect(picture()).toBe(fire);
  const reply = context.legalMoves(rest).find(m => !m.power && !m.pass)!, playing = board.play(reply); await settle();
  for (let i = 0; i < 4; i++) { const shown = picture(); expect(shown.split('\n').filter(line => line.startsWith('clearRect')).length).toBe(1); await settle(); }
  board.skip(); await playing;
});

/** Play Freeze with 20 ms for each frame. `change` runs before each frame; the result is the frame count and the pictures. */
async function freezeFrames(change: (board: Awaited<ReturnType<typeof mount>>['board'], n: number) => void) {
  const context = cardGame(['Freeze']), at = context.fromFen('k7/8/8/8/3r4/3O4/8/K7 w - - 0 1'), move = context.legalMoves(at).find(m => m.power === 'freeze' && m.to === 27)!;
  canvases = []; frames = []; let clock = 0, over = false, n = 0; const time = vi.spyOn(performance, 'now').mockImplementation(() => clock), shown: string[] = [];
  try {
    const { board } = await mount(); board.setPosition(at, context); picture(); void board.play(move).then(() => { over = true; }); await settle();
    while (!over && n < 400) { change(board, n++); clock += 20; frame(); shown.push(canvases[0].calls.join('\n')); await settle(); }
    board.setPosition(context.makeMove(at, move), context); return { n, shown, end: picture() };
  } finally { time.mockRestore(); }
}

it('a change of speed during a move goes on from the same picture', async () => {
  const normal = await freezeFrames(() => {}), fast = await freezeFrames((board, n) => { if (!n) board.setMotion('fast'); }), slower = await freezeFrames((board, n) => { if (!n) board.setMotion('fast'); if (n === 10) board.setMotion('normal'); });
  // Ten fast frames show the time of twenty normal frames; the rest then plays at the normal speed.
  expect(fast.n).toBeLessThan(normal.n * .6); expect(Math.abs(slower.n - (normal.n - 10))).toBeLessThanOrEqual(2);
  const places = (shown: string) => shown.replace(/#\d+/g, '#'); // the numbers of the pictures follow the order in which they were made
  expect(places(slower.shown[10])).toBe(places(normal.shown[20])); expect(places(normal.shown[20])).not.toBe(places(normal.shown[10]));
});

it('a fault in one drawing does not stop the board', async () => {
  const faults: unknown[] = [], real = requestAnimationFrame;
  vi.stubGlobal('requestAnimationFrame', (run: (now: number) => void) => real(now => { try { run(now); } catch (fault) { faults.push(fault); } }));
  const { n, shown, end } = await freezeFrames((_board, n) => { if (n === 12) { const calls = canvases[0].calls, push = calls.push.bind(calls); calls.push = (...lines: string[]) => { calls.push = push; throw new Error(`no picture for ${lines[0]}`); }; } });
  expect(faults).toHaveLength(1); expect(n).toBeLessThan(400); expect(shown.at(-1)).not.toBe(shown[12]); expect(end).toContain('drawImage');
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
  expect(urls.filter(url => !url.startsWith('/ui/')).map(url => url.replace(/^.*\/|\?.*$/g, ''))).toEqual(['PixelBoard.ts', 'atlas.bin']);
});

it('rings a square that a shot hit, fills the last move clearly, and outlines it for more contrast', async () => {
  const { board } = await mount(), shadows = [{ square: 12, opacity: .12 }, { square: 28, opacity: .24 }], marks = { rings: [], paths: [], steps: [], shadows };
  const count = (ink: string) => picture().split('\n').filter(call => call === `fillStyle=${ink}`).length;
  board.setPosition(rules.fromFen('7k/8/8/8/8/8/8/KN6 w - - 0 1'), rules);
  board.mark({ ...marks, hits: [28] }); expect(count('#c22f3b')).toBeGreaterThan(0);
  board.mark(marks); expect(count('#c22f3b')).toBe(0);
  const fills = [...picture().matchAll(/fillStyle=rgba\(242,183,61,([\d.]+)\)/g)].map(m => Number(m[1]));
  expect(fills).toHaveLength(2); expect(Math.min(...fills)).toBeGreaterThanOrEqual(.5);
  const plain = count('#241827');
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('prefers-contrast') }));
  board.mark({ ...marks }); expect(count('#241827')).toBeGreaterThan(plain);
});
