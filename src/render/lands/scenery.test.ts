import { expect, it, vi } from 'vitest';
import { colourRamps, colourSheet, LivingSurface } from './living/painting';
import { gradeScenery, sceneGrid } from './scenery';
import { drawWide, margins } from './wide';

const row = (...pixels: number[][]) => ({ width: pixels.length, height: 1, data: new Uint8ClampedArray(pixels.flat()) }) as ImageData;

it('uses the lower left of the board canvas even with fractional insets and a different camera scale', () => {
  const camera = { x: 47.5, y: -3.5, cols: 718, rows: 937, dot: 1.079 };
  const game = { x: 3.25, y: .75 };
  const grid = sceneGrid(camera, { left: 26.48, bottom: 860.03 }, game, 1, 2);
  expect(grid).toEqual({ x: 47.25, y: -3.75, cols: 775, rows: 1011, dot: 1 });
  const { across, above } = margins(grid, game, 870, 1005);
  expect((grid.x + game.x - across - 26.5) % 1).toBeCloseTo(0);
  expect(grid.x + game.x - across).toBeLessThanOrEqual(0);
  expect(grid.x + game.x + grid.cols + across).toBeGreaterThanOrEqual(870);
  expect(above).toBe(0);
});

it('uses the phone board step while keeping the entire fitted painting', () => {
  const camera = { x: 0, y: -114.5, cols: 585, rows: 1266, dot: 2 / 3 };
  expect(sceneGrid(camera, { left: 2, bottom: 460 }, { x: 0, y: 0 }, .5, 2))
    .toEqual({ x: 0, y: -114.5, cols: 780, rows: 1688, dot: .5 });
});

it('samples the panorama once and applies the camera scale only to its frame', () => {
  const view = {} as HTMLCanvasElement, edge = {} as HTMLImageElement;
  const drawImage = vi.fn(), scale = vi.fn(), restore = vi.fn();
  const g = { canvas: { width: 1920, height: 1080 }, drawImage, save: vi.fn(), scale, restore } as unknown as CanvasRenderingContext2D;
  drawWide(g, view, edge, undefined, { x: 546, y: 0, cols: 828, rows: 1080, dot: 1 });
  expect(g.imageSmoothingEnabled).toBe(false);
  expect(drawImage).toHaveBeenCalledTimes(2);
  expect(drawImage).toHaveBeenNthCalledWith(1, view, 0, 0, 1920, 1200);
  expect(scale).toHaveBeenCalledWith(828 / 718, 1080 / 937);
  expect(drawImage.mock.calls[1][0]).toBe(edge);
  expect(restore).toHaveBeenCalledOnce();
});

it('keeps the warmer ink warm and the falloff stepped and symmetric', () => {
  const gold = [244, 158, 62, 255], sky = row(...Array(1440).fill(gold));
  gradeScenery(sky, true, 'shadow');
  const red = sky.data.filter((_, i) => i % 4 === 0);
  expect(new Set(red).size).toBe(9);
  expect(red).toEqual(red.slice().reverse());
  expect(red[0]).toBeLessThan(red[720]);
  expect(red[720]).toBeLessThan(gold[0]);
  expect(sky.data[0]).toBeGreaterThan(sky.data[1]);
  expect(sky.data[1]).toBeGreaterThan(sky.data[2]);
  const still = row(gold, [6, 9, 14, 0]), moving = row(gold, [6, 9, 14, 0]);
  gradeScenery(still, false, 'shadow');
  colourSheet('shadow', 'plate.webp', moving);
  expect(moving.data).toEqual(still.data);
  expect([...moving.data.slice(3)]).toEqual([255, 6, 9, 14, 0]);
});

it('excludes masks, moving frame sheets and the frame baked into Flame', () => {
  const ink = [240, 122, 32, 255], sheet = row(ink, ink);
  for (const name of ['edge.webp', 'rim.webp', 'masks.webp', 'vine-1.webp']) colourSheet('sky', name, sheet);
  expect([...sheet.data]).toEqual([...ink, ...ink]);
  colourSheet('flame', 'ground.webp', sheet, Uint8Array.of(255, 0));
  expect([...sheet.data.slice(0, 4)]).toEqual(ink);
  expect(sheet.data[4]).toBeLessThan(ink[0]);
  const spec = { parts: [{ tones: 'moon-tones.webp', ramp: ['#f07a20'] }, { tones: ['f07a20'] }] };
  colourRamps(spec, 'flame');
  const hex = Array.from(sheet.data.slice(4, 7), v => v.toString(16).padStart(2, '0')).join('');
  expect(spec.parts).toEqual([{ tones: 'moon-tones.webp', ramp: ['#' + hex] }, { tones: [hex] }]);
});

it('presents the last still frame again on resize without advancing the animation', () => {
  const picture = row([10, 30, 100, 255]), putImageData = vi.fn();
  const canvas = { width: 1, height: 1 };
  const painter = new LivingSurface({ canvas, putImageData } as unknown as OffscreenCanvasRenderingContext2D);
  painter.putImageData(picture);
  expect(putImageData).toHaveBeenCalledWith(picture, 0, 0);
  painter.resize(1, 1, 2);
  expect(canvas).toEqual({ width: 5, height: 1 });
  expect(putImageData).toHaveBeenLastCalledWith(picture, 2, 0);
});

it('opens only one crescent on an extra-wide night and leaves the clock face intact', () => {
  const width = 1440, height = 900;
  const moon = (y: number, x: number) => 4 * (y * width + x);
  const stars = [moon(275, 115), moon(383, 990), moon(415, 1260)];
  const data = new Uint8ClampedArray(4 * width * height);
  for (const at of stars) data.set([255, 230, 154, 255], at);
  gradeScenery({ width, height, data } as ImageData, true, 'shadow');
  expect(data[stars[0]]).toBeGreaterThan(90);
  expect(data[stars[1]]).toBeLessThan(30);
  expect(data[stars[2]]).toBeGreaterThan(90);
});
