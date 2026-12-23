import { FOOT_OFFSET_Z } from '../AnimatedPaperPiece';
import { squareToWorld, TILE_SIZE, type PaperPieceHandle } from '../types';
import type { Caster } from './Crown';
import { painting } from './Fire';
import type { Lift } from './Lift';
import type { Paint } from './Paint';
import { arc, clamp, ramp, type Point } from './path';

export const GALE = '/ui/decree/gale.webp';
export const RIDGE = '/ui/decree/ridge.webp';

function opening(p: Paint, lift: Lift, ms: number) {
  const a=p.project(p.at(lift.from)), b=p.project(p.at(lift.to));
  const side=a.y+(lift.name==='SkyLift' ? b.y : 0)>1 ? -1 : 1;
  const rise=ramp(ms/128), close=ramp((ms-346)/193), w=5.76+.46*rise+.34*close;
  const x=-.16*a.x, y=side*(2.64+.21*rise);
  p.mural.show(p.get(painting(lift.name)),x,y,w,w*.48,.03+.97*rise*(1-close),0,rise*(1-close),false);
  return {x,y};
}

/** Project the moving piece and put its shadow directly on the stone under its feet. */
function rider(p: Paint, piece: PaperPieceHandle | undefined, from: number) {
  if (!piece) return p.at(from);
  const {x,y,z}=piece.root.position;
  const height=y/TILE_SIZE;
  const shadow=p.ink.floor.tile(x,z-FOOT_OFFSET_Z);
  const r=.48+height*.16;
  shadow.spot(0,0,r*1.53,r*1.16,0x101328,.93*ramp(height/.47),1,1.8);
  return p.point(x,y,z);
}

function destination(p: Paint, square: number, color: number, alpha: number) {
  const b=squareToWorld(square,p.scene.flipped), floor=p.ink.floor.tile(b.x,b.z);
  floor.spot(0,0,1.28,1.29,color,alpha*.81);
  for (const dx of [-1,1]) for (const dy of [-1,1]) {
    floor.streak(dx*.51,dy*.51,-dx*.39,0,.048,color,alpha);
    floor.streak(dx*.51,dy*.51,0,-dy*.39,.048,color,alpha);
  }
}

/** The shoulder stays fixed while each wing beats around it. */
function wings(p: Paint, x: number, y: number, span: number, pitch: number, opacity: number) {
  if (opacity<=.001) return;
  const h=span*.83, dx=.36*span, dy=.29*h;
  const ox=dx*Math.cos(pitch)-dy*Math.sin(pitch), oy=dy*Math.cos(pitch)+dx*Math.sin(pitch);
  for (const s of [-1,1]) p.back.print(0,x+s*ox,y+oy,s*span,h,pitch*s,opacity);
}

function gust(p: Paint, a: Point, b: Point, bend: number, t: number) {
  const end=ramp(t), start=ramp((t-.89)/.67);
  if (start>=end) return;
  bend*=ramp(Math.hypot(a.x-b.x,a.y-b.y)/3.4);
  const h=arc(a,b,bend,end), opacity=ramp(t*5)*(1-ramp((t-1.07)/.46));
  p.front.jet(a,b,bend,start,end,.38,opacity);
  p.ink.air.spot(h.x,h.y,.75,.77,0x7abbff,.65*opacity);
  for (let i=0;i<9;i++) {
    const u=(i*.39+t*.67)%1, at=arc(a,b,bend,start+(end-start)*u);
    p.front.print(3,at.x+.33*Math.sin(i*17),at.y+.32*Math.sin(i*62),.25,.19,Math.atan2(at.dy,at.dx)-.81,opacity*.92);
  }
}

/** The trailing red sash belongs to the bishop in the Flight painting. */
function silk(p: Paint, a: Point, b: Point, ms: number, opacity: number) {
  const side=Math.sign(b.x-a.x)||1;
  const end={x:b.x-side*.24,y:b.y+.14};
  for (let i=0,x=0,y=0,r=0;i<=26;i++) {
    const t=i/26;
    const q=arc(a,end,-side*.54,t);
    const sag=.19*Math.sin(t*10-ms*.023)*Math.sin(Math.PI*t);
    const width=.086*t*(.75+.24*Math.cos(t*20-ms*.013));
    if (i) {
      p.ink.air.quad(x,y-r,q.x,q.y+sag-width,q.x,q.y+sag+width,x,y+r,i%7<3 ? 0xbd2127 : 0x8c151c,opacity);
      p.ink.air.streak(x,y+r,q.x-x,q.y+sag+width-y-r,.014,0xffb572,opacity);
    }
    x=q.x; y=q.y+sag; r=width;
  }
}

export function sky(p: Paint, lift: Lift, piece: PaperPieceHandle | undefined, king: Caster | undefined, ms: number) {
  const a=p.project(p.at(lift.from)), b=p.project(p.at(lift.to));
  const actor=rider(p,piece,lift.from), at=p.project(actor.clone()), f=p.ink.air;
  const u=lift.u, height=4*u*(1-u), swap=lift.name==='SkyLift';
  const caught=ramp((ms-(king ? 301 : 225))/126);
  let focus: Point=at;
  lift.accent(piece);
  if (king) {
    const {x,foot,chest,size,sign,amount}=king.show(p,a,ms,ms>=159,1.08,b);
    const unfurl=ramp((ms-111)/177), far=ramp((a.y-1)/1.6);
    p.back.plane(p.at(king.square).z+.54);
    wings(p,x,foot+.62*size,1.34+1.59*unfurl-.5*far,-.81+.87*unfurl-.37*far,amount);
    const point={x:x+sign*.305*size,y:foot+.825*size};
    f.spot(point.x,point.y,.8,.85,0xbddaff,.74*amount);
    f.spot(x,foot+.2,1.8,1.31,0x446fff,.58*amount);
    const aim=ramp((ms-268)/232);
    focus={x:chest.x+(at.x-chest.x)*aim,y:chest.y+(at.y-chest.y)*aim};
    gust(p,point,{x:at.x,y:at.y+.19},sign*(.94-1.84*far),(ms-172)/238);
  } else {
    const source=opening(p,lift,ms);
    gust(p,source,{x:at.x,y:at.y+.06},.74,(ms-99)/236);
    if (swap) gust(p,source,b,-.82,(ms-99)/236);
    if (!swap && u>0) silk(p,a,at,ms,ramp(u*8)*(1-ramp((u-.72)/.28)));
  }
  f.vignette(focus.x,focus.y+.35,.77*ramp(ms/119)*(1-.44*ramp((u-.7)/.3)));
  destination(p,lift.to,0x64caff,caught);
  if (swap) destination(p,lift.from,0x64caff,caught);
  if (!caught) return;
  if (swap) {
    const other=rider(p,lift.other,lift.to);
    lift.accent(lift.other);
    if (piece && lift.other) {
      lift.stoneUnder(piece,lift.from);
      lift.stoneUnder(lift.other,lift.to);
    }
    for (const [i,pos] of [actor,other].entries()) {
      const s=i ? -1 : 1, heel=p.project(pos.clone());
      const w=1.55+.36*height, h=.52+height*(i ? .82 : 1.27);
      p.front.print(2,heel.x,heel.y-.05-h*.43,s*w,h,s*.11*Math.cos(ms*.021),caught);
      f.spot(heel.x,heel.y-.23,1.41,.92,0x377dff,.41*caught);
      p.front.print(1,heel.x,heel.y-.04,s*1.74,.85,s*.17,caught);
    }
    return;
  }
  const beat=Math.cos(u*Math.PI*4+.13), high=ramp((at.y-1.5)/1.21);
  p.back.plane(actor.z-.15);
  wings(p,actor.x,actor.y+.41+.12*height,1.06+height*.92-.24*high,-.38+.51*beat-.46*high,caught*(1-ramp((u-.9)/.1)));
  if (u>0) {
    const wake={x:at.x,y:at.y+.02};
    const toward=a.y>wake.y-.18;
    if (toward) p.back.jet(p.at(lift.from),actor,.44,Math.max(0,u-.54),1,.26,.86*height);
    else p.front.jet(a,wake,.44,Math.max(0,u-.54),1,.26,.82*height);
    for (let i=0;i<12;i++) {
      const t=(u*2+i*.083)%1, pt=arc(wake,a,-.33,t*.84);
      const sx=pt.x+.39*Math.sin(i*31+t*5), sy=pt.y+.37*Math.cos(i*21)-t*.54;
      if (Math.abs(sx-at.x)>.55 || sy<at.y || sy>at.y+1.27) {
        p.front.print(3,sx,sy,.36,.28,i*47+t*3,(1-t)*height);
      }
    }
  }
  f.spot(at.x,at.y-.04,1.48,1.08,0x66beff,.46*caught);
}

/** An advancing line of broken stones. Each slab rises from its own position in the board plane. */
function heave(p: Paint, from: number, to: number, t: number, size: number) {
  const a=squareToWorld(from,p.scene.flipped), b=squareToWorld(to,p.scene.flipped);
  const count=Math.max(1,Math.ceil(Math.hypot(b.x-a.x,b.z-a.z)/TILE_SIZE));
  const sign=Math.sign(b.x-a.x)||1;
  for (let i=0;i<count;i++) {
    const u=i/count, age=(t-u)*1.41;
    if (age<=0 || age>=1) continue;
    const x=a.x+(b.x-a.x)*u, z=a.z+(b.z-a.z)*u;
    const k=ramp(age/.21)*(1-ramp((age-.34)/.66))*(1-ramp((t-.91)/.29));
    const height=k*size*(1.16+.26*Math.cos(i*23));
    const at=p.point(x,0,z);
    p.ink.floor.tile(x,z).spot(0,0,.69,.59,0x26160a,.84*k,1);
    p.back.plane(at.z+.07).print(0,at.x,at.y+height*.38,sign*1.40*size,height,.09*Math.sin(i*21),k);
    p.back.print(1,at.x,at.y+.46*height,1.61*size,height,age*.56,.68*k);
  }
}

export function ridge(p: Paint, lift: Lift, piece: PaperPieceHandle | undefined, king: Caster | undefined, ms: number) {
  const a=p.project(p.at(lift.from)), b=p.project(p.at(lift.to)), f=p.ink.air;
  const actor=rider(p,piece,lift.from), at=p.project(actor.clone());
  const u=lift.u, height=4*u*(1-u), sign=Math.sign(b.x-a.x)||-Math.sign(a.x)||1;
  let focus: Point=at;
  lift.accent(piece);
  if (king) {
    const {x,foot,chest,amount}=king.show(p,a,ms,ms>=208,1.25-.22*ramp((ms-170)/72),b);
    const aim=ramp((ms-254)/238);
    focus={x:chest.x+(at.x-chest.x)*aim,y:chest.y+(at.y-chest.y)*aim};
    const impact=ramp((ms-184)/56)*(1-ramp((ms-278)/214));
    f.spot(x,foot+.03,2.27,.95,0xaacf37,amount*impact*.86);
    p.front.print(1,x,foot+.09,3.11,1.07,-.08,impact*.66);
    const shock=(ms-195)/231;
    lift.wave(king.square,lift.from,shock);
    heave(p,king.square,lift.from,shock,1.23);
  } else {
    const source=opening(p,lift,ms), sweep=ramp((ms-102)/230);
    const catchAt={x:at.x+sign*(1+.39*height),y:at.y+.57};
    const deer=arc(source,catchAt,sign*.65,sweep);
    const size=(1.35+.55*sweep+.51*height), opacity=ramp((ms-91)/102)*(1-ramp((u-.51)/.39));
    p.front.print(2,deer.x,deer.y,sign*size,size,-sign*.43*(1-sweep),opacity);
    p.front.print(1,deer.x-sign*.83,deer.y-.54,.95,.66,.44,opacity*.62);
    f.spot(deer.x,deer.y,1.31,1.07,0xc7d043,.18*opacity);
  }
  f.vignette(focus.x,focus.y,.78*ramp(ms/134)*(1-.56*ramp((u-.69)/.31)));
  const launch=ramp((ms-(king ? 352 : 266))/119);
  destination(p,lift.to,0xc7e34a,launch);
  if (!launch) return;
  lift.wave(lift.from,lift.to,u*1.42);
  heave(p,lift.from,lift.to,Math.max(u*1.23,.24*launch),1.21);
  const kick=launch*(1-ramp((u-.09)/.52));
  const s=p.at(lift.from);
  p.back.plane(s.z-.03).print(0,s.x,s.y+.43*kick,1.85*sign,1.37*kick,-sign*.11,kick);
  if (height>0) {
    p.front.print(1,at.x-sign*.06,at.y-.47,1.17,.68,.28*Math.sin(u*3),.93*height);
    for (let i=0;i<18;i++) {
      const t=(ms*.0024+.612*i)%1;
      const x=at.x+(a.x-at.x)*t*.71+.53*Math.sin(21*i), y=at.y+(a.y-at.y)*t*.71-.43;
      f.streak(x,y,(at.x-a.x)*.11,(at.y-a.y)*.14,.018,0xdfec68,height*(1-t));
    }
  }
}

export function landing(p: Paint, lift: Lift, ms: number) {
  const wind=lift.name==='Flight'||lift.name==='SkyLift', swap=lift.name==='SkyLift';
  const t=clamp(ms/423), k=1-ramp((ms-62)/369), surge=1-(1-t)**3;
  const to=p.project(p.at(lift.to)), f=p.ink.air;
  f.vignette(to.x,to.y,.39*k);
  for (const square of swap ? [lift.from,lift.to] : [lift.to]) {
    const foot=p.at(square), at=p.project(foot.clone());
    destination(p,square,wind ? 0x8aceff : 0xd1df61,k);
    if (wind) {
      for (const side of [-1,1]) {
        p.front.print(1,at.x+side*surge*.94,at.y-.11+surge*.21,side*1.68,1.74,-side*.11,k);
      }
      for (let i=0;i<11;i++) {
        const a=i*2.4, x=Math.cos(a)*surge, y=Math.sin(a)*surge;
        p.front.print(3,at.x+x*1.58,at.y+y*1.05+t*(1-t)*2.5,.38,.33,a+surge*1.6,k);
      }
    } else {
      for (const side of [-1,1]) {
        const h=(.38+1.08*surge)*k;
        p.back.plane(foot.z-.16).print(0,foot.x+side*(.38+.34*surge),foot.y+.19*h,side*1.13,h,-side*.47,k);
        p.front.print(1,at.x+side*(.59+surge*.79),at.y-.18+t*(1-t)*2.5,side*1.36,1.65*surge,-side*t*.67,k);
      }
      for (let i=0;i<16;i++) {
        const a=i*2.4, r=.39+surge*(.83+.39*Math.sin(i*57)), x=Math.cos(a), y=Math.sin(a);
        f.streak(at.x+x*r,at.y+y*r,x*.25,y*.28,.025,i%3 ? 0x57301b : 0xd5ed71,k,.87);
      }
    }
  }
}
