/**
 * A look back. The colour runs out of the world from the scroll outwards, square by square; when the scroll closes, the
 * colour comes out of it again. The grey glass (`.past-veil`) is there or gone from the first frame: these are its pictures
 * on the way. Its holes, where the move of that moment keeps its colour, stay open all the time.
 */
import { held, onTouch, pixel, settle, still, unit } from './play';
import { STEP, TIMES } from './times';

export interface Rect { x: number; y: number; w: number; h: number }
/** `a` without `b`: at most four rectangles. */
export function without(a: Rect, b: Rect): Rect[] {
  const left = Math.max(a.x, b.x), right = Math.min(a.x + a.w, b.x + b.w), top = Math.max(a.y, b.y), foot = Math.min(a.y + a.h, b.y + b.h);
  if (left >= right || top >= foot) return [a];
  return [{ x: a.x, y: a.y, w: a.w, h: top - a.y }, { x: a.x, y: foot, w: a.w, h: a.y + a.h - foot },
    { x: a.x, y: top, w: left - a.x, h: foot - top }, { x: right, y: top, w: a.x + a.w - right, h: foot - top }].filter(({ w, h }) => w > 0 && h > 0);
}
/** The holes that main.ts cut into the glass: every closed box after the outline, and the head that may stand on it. A browser gives the path back with more spaces than were written. */
export const holesOf = (clip: string): Rect[] => [...clip.matchAll(/M ?([\d.-]+) ([\d.-]+)((?: ?[hv] ?-?[\d.]+){3,7})/g)].flatMap(([, left, top, sides]) => {
  const x = +left, y = +top, s = sides.match(/-?[\d.]+/g)!.map(Number);
  return [{ x, y, w: -s.at(-1)!, h: s.at(-2)! }, ...(s.length > 3 ? [{ x: x + s[0], y: y + s[1], w: s[2], h: -s[1] }] : [])];
});

/** The part of the glass that is grey. `part` goes from 0 to 1 and is how far the change has come from `x`, `y`. */
export function grey(wide: number, high: number, x: number, y: number, part: number, cell: number, back: boolean, holes: readonly Rect[]): string {
  const far = Math.hypot(Math.max(x, wide - x), Math.max(y, high - y)) + cell * 3, reach = far * part;
  const list: Rect[] = [];
  for (let row = 0; row * cell < high; row++) {
    let run: Rect | undefined;
    for (let column = 0; column * cell < wide; column++) {
      const rough = ((column * 7 + row * 13 + column * row * 5) % 8) / 8 * cell * 3;
      if ((Math.hypot((column + .5) * cell - x, (row + .5) * cell - y) + rough < reach) === back) { run = undefined; continue; }
      if (run) run.w += cell; else list.push(run = { x: column * cell, y: row * cell, w: cell, h: cell });
    }
  }
  const cut = holes.reduce((all, hole) => all.flatMap(rect => without(rect, hole)), list);
  return `path('${cut.map(({ x, y, w, h }) => `M${x} ${y}h${w}v${h}h${-w}z`).join('') || 'M0 0'}')`;
}

/** Two glasses lie on the world: one takes its colour, the other a part of its light. */
export function past(screen: HTMLElement, looking: boolean): void {
  const veils = [...screen.querySelectorAll<HTMLElement>('.past-veil')], from = screen.querySelector('.match-scroll')?.getBoundingClientRect();
  if (!veils.length || !from || !pixel() || still()) return;
  const box = veils[0].getBoundingClientRect(), holes = holesOf(veils[0].style.clipPath), n = TIMES.past.pixel / STEP, cell = 12 * unit();
  const x = Math.max(0, Math.min(box.width, from.left + from.width / 2 - box.left)), y = Math.max(0, Math.min(box.height, from.top + 20 - box.top));
  const parts = Array.from({ length: n }, (_, i) => grey(box.width, box.height, x, y, (i + 1) / (n + 1), cell, !looking, holes));
  const forget = onTouch(() => veils.forEach(veil => settle(veil)));
  for (const veil of veils) held(veil, parts.map(clipPath => ({ opacity: veil.matches('.past-shade') ? .28 : 1, visibility: 'visible', clipPath })), { channel: 'past', beat: STEP, done: forget });
}
