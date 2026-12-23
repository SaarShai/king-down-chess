import type { GameRules } from '../../../game-rules';
import { P, typeOf, type Move, type Position } from '../../../rules/engine';
import { needsPower } from '../../effects/card-action';
import { FOOT_OFFSET_Z } from '../AnimatedPaperPiece';
import { squareToWorld, type PaperPieceHandle } from '../types';
import { gallery } from './Borrow';
import type { Caster } from './Crown';
import { painting } from './Fire';
import type { Paint } from './Paint';
import { arc, clamp, ramp, type Point } from './path';

export const DRUM='/ui/decree/drum.webp';

/** In a match with an always-on Earth power only the extra moves belong to the king. */
export function earthMove(context:GameRules | undefined, before:Position, move:Move) {
  if (!context || move.power || move.pass || move.castle || move.drop!=null || move.shove || move.swap) return;
  const name=context.rules.kings[before.turn]?.power;
  if (name==='March' && (typeOf(before.board[move.from])!==P || Math.abs(move.to-move.from)!==16)) return;
  if ((name==='March' || name==='Leap') && needsPower(context,before,move)) return name;
}

interface Stride {start:number; length:number; position?:()=>number|undefined}

/** The turn can wait for a walk sheet. Hold the raised sticks until the first real step.
 * Catch the second beat at the middle tile, even on the card's faster ease-out curve. */
export class March {
  private walk?:Stride;
  private second?:number;

  stride(start:number,length:number,position?:()=>number|undefined) {
    this.walk={start,length,position};
  }

  progress(from:number,to:number) {
    const z=this.walk?.position?.() ?? from;
    return (z-from)/(to-from);
  }

  beats(ms:number, progress:number) {
    if (!this.walk) return {u:0, first:-1, second:-1};
    const u=clamp((ms-this.walk.start)/this.walk.length);
    if (this.second==null && progress>=.5) this.second=u;
    return {u, first:u, second:this.second==null ? -1 : u-this.second};
  }
}

/** Swing about the grip, leaving the end of the wooden handle almost still. */
function drum(p:Paint, centre:Point, size:number, age:number[], light:number) {
  const {x,y}=centre;
  const flash=(t:number)=>t<0 ? 0 : 1-ramp(t/.178);
  const shock=Math.max(...age.map(flash));
  const top=y+size*(.23-.047*shock);
  p.front.print(0,x,y,size,size*(1-.073*shock),0,light);
  for (let i=0;i<2;i++) {
    const side=i ? -1 : 1, beat=age[i];
    const raise=beat<0 ? 1 : ramp(beat/.213);
    const tilt=side*(-.135-.71*raise);
    const length=size*.91;
    const grip=x+size*.46*side, hand=y+.118*size;
    const cx=grip-side*.232*length*Math.cos(tilt);
    const cy=hand-side*.232*length*Math.sin(tilt);
    p.front.print(1,cx,cy,length*side,length,tilt,light);
    if (beat<0 || beat>.24) continue;
    const sx=grip-side*length*.636*Math.cos(tilt);
    const a=flash(beat)*light;
    const f=p.ink.air;
    f.spot(sx,top,1.97,1.38,0xff9b37,.86*a);
    for (let j=0;j<17;j++) {
      const ang=j*2.4, dx=Math.cos(ang), dy=Math.sin(ang)*.54;
      const r=(.28+beat*4)*(1+j%3*.34);
      f.streak(sx+dx*r,top+dy*r,dx*.43,dy*.43,.024,0xffedbb,a);
    }
  }
  return {x,y:top};
}

/** Paired waves of dust bend away from the marching file, keeping the pawn clear. */
function beat(p:Paint, source:Point, tile:Point, age:number, opacity:number, index:number) {
  if (age<0 || age>.59) return;
  const f=p.ink.air, t=clamp(age/.46);
  const flare=opacity*(1-ramp(t));
  for (const side of [-1,1]) {
    const end={x:tile.x+side*.52,y:tile.y};
    const bend=side*(source.y>tile.y ? .61 : -.61);
    const head=ramp(age/.174), tail=ramp((age-.124)/.218);
    const edge=arc(source,end,bend,head);
    if (head>tail) {
      let prev=arc(source,end,bend,tail);
      for (let j=1;j<=12;j++) {
        const at=arc(source,end,bend,tail+(head-tail)*j/12);
        f.streak(prev.x,prev.y,at.x-prev.x,at.y-prev.y,.012+.003*j,0xffca65,flare);
        prev=at;
      }
      f.spot(edge.x,edge.y,.64,.55,0xff9e4d,.67*flare);
    }
    const rise=ramp((age-.062)/.17), fall=ramp((age-.28)/.24);
    const a=opacity*rise*(1-fall);
    if (!a) continue;
    const x=tile.x+side*(.81+.16*index);
    const size=Math.min(2.34-index*.29,4.16-tile.y);
    if (Math.abs(x)<4.08) {
      const h=size*(.52+.48*rise);
      const v=tile.y+.443*h-.29*fall;
      const angle=-side*(.51-.42*rise+.18*fall);
      p.halo.print(2,x+side*.092*h,v,side*h,h,angle,a);
      f.spot(x+side*.12,v+.434*h,.36,.44,0xffecb8,.91*a);
    }
    const dust=1.22+.84*t;
    p.front.print(3,end.x+side*(.37+t*.61),tile.y-.16+t*.17,side*dust,dust*.71,side*.08,.89*a);
    for (let j=0;j<13;j++) {
      const life=clamp((age-.04-j*.007)/.39);
      const r=life*(1.08+j%5*.29), height=4*life*(1-life)*(.42+.16*(j%4));
      f.streak(end.x+side*r,end.y+height-.22,side*.12,.09-.17*life,.017+j%3*.015,0xffce7e,a);
    }
  }
}

export function march(p:Paint, king:Caster|undefined, march:March, pawn:PaperPieceHandle|undefined, move:Move, ms:number) {
  const from=p.project(p.at(move.from)), to=p.project(p.at(move.to));
  const boot=pawn?.root.position;
  const pos=boot ? p.project(p.point(boot.x,boot.y,boot.z-FOOT_OFFSET_Z)) : from;
  const target=squareToWorld(move.to,p.scene.flipped);
  const progress=march.progress(squareToWorld(move.from,p.scene.flipped).z,target.z);
  const {u,first,second}=march.beats(ms,progress);
  const rise=ramp(ms/129), fade=1-ramp((u-.66)/.316), light=rise*fade;
  p.focus.show(from,pos,to,(king ? .65 : .82)*light,1.07);
  const halfway=p.project(p.at((move.from+move.to)/2));
  let source:Point;
  if (king) {
    const stance=first<0 ? Math.min(ms,192) : 208+u*729;
    const {x,foot,sign,size,amount}=king.show(p,from,stance,first>=0,.61,to,false,1.28);
    source={x:x+sign*.287*size,y:foot+.145*size};
    p.ink.air.spot(x,foot+.18,size,.51,0xffae48,.88*amount);
    for (const side of [-1,1]) p.halo.print(3,x+side*.67,foot+.26,side*1.81,1.17,0,amount*ramp(first/.096));
  } else {
    const {y,w}=gallery([from,to]);
    // The raised mallets reach above the picture. Keep them off the marching file.
    const x=from.x<0 ? 1.21 : -1.21;
    const open=ramp((ms-88)/142);
    const hold=1-ramp((u-.61)/.32);
    p.mural.show(p.get(painting('March')),x,y,w,.553*w,rise*(1-open),0,rise*(1-open),false);
    source=drum(p,{x,y:y-.12*w*(1-open)},w*(.553+.065*(1-open)),[first,second],open*hold);
  }
  beat(p,source,from,first,light,0);
  beat(p,source,halfway,second,light,1);
  const ground=p.ink.floor.tile(target.x,target.z);
  const advance=Math.sign(to.y-from.y);
  for (const side of [-1,1]) {
    const lane=side*.47;
    ground.streak(lane,-2*advance,0,2*advance,.026,0xffac4c,light*.82);
    ground.streak(lane,-2*advance,-side*.28,0,.033,0xffaf62,light);
    ground.streak(lane,0,-side*.28,0,.033,0xffaf62,light);
    p.ink.air.spot(pos.x+side*.28,pos.y-.12,.43,.24,0xffc65e,.71*light);
  }
}
