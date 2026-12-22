import { onDrama, type Stood } from '../drama';
import { reducedMotion } from '../fx';
import type { SealRound } from '../seals';
import type { Point } from '../board-cursor';
import { flightGuides } from '../../../render/papercraft/vfx/Arrow';
import { firstFlight, shotCurve } from './flight';
import './shot.css';

const ns = 'http://www.w3.org/2000/svg';

/** The two shots are peers. No solution lookup, including when the player aims at the Pawn. */
export function shots(round: SealRound) {
  const from = round.cursor;
  return round.turn.options(from).filter(m => m.from === m.to && m.captures.length).map(m => m.captures[0]);
}

/** The second shot has the same flight, with no forecast on the resting board. */
export function guideFlight(screen: HTMLElement, guide = firstFlight) {
  let canvas: HTMLCanvasElement | null = null;
  const off = onDrama('moveStaged', move => {
    if (move.piece !== 'archer' || !move.captured.length) return;
    canvas = screen.querySelector('[data-engine=papercraft] canvas');
    if (canvas) flightGuides.set(canvas, guide);
  });
  return () => {
    off();
    if (canvas && flightGuides.get(canvas) === guide) flightGuides.delete(canvas);
  };
}

/** Put the arc just outside the file of the piece it clears. Stop at the target's edge. */
function arc(a: Point, b: Point, unit: number) {
  const curve = shotCurve(a, b, unit);
  const q = (t: number) => ({ x: curve.x(t), y: curve.y(t) });
  const start = q(.14), end = q(.86), mid = q(.5);
  const x = end.x - q(.81).x, y = end.y - q(.81).y, k = unit * .16 / Math.hypot(x, y);
  const line = document.createElementNS(ns, 'path'), tip = document.createElementNS(ns, 'path');
  line.setAttribute('d', 'M' + start.x + ' ' + start.y + ' Q' + (2*mid.x - (start.x+end.x)/2) + ' ' + (2*mid.y - (start.y+end.y)/2) + ' ' + end.x + ' ' + end.y);
  tip.setAttribute('d', 'M' + end.x + ' ' + end.y + 'l' + ((-x-y*.62)*k) + ' ' + ((-y+x*.62)*k) + 'l' + (y*1.24*k) + ' ' + (-x*1.24*k) + 'Z');
  return [line, tip];
}

export function showShot(screen: HTMLElement, round: SealRound) {
  const board = screen.querySelector<HTMLElement>('.play-board')!;
  const aim = document.createElementNS(ns, 'svg');
  aim.setAttribute('class', 'first-aim');
  aim.setAttribute('aria-hidden', 'true');
  const cell = (s: number) => board.querySelector<HTMLElement>('.play-square[data-square="' + s + '"]')!;
  const actor = cell(round.cursor), targets = shots(round).map(cell);
  let victim: Stood | undefined;
  const align = () => {
    const box = board.getBoundingClientRect();
    if (!box.width || !actor.isConnected) return;
    const centre = (element: HTMLElement) => {
      const rect = element.getBoundingClientRect();
      return { x: rect.x - box.left + rect.width * .5, y: rect.y - box.top + rect.height * .35 };
    };
    const a = centre(actor);
    const arcs = targets.map(t => {
      const group = document.createElementNS(ns, 'g');
      group.dataset.square = t.dataset.square;
      group.append(...arc(a, centre(t), box.width / 8));
      return group;
    });
    aim.replaceChildren(...arcs);
    aimAtVictim();
  };
  function aimAtVictim() {
    for (const g of aim.querySelectorAll('g')) g.toggleAttribute('hidden', !!victim && Number(g.dataset.square) !== victim.square);
  }
  actor.dataset.archer = '';
  board.append(aim);
  const resize = new ResizeObserver(align);
  resize.observe(board); resize.observe(actor);
  targets.forEach(t => resize.observe(t));

  // Show the same shot from the side. At contact the actual victim fills the last ring.
  const strip = document.createElement('div');
  strip.className = 'first-chain first-flight';
  strip.setAttribute('aria-hidden', 'true');
  const disc = (piece: string) => {
    const host = document.createElement('span'), picture = document.createElement('img');
    picture.src = '/ui/pieces/' + piece + '.webp';
    picture.alt = '';
    host.append(picture); strip.append(host);
    return host;
  };
  disc('archer-w'); disc('pawn-b');
  const target = disc('queen-b'), portrait = target.querySelector('img')!;
  const bow = document.createElementNS(ns, 'svg');
  bow.setAttribute('viewBox', '0 0 300 110');
  const trail = document.createElementNS(ns, 'path'), point = document.createElementNS(ns, 'path');
  trail.setAttribute('d', 'M66 57Q150 -24 234 57');
  point.setAttribute('d', 'M237 60L213 52L224 49L228 36Z');
  const spark = document.createElementNS(ns, 'path');
  spark.setAttribute('d', 'M14 0L-5 -6L-2 -1H-25L-32 -5L-30 0L-32 5L-25 1H-2L-5 6Z');
  const streak = trail.cloneNode() as SVGPathElement;
  streak.setAttribute('pathLength', '1');
  bow.append(trail, point, streak, spark); strip.append(bow);
  screen.append(strip);
  const guide = {
    duration: firstFlight.duration,
    trace(...args: Parameters<typeof firstFlight.trace>) {
      const t = args[4];
      if (t > 0 && t < 1) {
        const angle = Math.atan2(162*(2*t-1),168) * 180/Math.PI;
        spark.setAttribute('transform', 'translate(' + (66+168*t) + ' ' + (57-162*t*(1-t)) + ') rotate(' + angle + ')');
        streak.style.strokeDashoffset = String(1-t);
      }
      return firstFlight.trace(...args);
    },
  };
  function land() {
    if (!victim || strip.hasAttribute('data-hit')) return;
    strip.dataset.hit = '';
    aim.dataset.hit = '';
    aim.removeAttribute('hidden');
    if (!reducedMotion()) target.animate([
      { transform: 'scale(.8)' }, { transform: 'scale(1.24)', offset: .42 }, { transform: 'none' },
    ], { duration: 300, easing: 'ease-out' });
  }
  const stop = [
    guideFlight(screen, guide),
    onDrama('moveStaged', move => {
      aim.setAttribute('hidden', '');
      victim = move.piece === 'archer' ? move.captured[0] : undefined;
      aimAtVictim();
      if (victim) portrait.src = '/ui/pieces/' + victim.piece + '-b.webp';
      strip.toggleAttribute('data-clear', !!victim && !round.game.pos.board[(round.cursor + victim.square) / 2]);
      strip.toggleAttribute('data-shot', !!victim);
      strip.toggleAttribute('data-step', !victim);
    }),
    onDrama('contact', e => { if (e.captured.square === victim?.square) land(); }),
    onDrama('moveCommitted', () => { land(); aim.dataset.committed = ''; }),
    onDrama('undo', () => {
      victim = undefined;
      aimAtVictim();
      delete aim.dataset.hit; delete strip.dataset.clear;
      spark.removeAttribute('transform'); streak.style.strokeDashoffset = '';
      aim.removeAttribute('hidden');
      strip.removeAttribute('data-shot'); strip.removeAttribute('data-step'); strip.removeAttribute('data-hit');
      portrait.src = '/ui/pieces/queen-b.webp';
    }),
  ];
  return () => {
    resize.disconnect(); aim.remove(); strip.remove(); delete actor.dataset.archer;
    stop.forEach(dispose => dispose());
  };
}
