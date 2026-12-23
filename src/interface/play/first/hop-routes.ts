import type { Game } from '../../../game';
import type { Point } from '../board-cursor';
import { onDrama } from '../drama';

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
  face.src = '/ui/cards/vault.webp';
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
      return arch(a, b, c, Math.hypot(c.x - b.x, c.y - b.y));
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
