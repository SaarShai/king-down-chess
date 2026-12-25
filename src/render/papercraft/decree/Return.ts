import { P, piece, returnable, typeOf, type Move, type Position } from '../../../rules/engine';
import { squareToWorld, TILE_SIZE, type PaperPieceHandle } from '../types';
import { figure, gallery } from './Borrow';
import type { Caster } from './Crown';
import { painting } from './Fire';
import type { Paint } from './Paint';
import { arc, clamp, ramp, type Point } from './path';

export const DAWN='/ui/decree/dawn.webp';

/** Warm the specific portrait when it enters the reserve, including a Paladin's own withdrawal. */
export function prepareLost(p:Paint, pos:Position, move?:Move) {
  const load=(code:number)=>{
    if (code && returnable(typeOf(code))) p.load(figure(code));
  };
  if (!move) {
    for (const army of [0,1] as const) p.load(figure(piece(P,army)));
    pos.lost?.forEach((count,code)=>{if (count>0) load(code);});
    return;
  }
  for (const s of move.captures) load(pos.board[s]);
  if (move.selfRemove) load(pos.board[move.from]);
  const guest=returning(pos,move);
  if (guest) p.load(guest.portrait);
}

export interface Return { fold:boolean; portrait:string; pawn?:string; hidden?:PaperPieceHandle }

export function returning(before:Position, move:Move):Return|undefined {
  const fold=move.power==='sacrifice';
  const type=fold ? move.promo : move.power==='salvation' ? move.drop : undefined;
  if (!type || move.pass) return;
  return {fold, portrait:figure(piece(type,before.turn)),pawn:fold ? figure(piece(P,before.turn)) : undefined};
}

export function reveal(guest?:Return) {
  if (guest?.hidden) {
    guest.hidden.hingeGroup.visible=true;
    guest.hidden=undefined;
  }
}

export function replace(p:Paint, guest:Return, square:number) {
  const actor=p.scene.getPiece(square);
  if (guest.hidden!==actor) reveal(guest);
  if (actor?.hingeGroup.visible) {
    guest.hidden=actor;
    actor.hingeGroup.visible=false;
  }
}

/** The column has a broad, soft centre and two hard edges. Its base stays on the real square. */
function column(p:Paint, source:Point, at:Point, width:number, light:number, time:number, colour:number) {
  if (width<=0 || light<=0) return;
  const f=p.ink.air, dx=source.x-at.x, dy=source.y-at.y;
  const length=Math.hypot(dx,dy)||1;
  const nx=-dy/length, ny=dx/length;
  for (let i=0;i<12;i++) {
    const k=i/11;
    const w=width*(.41+.67*Math.sin(k*2.7));
    f.spot(at.x+dx*k,at.y+dy*k,w,w,colour,.166*light);
  }
  for (let i=-9;i<=9;i++) {
    const a=i/9, s=a*width*.58;
    const t=(time*.0017+(i+9)*.618)%1;
    const tail=Math.max(0,t-.46);
    const x=at.x+nx*s, y=at.y+ny*s;
    f.streak(x+tail*dx,y+tail*dy,dx*(t-tail),dy*(t-tail),.013+.016*Math.abs(a),0xeaffff,light*.28);
  }
  for (const sign of [-1,1]) {
    const s=sign*width*.59;
    f.streak(at.x+nx*s,at.y+ny*s,dx,dy,.026,colour,.63*light);
  }
  f.spot(at.x,at.y,width*1.16,.33,0xfff6fe,.65*light);
}

/** The painting and the Sky King's hands use the same stream. */
function summon(p:Paint, king:Caster|undefined, target:Point, fold:boolean, ms:number) {
  const open=ramp(ms/126), close=ramp((ms-303)/172), held=1-close;
  const colour=fold ? 0xffd9b3 : 0x79f6ff;
  const f=p.ink.air;
  const start=king ? 163 : 106;
  const tip=ramp((ms-start)/(375-start)), tail=ramp((ms-357)/178);
  const mist=(source:Point,bend:number,far=false)=>{
    if (tip<=tail) return;
    const end=arc(source,target,bend,tip);
    (far ? p.halo : p.front).jet(source,target,bend,tail,tip,king ? .307 : .488,1);
    f.spot(end.x,end.y,.82,.73,colour,.92*held);
    f.spot(end.x,end.y,.31,.33,0xffffff,.92*held);
    if (!king) column(p,source,end,.34,.76*ramp(tip*3)*held,ms,colour);
  };
  if (king) {
    const pose=king.show(p,target,ms+Math.max(0,ms-341)*2.8,ms>=158,1.07,target,false,2.2);
    const {x,foot,size,amount,at}=pose;
    p.focus.show(target,at,pose.chest,.84*open*held);
    p.halo.print(2,x,foot+.68*size,size*1.04,size*1.04,.54-ms*.00063,amount);
    if (ms>=158) for (const hand of [-1,1]) {
      const palm={x:x+hand*.347*size,y:foot+.834*size};
      f.spot(palm.x,palm.y,.66,.69,0xbeedff,amount);
      const far=hand!==pose.sign;
      mist(palm,(far ? 1.34 : -.37)*pose.sign,far);
    }
  } else {
    const {x,y,w}=gallery([target]);
    const arm={x,y:y+(target.y<y ? -.087 : .087)*w};
    p.focus.show(target,arm,target,.9*open*held);
    p.mural.show(p.get(painting(fold ? 'Sacrifice':'Salvation')),x,y,w*(.947+.053*open),w*.535,
      open*(1-close),0,ramp(ms/88)*held,false);
    mist(arm,(target.x<x ? -.37 : .37));
  }
}

/** Place the doorway on the summoning tile where possible. In the back corners lean the
 * column inward so its crown and the full height of the returning warrior stay in frame. */
export function threshold(at:Point, span:number) {
  const room=4.19-span*.498;
  return {x:Math.min(room,Math.max(-room,at.x)),y:Math.min(at.y,4.08-span)};
}

/** Follow the same path to the doorway when there is no headroom on the far rank. */
export function offering(at:Point, ms:number) {
  const gate=threshold(at,3.28);
  const grow=ramp((ms-272)/162), crease=ramp((ms-447)/199);
  const lift=ramp((ms-286)/281);
  const x=at.x+(gate.x-at.x)*lift, y=at.y+(gate.y-at.y)*lift;
  return {x,y,grow,crease,foot:y-.15+grow*(.37-.18*crease),height:.69+.92*grow};
}

export function arrival(fold:boolean, ms:number, impact?:number) {
  if (fold) return impact==null ? 0 : ramp((ms-impact-138)/320);
  const step=ramp((ms-692)/278);
  // The real actor only exists after the board accepts the drop. Keep the print until then.
  return impact==null ? Math.min(step,.999) : step;
}

function procession(p:Paint, at:Point, guest:Return, life:number, settle:number, ms:number) {
  const art=p.get(guest.portrait);
  const {fold}=guest, f=p.ink.air;
  const rise=ramp(life/221), light=rise*(1-settle);
  const height=fold ? 3.28 : 4.28;
  const base=threshold(at,height);
  const x=base.x+(at.x-base.x)*settle,y=base.y+(at.y-base.y)*settle;
  const tall=height*(.63+.37*rise);
  const centre={x,y:y+tall*.42};
  const halo={x,y:y+tall*.9};
  const colour=fold ? 0xfca96a : 0x4edfff;
  const pillar=ramp((life+89)/165)*(1-settle);
  // A figure on the rank behind must never appear to be the piece coming through the gate.
  const shade=ramp((life+111)/86)*(1-ramp(settle*1.62));
  f.spot(x,y+.364*tall,.238*tall,.453*tall,fold ? 0x4b2435 : 0x102744,shade,1,.62);
  f.spot(x,y+.322*tall,.211*tall,.337*tall,fold ? 0x643546 : 0x154157,shade,1,1.09);
  column(p,halo,{x,y},(fold ? 1.06 : 1.17)*(.58+.42*rise),pillar*.69,ms,colour);
  if (Math.abs(x-at.x)+Math.abs(y-at.y)>.2) p.halo.jet(at,{x,y},.29,0,1,.29,pillar);
  const bloom=ramp((life+91)/172);
  const exit=1-ramp(settle*1.8);
  const width=tall*(fold ? 1.06 : 1.16);
  if (fold) {
    const seam=ramp((life+104)/63)*(1-ramp((life-18)/96));
    f.spot(x,y+.54,.29,1.1,0xffb35b,seam*.96);
    f.streak(x,y-.04,0,1.67,.043,0xfffee6,seam);
    f.spot(x,y+.05,.77,.21,0xfff8db,seam);
    const arch=width*(.74+.26*rise);
    p.halo.print(2,x,centre.y,arch,arch,.63-ms*.0014,bloom*exit);
    const crack=ramp((life+136)/346);
    const r=.46+crack*3.83;
    p.front.print(3,x,y+.78+.62*crack,r,r,-.07+crack*.57,(1-ramp((life-68)/261))*bloom);
  } else {
    p.halo.print(0,x,y+tall*.47,width*(.37+.63*bloom),tall,0,bloom*exit);
  }
  const radiance=bloom*exit*(1-ramp((life-112)/387));
  for (let i=0;i<23;i++) {
    const angle=(i-11)*.154,dx=Math.sin(angle),dy=Math.cos(angle);
    const r=(.29+rise*(.16+i%4*.041))*tall;
    const len=.29+i%5*.171;
    const u=centre.x+dx*r,v=centre.y+dy*r;
    f.streak(u,v,dx*len,dy*len,.013+.005*(i%3),0xffedcc,radiance*.79);
    f.spot(u,v,.15,.15,colour,radiance*.41);
    f.spot(u+dx*len,v+dy*len,.061,.061,0xfffaff,radiance*.84);
  }
  f.spot(x,centre.y,tall*.51,tall*.54,colour,light*.33);
  f.spot(x,y+.17,tall*.51,.21,0xfffdee,light*.57);
  // Leave the board's picks alone. The matching printed figure takes over at landing.
  if (art && life>0) {
    const image=art.image as HTMLImageElement;
    const ratio=image.width/image.height;
    const peak=(fold ? 2.32 : 2.79)/Math.max(1,ratio*.93);
    const h=.84+rise*(1-settle)*(peak-.84);
    const hover=.197*light+.17*ramp((life-138)/166)*(1-settle)-.312*settle;
    p.echo.start(art);
    p.echo.print(-1,x,y+h*.5+hover,h*ratio,h,0,ramp(life/75));
  }
  for (let i=0;i<33;i++) {
    const a=i*2.4;
    const t=(ms*.00133+i*.372)%1;
    const r=.23+.39*(i%4);
    const x=centre.x+Math.cos(a+t*.7)*r,y=centre.y+(t-.48)*tall;
    const alpha=4*t*(1-t)*light;
    const size=i%4===0 ? .19 : .087;
    f.spot(x,y,size*.75,size*.75,colour,alpha*.67);
    f.streak(x,y-size*.5,0,size*1.72,.017,0xfffffd,alpha);
    if (i%3===0) f.streak(x-size*.51,y,size,0,.013,0xfffffd,alpha);
  }
}

export function restore(p:Paint, king:Caster|undefined, guest:Return, to:number, ms:number, impact?:number) {
  const at=p.project(p.at(to)), tile=squareToWorld(to,p.scene.flipped), f=p.ink.air;
  const {fold}=guest;
  const age=impact==null ? 0 : ms-impact;
  const gate=fold ? (impact==null ? Math.min(-1,ms-666) : age) : ms-382;
  const settle=arrival(fold,ms,impact);
  const pawn=impact==null && guest.pawn && ms>=272 ? p.get(guest.pawn) : null;
  if (pawn) {
    const image=pawn.image as HTMLImageElement;
    const {x,y,foot,height,grow,crease}=offering(at,ms);
    // A warm pool separates the folding pawn from the piece one rank behind it.
    const shade=grow*(1-ramp((ms-549)/104)), middle=y+.93;
    f.spot(x,middle,1.07,1.43,0x241528,shade,1,.71);
    f.spot(x,middle,.91,1.15,0x573048,shade,1,.74);
    f.spot(x,middle,.95-.52*crease,1.21,0xffb263,.49*shade);
    f.spot(x,foot,.89,.17,0xffe5bc,shade);
    if (Math.abs(x-at.x)+Math.abs(y-at.y)>.2) p.halo.jet(at,{x,y},.29,0,1,.26,shade);
    replace(p,guest,to);
    p.echo.start(pawn);
    p.echo.fold(x,foot,height*image.width/image.height,height,crease);
  } else if (impact!=null && settle<1 && p.get(guest.portrait)) {
    replace(p,guest,to);
  } else reveal(guest);
  const glow=ramp((ms-241)/178)*(1-ramp((age-(fold ? 281 : 91))/297));
  if (ms<538) summon(p,king,at,fold,ms);
  else king?.restore();
  const base=threshold(at,fold ? 3.28 : 4.28);
  f.vignette(base.x+(at.x-base.x)*settle,base.y+1.27+(at.y-base.y)*settle,.86*glow);
  p.terrain.plane(p.scene.getTileLift(to)/TILE_SIZE)
    .print(2,tile.x/TILE_SIZE,-tile.z/TILE_SIZE,1.21+glow*.35,1.21+glow*.35,ms*.002,glow*.81);
  p.ink.floor.tile(tile.x,tile.z).spot(0,0,1.63,1.48,fold ? 0xfaa269 : 0x7effff,.45*glow);
  if (gate>=-130 && settle<1) procession(p,at,guest,gate,settle,ms);
  if (impact!=null) {
    const t=clamp(age/440), colour=fold ? 0xffdbb9 : 0xa3f9ff;
    f.spot(at.x,at.y-.11,1.16,.39,0xffffff,.48*(1-ramp(t*3.4)));
    for (let i=0;i<27;i++) {
      const a=i*2.4, k=1-t, r=(1-k*k)*(1+i%5*.37);
      f.streak(at.x+r*Math.cos(a),at.y+.29+r*Math.sin(a)*.53,0,.34*k,.023,colour,k);
    }
  }
}
