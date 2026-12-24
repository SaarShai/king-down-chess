/**
 * Signature moment: a capture ends as a gold rivet. The captured figure breaks into a few of its own squares; they fall off
 * the board, and the gold one is driven into the iron beam beside "now". So the row of rivets tells the story of the match.
 */
import { POSE, TIMES } from './times';
import { onTouch, pixel, poses, still, unit } from './play';

export interface Grain { x: number; y: number; vx: number; vy: number; size: number; colour: string }
type Point = { x: number; y: number };
const GRAVITY = 2600; // CSS pixels for each second, each second
const SIDE = { white: ['#fff3e0', '#d9b98c', '#b5533c'], black: ['#5b6484', '#38405c', '#1c2033'] };

/** Where a grain is `ms` after the blow. The gold one has a set end: it reaches `to` when `ms` is `land`. */
export const fall = (g: Grain, ms: number): Point => { const t = ms / 1000; return { x: g.x + g.vx * t, y: g.y + g.vy * t + GRAVITY * t * t / 2 }; };
export function aimed(from: Point, to: Point, land: number): { vx: number; vy: number } {
  const t = land / 1000; return { vx: (to.x - from.x) / t, vy: (to.y - from.y - GRAVITY * t * t / 2) / t };
}

/** `from` is the square of the capture, `rivet` the new mark on the beam. Its state is final already; this shows how it came. */
export function driveRivet(from: DOMRect, rivet: HTMLElement, victim: 'white' | 'black', struck?: () => void): void {
  const end = rivet.getBoundingClientRect(), px = pixel();
  if (still() || !end.width || !from.width) return;
  const u = unit(), to = { x: end.left + end.width / 2, y: end.top + end.height / 2 }, start = { x: from.left + from.width / 2, y: from.top + from.height * .45 };
  const total = TIMES.rivet[px ? 'pixel' : 'paper'], beats = Math.round(total / POSE), landAt = POSE * (beats - 3);
  const size = px ? u : 3, colours = SIDE[victim];
  const grains: Grain[] = Array.from({ length: 9 }, (_, i) => ({ x: start.x + ((i % 3) - 1) * from.width * .16, y: start.y + (Math.floor(i / 3) - 1) * from.height * .2,
    vx: (((i * 7) % 9) - 4) * 26, vy: -170 - ((i * 5) % 9) * 22, size: size * (i % 4 ? 1 : 2), colour: colours[i % 3] }));
  grains.push({ ...start, ...aimed(start, to, landAt), size: size * 3, colour: '#facd61' });
  const layer = document.createElement('div');
  layer.className = 'motion-grains'; layer.setAttribute('aria-hidden', 'true');
  const line = to.y; // what falls past the beam is behind the oak
  const nodes = grains.map(g => { const node = document.createElement('i'); Object.assign(node.style, { width: g.size + 'px', height: g.size + 'px', background: g.colour }); layer.append(node); return node; });
  document.body.append(layer);
  rivet.dataset.coming = '';
  const snap = (n: number) => px ? Math.round(n / u) * u : n, steps = px ? beats : 24, running: Animation[] = [];
  grains.forEach((g, i) => {
    const gold = i === grains.length - 1, frames: Keyframe[] = [];
    for (let k = 0; k < steps; k++) {
      const ms = k * total / steps, p = fall(g, ms), hidden = gold ? ms >= landAt : p.y > line, half = g.size / 2;
      const draw: Keyframe = { transform: `translate(${snap(p.x - half)}px, ${snap(p.y - half)}px)`, opacity: hidden ? 0 : 1 };
      frames.push({ ...draw, offset: k / steps }); if (px) frames.push({ ...draw, offset: (k + 1) / steps });
    }
    if (!px) frames.push({ ...frames.at(-1)!, offset: 1, opacity: 0 });
    running.push(nodes[i].animate(frames, { duration: total, fill: 'forwards' }));
  });
  let landed = false, over = false;
  const land = (shown: boolean) => {
    if (landed) return;
    landed = true; delete rivet.dataset.coming;
    if (!shown) return;
    struck?.();
    poses(rivet, [{ y: -2 }, { y: 1 }]);
    const track = rivet.parentElement; if (track) poses(track, [{ y: 1 }]);
  };
  const end_ = (shown: boolean) => { if (over) return; over = true; clearTimeout(timer); forget(); land(shown); running.forEach(a => a.cancel()); layer.remove(); };
  const timer = window.setTimeout(() => land(true), landAt), forget = onTouch(() => end_(false));
  void running[0].finished.then(() => end_(true), () => end_(false));
}
