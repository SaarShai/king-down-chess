export const clamp = (v: number) => Math.min(1, Math.max(0, v));
export function ramp(v: number) {
  const t = clamp(v);
  return t*t*(3-2*t);
}

export interface Point { x: number; y: number }

/** Meet the nearest corner of each stone. Between them, follow only seams on the board.
 * A tie can travel round either side of a tile, so the advancing front forks and rejoins. */
export function seams(from: number, to: number, flipped: boolean, across: boolean): Point[] {
  const sign = flipped ? -1 : 1;
  const centre = (square: number) => ({ x: ((square&7)-3.5)*sign, y: ((square>>3)-3.5)*sign });
  const a = centre(from), b = centre(to);
  if (from===to) return [a];
  const dx = Math.sign(b.x-a.x), dy = Math.sign(b.y-a.y);
  const side = (v: number) => Math.abs(v)===3.5 ? -Math.sign(v) : across ? sign : -sign;
  let x = a.x+.5*(dx || side(a.x)), y = a.y+.5*(dy || side(a.y));
  const travelX = Math.max(0,Math.abs(b.x-a.x)-1), travelY = Math.max(0,Math.abs(b.y-a.y)-1);
  const points=[a,{x,y}];
  for (let i=0,j=0; i<travelX || j<travelY;) {
    const diff = (2*i+1)*travelY-(2*j+1)*travelX;
    if (diff<0 || (diff===0 && across)) { x+=dx; i++; }
    else { y+=dy; j++; }
    points.push({x,y});
  }
  points.push(b);
  return points;
}

/** Curve from a painted source to a moving point on a piece. The tangent orients each strip. */
export function arc(a: Point, b: Point, bend: number, t: number) {
  const x = b.x-a.x, y = b.y-a.y;
  const k = bend / (Math.hypot(x,y) || 1);
  const u = 4*k*t*(1-t), v = 4*k*(1-2*t);
  return { x: t===1 ? b.x : a.x+x*t-y*u, y: t===1 ? b.y : a.y+y*t+x*u, dx: x-y*v, dy: y+x*v };
}

export interface Scar { square: number; ply: number; from?: number; art?: string }

/** A scorch stays through the reply. Going back to the unplayed position removes it. */
export function visibleScars(scars: readonly Scar[], ply: number) {
  return scars.filter(s => ply >= s.ply && ply < s.ply+2);
}
