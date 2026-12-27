import type { Checker } from '../../move-text';
import { colorOf, type Position } from '../../rules/engine';
import { traceCheck } from '../../render/papercraft/PaperKingFall';
import { layer, type Animate } from './camera';

/** Match the red thread from the attacker's foot to the king on the projected board. */
export function checkPath(from: DOMRect, to: DOMRect, arc: boolean) {
  const end = { x: to.left + to.width / 2, y: to.top + to.height * .725 };
  const start = { x: from.left + from.width / 2, y: from.top + from.height * .8125, arc };
  return Array.from({ length: 13 }, (_, i) => traceCheck(start, end, i / 12));
}

/** A single glint leaves the red check line in place. No square handles a new input. */
export function flashCheck(board: HTMLElement, cells: HTMLElement[], threats: readonly Checker[], fast: boolean) {
  const { left, top } = board.getBoundingClientRect();
  const group = layer(null, 'check');
  group.setAttribute('aria-hidden', 'true');
  for (const { sq, king, path } of threats) {
    const start = cells[sq].getBoundingClientRect(), end = cells[king].getBoundingClientRect();
    const points = checkPath(start, end, path === 'arc');
    const star = layer(group, 'glint');
    star.style.width = end.width * .8 + 'px';
    const move = (i: number, scale: number) =>
      `translate(${points[i].x - left}px,${points[i].y - top}px) scale(${scale})`;
    const keys = points.map((_, i) => ({ transform: move(i, 1), opacity: i ? 1 : 0, offset: i * .055 }));
    keys.push({ transform: move(12, 1.56), opacity: 1, offset: .74 }, { transform: move(12, .35), opacity: 0, offset: 1 });
    const a = star.animate(keys, { duration: fast ? 180 : 335, fill: 'both' });
    a.onfinish = () => group.remove();
  }
  board.append(group);
  return () => group.remove();
}

export function survivors({ board, turn }: Pick<Position, 'board' | 'turn'>) {
  return Array.from(board.keys()).filter(i => board[i] && colorOf(board[i]) !== turn);
}

/** The winners answer in a wave as the crest returns to the board. */
export function salute(root: HTMLElement, cells: HTMLElement[], squares: number[], king: number, animate: Animate) {
  const group = layer(null, 'salute');
  const { left, top } = root.getBoundingClientRect(), target = cells[king].getBoundingClientRect();
  for (const sq of squares) {
    const r = cells[sq].getBoundingClientRect();
    const distance = Math.hypot(target.x - r.x, target.y - r.y) / Math.max(1, r.width);
    const star = layer(group, 'glint');
    star.style.left = r.x + r.width * .55 - left + 'px';
    star.style.top = r.y + r.height * .4 - top + 'px';
    star.style.width = r.width * 1.15 + 'px';
    animate(star, [
      { opacity: 0, transform: 'translateY(23%) scale(.3)' },
      { opacity: 1, transform: 'translateY(-10%) scale(1.2)', offset: .6 },
      { opacity: 0, transform: 'translateY(-38%) scale(.3)' },
    ], 4040 + Math.min(178, 21 * distance), 518, 'ease-out');
  }
  root.append(group);
}
