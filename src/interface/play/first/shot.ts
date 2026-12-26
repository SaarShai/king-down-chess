import { onDrama, type Stood } from '../drama';
import { pieceArt } from '../piece-art';
import { reducedMotion } from '../fx';
import type { SealRound } from '../seals';
import { stillRect, type Point } from '../board-cursor';
import { Q, typeOf } from '../../../rules/engine';
import { blockArrow } from '../pixel-marks';
import { flightGuides } from '../../../render/papercraft/vfx/Arrow';
import { bendSide, bowFlight, shotCurve } from './flight';
import { captureMarks } from './targets';
import './shot.css';

const ns = 'http://www.w3.org/2000/svg';

/** The two shots are peers. No solution lookup, including when the player aims at the Pawn. */
export function shots(round: SealRound) {
  const from = round.cursor;
  return round.turn.options(from).filter(m => m.from === m.to && m.captures.length).map(m => m.captures[0]);
}

/** The second shot has the same flight, with no forecast on the resting board. */
export function guideFlight(screen: HTMLElement, onLit?: () => void) {
  let canvas: HTMLCanvasElement | null = null;
  let guide: ReturnType<typeof bowFlight> | undefined;
  const off = onDrama('moveStaged', move => {
    if (move.piece !== 'archer' || !move.captured.length) return;
    canvas = screen.querySelector('[data-engine=papercraft] canvas');
    guide = bowFlight(bendSide(move.from, move.captured[0].square), onLit);
    if (canvas) flightGuides.set(canvas, guide);
  });
  return () => {
    off();
    if (canvas && flightGuides.get(canvas) === guide) flightGuides.delete(canvas);
  };
}

/** Put the arc just outside the file of the piece it clears. Stop at the target's edge. */
function arc(a: Point, b: Point, unit: number, side: number) {
  const curve = shotCurve(a, b, unit, side);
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
  const options = shots(round), marks = captureMarks(screen, options, aim);
  const actor = cell(round.cursor), targets = options.map(cell);
  let victim: Stood | undefined;
  // The words name the Queen, so at rest one arrow goes to her. The Pawn stays a true shot with its own arrow.
  const queen = options.find(s => typeOf(round.game.pos.board[s]) === Q);
  const align = () => {
    const box = stillRect(board);
    if (!box.width || !actor.isConnected) return;
    const centre = (element: HTMLElement) => {
      const rect = stillRect(element);
      return { x: rect.x - box.left + rect.width * .5, y: rect.y - box.top + rect.height * .35 };
    };
    const a = centre(actor);
    const arcs = targets.map(t => {
      const group = document.createElementNS(ns, 'g');
      group.dataset.square = t.dataset.square;
      const b = centre(t), unit = box.width / 8, bend = bendSide(round.cursor, Number(t.dataset.square)), curve = shotCurve(a, b, unit, bend);
      const q = (n: number) => ({ x: curve.x(n), y: curve.y(n) }), end = q(.86), back = q(.78), k = unit * .16 / Math.hypot(end.x - back.x, end.y - back.y);
      const x = (end.x - back.x) * k, y = (end.y - back.y) * k;
      group.append(...arc(a, b, unit, bend));
      blockArrow(group, board, n => q(.14 + .72 * n), [[end, { x: end.x - x - y * .75, y: end.y - y + x * .75 }], [end, { x: end.x - x + y * .75, y: end.y - y - x * .75 }]]);
      return group;
    });
    aim.replaceChildren(...arcs);
    aimAtVictim();
  };
  function aimAtVictim() {
    for (const g of aim.querySelectorAll('g')) g.toggleAttribute('hidden', Number(g.dataset.square) !== (victim?.square ?? queen));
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
    picture.src = pieceArt(piece);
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
  bow.append(trail, point); strip.append(bow);
  screen.append(strip);
  function land() {
    if (!victim || strip.hasAttribute('data-hit')) return;
    marks.select();
    strip.dataset.hit = '';
    aim.dataset.hit = '';
    aim.removeAttribute('hidden');
    if (!reducedMotion()) target.animate([
      { transform: 'scale(.8)' }, { transform: 'scale(1.24)', offset: .42 }, { transform: 'none' },
    ], { duration: 300, easing: 'ease-out' });
  }
  const stop = [
    guideFlight(screen, () => { aim.dataset.lit = ''; }),
    onDrama('moveStaged', move => {
      victim = move.piece === 'archer' ? move.captured[0] : undefined;
      aim.toggleAttribute('hidden', !victim);
      aim.toggleAttribute('data-drawn', !!victim);
      marks.select(victim?.square);
      aimAtVictim();
      if (victim) portrait.src = pieceArt(victim.piece + '-b');
      strip.toggleAttribute('data-clear', !!victim && !round.game.pos.board[(round.cursor + victim.square) / 2]);
      strip.toggleAttribute('data-shot', !!victim);
      strip.toggleAttribute('data-step', !victim);
    }),
    onDrama('contact', e => { if (e.captured.square === victim?.square) land(); }),
    onDrama('moveCommitted', () => { land(); aim.dataset.committed = ''; }),
    onDrama('undo', () => {
      victim = undefined; marks.select(); delete aim.dataset.drawn; delete aim.dataset.lit;
      aimAtVictim();
      delete aim.dataset.hit; delete strip.dataset.clear;
      aim.removeAttribute('hidden');
      strip.removeAttribute('data-shot'); strip.removeAttribute('data-step'); strip.removeAttribute('data-hit');
      portrait.src = pieceArt('queen-b');
    }),
  ];
  return () => {
    marks.dispose(); resize.disconnect(); aim.remove(); strip.remove(); delete actor.dataset.archer;
    stop.forEach(dispose => dispose());
  };
}
