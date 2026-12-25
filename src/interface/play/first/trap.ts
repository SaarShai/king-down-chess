import type { Move } from '../../board-api';
import { targetOf } from '../turn';
import { sqName } from '../../../rules/engine';
import { mark } from '../insignia';
import { fitPaper } from '../task';
import { stillRect } from '../board-cursor';
import { followCrop } from './crop';
import './trap.css';

const ns = 'http://www.w3.org/2000/svg';
function svg<T extends keyof SVGElementTagNameMap>(tag: T, attrs: Record<string, string>) {
  const node = document.createElementNS(ns, tag);
  for (const key in attrs) node.setAttribute(key, attrs[key]);
  return node;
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

/** The sentence about a mistake, in the place of the prompt. Its round mark says that the move goes back. */
export function trapLabel(why: string, move?: Move) {
  const label = document.createElement('div');
  label.className = 'trap-why play-toast';
  label.toggleAttribute('data-long', why.length > 60);
  const icon = document.createElement('div');
  icon.className = 'trap-medal';
  icon.setAttribute('aria-hidden', 'true');
  icon.append(mark('undo'));
  label.append(icon, reason(why, move));
  return label;
}

/** Show only the mistake just played. Both ends of the line come from the actual reply. */
export function trapScene(screen: HTMLElement, move: Move, why: string) {
  const paper = screen.querySelector<HTMLElement>('.play-board')!;
  const words = screen.querySelector<HTMLElement>('.task-words') ?? screen.querySelector<HTMLElement>('.play-reader')!;
  const cell = (n: number) => paper.querySelector<HTMLElement>('.play-square[data-square="' + n + '"]');
  const target = cell(targetOf(move)), from = cell(move.from) ?? target;
  const ray = svg('svg', { class: 'trap-ray', 'aria-hidden': 'true' });
  const step = screen.dataset.seal === 'trap' && !move.captures.length;
  if (step) ray.setAttribute('data-step', '');
  const line = svg('path', { class: 'trap-route' }), aim = svg('g', { class: 'trap-end' });
  const corners = svg('path', { d: 'M-49 -21V-46H-22M22 -46H49V-21M49 21V46H22M-22 46H-49V21' });
  aim.append(corners);
  const path = svg('g', {});
  path.append(line, aim); ray.append(path);
  paper.append(ray);
  const canvas = paper.querySelector<HTMLCanvasElement>('[data-engine=papercraft] canvas');
  const detach = canvas && followCrop(canvas, path);
  screen.dataset.trap = 'aim';
  const label = trapLabel(why, move);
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
  function hit() {
    if (screen.dataset.trap !== 'strike') return;
    screen.dataset.trap = 'hit';
    if (step) line.setAttribute('d', footprint);
  }
  return {
    strike() { screen.dataset.trap = 'strike'; },
    hit,
    reverse() { screen.dataset.trap = 'reverse'; },
    retry() {
      detach?.();
      screen.dataset.trap = 'retry';
      label.classList.remove('play-toast'); fitPaper(words.parentElement);
      ray.remove(); resize.disconnect();
    },
    remove() {
      detach?.();
      resize.disconnect(); ray.remove(); label.remove(); delete screen.dataset.trap; fitPaper(words.parentElement);
    },
  };
}
