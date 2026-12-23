/** The camera follows the check, even on a turned board or a discovered double check.
 * All points are in the play screen's coordinate system. The king is the last focus. */
export type Point = { x: number; y: number };
export type Ray = Point & { arc: boolean };
export type Frame = Point & { scale: number };

/** Follow the side of the blow with the most room to travel. Ties keep the same composition. */
export function strikeFromRight(king: Point, attackers: Point[]) {
  let left = 0, right = 0;
  for (const p of attackers) {
    left = Math.max(left, king.x - p.x);
    right = Math.max(right, p.x - king.x);
  }
  return right > left + 1;
}

export function mateCamera(width: number, height: number, tile: number, king: Point, attackers: Ray[]) {
  const points = [king, ...attackers];
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
  const center = { x: width / 2, y: height * .46 };
  const scale = Math.min(2.25, width / (right - left + 1.8 * tile), height * .88 / (bottom - top + 1.8 * tile));
  const line = { x: (left + right) / 2, y: (top + bottom) / 2, scale };
  const close = { ...king, scale: Math.min(4.5, Math.min(width, height) * .46 / tile) };
  return { center, line, close };
}

/** A curved threat crosses intervening figures. Both endpoints stay on their own squares. */
export function traceCheck(from: Ray, to: Point, t: number): Point {
  const dx = to.x - from.x, dy = to.y - from.y;
  // Follow the board's inked lobs. A horizontal strike lifts in both views.
  const side = Math.sign(dy) || (dx < 0 ? 1 : -1);
  const bend = from.arc ? .5 * t * (1 - t) * side : 0;
  return { x: from.x + t * dx - bend * dy, y: from.y + t * dy + bend * dx };
}

/** Gravity accelerates the crown away from the head. Its halves split on contact, not in the air. */
export function crownFlight(t: number, head = { x: 0, y: -.45, angle: 0 }) {
  return {
    // Pass the bowed head on the outside, then turn towards the camera at the sword tip.
    x: head.x + (.326 - head.x) * t * (1.9 - .9 * t) + .36 * t ** 3 * (1 - t),
    y: head.y + (.36 - head.y) * t * t - .57 * t * (1 - t),
    angle: head.angle * (1 - t) + 32 * Math.sin(Math.PI * t),
  };
}
