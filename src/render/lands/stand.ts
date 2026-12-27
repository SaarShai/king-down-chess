import type { LandName } from './pick';

/** Where the two Kings meet before a match on a painted board: on a stand of the painter, before the place of the match. Both are the approved drawings, dot for dot.
 * The place is the one of the tall phone, for it has the most sky. The number is its column between the Kings, so that they do not hide its landmark. */
const BETWEEN: Record<LandName, number> = { flame: 345, sky: 371, frost: 384, spirit: 311, shadow: 405, earth: 266 };
const TALL = '585x1266';
/** The rows of the place that no board has touched; the first row of the land under the board; the middle of the stand. */
const CLEAN = 380, UNDER = 900, MIDDLE = 359;

export const standFiles = (name: LandName): readonly [string, string] => [`boards/${name}/${TALL}/view`, `boards/${name}/stand`];
/** `middle` is the column between the Kings, `soles` the row under their feet, both in dots. Beyond the edges of a drawing its mirror picture goes on: only a camera that stands far away sees it. */
export function paintStand(canvas: HTMLCanvasElement, name: LandName, [view, stand]: readonly HTMLImageElement[], middle: number, soles: number): void {
  const g = canvas.getContext('2d')!, left = middle - BETWEEN[name]; g.imageSmoothingEnabled = false;
  const rows = (image: HTMLImageElement, from: number, count: number, x: number, y: number, down = false) => {
    const wide = image.naturalWidth;
    for (const side of [-1, 0, 1]) { g.save(); g.translate(x + (side ? side * wide + wide : 0), y + (down ? count : 0)); g.scale(side ? -1 : 1, down ? -1 : 1); g.drawImage(image, 0, from, wide, count, 0, 0, wide, count); g.restore(); }
  };
  rows(view, 0, CLEAN, left, soles - CLEAN); rows(view, 0, CLEAN, left, soles - CLEAN * 2, true);
  rows(view, UNDER, view.naturalHeight - UNDER, left, soles); rows(stand, 0, stand.naturalHeight, middle - MIDDLE, soles);
}
