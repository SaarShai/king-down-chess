import type { SealRound } from '../seals';
import { stillRect } from '../board-cursor';
import { captureMarks } from './targets';
import { reducedMotion } from '../fx';
import './trail.css';

export type ChainStart = Pick<SealRound, 'index' | 'cursor' | 'turn'>;
const ns = 'http://www.w3.org/2000/svg';

/** Only the three-capture exercise forecasts a route. Stop wherever the legal paths fork.
 * An adjacent enemy can be captured now. A later victim must never look tappable yet. */
export function chainPath(round: ChainStart): number[] {
  if (round.index !== 1) return [];
  const paths = round.turn.options(round.cursor).map(m => m.captures);
  const common: number[] = [];
  for (let i = 0; i < 3; ++i) {
    const choices = new Set(paths.flatMap(path => path.length > i ? [path[i]] : []));
    if (choices.size !== 1) break;
    common.push(...choices);
  }
  return common;
}

/** A numbered trail leads to the next capture and matches the three empty sockets.
 * At impact the number moves off the board and the next legal bracket closes. */
export function biteTrail(screen: HTMLElement, round: ChainStart) {
  const steps = chainPath(round);
  const board = screen.querySelector<HTMLElement>('.play-board')!;
  const path = document.createElementNS(ns, 'g');
  const marks = captureMarks(screen, steps, path);
  const cells = [round.cursor, ...steps].map(s => board.querySelector<HTMLElement>('.play-square[data-square="' + s + '"]')!);
  cells[0].dataset.chainer = '';
  const links = document.createElementNS(ns, 'svg');
  links.setAttribute('class', 'first-trail');
  links.setAttribute('aria-hidden', 'true');
  links.append(path);
  board.append(links);
  const legs = steps.map((_, i) => {
    const leg = document.createElementNS(ns, 'g'), arrow = document.createElementNS(ns, 'path');
    arrow.setAttribute('d', 'M-12 -8L5 -5L0 -11L14 0L0 11L5 5L-12 8L2 2L-15 0L2 -2Z');
    const coin = document.createElementNS(ns, 'g'), rim = document.createElementNS(ns, 'circle');
    rim.setAttribute('r', '11');
    const label = document.createElementNS(ns, 'text');
    label.setAttribute('y', '5');
    label.textContent = String(i + 1);
    coin.append(rim, label); leg.append(arrow, coin); path.append(leg);
    return { leg, arrow, coin, label };
  });
  const align = () => {
    if (!board.isConnected) return;
    const box = stillRect(board);
    const points = cells.map(cell => {
      const rect = stillRect(cell);
      return { x: rect.left - box.left + rect.width/2, y: rect.top - box.top + rect.height*.56, w: rect.width };
    });
    legs.forEach(({ arrow, coin }, i) => {
      const a = points[i], b = points[i+1], dx = b.x - a.x, dy = b.y - a.y;
      const centre = 'translate(' + (a.x+dx*.53) + ' ' + (a.y+dy*.53) + ')';
      arrow.setAttribute('transform', centre + ' rotate(' + Math.atan2(dy,dx)*180/Math.PI + ') scale(' + b.w/65 + ')');
      coin.setAttribute('transform', 'translate(' + (b.x+b.w*.46) + ' ' + (b.y+b.w*.23) + ') scale(' + Math.max(.69,b.w/56) + ')');
    });
  };
  const resize = new ResizeObserver(align);
  resize.observe(board); cells.forEach(cell => resize.observe(cell));
  function show(n: number, active = true) {
    links.removeAttribute('data-bite');
    marks.select(active && n > 0 ? steps[n] : undefined);
    legs.forEach(({ leg, arrow }, i) => {
      leg.toggleAttribute('hidden', !active || i < n);
      leg.toggleAttribute('data-next', n === i);
      if (i === n && n > 0 && !reducedMotion()) arrow.animate(
        [{ opacity: .25 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
    });
  }
  show(0);
  return {
    show,
    strike(square: number) { links.dataset.bite = ''; marks.select(square); },
    dispose() { marks.dispose(); resize.disconnect(); links.remove(); delete cells[0].dataset.chainer; },
  };
}
