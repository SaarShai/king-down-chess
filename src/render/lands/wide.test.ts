import { expect, it } from 'vitest';
import sharp from 'sharp';
import { matchFit } from './fit';
import { drawWide, LAPTOP, margins, wideSeat } from './wide';

const sizes = [
  [1440, 900, 2], [1440, 789, 2], [1280, 720, 1], [1512, 860, 2],
  [1920, 1080, 1], [1920, 969, 1], [2560, 1300, 1], [1024, 768, 2], [900, 789, 2],
];

it.each(sizes)('centres the live camera and keeps the whole sword at %i by %i (%ix)', (width, height, dpr) => {
  const fit = matchFit(width, height, dpr)!;
  expect(fit.wide).toBe(true);
  const { x, y, dot, top, board, lower } = fit;
  expect(Math.abs(2 * x + 718 * dot - width)).toBeLessThanOrEqual(1 / dpr);
  expect(Math.abs(top + board * .851 - y - 697 * dot)).toBeLessThan(dot);
  expect(lower.y + 931 * lower.dot).toBeLessThanOrEqual(height);
  expect(lower.x).toBeGreaterThanOrEqual(0);
  expect(lower.x + 718 * lower.dot).toBeLessThanOrEqual(width);
  const { across, above } = margins(fit, { x: 0, y: 0 }, width, height);
  expect(x - across * dot).toBeLessThanOrEqual(0);
  expect(x + (718 + across) * dot).toBeGreaterThanOrEqual(width);
  expect(y - above * dot).toBeLessThanOrEqual(0);
  expect(y + (937 + above) * dot).toBeGreaterThanOrEqual(height);
});

it('keeps square size on a horizontal drag and leaves very short screens to the ordinary table', () => {
  const original = matchFit(1440, 789, 2)!;
  for (let width = 1440; width >= 900; width -= 9) {
    const fit = matchFit(width, 789, 2)!;
    expect(fit.board).toBe(original.board);
    expect(fit.top).toBe(original.top);
  }
  expect(matchFit(1024, 500, 2)).toBeUndefined();
  expect(matchFit(718, 937, 2)?.wide).toBeFalsy();
});

it('changes both ends of the rail with their nearest board pixels during a win', () => {
  const view = {} as HTMLImageElement, edge = {} as HTMLImageElement, next = {} as HTMLImageElement;
  const frame = {} as HTMLCanvasElement, when = new Float32Array(718 * 937);
  when.fill(.75, 0, 718 * (450 - LAPTOP.top));
  const sides: [boolean, number, number, number][] = [];
  const g = {
    canvas: { width: 1700, height: 937 },
    drawImage(source: CanvasImageSource, x: number, y: number, _w: number, h: number) {
      if (source === edge || source === next) sides.push([source === next, x, y, h]);
    },
  } as unknown as CanvasRenderingContext2D;
  drawWide(g, view, edge, { frame, next, when, progress: .5 });
  expect(g.imageSmoothingEnabled).toBe(false);
  expect(sides).toEqual([[false, 0, 0, 450], [true, 0, 450, 450], [false, 1079, 0, 450], [true, 1079, 450, 450]]);
});

it('keeps all six laptop edges out of every playable square', async () => {
  for (const name of ['flame', 'earth', 'shadow', 'spirit', 'frost', 'sky'] as const) {
    const path = `public/ui/lands/boards/${name}`;
    const desktop = (part: string) => sharp(`${path}/laptop/${part}.webp`);
    expect(await desktop('view').metadata()).toMatchObject({ width: LAPTOP.width, height: LAPTOP.height });
    expect(await desktop('mantle').metadata()).toMatchObject({ width: 40, height: 210 });
    const edge = await desktop('edge').extractChannel('alpha').raw().toBuffer();
    const squares = await sharp(`${path}/718x937/squares.webp`).extractChannel('alpha').raw().toBuffer();
    const [x, y] = wideSeat(name);
    expect(x + LAPTOP.left).toBeGreaterThan(40);
    expect(y).toBeGreaterThanOrEqual(0);
    let count = 0, covered = 0;
    for (let i = 0; i < squares.length; i++) if (squares[i] > 127) {
      const row = Math.floor(i / 718) + 42 + LAPTOP.top;
      count++;
      if (edge[row * LAPTOP.width + i % 718 + LAPTOP.left]) covered++;
    }
    expect(count, name).toBeGreaterThan(300000);
    expect(covered, name).toBe(0);
  }
});
