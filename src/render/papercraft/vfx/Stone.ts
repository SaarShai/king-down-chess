// A blow in stone has no light source. The tile caves in, its lip catches the existing sun,
// and layered grit leaves two plumes either side of the body.
import type { Vector3 } from 'three';
import type { Brush, StrikeInk } from './StrikeInk';
import type { PaperPrimitiveBuilder } from './PaperVfx';
import { TILE_SIZE } from '../types';

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const grit = Array.from({length: 40}, (_, i) => {
  const k = (i+1) * 2.39996;
  return { a: k, b: Math.cos(k*1.6), w: 0.21 + .79 * Math.abs(Math.cos(i*i*12.4 + 3.21)), twist: Math.sin(2.77*k) };
});

function fault(b: Brush, u: number, v: number, x: number, y: number, w: number, opacity: number): void {
  const dx = x-u, dy = y-v, s = w/Math.hypot(dx,dy);
  const rx = -dy*s, ry = dx*s;
  b.quad(u+rx,v+ry, x+rx*.56,y+ry*.56, x-rx*.56,y-ry*.56, u-rx,v-ry, 0x180e1e, opacity);
  b.quad(u-rx,v-ry, x-rx*.56,y-ry*.56, x-rx*1.1,y-ry*1.1, u-rx*1.72,v-ry*1.72, 0xffdfa0, opacity*0.77);
}

function cracks(b: Brush, t: number, size: number): void {
  const open = clamp(.42 + t/.102), fade = clamp((.64-t)/.27);
  b.spot(0, 0, .85*open, .74*open, 0x1b1220, .78*fade, 1);
  for (let i=0;i<7;i++) {
    const p = grit[i], a = i*Math.PI*.285 + .32*p.twist;
    const dx = Math.cos(a), dy = Math.sin(a);
    let x = dx*.11, y = dy*.11;
    for (let j=0;j<4;j++) {
      const s = clamp(4*open-j);
      if (!s) break;
      const bend = (j%2 ? .1 : -.11) * (.42+Math.abs(p.b)) * s, len = s*(.11 + .14*p.w)*size;
      const nx = x + dx*len - dy*bend, ny = y + dy*len + dx*bend;
      fault(b,x,y,nx,ny,(.032-.008*j)*size,fade);
      if (j === 2) fault(b,x,y,x+dy*len*.6,y-dx*len*.6,.013,fade);
      x = nx; y = ny;
    }
  }
}

/** Fragments turn in the air. One side of each is in shade, one side catches the light. */
function block(brush: Brush, u: number, v: number, x: number, y: number, fade: number, dark: boolean) {
  const a = x - u, b = y - v, c = x + u*.74, d = y + v*.74;
  const h = 1.13*Math.hypot(u,v);
  const e = a + u*.69 + v*.73, f = b + v*.69 - u*.73, g = c - u*.06 + v*.32, k = d - v*.06 - u*.32;
  brush.quad(a,b, c,d, c-u*.55,d-v*.55-h, a+u*.32,b+v*.32-h*.61, dark ? 0x252031 : 0x41292a, fade);
  brush.quad(c,d, g,k, g,k-h*.52, c-u*.55,d-v*.55-h, dark ? 0x555163 : 0x916046, fade);
  brush.quad(a,b, e,f, g,k, c,d, dark ? 0xa9a5a7 : 0xe7ae73, fade);
  brush.streak(e,f,g-e,k-f,.1*h,0xffead0,fade,.91);
}

/** The surviving card scrapes a pair of tracks from the point of contact to its new square. */
export const skidMarks: PaperPrimitiveBuilder = (_, { ink }) => ({
  update({ inst, u, done }) {
    if (done || !inst.victim) return;
    const hit = inst.anchors.victimFoot, p = inst.victim.root.position;
    const x = (p.x-hit.x)/TILE_SIZE, y = (hit.z-p.z)/TILE_SIZE;
    const b = ink.floor.tile(hit.x,hit.z);
    for (const j of [-1,1]) {
      const ox=-.19*j*y, oy=.19*j*x;
      b.streak(ox,oy,x,y,.031,0x211b29,1-u,1);
      b.streak(ox+.024,oy+.01,x,y,.015,0xe4c699,.79*(1-u),.94);
      for (let i=0;i<8;i++) {
        const d = .6 + .4*grit[i].w;
        b.spot(ox*1.7+d*x,oy*1.7+d*y,.26,.17,0xeac799,grit[i+7].w*u*(1-u)*1.73,1);
      }
    }
  },
  release() {}, dispose() {},
});

export function stoneImpact(ink: StrikeInk, start: Vector3, foot: Vector3, ms: number, wind: number,
                            dx: number, dy: number, rook: boolean, scale: number) {
  const { air, floor } = ink;
  if (ms < 0) {
    const b = floor.tile(start.x, start.z);
    b.spot(0, .07, .98, .43, 0x211528, wind*.7, 1);
    for (let i=0;i<12;i++) {
      const p = grit[i], side = i%2 ? 1 : -1;
      const x = (0.32 + wind*.46*p.w) * side;
      b.spot(x, p.b*.2, .24*p.w, .16, 0xecbb85, wind*.39, 1);
      if (rook) b.streak(x,p.b*.14,.02*side,-.28*p.w,.018,0x33232b,wind,1);
    }
    return;
  }
  const t = ms/1000;
  floor.tile(foot.x, foot.z);
  cracks(floor, t, scale);
  // Paired compression fronts run across the floor perpendicular to a shoulder check.
  const f = clamp(t/.39), launch = 1-(1-f)**3;
  for (let i=0;i<24;i++) {
    const p = grit[i], side = i%2 ? 1 : -1;
    const spread = (.41+1.03*launch)*(.32+.68*p.w)*side*scale;
    const x = -dy*spread + dx*p.b*launch*.58, y = dx*spread + dy*p.b*launch*.58;
    const w = (.29+.38*launch)*p.w;
    floor.spot(x,y,w,w*.72,0x4c3840,(1-f)*.51,1,1.8);
    floor.spot(x+.03,y-.03,w*.79,w*.62,0xffdea5,(1-f)*.62,1,2.3);
  }
  for (let i=0;i<32;i++) {
    const p = grit[i], u = clamp((t+.018)/(.31+.31*p.w));
    if (u >= 1 || i%3===0 && u < .2) continue;
    const h = u < .68 ? 5.1*u*(.68-u) : 3.9*(u-.68)*(1-u);
    const d = (.27 + (1 - (1-u)**3)*(.42+.83*p.w + .32*p.twist))*scale;
    const side = Math.sin(p.a), across = side*d, away = Math.cos(p.a)*d*(rook ? 1 : .62);
    const x = dx*away - dy*across, y = dy*away + dx*across;
    const fade = clamp(3*(1-u)), w = (.013+.087*p.twist**4)*scale;
    floor.spot(x,y,w*1.42,w*.81,0x1b1422,.49*fade,1);
    air.at(foot.x+TILE_SIZE*x, foot.y+TILE_SIZE*h*p.w*1.7,foot.z-TILE_SIZE*y);
    const a = p.a+p.twist*9*u;
    block(air,w*Math.cos(a),w*Math.sin(a),0,0,fade,i%3===0 || rook);
    if (i%4===0 && u<.5) air.streak(0,0,-x*.36,-y*.36,.019,0xffdfaf,1-u*2,.88);
  }
}
