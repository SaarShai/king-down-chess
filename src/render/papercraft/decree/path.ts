export const clamp = (v: number) => Math.min(1, Math.max(0, v));
export function ramp(v: number) {
  const t = clamp(v);
  return t*t*(3-2*t);
}

export interface Point { x: number; y: number }

export type Launch = 'Flight' | 'SkyLift' | 'Leap' | 'Vault' | 'Mercy' | 'Darkness' | 'Curse';

/** Find the nearest place the mantle can open without hiding either end of the move. */
export function mantleCentre(king: Point, actor: Point, end: Point, reach=1.64, limit=2.72) {
  const floor=Math.min(king.y, .94);
  const near=[actor,end].filter(p => p.y>floor-.69 && p.y<floor+3.52);
  const x=[king.x,-limit,limit,...near.flatMap(p=>[p.x-reach,p.x+reach])];
  let best=0, min=Infinity;
  for (const v of x) {
    const centre=Math.max(-limit,Math.min(limit,v));
    const cost=Math.abs(centre-king.x)+near.reduce((d,p)=>d+8*Math.max(0,reach-Math.abs(centre-p.x)),0);
    if (cost<min) { min=cost; best=centre; }
  }
  return best;
}

/** Offset at the crest, in squares. Curves at the far edge bend downstage to
 * leave room for the wings under the phone header. A swap keeps the same
 * separation when both paths have to move inward together. */
export function flightPath(name: Launch, from: number, to: number, flipped: boolean) {
  if (name==='Curse') return {main:{x:0,z:0},second:{x:0,z:0},height:.077};
  if (name==='Darkness') return {main:{x:0,z:0},second:{x:0,z:0},height:-1.06};
  const sign=flipped ? -1 : 1;
  const dx=((to&7)-(from&7))*sign, dz=((from>>3)-(to>>3))*sign;
  const x=((from&7)-3.5)*sign+dx/2, z=(3.5-(from>>3))*sign+dz/2;
  const len=Math.hypot(dx,dz)||1, swap=name==='SkyLift', wings=name==='Flight';
  const side=dx ? -Math.sign(dx) : Math.sign(dz*x)||1;
  const bow=swap ? side*.99 : wings ? side*.49 : (Math.sign(x*dz-z*dx)||1)*(.37+.41*Math.abs(x)/3.5);
  const bx=-dz/len*bow, bz=dx/len*bow;
  const rx=swap ? 3.51-Math.abs(bx) : wings ? 2.33 : 3.03;
  const near=swap ? 3.37-Math.abs(bz) : 3.51;
  const far=swap ? -2.04+Math.abs(bz) : wings ? -1.24 : -1.97;
  const cx=Math.max(-rx,Math.min(rx,swap ? x : x+bx))-x;
  const cz=Math.max(far,Math.min(near,swap ? z : z+bz))-z;
  const main={x:cx+(swap ? bx : 0),z:cz+(swap ? bz : 0)};
  const second={x:cx-bx,z:cz-bz};
  const height=(swap ? 2.21 : wings ? 2.04 : 1.87)-.51*ramp((-z-1.24)/1.8);
  return {main,second,height};
}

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

export interface Scar { square: number; ply: number; from?: number; art?: string; pair?: boolean; control?: boolean; standard?: boolean; pushes?: readonly {from:number;to:number}[] }

/** A scorch stays through the reply. Going back to the unplayed position removes it. */
export function visibleScars(scars: readonly Scar[], ply: number) {
  return scars.filter(s => ply >= s.ply && ply < s.ply+2);
}
