import type { Move } from '../../board-api';
import { targetOf } from '../turn';
import { sqName } from '../../../rules/engine';
import { mark } from '../insignia';
import { fitPaper } from '../task';
import { reducedMotion } from '../fx';
import { stillRect } from '../board-cursor';
import { followCrop } from './crop';
import './trap.css';

const ns = 'http://www.w3.org/2000/svg';
function svg<T extends keyof SVGElementTagNameMap>(tag: T, attrs: Record<string, string>) {
  const node = document.createElementNS(ns, tag);
  for (const key in attrs) node.setAttribute(key, attrs[key]);
  return node;
}

function heart() {
  const icon = svg('svg', { class: 'trap-heart', viewBox: '-1 -2 38 37', 'aria-hidden': 'true' });
  icon.append(svg('path', { d: 'M17 5C8 -5 -2 4 2 14Q4 20 16 30L14 20L18 15L13 12Z' }),
    svg('path', { d: 'M21 4C30 -4 39 5 34 15Q30 22 19 31L18 21L23 14L17 11Z' }));
  return icon;
}

function reason(line: string, move?: Move) {
  const text = document.createElement('span');
  for (const word of line.split(/(\b[a-h][1-8]\b)/g)) {
    if (move && (word === sqName(targetOf(move)) || word === sqName(move.from))) {
      const square = document.createElement('b');
      square.textContent = word;
      text.append(square);
    } else text.append(word);
  }
  return text;
}

/** The sentence about a mistake, in the place of the prompt, with its round mark. */
export function trapLabel(why: string, sign: Element, move?: Move) {
  const label = document.createElement('div');
  label.className = 'trap-why play-toast';
  label.toggleAttribute('data-long', why.length > 60);
  const icon = document.createElement('div');
  icon.className = 'trap-medal';
  icon.setAttribute('aria-hidden', 'true');
  icon.append(sign);
  label.append(icon, reason(why, move));
  return { label, icon };
}

/** Show only the mistake just played. Both ends of the line come from the actual reply. */
export function trapScene(screen: HTMLElement, move: Move, why: string, cost: boolean, empty: boolean) {
  const paper = screen.querySelector<HTMLElement>('.play-board')!;
  const words = screen.querySelector<HTMLElement>('.task-words') ?? screen.querySelector<HTMLElement>('.play-reader')!;
  const cell = (n: number) => paper.querySelector<HTMLElement>('.play-square[data-square="' + n + '"]');
  const target = cell(targetOf(move)), from = cell(move.from) ?? target;
  const ray = svg('svg', { class: 'trap-ray', 'aria-hidden': 'true' });
  const step = screen.dataset.seal === 'trap' && !move.captures.length;
  if (step) ray.setAttribute('data-step', '');
  const line = svg('path', { class: 'trap-route' }), aim = svg('g', { class: 'trap-end' });
  const corners = svg('path', { d: 'M-49 -21V-46H-22M22 -46H49V-21M49 21V46H22M-22 46H-49V21' });
  const split = heart();
  const shot = move.captures.includes(targetOf(move)) && move.from === move.to;
  aim.append(corners);
  const path = svg('g', {});
  path.append(line, aim); ray.append(path);
  paper.append(ray);
  const canvas = paper.querySelector<HTMLCanvasElement>('[data-engine=papercraft] canvas');
  const detach = canvas && followCrop(canvas, path);
  screen.dataset.trap = 'aim';
  const undo = mark('undo');
  const whole = svg('svg', { class: 'trap-heart', viewBox: '-1 -2 38 37', 'aria-hidden': 'true' });
  whole.append(svg('path', { d: 'M18 5C7 -6 -2 4 2 14Q4 21 18 31Q32 21 34 14C39 4 29 -6 18 5Z' }));
  const { label, icon } = trapLabel(why, cost ? whole : undo, move);
  // In Trap the King the existing puzzle prompt already carries this sentence.
  if (screen.dataset.seal !== 'trap') { words.append(label); fitPaper(words.parentElement); }
  function project() {
    if (!from || !target || !paper.isConnected) return;
    const box = stillRect(paper);
    const at = (node: Element) => {
      const r = stillRect(node);
      return { x: r.x - box.x + r.width/2, y: r.y - box.y + r.height*.54, unit: r.width };
    };
    const a = at(from), b = at(target), k = b.unit / 100;
    if (!k) return;
    aim.setAttribute('transform', 'translate(' + b.x + ' ' + b.y + ') scale(' + k + ')');
    const dx = b.x - a.x, dy = b.y - a.y, distance = Math.hypot(dx, dy);
    if (distance) {
      const start = Math.min(a.unit * .27, distance * .25);
      const length = (distance - start - b.unit*.32) / k;
      line.setAttribute('transform', 'translate(' + (a.x + start*dx/distance) + ' ' + (a.y + start*dy/distance) +
        ') rotate(' + Math.atan2(dy,dx)*180/Math.PI + ') scale(' + k + ')');
      // The King fills a whole square. Leave the direction on the vacated square after he steps.
      line.setAttribute('d', step && screen.dataset.trap === 'hit' ? footprint : 'M0 -4H' + (length-15) + 'v-9l22 13-22 13v-9H0Z');
    }
  }
  const footprint = 'M-50 -5H-29v-10l23 15-23 15v-10H-50Z';
  const resize = new ResizeObserver(project);
  resize.observe(paper);
  if (target) resize.observe(target);
  if (from) resize.observe(from);
  let spent = false;
  function hit() {
    if (screen.dataset.trap !== 'strike') return;
    screen.dataset.trap = 'hit';
    if (step) line.setAttribute('d', footprint);
    if (!cost) return;
    spent = true;
    icon.replaceChildren(heart());
    split.setAttribute('x', '-41'); split.setAttribute('y', '-44');
    split.setAttribute('width', '82'); split.setAttribute('height', '82');
    if (shot) aim.append(split);
    if (!reducedMotion() && !screen.hasAttribute('data-symbols')) {
      const struck = document.querySelector<HTMLElement>('.kd-daily-hud .kd-gauntlet-heart[data-full=false]');
      struck?.animate([{ transform: 'scale(1.65)' }, { transform: 'none' }], { duration: 420, easing: 'ease-out' });
    }
  }
  return {
    strike() { screen.dataset.trap = 'strike'; },
    hit,
    reverse() {
      screen.dataset.trap = 'reverse';
      split.remove();
      icon.replaceChildren(undo);
    },
    retry() {
      detach?.();
      screen.dataset.trap = 'retry';
      label.classList.remove('play-toast'); fitPaper(words.parentElement);
      if (!icon.contains(undo)) icon.replaceChildren(undo);
      if (shot && empty && spent) {
        // Leave a scar only on an empty square. Never cover a piece or suggest a new move.
        aim.replaceChildren(split);
        line.remove();
      } else { ray.remove(); resize.disconnect(); }
    },
    remove() {
      detach?.();
      resize.disconnect(); ray.remove(); label.remove(); delete screen.dataset.trap; fitPaper(words.parentElement);
    },
  };
}
