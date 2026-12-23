import { reducedMotion } from '../fx';
import { onDrama } from '../drama';
import { placePaperGrid } from '../board-cursor';
import './relay.css';

const ns = 'http://www.w3.org/2000/svg';

export function bowAnchor(board: DOMRect, cell: DOMRect) {
  return { unit: cell.width, x: cell.x - board.x + cell.width * .5, y: cell.y - board.y + cell.height * .69 };
}

/** Both positions use the same seat. Read the shot and destination together,
 * before changing any of the pieces, controls or captions. */
export function lastArc(screen: HTMLElement, square: number) {
  if (reducedMotion() || document.hidden) return;
  const path = screen.querySelector<SVGPathElement>('.first-aim[data-hit] g:not([hidden]) path');
  const board = screen.querySelector<HTMLElement>('.play-board')!;
  const cell = board.querySelector<HTMLElement>('.play-square[data-square="' + square + '"]');
  if (!path || !cell) return;
  const grid = board.querySelector<HTMLElement>('.play-grid')!;
  if (!grid.hasAttribute('data-projected')) placePaperGrid(grid);
  const anchor = bowAnchor(board.getBoundingClientRect(), cell.getBoundingClientRect());
  const length = path.getTotalLength();
  return { d: path.getAttribute('d'), length, tip: path.getPointAtLength(length), ...anchor };
}

/** The light from the previous shot lands at the next actor. It points to no target. */
export function arrive(screen: HTMLElement, square: number, arc: ReturnType<typeof lastArc>, helmets: number[]) {
  const board = screen.querySelector<HTMLElement>('.play-board')!;
  const cell = board.querySelector<HTMLElement>('.play-square[data-square="' + square + '"]');
  if (!cell || !arc) return;
  const { x, y, unit } = arc;
  const trail = document.createElementNS(ns, 'svg'), line = document.createElementNS(ns, 'path');
  trail.setAttribute('class', 'first-relay');
  trail.setAttribute('aria-hidden', 'true');
  line.setAttribute('d', arc.d + ' C' + (arc.tip.x + unit) + ' ' + (arc.tip.y - unit*.6)
    + ' ' + (x - unit*1.5) + ' ' + (y + unit*.5) + ' ' + x + ' ' + y);
  // Measure the detached path so sampling its points cannot force a page layout.
  const length = line.getTotalLength();
  line.setAttribute('stroke-dasharray', arc.length + ' ' + length);
  const fire = line.cloneNode() as SVGPathElement;
  const full = length - arc.length;
  const easing = 'cubic-bezier(.35,0,.34,1)';
  const points = Array.from({ length: 21 }, (_, i) => {
    const t = i / 20, p = line.getPointAtLength(arc.length + full * Math.min(1, t / .69));
    return { transform: 'translate(' + p.x + 'px,' + p.y + 'px) scale(' + Math.min(1, (1-t)*3) + ')' };
  });
  trail.append(fire, line);
  board.append(trail);
  for (const path of [fire, line]) path.animate([
    { strokeDashoffset: '0' }, { strokeDashoffset: -full + 'px', offset: .69 }, { strokeDashoffset: -length + 'px' },
  ], { duration: 525, easing, fill: 'both' });
  // Carry a single point of light along the extension. Compute its path once, off the frame loop.
  const spark = document.createElementNS(ns, 'path');
  spark.setAttribute('d', 'M0 -9L2 -2L9 0L2 2L0 9L-2 2L-9 0L-2 -2Z');
  trail.append(spark);
  spark.animate(points, { duration: 525, easing, fill: 'both' });

  const light = document.createElement('span'), glint = document.createElement('span');
  light.className = 'first-light'; glint.className = 'first-glint';
  light.setAttribute('aria-hidden', 'true');
  light.append(glint);
  cell.append(light);
  light.animate([{ opacity: 0 }, { opacity: 1, offset: .22 }, { opacity: 1, offset: .66 }, { opacity: 0 }],
    { duration: 1870, delay: 205, fill: 'both' });
  glint.animate([{ transform: 'scale(0) rotate(-25deg)' }, { transform: 'scale(1.15)', offset: .36 }, { transform: 'scale(0) rotate(45deg)' }],
    { duration: 635, delay: 275, fill: 'both' });
  // The same flash catches the figures as they enter. There are no marks at rest.
  const gleams = helmets.map((square, index) => {
    const steel = document.createElement('span');
    steel.className = 'first-glint first-steel';
    steel.setAttribute('aria-hidden', 'true');
    board.querySelector('.play-square[data-square="' + square + '"]')?.append(steel);
    steel.animate([
      { opacity: 0, transform: 'scale(.1) rotate(-30deg)' },
      { opacity: 1, transform: 'scale(1.14) rotate(0deg)', offset: .38 },
      { opacity: .85, transform: 'scale(.83) rotate(18deg)', offset: .66 },
      { opacity: 0, transform: 'scale(.2) rotate(45deg)' },
    ], { duration: 610, delay: 660 + index * 625, fill: 'both' });
    return steel;
  });
  // Rotation can land between the two positions. The lights move with their
  // squares, but an old path in screen pixels no longer belongs on the board.
  const resize = new ResizeObserver(() => {
    const next = bowAnchor(board.getBoundingClientRect(), cell.getBoundingClientRect());
    if (Math.hypot(next.x - x, next.y - y) > 1) clearTrail();
  });
  resize.observe(board);
  resize.observe(cell);
  function clearTrail() { resize.disconnect(); trail.remove(); }
  const endTrail = window.setTimeout(clearTrail, 550);
  const end = window.setTimeout(stop, 2100);
  const off = onDrama('moveStaged', stop);
  board.addEventListener('pointerdown', stop, { once: true, capture: true });
  board.addEventListener('keydown', stop, { once: true });
  document.addEventListener('visibilitychange', stop, { once: true });
  function stop() {
    clearTimeout(endTrail); clearTimeout(end);
    off(); clearTrail(); light.remove(); gleams.forEach(gleam => gleam.remove());
    board.removeEventListener('pointerdown', stop, true);
    board.removeEventListener('keydown', stop);
    document.removeEventListener('visibilitychange', stop);
  }
  return stop;
}
