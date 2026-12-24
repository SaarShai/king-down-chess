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

it.each([[false, 'flat'], [true, 'a fault']] as const)('without the code of the Painted board, online %s: %s', async (onLine, result) => {
  vi.stubGlobal('navigator', { onLine });
  const flat = renderer(); engines.flat.mockReturnValue(flat);
  vi.doMock('./painted-board', () => { throw new Error('no connection'); }); vi.resetModules();
  const { mountBoard } = await import('./board-api'), board = mountBoard(host(), undefined, { engine: 'painted' });
  board.setPosition(startPosition());
  // The offline install leaves that code out. With a connection the page shows its Try again, as before.
  if (result === 'flat') { await board.ready(); expect(flat.setPosition).toHaveBeenCalledOnce(); } else await expect(board.ready()).rejects.toThrow();
  expect(engines.flat).toHaveBeenCalledTimes(onLine ? 0 : 1);
  board.dispose(); vi.doMock('./painted-board', () => ({ mountPaintedBoard: engines.painted })); vi.resetModules();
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
