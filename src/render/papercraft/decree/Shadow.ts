import type { GameRules } from '../../../game-rules';
import { K, P, typeOf, type Move, type Position } from '../../../rules/engine';
import { needsPower } from '../../effects/card-action';
import { squareToWorld, TILE_SIZE } from '../types';
import type { Caster } from './Crown';
import type { Paint } from './Paint';
import { arc, clamp, ramp, type Point } from './path';

export const SHADOW='/ui/decree/shadow.webp', GLOOM='/ui/decree/gloom.webp';

/** Death Touch records the king's unchanged square as both ends of the move. */
export function shadowOf(context:GameRules | undefined, before:Position, move:Move) {
  if (!context || move.power || move.castle || move.pass || move.drop!=null || move.swap || move.shove) return;
  const power=context.rules.kings[before.turn]?.power, piece=typeOf(before.board[move.from]);
  if (power==='DeathTouch' && piece===K && move.from===move.to && move.captures.length===1)
    return {name:power,target:move.captures[0]};
  if (power==='Darkness' && (piece===K || piece===P) && needsPower(context,before,move))
    return {name:power,target:move.to};
}

function rift(p:Paint, sq:number, size:number, angle:number, light:number) {
  const tile=squareToWorld(sq,p.scene.flipped), u=tile.x/TILE_SIZE,v=-tile.z/TILE_SIZE;
  p.terrain.plane(p.scene.getTileLift(sq)/TILE_SIZE).print(3,u,v,size,size,angle,light);
  const ground=p.ink.floor.tile(tile.x,tile.z);
  ground.spot(0,0,size*.91,size*.82,0x180d32,.65*light,1);
  ground.spot(0,0,size*.81,size*.82,0x7240f8,.39*light);
}

/** The fingers are part of the same pose until the shadow breaks away. */
function reach(p:Paint, source:Point, at:Point, sign:number, ms:number) {
  const t=ramp((ms-226)/397), grow=ramp((ms-212)/234);
  const grip={x:at.x-sign*.149,y:at.y+.89};
  const end=arc(source,grip,.067*sign,t);
  // The claw climbs over its quarry before it strikes, even on the king's own file.
  end.x+=sign*.38*t*(1-t);
  end.y+=4*t*(1-t)*(.38+.45*ramp((grip.y-source.y+.51)/.94));
  const angle=sign*(.38-.81*t);
  const size=(.36+1.76*grow)*(1-.18*ramp((ms-568)/119));
  const wrist={x:end.x-.237*size*sign,y:end.y+.158*size*t};
  p.front.jet(source,wrist,.22*sign,0,1,.306,grow);
  p.front.print(0,end.x,end.y,sign*size,size,angle,ramp((ms-197)/62));
  const f=p.ink.air;
  f.spot(end.x,end.y,size*.69,size*.64,0x9b50ff,.61*grow);
  f.spot(grip.x,grip.y-.11,.47,.52,0xe5b4ff,.61*t);
  for (let i=0;i<24;i++) {
    const u=clamp((ms-217-i*9)/310);
    const a=i*2.4, k=4*u*(1-u);
    const x=Math.cos(a), y=Math.sin(a);
    const r=(1-u)*1.59;
    f.streak(end.x+x*r,end.y+y*r,-x*.42,-y*.42,.012+i%3*.007,0xc19bff,k);
  }
}

function clench(p:Paint, at:Point, sign:number, age:number, source:Point) {
  const flash=1-ramp(age/154), fade=1-ramp((age-61)/239), fall=ramp(age/251);
  // Close around the plume. Keep the body and its recoil visible below the knuckles.
  const size=fade*(1.26+.35*flash);
  const x=at.x-sign*(.49+.35*fall),y=at.y+.99-.33*fall;
  p.front.jet(source,{x:x-sign*size*.24,y:y+.04},.15*sign,0,1,.29*fade,fade);
  p.front.print(2,x,y,size*sign,size,-sign*(.38+fall*.36),fade);
  const f=p.ink.air;
  f.spot(x,y,1.76,1.49,0x912dff,.81*fade);
  f.spot(x,y-.31,.87,.73,0xefdbff,.79*flash);
  for (let i=0;i<47;i++) {
    const a=i*2.4+.16, dx=Math.cos(a),dy=Math.sin(a);
    const t=clamp(age/(260+i%8*41)), k=1-t;
    const r=.29+(1-k*k)*(.63+.36*(i%5));
    const x=at.x+dx*r,y=at.y+.69+dy*r-.79*t*t;
    if (y<at.y+.83 && Math.abs(x-at.x)<.47) continue;
    if (i%4===0) p.front.print(1,x,y,k*.84,k*.74,a+t*1.24,k);
    else f.streak(x,y,dx*k*.43,dy*k*.43,i%2 ? .016 : .032,i%3 ? 0xb97bff : 0xfff0ff,k);
  }
}

export function eclipse(p:Paint, king:Caster, from:number, target:number, touch:boolean, ms:number, impact?:number, u=0, pawn=false) {
  const start=p.project(p.at(from)), dest=p.project(p.at(target)), home=p.project(p.at(king.square));
  const f=p.ink.air;
  if (impact!=null) {
    const age=ms-impact, fade=1-ramp((age-44)/424);
    f.vignette(dest.x,dest.y,fade*.73);
    rift(p,target,1.27+1.64*ramp(age/274),ms*.0029,fade);
    if (touch) {
      const pose=king.show(p,dest,486+age*1.1,true,1.13,dest,false,2.25);
      rift(p,king.square,1.23,ms*.002,pose.amount*.86);
      p.focus.show(start,dest,pose.chest,.69*pose.amount);
      clench(p,dest,pose.sign,age,{x:pose.x+pose.sign*pose.size*.487,y:pose.foot+pose.size*.655});
    }
    return;
  }
  const open=ms>=193;
  const stance=touch ? Math.min(ms,486) : ms+Math.max(0,ms-448)*1.42;
  const {x,foot,amount,size,sign}=king.show(p,dest,stance,open,pawn ? .51 : 1.13,touch || from===king.square ? dest : start,false,pawn ? 1.32 : 2.25);
  const lit=ramp(ms/154)*(1-ramp((u-.67)/.33)), at={x,y:foot+size*.61};
  const moon=size*(.56+.54*ramp((ms-99)/179));
  p.halo.print(3,x-sign*size*.087,at.y,sign*moon,moon,sign*(ms*.00091-.25),amount*.87);
  p.focus.show(start,dest,at,(pawn ? .68 : .87)*lit);
  if (Math.abs(x-home.x)>.32) {
    rift(p,king.square,1.23,ms*.002,amount*.94);
    p.halo.jet(home,{x,y:foot+.16},-.16*sign,0,1,.32,.94*amount);
    f.spot(home.x,home.y,.39,.22,0xb369ff,amount);
  }
  const fingers={x:x+size*sign*(open ? .487 : .183),y:foot+size*(open ? .655 : .887)};
  f.spot(fingers.x,fingers.y,.57,.57,0xbc80ff,amount);
  f.spot(fingers.x,fingers.y,.243,.227,0xfff2ff,amount);
  if (touch) {
    rift(p,target,1.41*lit,-ms*.0019,.9*lit);
    if (open) reach(p,fingers,dest,sign,ms);
    return;
  }
  const source=ramp((ms-189)/203), end=ramp((ms-372)/235);
  rift(p,from,source*1.42,ms*.003,source*(1-ramp((u-.57)/.43)));
  rift(p,target,end*1.58,-ms*.003,end);
  // Keep a moving point of light even while the pawn has passed below the tile.
  const thread=(a:Point,b:Point,bend:number,tail:number,head:number,alpha:number)=>{
    if (tail>=head) return;
    p.front.jet(a,b,bend,tail,head,.25,alpha);
    for (let i=0;i<9;i++) {
      const t=i/8, m=arc(a,b,bend,tail+(head-tail)*t);
      f.spot(m.x,m.y,.19,.19,0xac71ff,.42*alpha);
      f.streak(m.x,m.y,.068*m.dx,.068*m.dy,.014,0xffedff,alpha*t);
    }
  };
  thread(fingers,start,.41*sign,ramp((ms-436)/148),source,amount);
  thread(start,dest,-sign*.28,ramp((ms-638)/183),end,lit);
  for (let i=0;i<27;i++) {
    const s=i%2===0 ? start : dest;
    const t=clamp((ms-(s===start ? 259 : 448)-i*7)/294);
    const a=i*2.4, k=4*t*(1-t);
    const y=s.y+(s===start ? 1-t : t)*(.43+i%5*.18);
    f.streak(s.x+.48*Math.sin(a),y,0,.25*k,.021,0xc999ff,k);
  }
}
