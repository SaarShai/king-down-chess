import type { Game } from '../../../game';
import type { Point } from '../board-cursor';
import { onDrama } from '../drama';
import { cardArt } from '../piece-art';
import { blockArrow } from '../pixel-marks';

/** The Queen has two legal hops. Use the board, never the solution, to find what she clears. */
export function hopOptions(game: Game) {
  return game.legal.filter(m => m.power === 'vault').map(({ from, to }) => {
    const step = Math.sign((to % 8) - (from % 8)) + 8 * Math.sign((to >> 3) - (from >> 3));
    let over = from + step;
    while (over !== to && !game.pos.board[over]) over += step;
    return { from, over, to };
  });
}

const ns = 'http://www.w3.org/2000/svg';
/** Both approaches use the same dotted line. Bend it only at the figure that stays put. */
function arch(a: Point, b: Point, c: Point, unit: number) {
  const group = document.createElementNS(ns, 'g');
  const line = document.createElementNS(ns, 'path'), jump = document.createElementNS(ns, 'path');
  const run = Math.hypot(b.x - a.x, b.y - a.y);
  const angle = Math.atan2(c.y - a.y, c.x - a.x);
  // Bend towards the board centre on each edge, leaving both landing squares clear.
  const side = Math.abs(c.x - a.x) > Math.abs(c.y - a.y) ? 1 : -1;
  group.setAttribute('transform', 'translate(' + b.x + ' ' + b.y + ') rotate(' + (angle * 180 / Math.PI) + ') scale(' + unit + ' ' + (side * unit) + ')');
  line.setAttribute('d', 'M' + (.73 - run / unit) + ' 0 H-.84');
  jump.setAttribute('d', 'M-.84 0 C-.44 0 -.56 .77 0 .77 S.56 .08 .88 0 m-.22 -.06 l.22 .06 -.04 .23');
  group.append(line, jump);
  return group;
}

export function showHops(screen: HTMLElement, routes: ReturnType<typeof hopOptions>) {
  const board = screen.querySelector<HTMLElement>('.play-board')!;
  const card = screen.querySelector<HTMLButtonElement>('.play-own .play-card')!;
  const face = card.querySelector('img')!;
  const thumbnail = face.src;
  face.addEventListener('error', () => { face.src = thumbnail; }, { once: true });
  face.src = cardArt('/ui/cards/vault.webp');
  const cell = (at: number) => board.querySelector<HTMLElement>('.play-square[data-square="' + at + '"]')!;
  const actor = cell(routes[0].from);
  const aim = document.createElementNS(ns, 'svg');
  aim.setAttribute('aria-hidden', 'true');
  aim.setAttribute('class', 'hop-routes');
  board.append(aim);
  let chosen: number | undefined;
  function select(to?: number) {
    chosen = to;
    aim.toggleAttribute('data-chosen', chosen != null);
    routes.forEach((route, i) => aim.children[i]?.toggleAttribute('hidden', chosen != null && route.to !== chosen));
  }
  const stage = onDrama('cardPlayed', e => { if (e.staged && e.name === 'Vault') select(e.to); });
  const undo = onDrama('undo', () => select());
  const resize = new ResizeObserver(() => {
    const rect = board.getBoundingClientRect();
    if (!rect.width || !actor.isConnected) return;
    const centre = (at: number) => {
      const box = cell(at).getBoundingClientRect();
      return { x: box.left - rect.left + box.width / 2, y: box.top - rect.top + box.height / 2 };
    };
    aim.replaceChildren(...routes.map(({ from, over, to }) => {
      const a = centre(from), b = centre(over), c = centre(to);
      const unit = Math.hypot(c.x - b.x, c.y - b.y), group = document.createElementNS(ns, 'g');
      group.append(arch(a, b, c, unit));
      const angle = Math.atan2(c.y - a.y, c.x - a.x), cos = Math.cos(angle) * unit, sin = Math.sin(angle) * unit;
      const side = Math.abs(c.x - a.x) > Math.abs(c.y - a.y) ? 1 : -1, first = .73 - Math.hypot(b.x - a.x, b.y - a.y) / unit;
      const put = (u: number, v: number) => ({ x: b.x + u * cos - v * side * sin, y: b.y + u * sin + v * side * cos });
      const bend = (t: number, p: number[]) => (1 - t) ** 3 * p[0] + 3 * t * (1 - t) ** 2 * p[1] + 3 * t * t * (1 - t) * p[2] + t ** 3 * p[3];
      const at = (n: number) => n < .3 ? put(first + (-.84 - first) * n / .3, 0)
        : n < .65 ? put(bend((n - .3) / .35, [-.84, -.44, -.56, 0]), bend((n - .3) / .35, [0, 0, .77, .77]))
        : put(bend((n - .65) / .35, [0, .56, .56, .88]), bend((n - .65) / .35, [.77, .77, .08, 0]));
      blockArrow(group, board, at, [[put(.88, 0), put(.66, -.06)], [put(.88, 0), put(.84, .23)]]);
      return group;
    }));
    select(chosen);
  });
  resize.observe(board);
  for (const { over, to } of routes) { resize.observe(cell(over)); resize.observe(cell(to)); }
  resize.observe(actor);

  // The board moves its tab stop on focus. Return to the Queen even after Undo.
  function arm(event: MouseEvent) {
    if (card.getAttribute('aria-pressed') !== 'true') return;
    if (!event.detail) actor.focus({ preventScroll: true });
  }
  card.addEventListener('click', arm);
  return () => {
    card.removeEventListener('click', arm);
    resize.disconnect(); stage(); undo(); aim.remove();
  };
}
