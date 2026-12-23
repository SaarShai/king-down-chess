import type { Brush } from '../vfx/StrikeInk';
import { squareToWorld, TILE_SIZE, type PaperPieceHandle } from '../types';
import type { Paint } from './Paint';
import type { Caster } from './Crown';
import { pour } from './Fire';
import { clamp, ramp, type Point } from './path';

export const FLAME = '/ui/decree/flame.webp';

/** A broken orange lip and a fine white fissure, painted on the stone under the figures. */
function fissure(f: Brush, points: readonly Point[], head: number, heat: number) {
  for (let i=1;i<points.length;i++) {
    const u=clamp(head*(points.length-1)-i+1);
    if (!u) break;
    const a=points[i-1], b=points[i], x=a.x, y=a.y, dx=(b.x-x)*u, dy=(b.y-y)*u;
    const length=Math.hypot(dx,dy);
    const stroke=(w:number,colour:number,alpha:number,cover=0) => {
      const s=dy*w/length, t=-dx*w/length;
      f.quad(x+s,y+t,x+dx+s,y+dy+t,x+dx-s,y+dy-t,x-s,y-t,colour,alpha*heat,cover);
    };
    stroke(.091,0x651003,.49,1);
    stroke(.052,0xff4304,.88);
    stroke(.018,0xffb026,1);
    f.spot(x+dx,y+dy,.64,.62,0xff4904,heat*(u<1 ? .86 : .48));
    f.spot(x+dx,y+dy,.18,.18,0xffdf5c,heat);
    for (let j=1;j<6;j++) {
      const d=j*.16, s=.08*Math.sin(i*31+j*13);
      f.streak(x+dx*d,y+dy*d,dy*s,-dx*s,.017,0xff6507,.84*heat);
    }
  }
}

export function ignite(p: Paint, king: Caster, routes: Point[][], piece: PaperPieceHandle | undefined, from: number, to: number, ms: number) {
  const start=p.at(from), end=p.at(to), self=from===king.square;
  const { at, x, foot, chest, size, sign, amount }=king.show(p,self ? end : start,self ? ms*1.64 : ms,ms>=159);
  const actor=piece ? p.point(piece.root.position.x,piece.root.position.y,piece.root.position.z) : start;
  const f=p.ink.air, ground=p.ink.floor.tile(0,0);
  const heat=ramp((ms-94)/112), rush=ramp((ms-299)/131), lit=heat*(1-ramp((ms-494)/269));
  const focus=ramp((ms-352)/361);
  f.vignette(chest.x+(actor.x-chest.x)*focus,chest.y+(actor.y-chest.y)*focus,.81*ramp(ms/116)*(1-ramp((ms-544)/415)));
  const source=squareToWorld(king.square,p.scene.flipped);
  ground.spot(source.x/TILE_SIZE,-source.z/TILE_SIZE,2.17,2.27,0xff3903,.94*amount);
  ground.spot(x, -source.z/TILE_SIZE-.24, size*.41, size*.104, 0x310a04,.75*amount,1);
  if (amount>0) {
    // The coat catches the furnace light before his arms open. The brightest point is his heart.
    const flash=1-ramp((ms-205)/202);
    f.spot(chest.x,chest.y,size*.56,size*.58,0xff3602,(.11+.27*flash)*amount);
    f.spot(chest.x,chest.y,.57,.51,0xff9f07,.82*amount*heat);
    f.spot(chest.x,chest.y,.29,.29,0xfff68d,.92*amount*heat*flash);
    for (let i=0;i<32;i++) {
      const a=i*2.4, t=(ms*.0031+i*.067)%1, dx=Math.cos(a), dy=Math.sin(a);
      const r=.34+1.8*t;
      const k=t*(1-t)*4;
      f.streak(chest.x+dx*r,chest.y+dy*r,.41*dx*k,.41*dy*k,.026*k,0xff9a17,k*flash*amount);
    }
    for (const s of [-1,1]) {
      const handX=x+sign*size*(s===1 ? .31 : -.36), handY=foot+size*(s===1 ? .65 : .51);
      const w=heat*amount;
      p.front.print(0,handX,handY+.24,w*s*.57,w*.76,.31*s,w);
      p.front.print(0,x+s*size*.22,foot+.06,s*.83,.55+Math.sin(.034*ms+s)*.12,-s*.28,.82*w);
    }
    const outlet={x:at.x+sign*.32,y:at.y+.13};
    pour(p,chest,outlet,sign*.43,(ms-153)/129,.33);
    const heel=p.project(actor.clone());
    const behind={ x:heel.x-sign*.19, y:heel.y+.02+Math.sign(end.y-start.y)*ramp((ms-393)/83)*.1 };
    if (!self) pour(p,chest,behind,-sign*.065,(ms-181)/251,.31);
  }
  const head=ramp((ms-212)/183);
  if (head && lit) routes.forEach((path,i) => fissure(ground,path,head,lit*(i ? .53 : 1)));
  // The fire races ahead of the charge along the tile joints. Its wake trails the feet.
  const dx=end.x-start.x, dy=end.y-start.y;
  const angle=Math.atan2(dy,dx), distance=Math.hypot(actor.x-start.x,actor.y-start.y);
  const fire=rush*(1-ramp((ms-810)/370));
  if (fire>0) {
    p.back.plane(actor.z-.13);
    if (distance>.4) {
      const k=ramp((distance-.4)/.83);
      const trail=p.project(start.clone()), heel=p.project(actor.clone());
      const wake=Math.max(0,1-3/distance);
      p.front.jet(trail,heel,.14*sign,wake,1,.34,fire*k*.94);
      for (let i=0;i<20;i++) {
        const t=(ms*.002+i*.16)%1;
        const x=heel.x-(heel.x-trail.x)*t*(1-wake), y=heel.y-(heel.y-trail.y)*t*(1-wake);
        const size=(1-t)*.34;
        f.spot(x,y,size*1.54,size*1.67,0xff3401,.17*fire*k);
        f.streak(x+Math.sin(i*42)*.25,y+Math.cos(i*19)*.23,-Math.cos(angle)*.12,.08-Math.sin(angle)*.19,.016,0xffbe46,fire*k*(1-t));
      }
    }
    for (const s of [-1,1]) {
      const r=.38+s*.019;
      p.back.print(0,actor.x+Math.sin(angle)*s*r,actor.y-.04+Math.cos(angle)*s*r,s*.75,.73,-s*.42,fire*.85);
    }
    f.spot(actor.x,actor.y,.87,.73,0xff4901,.37*fire);
    const dest=squareToWorld(to,p.scene.flipped);
    ground.spot(dest.x/TILE_SIZE,-dest.z/TILE_SIZE,1.16,1.14,0xff4b04,.72*fire);
    p.back.plane(end.z-.13).print(0,end.x,end.y+.15,1.25,.57+.09*Math.sin(ms*.028),0,.89*fire);
  }
}

/** Fire breaks around an arriving ally and rolls past it, keeping the body and face clear. */
export function forge(p: Paint, from: number, to: number, ms: number) {
  const a=p.at(from), b=p.at(to), tile=squareToWorld(to,p.scene.flipped);
  const ground=p.ink.floor.tile(tile.x,tile.z), f=p.ink.air;
  const t=clamp(ms/526), light=1-ramp((ms-89)/408);
  const surge=1-(1-clamp(ms/318))**3;
  const dx=b.x-a.x,dy=b.y-a.y, len=Math.hypot(dx,dy)||1;
  f.vignette(b.x,b.y,.49*light);
  ground.spot(0,0,2.1,1.83,0xff3700,.89*light);
  ground.spot(0,0,.95,1.12,0xffbf45,.82*(1-ramp(ms/197)));
  p.back.plane(b.z-.14).print(1,b.x-dx*.45,b.y-dy*.45,len*1.3,2.14,Math.atan2(dy,dx),1-ramp(ms/276));
  for (const s of [-1,1]) {
    const h=(.61+1.38*surge)*(1-t);
    p.back.print(0,b.x+s*(.34+.33*surge),b.y+h*.32,s*1.41,h,-s*.39,light);
    p.front.print(0,b.x+s*.48,b.y-.11+.21*h,s*.75,.64*h,-s*.59,light);
  }
  for (let i=0;i<43;i++) {
    const a=i*2.4, sx=Math.cos(a), sy=Math.sin(a);
    const d=.39+surge*(.95+.61*Math.sin(i*13));
    const size=(1-t)*(.02+.015*Math.sin(i*37));
    const x=b.x+d*sx+dx/len*.28*surge,y=b.y+d*sy*.69+1.56*t-1.21*t*t;
    f.streak(x,y,size*6*sx,size*(6*sy+3-6*t),size,0xffaf24,light);
    f.spot(x,y,.16,.16,0xff5308,.35*light);
  }
}
