// The flat Pixel board with the living figures on, on a canvas that counts its pictures. The sheets are the real ones.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GameRules } from '../../game-rules';

const sound = vi.hoisted(() => ({ cue: { start: vi.fn(), contact: vi.fn(), finish: vi.fn() }, foot: vi.fn() }));
vi.mock('../sounds', () => ({ boardSounds: () => ({ stop() {}, move: () => sound.cue, kingElement() {}, promote() {}, footfall: sound.foot }) }));
vi.mock('../sfx', () => ({ snd: { check: vi.fn() } }));
vi.mock('./cast/switch', () => ({ LIVING_ON: true, living: true }));
const { asked, arts } = vi.hoisted(() => ({ asked: [] as string[], arts: new Map<string, unknown>() }));
vi.mock('./cast/load', async original => ({ ...await original<object>(), loadCast: (name: string) => { asked.push(name); return Promise.resolve(arts.get(name)); } })); // the Rook's sheet is lost
import { castArt } from './cast/load';
import { mountPixelBoard } from './PixelBoard';

for (const name of ['pawn', 'queen', 'knight', 'bishop', 'king-spirit', 'king-shadow']) arts.set(name, await castArt(new Uint8Array(readFileSync(new URL(`./cast/sheets/${name}.png`, import.meta.url)))));

let frames: (() => void)[] = [], made = 0, drawn: string[] = [];
function canvas() {
  const id = made++, show = (v: unknown) => typeof v === 'object' && v ? `#${(v as { id?: number }).id ?? 'art'}` : String(v);
  const context: Record<string, unknown> = new Proxy({} as Record<string, unknown>, {
    get: (_t, key: string) => (...args: number[]) => {
      if (key === 'clearRect' && !id) drawn = []; if (!id) drawn.push(`${key}(${args.map(show)})`);
      if (key === 'getImageData') return { data: new Uint8ClampedArray(args[2] * args[3] * 4), width: args[2], height: args[3] };
      if (key === 'createImageData') return { data: new Uint8ClampedArray(args[0] * args[1] * 4), width: args[0], height: args[1] };
      return key === 'measureText' ? { width: 8 } : undefined;
    }, set: () => true,
  });
  return { id, width: 0, height: 0, style: {}, dataset: {}, getContext: () => context };
}
beforeEach(() => {
  frames = []; made = 0; asked.length = 0; vi.useFakeTimers();
  vi.stubGlobal('document', { hidden: false, createElement: canvas, addEventListener() {}, removeEventListener() {} });
  vi.stubGlobal('window', { setInterval: () => 0, addEventListener() {}, removeEventListener() {} });
  vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('Image', class { id = 'art'; onload = () => {}; set src(_url: string) { queueMicrotask(() => this.onload()); } });
  vi.stubGlobal('requestAnimationFrame', (run: (now: number) => void) => frames.push(() => run(performance.now())));
  vi.stubGlobal('cancelAnimationFrame', () => {});
});
afterEach(() => { vi.useRealTimers(); });
const rules = new GameRules();
const tick = async () => { await vi.advanceTimersByTimeAsync(20); const now = frames; frames = []; now.forEach(run => run()); };
async function mount(still = false) {
  made = 0; // the board's own canvas is the first one
  const box = { left: 0, top: 0, width: 960, height: 960, right: 960, bottom: 960 }, element = { clientWidth: 960, clientHeight: 1024, dataset: {}, append() {}, replaceChildren() {}, getBoundingClientRect: () => box, parentElement: null };
  const board = mountPixelBoard(element as unknown as HTMLElement, undefined, {}); if (still) board.setMotion('normal', true);
  await vi.advanceTimersByTimeAsync(50); await board.ready(); await vi.dynamicImportSettled();
  return board;
}
it('draws a promotion with a capture to its end, for each new piece', async () => {
  const at = rules.fromFen('1r2k3/P5pp/8/8/3p4/2N5/PPP5/Q3K2R w - - 0 9'), moves = rules.legalMoves(at).filter(m => m.from === 48 && m.to === 57);
  expect(moves.length).toBeGreaterThanOrEqual(4);
  for (const move of moves) {
    const board = await mount(); board.setPosition(at, rules); await tick();
    expect(asked).toEqual(expect.arrayContaining(['pawn', 'queen', 'knight', 'rook']));
    let ended = false; const pictures = new Set<string>(), playing = board.play(move).then(() => { ended = true; });
    for (let i = 0; i < 400 && !ended; i++) { await tick(); pictures.add(drawn.join('\n')); }
    expect(ended).toBe(true); await playing; expect(pictures.size).toBeGreaterThan(12); board.dispose();
  }
});
it('asks for no sheet while the board shows no movement', async () => {
  const board = await mount(true); board.setPosition(rules.fromFen('4k3/8/8/8/3P4/8/8/4K3 w - - 0 1'), rules); await tick(); expect(asked).toEqual([]);
  board.setMotion('normal', false); await tick(); expect(asked).toContain('pawn'); board.dispose();
});

/** With the painted sheets of these figures, until `after`. */
async function paintedOnes(names: string[]) {
  const before = names.map(name => [name, arts.get(name)] as const); for (const name of names) arts.set(name, await castArt(new Uint8Array(readFileSync(new URL(`./cast/sheets/painted/${name}.png`, import.meta.url)))));
  return () => { for (const [name, art] of before) if (art) arts.set(name, art); else arts.delete(name); };
}
const play = async (fen: string, from: number, to: number, more: (board: Awaited<ReturnType<typeof mount>>, at: number) => void = () => {}, fast: 'normal' | 'fast' = 'normal', reuse?: Awaited<ReturnType<typeof mount>>) => {
  const at = rules.fromFen(fen), board = reuse ?? await mount(); board.setMotion(fast, false); board.setPosition(at, rules); await tick(); await tick(); sound.foot.mockClear();
  let ms = 0, ended = false; const pictures = new Set<string>(), move = rules.legalMoves(at).find(m => m.from === from && m.to === to)!, playing = board.play(move).then(() => { ended = true; });
  for (; ms < 6000 && !ended; ms += 20) { more(board, ms); await tick(); pictures.add(drawn.join('\n')); } await playing; return { ms, pictures: pictures.size, soles: sound.foot.mock.calls.length, board };
};
it('runs, walks one square, then walks the long way, with a sound at each plant', async () => {
  const back = await paintedOnes(['rook']);
  try {
    const fen = '4k3/8/8/8/8/8/8/R5K1 w - - 0 1';
    const first = await play(fen, 0, 5), { board } = first;
    const near = await play(fen, 0, 1, undefined, 'normal', board);
    const long = await play(fen, 0, 5, undefined, 'normal', board);
    const quickRun = await play(fen, 0, 5, undefined, 'fast', board);
    const quickWalk = await play(fen, 0, 5, undefined, 'fast', board);
    expect(first.soles).toBe(5); expect(quickRun.soles).toBe(5); expect(first.pictures).toBeGreaterThan(40);
    expect(long.soles).toBeGreaterThanOrEqual(9); expect(near.soles).toBeGreaterThanOrEqual(2); expect(long.pictures).toBeGreaterThan(25);
    expect(long.ms - near.ms).toBeGreaterThan(260); expect(long.ms - near.ms).toBeLessThan(380);
    expect(quickWalk.ms).toBeLessThan(long.ms); expect(quickRun.ms).toBeLessThan(first.ms);
    board.dispose();
  } finally { back(); }
});
it('lets a figure with a painted fall go in his own drawings, and a press ends it all at once', async () => {
  const back = await paintedOnes(['rook', 'bishop']); try {
    const fen = '4k3/8/8/8/3b4/8/8/3RK3 w - - 0 1', whole = await play(fen, 3, 27); expect(whole.pictures).toBeGreaterThan(20); whole.board.dispose();
    const cut = await play(fen, 3, 27, (board, at) => { if (at === 200) board.skip(); }); expect(cut.ms).toBeLessThan(whole.ms); cut.board.dispose();
  } finally { back(); }
});
