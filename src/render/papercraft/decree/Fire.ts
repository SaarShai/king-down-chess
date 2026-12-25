import type { PaperPieceHandle } from '../types';
import { Vector3 } from 'three';
import { squareToWorld, TILE_SIZE } from '../types';
import type { Paint } from './Paint';
import { tileGlints } from '../vfx/Backwash';
import { arc, clamp, ramp, type Point } from './path';

export const FIRE = '/ui/decree/embers.webp';
export const painting = (name: string) => '/ui/cards/' + name.toLowerCase() + '.webp';
const seeds = Array.from({ length: 52 }, (_,i) => {
  const a = i*2.39996323;
  return { x: Math.cos(a), y: Math.sin(a), speed: .5+.46*Math.sin(73*i), size: .6+.4*Math.cos(1.74*i) };
});

/** Draw a hot core travelling along a jet, then let the tail chase the head. */
export function pour(p: Paint, a: Point, b: Point, bend: number, travel: number, width: number) {
  const head = ramp(travel), tail = ramp((travel-1.03)/.7);
  if (head<=tail) return;
  const fade = ramp(travel*5)*(1-ramp((travel-1.26)/.47));
  const f = p.ink.air;
  const h = arc(a,b,bend,head);
  for (let i=0; i<9; i++) {
    const m = arc(a,b,bend,tail+(head-tail)*(i/8));
    f.spot(m.x,m.y,width*1.5,width*1.45,0xff3801,.1*fade);
  }
  f.spot(h.x,h.y,width,width,0xff8613,.68*fade);
  p.front.jet(a,b,bend,tail,head,width*(.72+.28*head),fade);
  for (let i=0;i<30;i++) {
    const k = seeds[i], t = (i*.377+travel*.71)%1;
    const m = arc(a,b,bend,tail+(head-tail)*t);
    const r = (.27+.47*k.speed)*width;
    const x=m.x+k.x*r, y=m.y+k.y*r+.22*(1-t);
    f.streak(x,y,m.dx*.023,m.dy*.023+.03,.009+.02*k.size,0xffb336,fade*k.size);
  }
}

/** Burn's painting and the actual attacker share one line of fire. */
export function openBurn(p: Paint, piece: PaperPieceHandle | undefined, from: number, to: number, ms: number, name: string) {
  const begin = p.at(from), end = p.at(to);
  const actor = piece ? p.point(piece.root.position.x,piece.root.position.y,piece.root.position.z) : begin;
  const f = p.ink.air, floor = p.ink.floor, rise = ramp(ms/156), out = ramp((ms-481)/263);
  const light = rise*(1-out);
  f.vignette((actor.x+end.x)*.5,(actor.y+end.y)*.5,.71*light);
  const side = begin.y>1 ? -1 : 1;
  const w = 5.73+.48*rise+.28*clamp(ms/500), h = w*.475;
  const x = -.13*end.x, y = side*(2.61+.25*rise);
  p.mural.show(p.get(painting(name)),x,y,w,h,.04+.96*rise,out,.98*light);
  const source = { x:x+.021*w, y:y-.25*h };
  const direction = Math.sign(begin.x-end.x) || 1;
  const catchAt = { x:actor.x+direction*.35, y:actor.y+.13 };
  const heat = ramp((ms-98)/175);
  f.spot(source.x,source.y,1.54,1.22,0xff5010,.68*light*heat);
  // Flecks lick both edges while the frame burns away. Break the frame at the painted impact.
  for (const [i,k] of seeds.entries()) {
    const t = (ms*.002+k.speed)%1;
    const sx = x+k.x*w*.474*rise, sy = y+Math.sign(k.y)*(h*.415+.31*t);
    const opacity = Math.sin(t*Math.PI)*light;
    f.streak(sx,sy,k.x*.04,.06+.075*k.size,.007+.009*k.size,0xff9a2c,opacity);
    if (i%4===0 && k.y<0) p.front.print(0,sx,y-h*.327,.67*k.x,.38+k.size*.4,-k.x*.49,opacity*.87);
  }
  pour(p,source,catchAt,side*direction*1.16,(ms-98)/303,.49);
  const charge = ramp((ms-225)/140), flame = charge*(1-ramp((ms-500)/380));
  if (flame>0) {
    const dx=actor.x-begin.x, dy=actor.y-begin.y;
    const angle = Math.atan2(dy,dx);
    const length = Math.max(.5,Math.hypot(dx,dy));
    const a = ramp((ms-318)/180);
    p.back.plane(actor.z-.1).print(1,actor.x-dx*.5,actor.y-dy*.5+.28,length*1.42,2.12,angle,flame*a);
    floor.tile(actor.x*TILE_SIZE, piece?.root.position.z ?? 0).spot(0,0,1.55,1.38,0xff5307,flame*.63);
    f.spot(actor.x,actor.y+.22,.93,.86,0xff5b00,flame*.11);
  }
  const {x:tx,z:tz} = squareToWorld(to,p.scene.flipped);
  floor.tile(tx,tz).spot(0,0,1.1,.88,0xff4800,.74*charge);
  // Licks on the far lip warn the target. No opaque effect over its face.
  p.back.plane(end.z-.11).print(0,end.x,end.y+.32,.91,.7+.08*Math.sin(ms*.025),0,.87*charge);
}

export function impactFire(p: Paint, from: number, to: number, ms: number) {
  const tile = squareToWorld(to,p.scene.flipped), origin = p.at(from), foot = p.at(to);
  const {x,y,z} = foot;
  const side = Math.sign(x-origin.x)||1;
  const f = p.ink.air, ground = p.ink.floor.tile(tile.x,tile.z);
  const flare = 1-ramp((ms-48)/350), heat = 1-ramp((ms-150)/470);
  const height = .62+1.94*ramp((ms+22)/148)*(1-ramp((ms-187)/273));
  f.vignette(x,y,.41*heat);
  ground.spot(0,0,2.64,2.23,0xff3c03,.83*heat);
  ground.spot(0,0,1.48,1.15,0xffac20,flare*.75);
  f.spot(x,y+.41,2.22,2.58,0xff4406,.28*flare);
  f.spot(x,y+.38,.82,.71,0xffc65a,.8*(1-ramp(ms/105)));
  // Erupt beyond the victim, then split to leave the attacker standing clear in front.
  p.back.plane(z-.14).print(0,x+side*.16,y+height*.47,side*(1.6+height*.29),height,-side*.14,heat);
  for (const s of [-1,1]) {
    const h=(.76+.3*Math.sin(ms*.013+s))*heat;
    p.front.print(0,x+s*.46,y+h*.35-.12,s*.89,h,-s*.31,.81*heat);
    const k = ramp(ms/297);
    p.front.print(3,x+s*(.56+k),y+.58+1.18*k-1.4*k*k,s*(.7+k),.85+k,-s*(.7*k+.45),flare*.81);
  }
  // A low sheet of burning air expanding over the tiles. Particles continue under gravity.
  tileGlints(ground,new Vector3(tile.x,0,tile.z),ms,0xff7128,2.7,side,0);
  const u = clamp(ms/304), r = .37+1.74*(1-(1-u)**3);
  for (let i=0; i<seeds.length; i++) {
    const k=seeds[i];
    if (u<1) {
      const w = r*(.48+.63*k.speed), streak = (.13+.46*k.size)*(1-u);
      ground.streak(w*k.x,w*k.y,k.x*streak,k.y*streak,.04*(1-u),0xffb01f,.84*flare);
    }
    const t = clamp(ms/(345+280*k.speed));
    const d = (.2+2.5*t)*(.54+.71*k.speed);
    const sx = x+k.x*d, sy = y+.31+k.y*d*.5+3.5*t-3*t*t;
    const size = (.02+.056*k.size)*(1-t);
    f.spot(sx,sy,size*3.6,size*3.6,0xff3d00,(1-t)*.68);
    f.streak(sx,sy,k.x*size*2.1,(2.4+k.y-4*t)*size,size*.52,k.speed>.5?0xffec8b:0xff7807,heat);
  }
}

export function brand(p: Paint, square: number, u: number, color?: number) {
  const {x,z}=squareToWorld(square,p.scene.flipped);
  const stone=p.ink.floor.tile(x,z), k=Math.sin(Math.PI*u);
  stone.spot(0,0,1.04,.96,color??0xff5e08,k*.74);
  for (let i=0;i<4;i++) {
    const a=i*Math.PI/2, dx=Math.cos(a)*.45, dy=Math.sin(a)*.45;
    stone.streak(dx-dy,dy+dx,dy*2,-dx*2,.054,color??0xffc15d,k);
  }
}
