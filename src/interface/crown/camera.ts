import { mateCamera, strikeFromRight, traceCheck, type Point, type Frame, type Ray } from '../../render/papercraft/PaperKingFall';
import type { Checker } from '../../move-text';

export type Animate = (node: HTMLElement, keys: Keyframe[], delay: number, duration: number, easing?: string) => Animation;
export function layer(parent: HTMLElement | null, name: string) {
  const el = document.createElement('div');
  el.className = 'crown-' + name;
  parent?.append(el);
  return el;
}

/** Paint the falloff and the whole attack on one surface. The light travels on top of it.
 * The board and this surface make the same camera move, so the line never slips off the pieces. */
export function followCheck(screen: HTMLElement, root: HTMLElement, board: HTMLElement, cells: HTMLElement[], square: number, threats: readonly Checker[], animate: Animate) {
  // Read the existing play surface before inserting the camera and the skip control.
  const { width, height, left, top } = screen.getBoundingClientRect(), box = board.getBoundingClientRect();
  const tile = cells[square].getBoundingClientRect().width;
  const point = (sq: number) => {
    const r = cells[sq].getBoundingClientRect();
    return { x: r.left + r.width * .5 - left, y: r.top + r.height * .78 - top };
  };
  const king = point(square), rays = threats.map(({ sq, path }) => ({ ...point(sq), arc: path === 'arc' }));
  root.toggleAttribute('data-reverse', strikeFromRight(king, rays));
  const { center, line, close } = mateCamera(width, height, tile, king, rays);
  const track = layer(root, 'track');
  const shade = document.createElement('canvas');
  shade.width = Math.ceil(width * 1.6); shade.height = Math.ceil(height * 1.6);
  const ctx = shade.getContext('2d');
  if (!ctx) return;
  track.append(shade);
  ctx.fillStyle = 'rgba(2,10,20,.84)';
  ctx.fillRect(0, 0, shade.width, shade.height);
  ctx.translate(width * .3, height * .3);
  ctx.globalCompositeOperation = 'destination-out';
  function pool({ x, y }: Point, radius: number) {
    const wash = ctx!.createRadialGradient(x, y, 0, x, y, radius);
    wash.addColorStop(0, '#000'); wash.addColorStop(.32, '#000'); wash.addColorStop(1, 'transparent');
    ctx!.fillStyle = wash; ctx!.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
  for (const p of [king, ...rays]) pool({ x: p.x, y: p.y - tile * .43 }, tile * 1.4);
  const path = (from: Ray) => Array.from({ length: 17 }, (_, i) => traceCheck(from, king, i / 16));
  for (const ray of rays) {
    ctx.beginPath(); ctx.moveTo(ray.x, ray.y);
    for (const p of path(ray)) ctx.lineTo(p.x, p.y);
    ctx.lineWidth = tile * .53; ctx.strokeStyle = '#0005'; ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';
  for (const ray of rays) {
    const points = path(ray);
    ctx.beginPath();
    for (const p of points) ctx.lineTo(p.x, p.y);
    ctx.shadowColor = '#ff7400'; ctx.shadowBlur = 9;
    ctx.strokeStyle = '#ff5400ab'; ctx.lineWidth = 5; ctx.stroke();
    ctx.strokeStyle = '#fff6b8'; ctx.lineWidth = 1.6; ctx.stroke();
    const star = layer(track, 'comet');
    animate(star, points.map(({ x, y }, i) => ({
      transform: `translate(${x}px,${y}px) scale(${i === 16 ? 2.6 : 1})`,
      opacity: i === 0 ? 0 : 1,
    })), 85, 510, 'cubic-bezier(.56,.01,.87,.6)');
  }
  const camera = (origin: Point) => {
    const pose = ({ x, y, scale }: Frame) =>
      `translate(${center.x - origin.x - (x - origin.x) * scale}px, ${center.y - origin.y - (y - origin.y) * scale}px) scale(${scale})`;
    return [
      { transform: 'none', easing: 'cubic-bezier(.25,.62,.2,1)' },
      { transform: pose(line), offset: .43 },
      { transform: pose(line), offset: .55, easing: 'cubic-bezier(.55,0,.1,1)' },
      { transform: pose(close) },
    ];
  };
  const push = animate(board, camera({ x: box.left - left + box.width / 2, y: box.top - top + box.height / 2 }), 0, 950);
  animate(track, camera({ x: width / 2, y: height / 2 }), 0, 950);
  animate(track, [{ opacity: 0 }, { opacity: 1, offset: .18 }, { opacity: 1, offset: .81 }, { opacity: 0 }], 0, 1050);
  return push;
}
