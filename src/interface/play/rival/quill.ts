import type { Point } from './order';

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
  const keys = Array.from({ length: 17 }, (_, i) => {
    const t = i / 16;
    const s = Math.sin(Math.min(1, t * 2, wide ? 4 * (1 - t) : 1) * Math.PI / 2);
    const side = bend * s * (.22 + .78 * s);
    const x = start.x + dx * s + side * (1 - s);
    const y = start.y + dy * s;
    // The barbs of the feather rise just above its spine.
    const turn = Math.atan2(-dy, side - dx) + .43 * height / length;
    return { transform: `translate(${x}px,${y}px) rotate(${turn}rad) scale(${s}) translateY(-65%)`,
      opacity: Math.min(1, t * 7, (1 - t) * 4) };
  });
  return { width: length, height, keys };
}
