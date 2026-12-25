import { afterEach, expect, it, vi } from 'vitest';
import { mountBoard } from './board-api';
import { startPosition } from '../rules/setup';

const engines = vi.hoisted(() => ({
  stone: vi.fn(), figures: vi.fn(async () => 'pixel'), flat: vi.fn(), painted: vi.fn(),
}));
vi.mock('../render/papercraft/PapercraftView', () => ({ mountPapercraftBoard: engines.stone, pixelFactory: engines.figures }));
vi.mock('../render/pixel/PixelBoard', () => ({ mountPixelBoard: engines.flat }));
vi.mock('./painted-board', () => ({ mountPaintedBoard: engines.painted }));
const renderer = () => ({ ready: async () => {}, dispose: vi.fn(), setPosition: vi.fn(), select: vi.fn() });
const host = () => ({ dataset: {}, replaceChildren() {}, nextElementSibling: { removeAttribute: vi.fn() } }) as unknown as HTMLElement;

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

it.each([false, true])('plays on the flat Pixel board when the code of the Painted board does not come, online %s', async onLine => {
  vi.stubGlobal('navigator', { onLine });
  const flat = renderer(); engines.flat.mockReturnValue(flat);
  vi.doMock('./painted-board', () => { throw new Error('no connection'); }); vi.resetModules();
  const { mountBoard } = await import('./board-api'), board = mountBoard(host(), undefined, { engine: 'painted' });
  board.setPosition(startPosition());
  // The offline install leaves that code out, and a browser can say online on a line that is dead.
  await board.ready(); expect(flat.setPosition).toHaveBeenCalledOnce(); expect(engines.flat).toHaveBeenCalledOnce();
  board.dispose(); vi.doMock('./painted-board', () => ({ mountPaintedBoard: engines.painted })); vi.resetModules();
});

it('plays on the flat Pixel board when the line holds the code of the Painted board for ever', async () => {
  vi.useFakeTimers(); const flat = renderer(); engines.flat.mockReturnValue(flat);
  vi.doMock('./painted-board', () => new Promise(() => {})); vi.resetModules();
  try {
    const { mountBoard } = await import('./board-api'), board = mountBoard(host(), undefined, { engine: 'painted' });
    board.setPosition(startPosition());
    await vi.advanceTimersByTimeAsync(7900); expect(engines.flat).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200); await board.ready(); expect(flat.setPosition).toHaveBeenCalledOnce();
    board.dispose();
  } finally { vi.useRealTimers(); vi.doMock('./painted-board', () => ({ mountPaintedBoard: engines.painted })); vi.resetModules(); }
});

// On a first visit the offline install is not there yet, so the line can hold the code of both boards.
it('gives the page an error when the line holds the code of the flat Pixel board too, and draws nothing when it comes late', async () => {
  vi.useFakeTimers(); let bring!: (code: object) => void; const held = new Promise<object>(done => { bring = done; });
  vi.doMock('./painted-board', () => new Promise(() => {})); vi.doMock('../render/pixel/PixelBoard', () => held); vi.resetModules();
  try {
    const { mountBoard } = await import('./board-api'), board = mountBoard(host(), undefined, { engine: 'painted' });
    let end = 'waits'; board.ready().then(() => { end = 'stands'; }, () => { end = 'error'; });
    await vi.advanceTimersByTimeAsync(15_900); expect(end).toBe('waits');
    await vi.advanceTimersByTimeAsync(200); expect(end).toBe('error');
    vi.useRealTimers(); bring({ mountPixelBoard: engines.flat }); await import('../render/pixel/PixelBoard'); await new Promise(done => setTimeout(done));
    expect(engines.flat).not.toHaveBeenCalled(); expect(end).toBe('error');
    board.dispose();
  } finally {
    vi.useRealTimers(); vi.doMock('./painted-board', () => ({ mountPaintedBoard: engines.painted }));
    vi.doMock('../render/pixel/PixelBoard', () => ({ mountPixelBoard: engines.flat })); vi.resetModules();
  }
});

it('starts Pixel directly on its flat board when the browser has no WebGL2 API', async () => {
  vi.stubGlobal('WebGL2RenderingContext', undefined);
  const flat = renderer(), node = host();
  engines.flat.mockReturnValue(flat);
  const board = mountBoard(node, undefined, { engine: 'pixel' });
  board.setPosition(startPosition());
  await board.ready();
  expect(engines.figures).not.toHaveBeenCalled();
  expect(engines.stone).not.toHaveBeenCalled();
  expect(engines.painted).not.toHaveBeenCalled();
  expect(flat.setPosition).toHaveBeenCalledOnce();
  expect(node.nextElementSibling?.removeAttribute).toHaveBeenCalledWith('data-projected');
  board.dispose();
});

// The stone board puts its canvas in the page before it asks for a WebGL context. The flat board under that canvas stood
// about three squares too low.
it('clears what a stone board that could not start left behind before the flat Pixel board takes its place', async () => {
  vi.stubGlobal('WebGL2RenderingContext', class {});
  const left: string[] = [], seen: string[][] = [], node = Object.assign(host(), { replaceChildren() { left.length = 0; } });
  engines.stone.mockImplementationOnce(() => { left.push('canvas'); throw new Error('no context'); });
  engines.flat.mockImplementationOnce(() => { seen.push([...left]); return renderer(); });
  const board = mountBoard(node, undefined, { engine: 'pixel' });
  await board.ready();
  expect(engines.stone).toHaveBeenCalledOnce(); expect(seen).toEqual([[]]);
  board.dispose();
});

// An old browser has no DecompressionStream, and a phone without free memory gives no canvas for the sheet.
it('puts the figures of Paper on the stone board when this browser cannot make the Pixel figures', async () => {
  vi.stubGlobal('WebGL2RenderingContext', class {});
  const stone = renderer(), painted = renderer(); engines.stone.mockReturnValue(stone); engines.painted.mockReturnValue(painted);
  engines.figures.mockRejectedValueOnce(new Error('no inflate'));
  const board = mountBoard(host(), undefined, { engine: 'pixel' });
  board.setPosition(startPosition());
  await board.ready();
  expect(stone.setPosition).toHaveBeenCalledOnce(); expect(engines.stone.mock.calls[0][2].figures).toBeUndefined(); expect(engines.flat).not.toHaveBeenCalled();
  // The flat Pixel board needs the same sheet, so a lost context goes to Painted.
  engines.stone.mock.calls[0][2].onArtError('webgl-context-lost');
  await vi.waitFor(() => expect(painted.setPosition).toHaveBeenCalledOnce()); expect(engines.flat).not.toHaveBeenCalled();
  board.dispose();
});

it('takes the Painted board when a browser without WebGL2 cannot make the Pixel figures', async () => {
  vi.stubGlobal('WebGL2RenderingContext', undefined);
  const flat = { ...renderer(), ready: async () => { throw new Error('no inflate'); } }, painted = renderer(), told = vi.fn();
  engines.flat.mockReturnValue(flat); engines.painted.mockReturnValue(painted);
  const board = mountBoard(host(), undefined, { engine: 'pixel', onEngineFallback: told });
  board.setPosition(startPosition());
  await board.ready();
  expect(flat.dispose).toHaveBeenCalledOnce(); expect(painted.setPosition).toHaveBeenCalledOnce(); expect(told).toHaveBeenCalledOnce();
  board.dispose();
});

// The app and a resumed online game also pass onArtError: a picture that fails there shows Try again. A lost context must not.
it.each([['pixel', false], ['papercraft', false], ['pixel', true], ['papercraft', true]] as const)('uses the current figures after context loss, even if the table opened as %s (strict art: %s)', async (engine, strict) => {
  vi.stubGlobal('WebGL2RenderingContext', class {});
  const stone = renderer(), flat = renderer(), painted = renderer(), fallback = vi.fn(), fault = vi.fn();
  engines.flat.mockReturnValue(flat);
  engines.painted.mockReturnValue(painted);
  engines.stone.mockReturnValue(stone);
  const board = mountBoard(host(), undefined, { engine, onEngineFallback: fallback, onArtError: strict ? fault : undefined });
  const position = startPosition();
  board.setPosition(position);
  board.select(12, [20, 28]);
  await board.ready();
  const options = engines.stone.mock.calls[0][2];
  const pixel = engine === 'papercraft';
  expect(options.figures).toBe(pixel ? undefined : 'pixel');
  options.onFiguresChanged(pixel);
  options.onArtError('webgl-context-lost');
  const next = pixel ? flat : painted;
  await vi.waitFor(() => expect(next.select).toHaveBeenCalledWith(12, [20, 28], undefined));
  expect(next.setPosition).toHaveBeenCalledWith(position, undefined);
  expect(stone.dispose).toHaveBeenCalledOnce();
  expect(fallback).toHaveBeenCalledTimes(pixel ? 0 : 1);
  expect((pixel ? painted : flat).setPosition).not.toHaveBeenCalled();
  expect(fault).not.toHaveBeenCalled();
  board.dispose();
});

it('still reports a missing picture of the stone board, and of the board that replaces it, to a page that asks', async () => {
  vi.stubGlobal('WebGL2RenderingContext', class {});
  const stone = renderer(), painted = renderer(), fault = vi.fn();
  engines.stone.mockReturnValue(stone); engines.painted.mockReturnValue(painted);
  const board = mountBoard(host(), undefined, { engine: 'papercraft', onArtError: fault });
  await board.ready();
  const options = engines.stone.mock.calls[0][2];
  options.onArtError('/ui/pieces/ogre-w.webp');
  expect(fault).toHaveBeenCalledExactlyOnceWith('/ui/pieces/ogre-w.webp');
  expect(stone.dispose).not.toHaveBeenCalled();
  options.onArtError('webgl-context-lost');
  await vi.waitFor(() => expect(engines.painted).toHaveBeenCalledOnce());
  engines.painted.mock.calls[0][2].onArtError('/ui/pieces/guard-b.webp');
  expect(fault).toHaveBeenLastCalledWith('/ui/pieces/guard-b.webp');
  board.dispose();
});
