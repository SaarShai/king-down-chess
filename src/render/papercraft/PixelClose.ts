/** The close-up of a mated king on the pixel board: the board itself steps up to three times its size, his crown
 * falls in the middle of the picture, and the board steps back. Whole steps keep every drawn pixel square. */
import { onePixel } from './PixelGrid';

const STEP_MS = 45, SCALE = 3;

export interface Close { back(): number; end(): void }

/** Where the enlarged board lies: the point (x, y) comes to the middle, but the picture never shows past its edge.
 * All numbers are measured from the corner of the picture. `shot` is the part of the picture that is seen, and `one` the pixel that every shift is a whole number of. */
export function closeShift(x: number, y: number, width: number, height: number, scale: number, shot = { x: 0, y: 0, w: width, h: height }, one = 0): [number, number] {
  if (scale === 1) return [0, 0];
  const whole = (v: number) => one ? Math.round(v / one) * one : v;
  const fit = (at: number, size: number, from: number, long: number) => whole(Math.min(from, Math.max(from + long - size * scale, from + long / 2 - at * scale)));
  return [fit(x, width, shot.x, shot.w), fit(y, height, shot.y, shot.h)];
}
/** The part of the board that the close-up fills. In one pixel size nothing with small pixels may lie over it, so it ends at the king and the buttons on the edge. */
function shotOf(game: HTMLElement, a: DOMRect, one: number): { x: number; y: number; w: number; h: number } {
  let top = 0, end = a.height;
  if (one) for (const part of game.querySelectorAll<HTMLElement>('.play-own > .own-bust, .play-own > .play-power, .play-menu-button, .play-opp .play-power, .play-power-coin')) {
    const r = part.getBoundingClientRect(), look = getComputedStyle(part); if (!r.width || look.visibility === 'hidden' || r.right <= a.left || r.left >= a.right || r.bottom <= a.top || r.top >= a.bottom) continue;
    if (r.bottom - a.y < a.height * .3) top = Math.max(top, r.bottom - a.y + 4 * one); else if (r.top - a.y > a.height * .7) end = Math.min(end, r.top - a.y - 4 * one);
  }
  const whole = (v: number, off: number) => one ? Math.round((v + off) / one) * one - off : v;
  top = whole(top, a.y); end = whole(end, a.y); const x = whole(0, a.x), right = whole(a.width, a.x); return { x, y: top, w: right - x, h: end - top };
}

/** `host` holds the board's canvas; its parent also holds the marks, which move with it. */
export function closeOn(host: HTMLElement, square: number, pace: number): Close | undefined {
  const board = host.parentElement, game = board?.closest<HTMLElement>('.play-game');
  const cell = board?.querySelector<HTMLElement>(`.play-square[data-square="${square}"]`), canvas = host.querySelector('canvas');
  if (!board || !game || !cell || !canvas || !cell.animate) return;
  if (onePixel) for (const jolt of board.getAnimations()) jolt.finish(); // the blow still shakes the board: measure it where it stands
  const outer = board.getBoundingClientRect(), a = host.getBoundingClientRect(), k = cell.getBoundingClientRect(), g = game.getBoundingClientRect();
  if (!a.width || !a.height) return;
  // He stands taller than his square, so the middle of his body lies near its upper edge.
  const x = k.x + k.width / 2 - a.x, y = k.y + k.height * .2 - a.y, step = STEP_MS * pace;
  // The valley behind the board belongs to the page. A copy of it steps closer with the board.
  const far = getComputedStyle(game, '::before'), sky = document.createElement('div');
  sky.setAttribute('aria-hidden', 'true');
  sky.style.cssText = `position:absolute;z-index:-1;pointer-events:none;image-rendering:pixelated;left:${g.x + parseFloat(far.left) - outer.x}px;top:${g.y + parseFloat(far.top) - outer.y}px;width:${far.width};height:${far.height};`;
  sky.style.backgroundImage = far.backgroundImage; sky.style.backgroundSize = far.backgroundSize; sky.style.backgroundPosition = far.backgroundPosition;
  sky.style.transform = far.transform; sky.style.translate = far.translate;
  board.prepend(sky);
  const root = document.documentElement, one = root.dataset.one === undefined ? 0 : parseFloat(getComputedStyle(root).getPropertyValue('--one')) || 0, shot = shotOf(game, a, one);
  // The land of the match is a drawing of its own. A copy steps closer too, and goes on living.
  const land = one ? game.querySelector<HTMLCanvasElement>(':scope > .kd-land[data-drawn]') : null, near = land?.cloneNode() as HTMLCanvasElement | undefined; let beat = 0;
  if (land && near) {
    const r = land.getBoundingClientRect(), pen = near.getContext('2d')!;
    near.style.cssText += `;position:absolute;z-index:-1;pointer-events:none;max-width:none;left:${r.x - outer.x}px;top:${r.y - outer.y}px;`; sky.after(near);
    const put = near.getBoundingClientRect(); near.style.left = `${2 * r.x - outer.x - put.x}px`; near.style.top = `${2 * r.y - outer.y - put.y}px`; // the board has an edge of its own
    const copy = () => { pen.clearRect(0, 0, near.width, near.height); pen.drawImage(land, 0, 0); beat = requestAnimationFrame(copy); }; copy();
  }
  const parts = [...board.children].filter((part): part is HTMLElement => part === sky || part === near || part.matches('.play-board-host, .play-grid, svg'));
  // Everything grows from one point of the grid, so all parts of the picture keep one grid at every size.
  const from = one ? [Math.round(a.x / one) * one, Math.round(a.y / one) * one] : [a.x, a.y], shown = (v: number) => one ? Math.round(v * devicePixelRatio) / devicePixelRatio : v; // the browser draws a part at the nearest pixel of the screen
  const at = (part: HTMLElement, scale: number) => {
    const r = part.getBoundingClientRect(), [sx, sy] = closeShift(x, y, a.width, a.height, scale, shot, one);
    return `translate(${sx + (scale - 1) * (shown(r.x) - from[0])}px, ${sy + (scale - 1) * (shown(r.y) - from[1])}px) scale(${scale})`;
  };
  const poses = parts.map(part => Array.from({ length: SCALE }, (_, i) => ({ transform: at(part, i + 1), transformOrigin: '0 0', easing: 'step-end' })));
  const frame = document.createElement('div'), line = one ? Math.max(1, Math.round(2 / one)) * one : 2;
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = `position:absolute;z-index:3;pointer-events:none;box-sizing:border-box;left:${a.x - g.x + shot.x}px;top:${a.y - g.y + shot.y}px;width:${shot.w}px;height:${shot.h}px;`
    + `outline:${line}px solid #e0a93f;border:${line}px solid #1b1024;box-shadow:0 0 0 200vmax #0a0716b8;`;
  game.append(frame);
  const clip = board.style.clipPath, drawn = canvas.style.imageRendering;
  board.style.clipPath = `inset(${a.y - outer.y + shot.y}px ${outer.right - a.x - shot.x - shot.w}px ${outer.bottom - a.y - shot.y - shot.h}px ${a.x - outer.x + shot.x}px)`;
  canvas.style.imageRendering = 'pixelated';
  let moves = parts.map((part, i) => part.animate(poses[i], { duration: step * (SCALE - 1), fill: 'both' })), over = false;
  const end = () => {
    if (over) return;
    over = true;
    for (const move of moves) move.cancel();
    cancelAnimationFrame(beat); near?.remove(); frame.remove(); sky.remove(); board.style.clipPath = clip; canvas.style.imageRendering = drawn;
  };
  return {
    end,
    back() {
      if (over) return 0;
      const old = moves, duration = step * (SCALE - 1);
      moves = parts.map((part, i) => part.animate([...poses[i]].reverse(), { duration, fill: 'both' }));
      for (const move of old) move.cancel();
      void moves[0]?.finished.then(end, () => {});
      return duration;
    },
  };
}
