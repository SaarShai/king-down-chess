import type { Vector2 } from 'three';
import type { Brush } from './StrikeInk';

const clamp = (t: number) => Math.max(0, Math.min(1, t));
const ease = (v: number) => { const t = clamp(v); return t*t*(3-2*t); };

export const arms = {
  'paper-lunge':   { hot: 0xfff9d5, edge: 0xffcd64, pool: 0xe3781f, tint: '#ffd563' },
  'bishop-arc':    { hot: 0xfff1ff, edge: 0xdeabff, pool: 0x863aff, tint: '#db92ff' },
  'maester-chime': { hot: 0xfffbaf, edge: 0x68ffe2, pool: 0x00adac, tint: '#4effeb' },
  'king-strike':   { hot: 0xfff5c5, edge: 0xffb326, pool: 0xf32b31, tint: '#ff9c18' },
} as const;
export type Arm = keyof typeof arms;

/** The point crosses the gap between the hand and the chest on the last beat.
 * The thrust goes through. The other blows burst when they reach the card. */
export function reach(ms: number, thrust: boolean): number {
  const f = clamp(1+ms/151);
  return f*f + (thrust ? .25 * ease(ms/68) : 0);
}

// Two faces of a long fold, one painted and one catching the light. The ends narrow independently.
function facet(b: Brush, x: number, y: number, u: number, v: number, w: number, color: number, k: number) {
  const q = w/(Math.hypot(u,v) || 1);
  const ax = x+.61*u, ay = y+.61*v, dx = -v*q, dy = u*q;
  b.quad(x,y,ax+dx*1.27,ay+dy*1.27,x+u,y+v,ax-dx*1.27,ay-dy*1.27,0x281c46,k);
  b.quad(x,y,ax+dx,ay+dy,x+u,y+v,ax-dx,ay-dy,color,k,.87);
  b.quad(x,y,ax+dx,ay+dy,x+u,y+v,ax,ay,0xfffee3,.93*k,.9);
}

export function weapon(b: Brush, id: Arm, grip: Vector2, ms: number, lead: number) {
  const pawn = id==='paper-lunge', king = id==='king-strike', chime = id==='maester-chime';
  const { edge, pool, hot } = arms[id];
  const charge = ease((ms+lead)/(.56*lead)), k = charge*(1-ease((ms-42)/(pawn ? 101 : 178)));
  if (!k) return;
  const f = reach(ms,pawn);
  const dx = -grip.x, dy = -grip.y, d = Math.max(.01,Math.hypot(dx,dy));
  const u = dx/d, v = dy/d, phase = ms<0 ? (1-f) : 0;
  const x = -dx*(1-f), y = -dy*(1-f);
  const out = 1-(1-clamp(ms/234))**3;
  if (pawn) {
    // A glint on the painted spear (or the shield on a backhand strike).
    // It leaves the metal and skips over the gap in the last few frames.
    const flash = ease((f-.47)/.53) + Math.max(0,f-1);
    const px = grip.x*(1-flash), py = grip.y*(1-flash);
    b.spot(px,py,.37,.31,pool,.76*k);
    b.streak(px-dx*flash,py-dy*flash,dx*flash,dy*flash,.062,edge,k,.53);
    b.streak(px-dx*flash,py-dy*flash,dx*flash,dy*flash,.025,hot,k);
    b.streak(px-.14*v,py+.14*u,.28*v,-.28*u,.018,hot,k);
    b.streak(px-.14*u,py-.14*v,.28*u,.28*v,.023,hot,k);
    return;
  }
  // Light runs from the caster into the cut, then leaves the victim clear.
  b.spot(x,y,.58,.53,pool,.39*k);
  b.spot(x,y,.21,.18,hot,.52*k);
  b.streak(-dx,-dy,dx*f,dy*f,.064,pool,k*(1-out),.4);
  b.streak(-dx,-dy,dx*f,dy*f,.021,hot,k*(1-out));
  if (chime) {
    // Six brass tines separate and spin off the turquoise hub.
    for (let i=0;i<6;i++) {
      const a = i*Math.PI/3-.83*phase+1.23*out, p = Math.cos(a), q = Math.sin(a);
      const start = .04+.19*f+.63*out, length = (.16+.19*f)*k;
      facet(b,x+p*start,y+q*start,p*length,q*length,.047*k,i%2 ? edge : 0xffbd43,k);
      b.spot(x+p*(start+length),y+q*(start+length),.12,.12,edge,.91*k);
    }
  } else if (king) {
    // Three uneven, gold-edged points drop on the far side of the defender.
    for (let i=-1;i<=1;i++) {
      const a = x+i*(.16+.17*f+.48*out);
      const h = (.68-.29*Math.abs(i))*k*(.51+f);
      const low = y+phase*.12-out*.54+.16*Math.abs(i);
      b.streak(a+i*.24,low+h,-i*.26,-h,.14,pool,k*.58,.62);
      facet(b,a+i*.18,low+h,-i*.18,-h,.068*k,edge,k);
      b.streak(a,low,i*.17,.36*k,.018,hot,k);
    }
  } else {
    // A violet pane unfolds along the Bishop's diagonal and parts into twin spears.
    for (const side of [-1,1]) {
      const offset = side*(.117+.145*f+.38*out), len = (.18+.52*f)*k;
      const a = x-offset*v, h = y+offset*u;
      facet(b,a-u*len,h-v*len,2*u*len,2*v*len,.049*k,edge,k);
      b.streak(a,h,u*len*1.49,v*len*1.49,.023,hot,.84*k);
      b.spot(a+u*len,h+v*len,.23,.23,pool,.78*k);
    }
  }
}
