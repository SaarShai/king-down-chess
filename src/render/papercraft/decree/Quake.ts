import { Vector3 } from 'three';
import type { Move } from '../../../rules/engine';
import type { PaperBoardScene } from '../PaperBoardScene';
import { TIMING } from '../PaperCombat';
import { TILE_SIZE, squareToWorld, type PaperPieceHandle } from '../types';
import { painting } from './Fire';
import type { Paint, Prints } from './Paint';
import { clamp, ramp, type Point } from './path';

export const FAULT='/ui/decree/fault.webp';
export const DROP=456;
type Push={from:number;to:number};

/** Stone transmits one front. All neighbours at the same radius leave together. */
export function surge(centre:number,from:number) {
  const diagonal=(from&7)!==(centre&7) && (from>>3)!==(centre>>3);
  return {delay: diagonal ? 102 : 59, hop:(diagonal ? .67 : .51)*TILE_SIZE};
}

const grit=Array.from({length:34},(_,i)=>{
  const a=i*2.399963;
  return {x:Math.cos(a),y:Math.sin(a), travel:.7+.3*Math.sin(3.719*i),size:.065+.18*Math.cos(i*5.53)**2};
});

/** The painted paving stone drops out of the broken square in the painting. */
function keystone(p:Paint, centre:Point, ms:number) {
  const side=centre.y>.39 ? -1 : 1;
  const draw=ramp(ms/124), lock=clamp((ms-139)/(DROP-139));
  const opacity=draw*(1-ramp((ms-284)/163)), w=5.95+.34*draw, h=.49*w;
  const x=centre.x*.14, y=side*(2.64+.124*draw);
  p.mural.show(p.get(painting('EarthQuake')),x,y,w,h,.04+.96*draw,0,opacity,false);
  const from={x:x+.012*w,y:y-.094*h};
  const rise=ramp((ms-118)/88);
  if (rise<=0 || lock>=1) return;
  const dx=centre.x-from.x, dy=centre.y-from.y;
  const u=lock*lock, arc=4*lock*(1-lock);
  const X=from.x+dx*u+.22*arc,Y=from.y+dy*u+(side<0 ? .83 : .33)*arc;
  const size=1.24+1.08*arc-.45*u;
  const alpha=rise*(1-ramp((lock-.83)/.17));
  p.ink.air.spot(X,Y,size*1.52,size*1.36,0xffb246,.75*alpha);
  for (let i=0;i<13;i++) {
    const k=grit[i], r=.38+.62*arc, s=k.size*(.47+lock);
    p.front.print(0,X+k.x*r-dx*u*.22,Y+k.y*r-dy*u*.22,s,s,i+4*lock,alpha);
  }
  p.front.print(1,X-dx*.11,Y-dy*.16,2.43,1.56,.48*lock,alpha*.76);
  p.front.print(0,X,Y,size,size*.8,.53-.79*lock,alpha);
}

export function rupture(scene:PaperBoardScene, print:Prints, centre:number, paths:readonly Push[]) {
  const c=squareToWorld(centre,scene.flipped);
  const u=c.x/TILE_SIZE,v=-c.z/TILE_SIZE;
  // Use only the branching edge of the fissure on displaced tiles. One crater at the source.
  const rim=Math.abs(u)>3 || Math.abs(v)>3;
  for (const {from} of paths) {
    const a=squareToWorld(from,scene.flipped);
    const x=a.x/TILE_SIZE-u, y=-a.z/TILE_SIZE-v;
    const angle=Math.atan2(y,x);
    const size=Math.hypot(x,y), turn=Math.cos(from*6.83);
    print.plane(scene.getTileLift(from)/TILE_SIZE);
    print.print(3,u+x*.83,v+y*.83,1.28*size,(1.07+.17*turn)*Math.sign(turn),angle-.06+.19*turn,.76,.245,.249);
  }
  print.plane(scene.getTileLift(centre)/TILE_SIZE);
  print.print(3,u,v,rim ? 1.42 : 2.19,rim ? 1.42 : 2.14,.31,1);
}

/** Lift the real stone at the eye, preserving the figure's own selection and position. */
export class Quake {
  private readonly top=new Vector3();
  private readonly raised=new Set<number>();
  private readonly actor?:PaperPieceHandle;
  private readonly base:number;
  private readonly lanes:readonly Push[];
  private readonly landings=new Set<number>();

  constructor(private readonly scene:PaperBoardScene,private readonly move:Move) {
    this.actor=scene.getPiece(move.from);
    this.base=this.actor?.hingeGroup.position.y ?? 0;
    this.lanes=move.pushes ?? [];
  }

  launch(from:number) { return surge(this.move.from,from); }

  private slab(square:number,height:number) {
    const pos=squareToWorld(square,this.scene.flipped);
    const rise=TILE_SIZE*height;
    const at=this.top.set(pos.x,this.scene.getTileLift(square)+rise,pos.z);
    if (square===this.move.from && this.actor && (height>.001 || this.raised.has(square))) {
      this.actor.hingeGroup.position.y=this.base+rise/this.actor.root.scale.y;
    }
    if (height>.001) {
      this.scene.carryTile(square,at,.96*rise);
      this.raised.add(square);
    } else if (this.raised.delete(square)) this.scene.carryTile(square);
    return at;
  }

  wave(elapsed:number, p?:Paint) {
    const centre=this.move.from;
    const lift=Math.sin(Math.PI*clamp(elapsed/298))**1.26;
    const top=this.slab(centre,lift*.68);
    if (p && lift>0) {
      p.ink.floor.tile(top.x,top.z).spot(-.14,-.12,1.74,1.58,0x150d17,.98*lift,1,1.5);
      p.terrain.plane(top.y/TILE_SIZE).print(3,top.x/TILE_SIZE,-top.z/TILE_SIZE,1.38,1.27,.31,lift);
    }
    for (const {from,to} of this.lanes) {
      const time=elapsed-this.launch(from).delay;
      const bounce=Math.sin(Math.PI*clamp(time/213));
      const tile=this.slab(from,.24*bounce);
      if (time>=TIMING.push && !this.landings.has(to)) {
        this.scene.pulseTileDip(to,.12);
        this.landings.add(to);
      }
      if (!p) continue;
      if (bounce>0) {
        p.ink.floor.tile(tile.x,tile.z).spot(0,-.11,1.32,1.17,0x190b12,.92*bounce,1,1.6);
        p.terrain.plane(tile.y/TILE_SIZE).print(3,tile.x/TILE_SIZE,-tile.z/TILE_SIZE,1.2,1.13,from*.62,bounce);
      }
      const a=p.project(p.at(from)), b=p.project(p.at(to));
      const t=clamp(time/TIMING.push), angle=Math.atan2(b.y-a.y,b.x-a.x);
      const u=ramp(t), x=a.x+(b.x-a.x)*u, y=a.y+(b.y-a.y)*u;
      const throwDust=ramp(time/86)*(1-ramp((time-175)/166));
      const joint=p.at(from);
      p.back.plane(joint.z-.05).print(1,joint.x,joint.y,1.21,.9,angle,throwDust*.85);
      const at=squareToWorld(to,this.scene.flipped);
      const fall=ramp((time-302)/80)*(1-ramp((time-371)/190));
      p.front.print(1,b.x,b.y-.24,(1.03+.33*fall)*Math.sign(b.x-a.x||1),.73,Math.sin(to)*.11,fall*.82);
      p.ink.floor.tile(at.x,at.z).spot(0,0,1.73,1.45,0xffac4a,fall*.85);
      p.ink.air.streak(a.x,a.y,x-a.x,y-a.y,.14,0xffb44a,.36*throwDust);
    }
  }

  draw(p:Paint, ms:number, impact?:number) {
    const centre=this.move.from, at=p.project(p.at(centre)), foot=squareToWorld(centre,this.scene.flipped);
    const t=impact==null ? ms-DROP : ms-impact;
    const rise=ramp(ms/143), fade=1-ramp((t-300)/294);
    const f=p.ink.air;
    const spread=ramp((t+45)/247);
    p.focus.show({x:at.x-1.18,y:at.y},at,{x:at.x+1.18,y:at.y},.84*rise*fade,.72-.29*spread);
    p.ink.floor.tile(foot.x,foot.z).spot(0,0,2.94,2.74,0xff9226,.95*rise*fade);
    if (impact==null) { keystone(p,at,ms); return; }
    this.wave(t,p);
    const hot=1-ramp(t/178), out=1-(1-clamp(t/351))**3;
    const size=.74+3.25*out;
    f.spot(at.x,at.y,3.14,2.83,0xff8b23,hot*.44);
    f.spot(at.x,at.y,1.55,1.44,0xffef90,hot*.49);
    const spray=ramp(t/55)*(1-ramp((t-172)/223));
    const behind=p.at(centre);
    p.back.plane(behind.z-.1).print(2,behind.x,behind.y+.31,size,size*.75,.037,spray);
    p.front.print(2,at.x,at.y-.31,1.22+.96*out,.85,.04,spray*.67);
    for (let i=0;i<grit.length;i++) {
      const k=grit[i], u=clamp(t/(358+k.travel*213));
      const travel=4*u*(1-u), distance=(1-(1-u)**2)*k.travel*3.52;
      const x=at.x+k.x*distance, y=at.y+k.y*distance*.89+travel*(1.02-.38*k.x);
      const alpha=ramp(t/47)*(1-ramp((u-.61)/.39));
      f.streak(x,y,-.27*k.x*travel,-.31*k.y*travel,.013,0xffe4b3,alpha*.56);
      f.spot(x,y,.26,.23,0xff9a24,.39*alpha*(1-u));
      p.front.print(0,x,y,k.size,k.size*(.57+.31*travel),i+u*(i%2 ? 7 : -8),alpha);
    }
    const r=3.11*out, veil=1-ramp((t-39)/186);
    for (let i=0;i<39;i++) {
      const a=i*2.39996, x=Math.cos(a), y=Math.sin(a);
      const k=.64+.35*Math.cos(7*a)**2;
      f.streak(at.x+x*r*k,at.y+y*r*k*.93,x*.56*veil,y*.49*veil,.013,0xffddb4,veil*.71);
    }
  }

  settle() {
    if (this.raised.has(this.move.from) && this.actor) this.actor.hingeGroup.position.y=this.base;
    for (const sq of this.raised) this.scene.carryTile(sq);
    this.raised.clear();
  }
}
