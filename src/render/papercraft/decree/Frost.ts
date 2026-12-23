import type { BoardState } from '../../effects/states';
import { squareToWorld, TILE_SIZE } from '../types';
import type { Caster } from './Crown';
import { painting } from './Fire';
import type { Paint } from './Paint';
import { clamp, ramp, type Point } from './path';

export const FROST='/ui/decree/frost.webp', RIME='/ui/decree/rime.webp';

/** The prison has a roof. The allied guard is open above the shield. Neither owns a timer. */
export function shell(p: Paint, states: BoardState[]) {
  p.orient();
  p.frost.start(p.get(RIME));
  for (const s of states) {
    const piece=p.scene.getPiece(s.sq);
    if (!piece) continue;
    const pos=piece.root.position;
    const at=p.project(p.point(pos.x,pos.y,pos.z));
    if (s.kind==='freeze') {
      const h=Math.max(.78,Math.min(1,piece.height*piece.hingeGroup.scale.y/TILE_SIZE));
      p.frost.print(2,at.x,at.y+.44*h,1.113,h+.31,0,.81);
    } else {
      for (const side of [-1,1]) p.frost.print(0,at.x+side*.33,at.y+.15,-side*.48,.58,side*.05,.98);
    }
  }
  p.frost.finish();
}

/** Light the real mortar line, then leave little teeth of ice behind the point of growth. */
function vein(p: Paint, path: Point[], t: number, light: number, first: boolean) {
  const floor=p.ink.floor.tile(0,0), count=path.length-1;
  for (let i=1;i<=count;i++) {
    const k=t*count-i+1, u=clamp(k);
    if (!u) break;
    const a=path[i-1], b=path[i], dx=(b.x-a.x)*u, dy=(b.y-a.y)*u;
    const x=a.x+dx, y=a.y+dy;
    floor.streak(a.x,a.y,dx,dy,.14,0x08489e,light,1);
    floor.streak(x,y,-dx,-dy,.084,0x29c9ff,light);
    floor.streak(a.x,a.y,dx,dy,.036,0xebffff,light);
    floor.spot(x,y,.84,.84,0x18a6ff,light*(u<1 ? 1 : .62));
    floor.spot(x,y,.24,.24,0xe4ffff,light);
    p.terrain.print(3,x,y,1.19*u,1.19*u,i*2.37,.92*light);
    if (!first || i===count) continue;
    const at=p.point(x*TILE_SIZE,.02,-y*TILE_SIZE);
    const h=ramp(k/.89)*(.48+.51*(1-ramp((k-1)/1.77)));
    p.back.plane(at.z-.06).print(0,at.x,at.y+.38*h,(i%2 ? 1 : -1)*.73,h,0,light);
  }
}

/** The upright blade gathers light. The second stance drives it into the first joint. */
function plunge(p: Paint, king: Caster, target: Point, ms: number, head: number) {
  const down=ms>=222;
  const {at,x,foot,amount,size,sign,chest}=king.show(p,target,ms+Math.max(0,ms-325)*.53,down,1.05,target,true);
  const f=p.ink.air, floor=p.ink.floor.tile(0,0);
  const force=ramp((ms-95)/118)*amount;
  const tip={x:x+sign*size*(down ? .397 : .275),y:foot+size*(down ? .002 : .077)};
  const ground=squareToWorld(king.square,p.scene.flipped);
  floor.spot(ground.x/TILE_SIZE,-ground.z/TILE_SIZE,2.45,1.9,0x189dff,.76*amount);
  floor.spot(x,-ground.z/TILE_SIZE,size*.54,.33,0x001838,.9*amount,1);
  f.vignette(chest.x+(target.x-chest.x)*head,chest.y+(target.y-chest.y)*head,.83*ramp(ms/118));
  const blade=size*(down ? .39 : .6);
  f.streak(tip.x,tip.y+blade,0,-blade,.072,0x62eeff,force);
  f.spot(tip.x,tip.y+.34*blade,.42,blade,0x2dbeff,.54*force);
  f.spot(tip.x,tip.y,.56,.5,0xcafcff,.96*force);
  f.spot(x+size*sign*(down ? .267 : .13),foot+size*(down ? .571 : .845),.14,.14,0x54e9ff,force);
  if (!down) return;
  const flash=1-ramp((ms-255)/185);
  f.streak(tip.x,tip.y+2.6,0,-2.66,.068,0xd5ffff,1-ramp((ms-234)/66));
  f.spot(tip.x,tip.y,1.98,.49,0x5eeeff,flash);
  const joint={x:at.x,y:at.y};
  p.front.jet(tip,joint,-.07*sign,0,1,.21,force);
  for (let i=0;i<24;i++) {
    const t=clamp((ms-222)/(208+i*5)), dx=Math.cos(i*2.4)*1.45, dy=.39+1.48*Math.sin(i*47)**2;
    f.streak(tip.x+dx*t,tip.y+dy*t-1.6*t*t,.17*dx,.17*dy-.48*t,.014+i%3*.009,0xadfaff,1-t);
  }
}

function frostCard(p: Paint, target: Point, wall: boolean, ms: number) {
  const side=target.y>.35 ? -1 : 1;
  const x=-.23*target.x, y=side*1.99;
  const rise=ramp(ms/128), fade=1-ramp((ms-270)/165);
  const w=wall ? 5.44 : 3.43, h=wall ? 2.79 : 3.11;
  p.ink.air.vignette(target.x,target.y,.72*rise);
  p.mural.show(p.get(painting(wall ? 'IceWall' : 'Freeze')),x,y,w,h,rise,0,fade,false);
  const source={x,y:y-side*h*.35};
  p.front.jet(source,target,.22,ramp((ms-332)/148),ramp((ms-146)/278),.42,ramp((ms-146)/85));
}

/** Branches arrive before the standing prism folds up around the figure. */
export function freeze(p: Paint, king: Caster | undefined, routes: Point[][], square: number, wall: boolean, ms: number, impact?: number) {
  const at=p.at(square), target=p.project(at.clone()), f=p.ink.air;
  const head=clamp((ms-225)/343), age=impact==null ? ms-(king ? 585 : 435) : ms-impact;
  if (impact==null) {
    if (king) plunge(p,king,target,ms,ramp(head));
    else frostCard(p,target,wall,ms);
  } else f.vignette(target.x,target.y,.81*(1-ramp((age-50)/375)));
  const light=1-ramp((age-35)/343);
  if (light && head) routes.forEach((path,i)=>vein(p,path,head,light*(i ? .6 : 1),!i));
  const tile=squareToWorld(square,p.scene.flipped), floor=p.ink.floor.tile(tile.x,tile.z);
  const warn=ramp((age+209)/172);
  floor.spot(0,0,1.53,1.53,0x0fb3ff,warn*light);
  if (age< -94) return;
  const rise=1-(1-clamp((age+94)/222))**3, fade=1-ramp((age-138)/431);
  const swell=rise*fade;
  p.terrain.print(3,tile.x/TILE_SIZE,-tile.z/TILE_SIZE,2.71*rise,2.6*rise,.23,fade);
  p.back.plane(at.z-.028);
  for (const side of [-1,1]) {
    if (wall) {
      // Two buttresses flank the guard. An open arch keeps the ally visible through the crest.
      const height=(side>0 ? 1.83 : 2.14)*swell;
      p.front.print(0,target.x+side*(.33+.37*swell),target.y+.38*height,-side*.94*swell,height,-side*.061,fade);
    } else {
      p.back.print(0,at.x+side*.47,at.y+.71*swell,-side*1.25,1.86*swell,-.23*side,fade);
    }
    p.front.print(0,target.x+side*(.33+.26*swell),target.y+.23*swell,-side*(.48+.37*swell),.94*swell,0,.98*fade);
    f.spot(target.x+side*.63,target.y+.32, .51,.88,0x8af8ff,light*rise*.64);
  }
  for (let i=0;i<43;i++) {
    const t=clamp((age+64-i%4*19)/(370+i%11*16));
    const dx=1.6*Math.cos(2.4*i), dy=.63+1.94*Math.sin(i*39)**2;
    const x=target.x+Math.sign(dx)*.41+dx*(.126+t), y=target.y+.13+dy*(2*t-t*t)-1.33*t*t;
    const l=(1-t)*ramp(t*11);
    f.streak(x,y,dx*.123,.165*dy*(1-t)-.27*t,.033,0xd1ffff,l);
    f.spot(x,y,.085,.078,0x32bbff,.83*l);
  }
}
