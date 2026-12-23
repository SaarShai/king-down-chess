import type { Point } from './order';
import { guideBounds, paperProjection } from '../board-cursor';

/** The camera moves the nib. Keep the other end in the glove on desk, let it fly free on phone. */
export function pin(grip: Point, end: Point, next: Point, wide: boolean) {
  const dx = next.x - end.x, dy = next.y - end.y;
  if (!wide) return [1, 0, 0, 1, dx, dy];
  const x = end.x - grip.x, y = end.y - grip.y;
  const d = x * x + y * y;
  const a = 1 + (x * dx + y * dy) / d, b = (x * dy - y * dx) / d;
  return [a, b, -b, a, (1 - a) * grip.x + b * grip.y, (1 - a) * grip.y - b * grip.x];
}

/** Project the marked square during the close-up. No layout reads in the frame loop. */
export function follow(table: HTMLElement, layer: HTMLElement, flight: Animation, square: number,
  field: DOMRect, tip: Point, end: Point, wide: boolean) {
  const canvas = table.querySelector<HTMLCanvasElement>('.play-board-host[data-engine=papercraft] canvas');
  if (!canvas) return;
  const project = paperProjection(guideBounds.get(canvas)?.canvas ?? canvas.getBoundingClientRect());
  if (!project) return;
  let frame = 0, last = '';
  function move() {
    if (flight.playState === 'idle' || flight.playState === 'finished') return;
    const p = project!(square);
    const rise = Math.abs(p.y - project!(square ^ 8).y) / 4;
    const next = { x: p.x - field.left, y: p.y - rise - field.top };
    const matrix = pin(tip, end, next, wide).join(',');
    if (matrix !== last) layer.style.transform = 'matrix(' + matrix + ')';
    last = matrix;
    frame = requestAnimationFrame(move);
  }
  // Let the board schedule its own camera tick first.
  const launch = window.setTimeout(move, 112);
  return () => {
    clearTimeout(launch);
    cancelAnimationFrame(frame);
    layer.style.transform = '';
  };
}

/** The nib touches the named piece. On a phone the king lets go so it can pass beside the moving piece. */
export function stroke(start: Point, end: Point, actor: Point, width: number, wide: boolean, middle: number) {
  const dx = end.x - start.x, dy = end.y - start.y;
  const distance = Math.hypot(dx, dy);
  if (distance < width || !width) return;
  const bend = wide ? 0 : (end.x > middle ? -1 : 1) * Math.min(width * 4.6, distance);
  // If the shaft would point along the attacker's path, just hold the finger out.
  const a = actor.x - end.x, b = actor.y - end.y;
  if (a * (bend - dx) - b * dy >= .846 * Math.hypot(a, b) * Math.hypot(bend - dx, dy)) return;
  const length = wide ? distance : Math.min(distance * .43, width * 2.05);
  const height = Math.min(length * (wide ? .094 : .124), width * .58);
  const keys = Array.from({ length: 9 }, (_, i) => {
    const t = i / 8;
    const s = Math.sin(t * Math.PI / 2);
    const side = bend * s * (.22 + .78 * s);
    const x = start.x + dx * s + side * (1 - s);
    const y = start.y + dy * s;
    // The barbs of the feather rise just above its spine.
    const turn = Math.atan2(-dy, side - dx) + .43 * height / length;
    return { transform: `translate(${x}px,${y}px) rotate(${turn}rad) scale(${s}) translateY(-65%)`,
      offset: t / 4, opacity: Math.min(1, t * 3.5) };
  });
  // Contact removes the quill. Only withdraw on the clock if the effect skips contact.
  keys.push({ ...keys[8], offset: .9 }, { ...keys[0], offset: 1 });
  return { width: length, height, keys, duration: 724 };
}
