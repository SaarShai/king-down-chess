import { Vector2, type Vector3 } from 'three';
import type { PaperPrimitiveBuilder, PaperTrackType } from './PaperVfx';
import type { Brush } from './StrikeInk';
import { stoneImpact } from './Stone';
import { tileGlints } from './Backwash';
import { feather } from './Grace';
import { knightArc } from './Dive';

const clamp = (n: number) => Math.max(0, Math.min(1, n));
const smooth = (n: number) => { const x = clamp(n); return x*x*(3-2*x); };
const flame = 0xff520d, amber = 0xffbc37, bone = 0xfff6cc;
const shade = 0x160d29, violet = 0xa34eff, pale = 0xf4dbff;
const sky = 0x5dc4ec, pearl = 0xf5ffff;

// A carried piece takes off and lands on the same clock as its travelling light.
// Keep enough room for a tall piece on the back rank of either board.
export function powerArc(id: string | null, from: number, to: number, flipped: boolean) {
  if (id !== 'card-leap' && id !== 'card-flight' && id !== 'card-strike') return null;
  const wind = id==='card-flight', earth = id==='card-leap';
  const height = Math.min(knightArc(from,to,flipped).height, wind ? 1.47 : earth ? 1.09 : .36);
  return { id, height, ms: wind ? 660 : earth ? 506 : 409, earth };
}

// These powers can change how a piece walks. Keep the cue under its moving
// feet and finish it on arrival, before handing the board to the next player.
const steps = ['card-march','dark-sink','dark-grip','mercy-hop','king-spirit'] as const;
export function isPowerStep(id: string | null): id is typeof steps[number] {
  return steps.some(step => step===id);
}

const elements = new Map<string, 'fire'|'shadow'|'sun'|'earth'|'wind'>([
  ['king-flame','fire'], ['card-strike','fire'], ['card-haste','fire'], ['card-burn','fire'],
  ['king-shadow','shadow'], ['death-touch','shadow'], ['dark-grip','shadow'], ['dark-sink','shadow'],
  ['king-spirit','sun'], ['holy-light','sun'], ['mercy-hop','sun'], ['card-salvation','sun'],
  ['king-mud','earth'], ['card-march','earth'], ['card-leap','earth'], ['card-earthquake','earth'],
  ['king-stratus','wind'], ['card-flight','wind'], ['card-sacrifice','wind'], ['card-vault','wind'], ['card-skylift','wind'],
]);

export function elementInk(id: string, type?: PaperTrackType) {
  return elements.has(id) && type!=='victim' && type!=='recoil' && type!=='lean' && type!=='hop';
}

const flecks = Array.from({ length: 40 }, (_,i) => {
  const a = i*2.4;
  return { s: Math.sin(a), c: Math.cos(a), k: .57+.43*Math.cos(1.76*a), sign:i%2 ? 1 : -1 };
});

// Narrow gold core, a shoulder of red paper and a torn tip pointing into the wind.
function tongue(b: Brush, x: number, y: number, w: number, h: number, curl: number, k: number) {
  const m = x+curl*.23, t = y+h*.39, x1 = x+curl, y1 = y+h;
  b.spot(m,t,.26+h*.21,.16+h*.84,flame,.68*k);
  b.quad(x-w,y,m-w*.94,t,x1,y1,x+w,y,0xc82c0b,k,.82);
  b.quad(x-w,y,m-w*.43,t,x1,y1,x+w*.72,y,flame,k,.67);
  b.quad(x-w*.76,y,m-w*.42,t,m+.13*w,t+.36*h,x+w*.63,y,amber,k,.65);
  b.streak(x-w*.5,y,w*.43+curl*.3,h*.5,w*.53,bone,k,.5);
}

function plume(b: Brush, x: number, y: number, dx: number, dy: number, w: number, k: number) {
  const f = w / (Math.hypot(dx,dy)||1), u = dy*f, v = -dx*f;
  const rx = x+dx*.54, ry = y+dy*.54;
  b.quad(x,y,rx-u,ry-v,x+dx,y+dy,rx+u,ry+v,0x2d799d,k);
  b.quad(x,y,rx-u*.83,ry-v*.83,x+dx,y+dy,rx+u*.74,ry+v*.74,0x97daeb,k);
  b.quad(x,y,rx-u*.87,ry-v*.87,x+dx,y+dy,rx,ry,pearl,k,.81);
  b.streak(x,y,dx,dy,.011,pearl,k);
}

// A jagged thread grows from the caster's hand. Keep its spine on the same curve as its edges.
function thread(b: Brush, from: Vector2, to: Vector2, reach: number, k: number, dark: boolean) {
  const dx = to.x-from.x, dy = to.y-from.y, len = Math.hypot(dx,dy) || 1;
  const ax = dy/len, ay = -dx/len;
  const light = dark ? violet : flame, core = dark ? pale : bone;
  let x=from.x, y=from.y, w=0;
  for (let j=1;j<=14;j++) {
    const u = j*reach/14, a = Math.sin(Math.PI*u);
    const bend = a*(.13*Math.sin(9*u+4*reach)+.038*flecks[j].s);
    const px = from.x+dx*u+ax*bend, py = from.y+dy*u+ay*bend;
    const r = .016+.045*a;
    b.quad(x-ax*w,y-ay*w,px-ax*r,py-ay*r,px+ax*r,py+ay*r,x+ax*w,y+ay*w,dark?shade:flame,k,.94);
    b.streak(x+ax*w,y+ay*w,px-x+ax*(r-w),py-y+ay*(r-w),.026,light,k);
    b.streak(x,y,px-x,py-y,.009,core,k);
    x=px; y=py; w=r;
  }
  b.spot(from.x,from.y,.27,.26,light,k*.53);
  b.spot(x,y,.29,.28,light,k*.72);
  b.spot(x,y,.11,.12,core,k*.61);
}

function fork(b: Brush, side: number, lift: number, k: number) {
  for (let j=0;j<3;j++) {
    const x = side*(.56+j*.11), m = side*(.61-.064*j), y = (.94-j*.28)*lift;
    const t = m-side*.2*lift*lift, h = y+.16*lift;
    b.quad(x,0,m+side*.041,y*.73,t,h,m-side*.09,y*.48,shade,k);
    b.quad(x,0,m+side*.041,y*.73,t,h,m-side*.014,y*.62,0x61208e,k);
    b.streak(m,y*.68,t-m,h-y*.68,.021,pale,k);
    b.spot(t,h,.19,.19,violet,k*.61);
  }
}

/** The timeline still owns every beat. Use the same warmed paper and light batches
 * as a capture, including the takeoff, so no power prints a texture on impact. */
export const castElement: PaperPrimitiveBuilder = (track,{ink,lens}) => {
  const {floor,air} = ink, from = new Vector2(), to = new Vector2();
  const id = track.id;
  let busy = false;
  return {
    update({inst,u,since,done}) {
      const kind = elements.get(inst.timeline.id), p = inst.anchors.victimFoot;
      if (!p || !kind) return;
      const fire = kind==='fire', wind = kind==='wind', dark = kind==='shadow', earth = kind==='earth';
      const light = fire ? flame : dark ? violet : wind ? sky : amber;
      const core = wind ? pearl : dark ? pale : bone;
      if (id==='stride') {
        if (done || !inst.actor) return;
        const { x,y,z } = inst.actor.root.position;
        const fade = smooth(6*u)*smooth((1-u)*6);
        floor.tile(x,z).spot(0,0,.61,.4,dark ? shade : earth ? 0x996436 : amber,.72*fade,dark ? 1 : .26);
        air.at(x,y,z);
        for (let j=0;j<10;j++) {
          const { sign, k, s } = flecks[j];
          const t = (2*u+.37*j)%1, a = 4*t*(1-t)*fade;
          const dx = sign*(.19+t*.32), dy = (.08+.15*k)*4*t*(1-t);
          if (earth) floor.spot(dx,.15*s,.21,.15,0xfac78c,.56*a,.65);
          air.streak(dx,dy,sign*.07*k,s*.08,.023,earth ? 0xb17c48 : light,a,.87);
          air.streak(dx,dy,sign*.043*k,s*.031,.012,core,.84*a);
        }
        return;
      }
      air.at(p.x,p.y,p.z); floor.tile(p.x,p.z);
      if (track.type==='bits' || track.type==='puffs') {
        const deal = id==='deal', dust = track.type==='puffs';
        const life = Math.min(deal ? .29 : dust ? .48 : .81,track.life?.[1] ?? .68);
        const t = clamp(since/life);
        busy = t<1;
        if (!busy) return;
        const origin: Vector3 = deal && inst.actor ? inst.anchors.foot ?? p : p;
        air.at(origin.x,origin.y,origin.z);
        for (let i=0;i<(track.count ?? 8);i++) {
          const {s,c,k,sign} = flecks[i%flecks.length];
          const f = clamp(t*(1.4-.4*k)), a = clamp(3*(1-f));
          if (!a) continue;
          const spread = 1-(1-f)**3;
          const x = sign*(.18+.13*k)+s*spread*(deal ? .31 : 1.32);
          const y = .11+.22*c+f*(1.9+1.9*k-3.91*f);
          if (dust) {
            floor.spot(x,c*spread*.82,.41,.26,earth?0xffda9b:pearl,.41*a*(1-f),.92);
          } else if (earth || deal) {
            air.streak(x,y,sign*(f-.46)*.17,.091*c,.031,earth?0x815033:light,a,.93);
          } else if (wind) {
            const r = 8*f+c*2;
            plume(air,x,.25+y,.27*Math.cos(r),.21*Math.sin(r),.044,a);
          } else if (dark) {
            const h = .2+.12*c+f*(.76+k), v=x*(1-f*.7);
            air.streak(v,h,-v*.18,.07+k*.15,.036,shade,a,1);
            air.streak(v-.01,h,-v*.16,.09,.016,violet,a);
          } else {
            const h = id==='embers' || id==='motes' ? .12+f*(.92+k)+c*.17 : y;
            const v = x-f*.43;
            air.spot(v,h,.12,.14,light,a*.83);
            air.streak(v-.04*s,h-.12*k,.08*s,.21*k,.013+.017*k,core,a);
          }
        }
        return;
      }
      if (done) return;
      const a = 1-u*u;
      const gather = id==='gust' || id==='gather';
      const main = id==='tongues' || id==='clod' || id==='wind' || id==='rift' || id==='burst';
      if (gather || main) {
        const glow = gather ? smooth(u) : 1-smooth((u-.18)/.78);
        lens.lean(.61*glow,inst.worldAnchors.foot??inst.worldAnchors.victimFoot,inst.worldAnchors.victimFoot);
        const center = inst.anchors.foot ?? p;
        const mix = gather ? (1-u)*.66 : 0;
        const x = p.x+(center.x-p.x)*mix, z = p.z+(center.z-p.z)*mix;
        floor.shade(x,z,.37*glow);
        air.at(x,p.y,z).vignette(0,.37,(dark?.53:.37)*glow);
        floor.tile(p.x,p.z); air.at(p.x,p.y,p.z);
      }
      if (gather) {
        const rider = inst.actor?.root.position, foot = inst.anchors.foot;
        const ramp = smooth(u*3), lift = 4*u*(1-u);
        floor.spot(0,.12,1.1,.8,earth?shade:light,u*.56,earth?1:0);
        if (rider && foot) {
          floor.tile(rider.x,rider.z).spot(0,.02,.91,.59,earth?shade:light,.7*ramp,earth?1:0);
          air.at(rider.x,rider.y,rider.z);
          for (const side of [-1,1]) {
            if (wind) {
              for (let j=0;j<5;j++)
                plume(air,.17*side,.21,(.98-.115*j)*side*lift,(1.04-.26*j)*lift,.097*lift,ramp);
            } else if (fire) {
              tongue(air,.23*side,.02,.11,(.57+.12*side)*lift,(.14*side-.27*u)*lift,.87*ramp);
              air.project(foot,from);
              const r = Math.min(.91,1.11/(from.length()||1));
              air.streak(.27*side,.16,from.x*r,from.y*r,.087,flame,.77*lift);
              air.streak(.29*side,.13,from.x*r*.82,from.y*r*.82,.019,amber,.82*lift);
            } else {
              for (let j=0;j<4;j++) air.streak((.32+.06*j)*side,.05,side*.09,-(.23+.086*j)*lift,.014,0xffe2b4,lift*.67);
            }
          }
        } else if (foot && (dark || fire)) {
          air.project(inst.anchors.bow,from);
          air.project(inst.anchors.impact,to);
          if (dark) from.x+=Math.sign(to.x-from.x||1)*.16;
          thread(air,from,to,smooth(u),ramp*(1-smooth((u-.89)/.11)),dark);
        } else if (dark) {
          fork(air,-1,u,.63*ramp); fork(air,1,u,.63*ramp);
        } else {
          for (let i=0;i<9;i++) {
            const {s,c} = flecks[i], r = 1.06-.58*u;
            air.streak(s*r,c*r+.37,-.18*s,-.18*c,.02,core,u);
          }
        }
        return;
      }
      if (track.type==='ribbon' || id==='beam') {
        const rider = inst.actor?.root.position;
        if (rider) air.at(rider.x,rider.y,rider.z);
        if (rider && inst.anchors.foot) {
          air.project(inst.anchors.foot,from);
          const r = Math.min(.94,1.23/(from.length()||1));
          for (const side of [-1,1]) for (let i=0;i<3;i++)
            air.streak(.28*side,.21,from.x*r+side*i*.079,from.y*r-.079*i,.014,core,.53*a);
        } else {
          const x = (1-u)*.82;
          air.streak(-x-.63,2.33+x,.63, -2.07,.14,core,u*.64);
          air.streak(-x-.49,2.24+x,.63, -2,.022,light,u);
        }
      } else if (track.type==='shock') {
        if (id==='crack') {
          stoneImpact(ink,p,p,635*u,0,0,1,false,inst.timeline.id==='card-earthquake' ? 1.4 : .76);
        } else {
          floor.spot(0,.11,1.73,1.25,earth?0xc0854a:light,.8*a);
          floor.spot(0,.12,.84,.61,dark?shade:core,.68*a,dark?1:0);
          tileGlints(floor,p,Number(track.toMs)*u,light,1.32,-.67,.18);
        }
      } else {
        const rise = 1-(1-clamp(5*u))**3;
        const glow = 1-smooth((u-.105)/.47);
        if (fire) {
          if (id==='cut') {
            air.streak(-.88,.01,1.67,.22,.057,amber,glow);
            air.streak(-.74,.03,1.42,.19,.018,bone,glow);
          } else {
            for (let i=0;i<13;i++) {
              const {k,sign,s} = flecks[i];
              const x = sign*(.19+.52*k)-.19*u, y = .016+.105*s+.33*u;
              const h = (.29+.92*k)*rise*(1-.55*u)*(.82-.16*sign);
              tongue(air,x,y,.082+.059*k,h,-.25-.46*u+.22*Math.sin(i+u*9),a*(1-.31*k));
              air.streak(x,y,-.47-u*k,h*.71,.023,amber,a*.61);
            }
            for (let i=0;i<40;i++) {
              const {k,c,s} = flecks[i];
              const d = (.31+1.57*k)*u, x = .55*s-1.62*d, y = .17+.15*c+(.26+.63*s)*u+.77*d;
              const f = clamp(3*(1-u))*k;
              air.spot(x,y,.12,.11,flame,f*.9);
              air.streak(x,y,-.154*k,.116*k,.011,amber,f);
            }
          }
        } else if (dark) {
          if (inst.anchors.bow && id==='rift') {
            air.project(inst.anchors.bow,from);
            air.project(inst.anchors.impact,to);
            from.x+=Math.sign(to.x-from.x||1)*.16;
            thread(air,from,to,1,glow*.76,true);
          }
          for (const side of [-1,1]) fork(air,side,rise,a*(1-.38*u));
          air.spot(0,.36,.42,.46,0xba73ff,glow*.27);
          air.streak(-.69,.45,1.39,.03,.021,pale,glow);
        } else if (wind) {
          for (const side of [-1,1]) {
            for(let j=0;j<5;j++) {
              const x = (.23+.61*u+.061*j)*side;
              plume(air,x,.075+.051*j,side*(.53-.041*j),(.59-.19*j)*rise,.061,a);
            }
          }
        } else if (earth) {
          for (let i=0;i<10;i++) {
            const {s,c,k} = flecks[i];
            floor.streak(.13*s,.13*c,s*(k+.4),c*(k+.4),.071,0x7b4d2f,.57*a,1);
          }
        } else {
          for (const side of [-1,1]) for (let j=0;j<5;j++)
            feather(air,.21*side,.06,(.29+.17*j)*rise*side,(1.2-.29*j)*rise,.071,a);
        }
      }
    },
    busy: () => busy,
    release() { busy=false; }, dispose() {},
  };
};
