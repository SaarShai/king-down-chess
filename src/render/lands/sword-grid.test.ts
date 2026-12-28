import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { ready, widthOf } from '../../interface/play/page/letters';
import { drawSmallClocks } from './clocks';
import * as imprint from './imprint';
import { matchFit } from './fit';
import { inkBox, layerBox, paperPlace, placeLayer, watchCourt } from './sword-grid';

beforeAll(ready);
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('keeps the drawing and tap layout while sampling each layer on the court grid', () => {
  for (const [w, h, dpr, step] of [
    [870, 1005, 2, 2], [718, 937, 2, 2], [1440, 900, 2, 2],
    [390, 664, 2, 1], [375, 667, 2, 1], [360, 640, 2, 1], [390, 844, 2, 1],
    [390, 844, 3, 2], [412, 785, 2.625, 2],
  ]) {
    const { lower, cols, rows } = matchFit(w, h, dpr)!;
    const pixel = step / dpr, x = 53 / dpr, y = 761 / dpr;
    const grid = { x, y, pixel, dot: lower.dot, left: lower.x, top: lower.y };
    for (const [u, v, width, height] of [[0, 0, cols, rows], [20, 730, 156, 134], [52, 761, 536, 92]]) {
      const b = layerBox(grid, u, v, width, height);
      for (const n of [(b.left - x) / pixel, (b.top - y) / pixel, b.cols, b.rows]) expect(n).toBeCloseTo(Math.round(n), 8);
      for (const delta of [b.left - lower.x - u * lower.dot, b.top - lower.y - v * lower.dot,
        b.cols * pixel - width * lower.dot, b.rows * pixel - height * lower.dot]) {
        expect(Math.abs(delta)).toBeLessThanOrEqual(pixel / 2 + 1e-6);
      }
    }
  }
});

it('keeps the native STIX cuts within the measured controls and rules', () => {
  for (const [words, size] of [['End turn', 27], ['Look back', 16], ['Bishop: moves diagonally.', 18], ['Undo', 22], ['Shadow King', 24]] as const) {
    for (const scale of [1, 1.073, .96, 1.153, 1.193, 4 / 3]) {
      const style = imprint.cutFor(words, { size, face: 'strong' }, scale);
      expect(style, words + scale).toBeDefined();
      expect(widthOf(words, style!.size, 'strong', style!.air)).toBeLessThanOrEqual(Math.round(widthOf(words, size, 'strong') * scale) + 1);
      expect(Math.abs(style!.size - size * scale), words + scale).toBeLessThanOrEqual(3);
    }
  }
});

it('reuses a backing store, snaps thin lines, and maps translated paper back to the original buttons', () => {
  const grid = { left: 26.5, top: -40.5, dot: .5767, pixel: .5, x: 2, y: 460 };
  const scale = grid.dot / grid.pixel, e = -156 * scale, f = 281 * scale;
  const pen = {
    setTransform: vi.fn(), fillRect: vi.fn(), imageSmoothingEnabled: true,
    getTransform: () => ({ a: scale, d: scale, e, f }),
  };
  const canvas = { width: 585, height: 1266, style: {}, getContext: () => pen } as unknown as HTMLCanvasElement;
  const g = Object.assign(pen, { canvas }) as unknown as CanvasRenderingContext2D;
  expect(placeLayer(canvas, grid, 0, 0, 585, 1266)).toBe(true);
  expect([canvas.width, canvas.height]).toEqual([675, 1460]);
  expect(pen.imageSmoothingEnabled).toBe(false);
  expect(pen.setTransform).toHaveBeenCalledWith(scale, 0, 0, scale, 0, 0);
  expect(placeLayer(canvas, grid, 0, 0, 585, 1266)).toBe(false);
  const paper = paperPlace(g);
  expect(paper).toMatchObject({ dot: grid.dot, left: grid.left, top: grid.top });
  expect(paper.e).toBeCloseTo(-156);
  expect(paper.f).toBeCloseTo(281);
  inkBox(g, 368, 769, 1, 32);
  const [x, y, w, h] = pen.fillRect.mock.calls[0];
  for (const n of [x * scale + e, y * scale + f, w * scale, h * scale]) expect(n).toBeCloseTo(Math.round(n), 8);
  expect(w).toBeGreaterThan(0);
});

it('follows late changes to court pitch and position, ignoring unrelated style changes and releasing both observers', () => {
  let pitch = '1px', left = 12.5;
  const board = { getBoundingClientRect: () => ({ left, bottom: 704 }) };
  const root = { style: { getPropertyValue: (name: string) => name === '--art-pixel' ? pitch : '' } };
  const game = { ownerDocument: { documentElement: root }, querySelector: () => board, getBoundingClientRect: () => ({ left: 0, top: 4 }) };
  const updates: (() => void)[] = [], disconnect = vi.fn(), draw = vi.fn();
  class Observer {
    constructor(callback: () => void) { updates.push(callback); }
    observe() {}
    disconnect = disconnect;
  }
  vi.stubGlobal('MutationObserver', Observer);
  vi.stubGlobal('ResizeObserver', Observer);
  vi.stubGlobal('devicePixelRatio', 2);
  const end = watchCourt(game as unknown as HTMLElement, draw);
  updates[0]();
  updates[1]();
  expect(draw).toHaveBeenCalledTimes(1);
  expect(draw).toHaveBeenCalledWith(1, 12.5, 700);
  pitch = '.5px';
  updates[0]();
  left = 17.46;
  updates[1]();
  expect(draw).toHaveBeenCalledTimes(3);
  expect(draw).toHaveBeenLastCalledWith(.5, 17.5, 700);
  end();
  expect(disconnect).toHaveBeenCalledTimes(2);
});

it('keeps both short-scroll watches clear of the text when the time loses a digit', () => {
  const labels = vi.spyOn(imprint, 'write').mockImplementation(() => {});
  const dial = vi.fn(), pen = { drawImage: dial, fillRect() {} } as unknown as CanvasRenderingContext2D;
  for (const foe of [undefined, 'Shadow King']) {
    let previous: number[] | undefined;
    for (const [turn, match] of [[30_000, 900_000], [9_000, 599_000]]) {
      labels.mockClear();
      dial.mockClear();
      drawSmallClocks(pen, 268, 52, { times: { turn, match, period: 30_000, running: true }, calm: true, foe }, () => ({} as HTMLImageElement));
      const watches = dial.mock.calls.map(call => call[5] as number);
      expect(watches).toHaveLength(2);
      if (previous) expect(watches).toEqual(previous);
      previous = watches;
      expect(labels.mock.calls.some(([, text]) => text === 'Match')).toBe(true);
      for (const [, text, look] of labels.mock.calls) {
        const width = widthOf(String(text), look.size, look.face, look.air);
        const left = look.x - (width >> 1);
        for (const x of watches) expect(left + width <= x - 1 || left >= x + 30, String(text)).toBe(true);
      }
    }
  }
});
