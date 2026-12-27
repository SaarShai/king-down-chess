import type { Vector2, Vector3 } from 'three';
import { FEEL_PORT } from '../feel-mix';
import { COLLAPSE_HOLD_MS, COLLAPSE_FADE_MS } from '../MomentSheets';
import type { PaperPrimitiveBuilder } from './PaperVfx';
import type { Brush, StrikeInk } from './StrikeInk';

/** One clock for the kneel, light and departing paper. The impact keeps its full hold. */
export const SACRIFICE_PACE = .59;
export const ASCENT_MS = FEEL_PORT.paladin.collapseMs + COLLAPSE_HOLD_MS + COLLAPSE_FADE_MS;
const gold = 0xffbd33, brass = 0xa94513, cream = 0xfff4bd, white = 0xfffef0;
const clamp = (v: number) => Math.max(0,Math.min(1,v));
const smooth = (v: number) => { const k=clamp(v); return k*k*(3-2*k); };

/** The facets meet at a raised spine, leaving a thin dark cut along the trailing edge. */
export function feather(b: Brush, x: number, y: number, dx: number, dy: number, width: number, alpha: number) {
  const s = width/(Math.hypot(dx,dy) || 1), u = s*dy, v = -s*dx;
  const a = x+dx*.55, c = y+dy*.55, ex = x+dx, ey = y+dy;
  b.quad(x,y,a+u,c+v,ex,ey,a-u,c-v,brass,alpha);
  b.quad(x,y,a+u*.83,c+v*.83,ex,ey,a-u*.91,c-v*.91,0xe3972e,alpha);
  b.quad(x,y,a-u*.95,c-v*.95,ex,ey,a-u*.08,c-v*.08,cream,alpha,.91);
  b.quad(x,y,x+.28*dx+u*.42,y+.28*dy+v*.42,ex,ey,a+u*.1,c+v*.1,gold,alpha*.73);
  b.streak(x,y,dx,dy,.012,white,alpha);
  b.streak(a+u*.25,c+v*.25,dx*.4,dy*.4,.011,0x7f350d,alpha*.8,1);
}

/** Gold first gathers on the painted hammer, then races down the seams of the stone. */
export function hammer(ink: StrikeInk, p: Vector2, foot: Vector3, ms: number, lead: number, raised?: Vector2) {
  const { air, floor } = ink;
  const glow = smooth(1+ms/lead)*(1-smooth(ms/152));
  air.spot(p.x,p.y,.67,.64,gold,glow*.58);
  air.spot(p.x,p.y,.32,.33,cream,glow*.4);
  air.streak(p.x-.52,p.y,1.03,0,.017,white,glow);
  air.streak(p.x,p.y-.38,0,.76,.023,white,glow);
  if (raised && raised.y>.32 && ms>-.06*lead && ms<95) {
    // The head sweeps almost a square between two paintings. Trace its
    // curved path into the blow, and leave the victim clear on the rebound.
    const fade = 1-smooth(ms/95);
    const side = raised.x<0 ? 1 : -1;
    for (const w of [.135,.044]) {
      let ax = raised.x, ay = raised.y, bx = ax, by = ay;
      for (let i=1;i<=12;i++) {
        const u = i/12, k = 1-(1-u)**2, wide = w*Math.sin(u*Math.PI);
        const x = raised.x+(p.x-raised.x)*k, y = raised.y+(p.y-raised.y)*u*u;
        const a = side*wide*u, b = wide*(1-u);
        air.quad(ax,ay,bx,by,x-a,y-b,x+a,y+b,w>.1 ? brass : cream,fade*(.16+.57*u),.1);
        ax=x+a; ay=y+b; bx=x-a; by=y-b;
      }
    }
  }
  floor.tile(foot.x,foot.z);
  if (ms<0) {
    const k = glow * smooth(1+ms/136);
    for (let i=0;i<6;i++) {
      const t = (i+1)/6;
      air.streak(p.x+.09*i,p.y+.33*t,p.x*-.25-.096*i,-.48*t,.068*t,0xff9816,k*.64);
    }
    return;
  }
  const f = 1-smooth(ms/305), u = 1-(1-clamp(ms/245))**3;
  for (let i=0;i<8;i++) {
    const a = (i+.24)*Math.PI/4, x = Math.cos(a), y = Math.sin(a);
    const len = .59+u*(.8+.23*(i%3));
    const k = .22*f;
    floor.quad(0,0,x*len+y*.118,y*len-x*.118,x*len,y*len,.18*x,.18*y,gold,k,0);
    floor.streak(x*.23,y*.23,x*len,y*len,.017,cream,f*.84);
    floor.spot(x*len,y*len,.16,.12,gold,k);
  }
}

function wings(b: Brush, time: number, lift: number) {
  const open = smooth(time/.26);
  const rise = smooth(lift*.86);
  const glow = FEEL_PORT.paladin.glow*(1-smooth((lift-.3)/.7))*(.45+.55*open);
  const y = .93 + 1.5*rise;
  b.spot(0,.48,2.49,2.18,0xe96808,glow*.52);
  b.spot(0,y,1.44,1.26,gold,glow*.48);
  b.spot(0,y,.53,.58,cream,glow*.62);
  // A sun behind the head. Its rays separate as the figure kneels.
  for (let i=0;i<26;i++) {
    const a = i*Math.PI/13+time*.04;
    const dx = Math.cos(a), dy = Math.sin(a), r = .45+rise*.36;
    const len = (.25 + (i%2 ? .19 : .38) + .24*Math.cos(a*4))*open;
    b.streak(dx*r,y+dy*r,dx*len,dy*len,.017,cream,.84*glow);
    b.streak(dx*r,y+dy*r,-.22*dy*r,.22*dx*r,.013,white,glow);
  }
  for (const side of [-1,1]) {
    // Half-open fans sweep from the shoulders. The lowest vanes leave the floor last.
    for (let i=6;i>=0;i--) {
      const k = i/6, unfold = smooth((time-.084*k)/.225);
      const f = smooth((lift-.17*k)/.73);
      const x = (.072+.25*unfold) * side + f*side*(1.17-.83*k);
      const root = .66-.36*k+f*(2.14+.17*k);
      const reach = (.21+1.15*unfold)*(1-.56*k*k + .024*Math.cos(i*2.47));
      const dx = side*(reach*(1-f)+.18*Math.cos(4*f+i)*f);
      const dy = (.31+.91*unfold)*(1-1.12*k)*(1-f)+.22*f;
      feather(b,x,root,dx,dy,side*(.073+.056*unfold)*(1-.68*f),glow*(1-.41*f));
    }
  }
}

/** All shapes share the two warm brushes, including the gilded vanes behind the card. */
export const grace: PaperPrimitiveBuilder = (track,{ink,lens}) => {
  const { air, floor } = ink;
  return {
    update({ inst, done, u }) {
      if (done) return;
      const p = inst.anchors.victimFoot;
      const at = inst.worldAnchors.impact;
      floor.tile(p.x,p.z);
      air.at(p.x,p.y,p.z);
      if (track.type==='stack') {
        const alpha = 1-u*u;
        floor.spot(0,.24,1.23,1.17,0xffb31b,alpha*.63);
        floor.spot(0,.19,.54,.51,cream,alpha*.98);
        air.spot(0,.19,.96,.21,gold,alpha*.48);
        return;
      }
      if (track.type==='shock') {
        const r = .47+1.39*(1-(1-u)**2);
        for (let i=0;i<32;i++) {
          const a=i*Math.PI/16, x=r*Math.cos(a), y=r*Math.sin(a);
          floor.streak(x,y,-.19*y,.19*x,.013,cream,(1-u)*.86);
        }
        return;
      }
      const leaving = track.type==='bits';
      const time = ((leaving ? inst.timeline.beats.fold : 0) + Number(track.toMs)*u)/1000;
      if (!leaving && time*1000>=inst.timeline.beats.fold) return;
      const lift = leaving ? u : 0;
      const focus = smooth(time/.19)*(1-smooth((lift-.28)/.72));
      lens.lean(focus*.65,at,at);
      floor.shade(p.x,p.z,.38*focus);
      air.vignette(0,.55,.37*focus);
      floor.tile(p.x,p.z);
      wings(floor,time,lift);
      const fade = (1-smooth((lift-.62)/.38))*smooth(time/.11);
      for (let i=0;i<37;i++) {
        const a = i*2.4, t = (time*(.51+.19*Math.sin(a))+.276*i*i+.19*i)%1;
        const x = Math.cos(a)*(.72+.97*t) + .11*Math.sin(t*7+a), y = -.08+2.74*t;
        const k = Math.sin(t*Math.PI)*fade;
        if (i%4===1) feather(air,x,y,.073*Math.sin(t*7+a),.118,.043*Math.cos(t*9+a),k);
        else {
          air.spot(x,y,.115,.16,gold,.46*k);
          air.streak(x,y-.09,0,.17,.016,white,k);
          air.streak(x-.06,y,.12,0,.012,cream,k);
        }
      }
    },
    release() {}, dispose() {},
  };
};
