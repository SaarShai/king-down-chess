import type { Life, Point } from './lives';
import type { Picture } from './places';

/** The Pixel look of a land. It is drawn block by block, and one block is one pixel of the figures: nothing here is ever scaled.
 * `main` holds the landmark for a phone, `wide` a grander drawing of it for every larger screen.
 * `side` lies to the left of both, `up` is the sky above and `down` the land in front. Each joins the next at a flat colour. */
export type TileName = 'main' | 'side' | 'up' | 'down' | 'wide';
export const SIZE: Record<TileName, Point> = { main: [540, 180], side: [540, 180], up: [540, 180], down: [540, 180], wide: [384, 256] };

export interface Scene {
  /** Every colour of the five drawings, and for each one the part of the land that it belongs to. */
  inks: string; parts: string;
  /** The flat sky above, and the flat ground below. */
  sky: string; ground: string;
  /** The land in front starts `lift` rows higher than the landmark ends, so that no empty band lies between them. Its own first rows, `cut` of them, are only ground. */
  lift: number; cut: number;
  /** The column of the land in front that stands under the middle of the landmark, as a part of its width: a fall goes on where the one above it ends. */
  fall?: number;
  /** `top` is the first row of the landmark: a low screen shows it from there. */
  main: Picture & { top: number }; wide: Picture & { top: number };
}

export interface Laid { tile: TileName; x: number; y: number; flip: boolean }
export interface Room { cols: number; rows: number; board: { x: number; y: number; side: number } }

/** Where each drawing lies, in pixels of the land. The first one is the landmark. */
export function layTiles({ cols, rows, board }: Room, scene: Pick<Scene, 'main' | 'wide' | 'lift' | 'fall'>): Laid[] {
  const beside = cols > rows, tile = cols < 600 ? 'main' : 'wide', art = scene[tile], [w, h] = SIZE[tile];
  const edge = board.x + board.side * 1.05, wall = board.y + board.side * .045;
  const middle = beside ? Math.min(edge + 216, Math.max((edge + cols) / 2, cols - w * .52)) : cols < 600 ? cols * .742 : cols * .69;
  return around(tile, middle, Math.round(beside ? Math.max(170, rows - 726) : Math.max(3 - art.top, wall + (tile === 'main' ? 12 : 28) - h)), cols, rows, scene);
}
/** The landmark with its middle in the column `middle` and its first row at `y`, and the other drawings round it as far as the picture goes. */
export function around(tile: 'main' | 'wide', middle: number, y: number, cols: number, rows: number, scene: Pick<Scene, 'main' | 'wide' | 'lift' | 'fall'>): Laid[] {
  const [w, h] = SIZE[tile], [across, tall] = SIZE.side, x = Math.round(middle - scene[tile].mark * w), foot = y + h;
  const out: Laid[] = [{ tile, x, y, flip: false }], add = (tile: TileName, x: number, y: number, flip: boolean) => { if (x < cols && x + across > 0 && y < rows && y + tall > 0) out.push({ tile, x, y, flip }); };
  for (let k = 1; x - across * (k - 1) > 0; k++) add('side', x - across * k, foot - tall, k % 2 === 0);
  for (let k = 0; x + w + across * k < cols; k++) add('side', x + w + across * k, foot - tall, k % 2 === 0);
  const row = (tile: TileName, start: number, y: number) => { for (let k = -Math.ceil(start / across); start + across * k < cols; k++) add(tile, start + across * k, y, k % 2 !== 0); };
  row('up', Math.round(middle - across * .6), y - tall); row('down', Math.round(middle - across * (scene.fall ?? .6)), foot - scene.lift);
  return out;
}

/** The outlines of what moves, from the blocks of a drawing to the blocks of the landmark. */
export function moveLife(life: Life, dx: number, dy: number, flip = 0): Life {
  const at = ([x, y]: Point): Point => [(flip ? flip - x : x) + dx, y + dy], out = { ...life, area: life.area.map(at) } as Life;
  if ('flow' in out) return { ...out, flow: out.flow.map(at) };
  if ('slide' in out && out.to) return { ...out, to: at(out.to) };
  if ('limbs' in out && out.limbs) return { ...out, limbs: out.limbs.map(l => ({ ...l, area: l.area.map(at), root: at(l.root) })) };
  return out;
}
