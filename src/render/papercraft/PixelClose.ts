/** The close-up of a mated king on the pixel board: the board itself steps up to three times its size, his crown
 * falls in the middle of the picture, and the board steps back. Whole steps keep every drawn pixel square. */
const STEP_MS = 45, SCALE = 3;

export interface Close { back(): number; end(): void }

/** Where the enlarged board lies: the point (x, y) comes to the middle, but the picture never shows past its edge.
 * All numbers are measured from the corner of the picture. */
export function closeShift(x: number, y: number, width: number, height: number, scale: number): [number, number] {
  const fit = (at: number, size: number) => Math.min(0, Math.max(size * (1 - scale), size / 2 - at * scale));
  return [fit(x, width), fit(y, height)];
}

/** `host` holds the board's canvas; its parent also holds the marks, which move with it. */
export function closeOn(host: HTMLElement, square: number, pace: number): Close | undefined {
  const board = host.parentElement, game = board?.closest<HTMLElement>('.play-game');
  const cell = board?.querySelector<HTMLElement>(`.play-square[data-square="${square}"]`), canvas = host.querySelector('canvas');
  if (!board || !game || !cell || !canvas || !cell.animate) return;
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
  const parts = [...board.children].filter((part): part is HTMLElement => part === sky || part.matches('.play-board-host, .play-grid, svg'));
  const at = (part: HTMLElement, scale: number) => {
    const r = part.getBoundingClientRect(), [sx, sy] = closeShift(x, y, a.width, a.height, scale);
    return `translate(${sx + (scale - 1) * (r.x - a.x)}px, ${sy + (scale - 1) * (r.y - a.y)}px) scale(${scale})`;
  };
  const poses = parts.map(part => Array.from({ length: SCALE }, (_, i) => ({ transform: at(part, i + 1), transformOrigin: '0 0', easing: 'step-end' })));
  const frame = document.createElement('div');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = `position:absolute;z-index:3;pointer-events:none;box-sizing:border-box;left:${a.x - g.x}px;top:${a.y - g.y}px;width:${a.width}px;height:${a.height}px;`
    + 'outline:2px solid #e0a93f;border:2px solid #1b1024;box-shadow:0 0 0 200vmax #0a0716b8;';
  game.append(frame);
  const clip = board.style.clipPath, drawn = canvas.style.imageRendering;
  board.style.clipPath = `inset(${a.y - outer.y}px ${outer.right - a.right}px ${outer.bottom - a.bottom}px ${a.x - outer.x}px)`;
  canvas.style.imageRendering = 'pixelated';
  let moves = parts.map((part, i) => part.animate(poses[i], { duration: step * (SCALE - 1), fill: 'both' })), over = false;
  const end = () => {
    if (over) return;
    over = true;
    for (const move of moves) move.cancel();
    frame.remove(); sky.remove(); board.style.clipPath = clip; canvas.style.imageRendering = drawn;
  };
  return {
    end,
    back() {
      if (over) return 0;
      const old = moves, duration = step * (SCALE - 1);
      moves = parts.map((part, i) => part.animate([...poses[i]].reverse(), { duration, fill: 'both' }));
      for (const move of old) move.cancel();
      frame.animate([{ opacity: 1 }, { opacity: 0 }], { duration, fill: 'both' });
      void moves[0]?.finished.then(end, () => {});
      return duration;
    },
  };
}
