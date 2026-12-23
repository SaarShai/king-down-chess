export const clamp = (v: number) => Math.min(1, Math.max(0, v));
export function ramp(v: number) {
  const t = clamp(v);
  return t*t*(3-2*t);
}

export interface Point { x: number; y: number }

/** Curve from a painted source to a moving point on a piece. The tangent orients each strip. */
export function arc(a: Point, b: Point, bend: number, t: number) {
  const x = b.x-a.x, y = b.y-a.y;
  const k = bend / (Math.hypot(x,y) || 1);
  const u = 4*k*t*(1-t), v = 4*k*(1-2*t);
  return { x: t===1 ? b.x : a.x+x*t-y*u, y: t===1 ? b.y : a.y+y*t+x*u, dx: x-y*v, dy: y+x*v };
}

export interface Scar { square: number; ply: number }

/** A scorch stays through the reply. Going back to the unplayed position removes it. */
export function visibleScars(scars: readonly Scar[], ply: number) {
  return scars.filter(s => ply >= s.ply && ply < s.ply+2);
}
