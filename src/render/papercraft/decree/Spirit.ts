import type { GameRules } from '../../../game-rules';
import { K, typeOf, type Move, type Position } from '../../../rules/engine';
import { boardStates, type BoardState } from '../../effects/states';
import { squareToWorld, TILE_SIZE, type PaperPieceHandle } from '../types';
import type { Caster } from './Crown';
import type { Paint } from './Paint';
import { arc, clamp, ramp, type Point } from './path';

export const PEARL='/ui/decree/pearl.webp', SPIRIT='/ui/decree/spirit.webp';

export const shelter=(s:BoardState)=>s.kind==='holy-light' || s.kind==='mercy';

/** Passive powers have no card tag. Read the actual recipients after this move, never a prediction. */
export function blessing(context:GameRules | undefined, before:Position, move:Move) {
  const name=context?.rules.kings[before.turn]?.power;
  if (!context || (name!=='HolyLight' && name!=='Mercy') || move.power || move.castle
    || move.pass || move.drop!=null || typeOf(before.board[move.from])!==K) return;
  const saved=boardStates(context,context.makeMove(before,move))
    .filter(s=>shelter(s) && s.owner===before.turn && s.source===move.to);
  const stride=Math.max(Math.abs((move.to&7)-(move.from&7)),Math.abs((move.to>>3)-(move.from>>3)));
  const hop=name==='Mercy' && stride===2;
  if (saved.length || hop || move.captures.length) return {name,saved,hop};
}

export type Blessing=NonNullable<ReturnType<typeof blessing>>;

/** The shield sits just above the front lip of the tile. Leave Mercy's inked pawn visible. */
function location(p:Paint, s:BoardState) {
  const front=s.sq+(p.scene.flipped ? 8 : -8);
  if (s.source===front || p.scene.getPiece(front)) return {dx:-.213,dy:-.235,w:.58};
  return s.exception ? {dx:-.145,dy:-.252,w:.646} : {dx:0,dy:-.289,w:.739};
}

export function shields(p:Paint, states:BoardState[], grant?:Blessing, age=0) {
  p.orient();
  p.seals.start(p.get(PEARL));
  for (const s of states) {
    const piece=p.scene.getPiece(s.sq);
    if (!piece || piece.pieceCode!==s.code) continue;
    const at=p.project(p.at(s.sq));
    const {dx,dy,w}=location(p,s);
    const arriving=grant?.saved.some(next=>next.sq===s.sq);
    const fade=arriving ? 1-ramp((age-30)/84)+ramp((age-428)/146) : 1;
    p.seals.print(s.kind==='mercy' ? 3 : 2,at.x+dx,at.y+dy,w,w*.789,0,fade);
  }
  p.seals.finish();
}

function jewel(p:Paint, at:Point, size:number, light:number, colour:number) {
  const f=p.ink.air;
  f.spot(at.x,at.y,size*1.06,size*1.06,colour,.38*light);
  f.spot(at.x,at.y,size*.37,size*.37,0xfff8fc,.71*light);
  for (const s of [-1,1]) {
    f.streak(at.x+s*size,at.y,-s*size,0,.036*size,0xfef8ff,.98*light);
    f.streak(at.x,at.y+s*size*.68,0,-s*size*.68,.055*size,0xfffffc,.93*light);
  }
}

/** The bright end of this painted ribbon is on the left of the atlas. */
export function pearlRay(p:Paint, from:Point, to:Point, bend:number, age:number, size:number, colour:number) {
  const head=ramp(age),tail=ramp((age-.89)/.72);
  if (tail>=head) return;
  const light=ramp(age*6)*(1-ramp((age-1.05)/.5));
  const tip=arc(from,to,bend,head);
  p.front.jet(to,from,-bend,1-head,1-tail,size,light);
  jewel(p,tip,size*1.19,light*.76,colour);
  for (let i=1;i<=8;i++) {
    const t=tail+(head-tail)*i/8;
    const a=arc(from,to,bend,t);
    p.ink.air.spot(a.x,a.y,size,size,colour,light*.105);
  }
}

function openArms(p:Paint, king:Caster, target:Point, ms:number, colour:number) {
  const open=ms>=181, lift=ms+Math.max(0,ms-403)*2.11;
  const {x,at,foot,sign,size,light,amount}=king.show(p,target,lift,open,1.12,target,false,2.56);
  const flare=ramp((ms-144)/92), glow=amount*(.75+.25*flare);
  const radiance=1-ramp((ms-412)/90);
  const span=(.38+.89*flare)*size;
  const haloY=foot+size*.676;
  const angle=.00073*(ms-150);
  const hands=foot+size*(open ? .733 : .626);
  p.halo.print(0,x,haloY,span,span,angle,glow);
  p.focus.show(at,target,{x,y:haloY},.84*ramp(ms/145)*radiance);
  const f=p.ink.air, tile=squareToWorld(king.square,p.scene.flipped);
  p.ink.floor.tile(tile.x,tile.z).spot(0,0,2,1.8,colour,amount*.88);
  f.spot(x,foot+.04,size*.48,.192,0xfff3fd,glow*.95);
  if (!open) {
    jewel(p,{x:x+sign*.181*size,y:hands+.073},.54,.71*glow,colour);
    return;
  }
  for (const side of [-1,1]) {
    const hand={x:x+size*(side*.356-.032*sign),y:hands+.23};
    jewel(p,hand,.57,light,colour);
    pearlRay(p,hand,target,side*.91,(ms-192)/229,.234,colour);
  }
  for (let i=0;i<44;i++) {
    const a=i*2.4+angle, w=(i%13)*.1;
    const u=clamp((ms-173)/(190+i%7*32)), k=(1-u)*glow;
    const dx=Math.cos(a),dy=Math.sin(a);
    const r=.41*span+u*(.29+w);
    f.streak(x+r*dx,haloY+r*dy,dx*(.21+w),dy*(.21+w),.012+.011*(i%2),colour,k);
  }
}

function grant(p:Paint, saved:BoardState[], centre:Point, age:number, colour:number) {
  const f=p.ink.air;
  for (const [i,s] of saved.entries()) {
    const at=p.project(p.at(s.sq)), tile=squareToWorld(s.sq,p.scene.flipped);
    const rise=ramp((age-57)/137), surge=rise*(1-ramp((age-224)/195));
    const light=1-ramp((age-428)/146);
    const seat=location(p,s);
    const arrival={x:at.x+seat.dx,y:at.y+seat.dy};
    const dx=arrival.x-centre.x,dy=arrival.y-centre.y;
    const sign=Math.sign(dx || -dy) || 1;
    const origin={x:centre.x+clamp(Math.abs(dx))*.22*sign,y:centre.y+.36};
    const t=ramp(age/181);
    const bend=.32*sign;
    // Up to eight ribbons. Split them between the two existing batches at four each.
    if (age<333) {
      const k=1-ramp((age-152)/181);
      const a=arc(origin,arrival,bend,t);
      const batch=i<4 ? p.halo : p.front;
      batch.jet(arrival,origin,-bend,1-t,1-ramp((age-165)/168),.168,.88*k);
      jewel(p,a,.24,.47*k,colour);
    }
    p.ink.floor.tile(tile.x,tile.z).spot(0,0,.94,1.02,colour,.72*surge);
    const size=seat.w*rise+.23*surge;
    p.front.print(s.kind==='mercy' ? 3 : 2,arrival.x,arrival.y+.092*surge,size,size*.789,0,light);
    for (let j=0;j<12;j++) {
      const h=clamp((age-90-j*9)/337), x=at.x+Math.sin(j*2.38)*.42;
      f.streak(x,at.y-.14+h*(.95+j%3*.25),0,.22,.023,colour,(1-h)*ramp(h*7));
    }
  }
}

export function bless(p:Paint, king:Caster, b:Blessing, piece:PaperPieceHandle | undefined, to:number, ms:number, impact?:number) {
  const target=p.project(p.at(to)), f=p.ink.air;
  const colour=b.name==='Mercy' ? 0xffa7cf : 0xb5dfff;
  const light=ramp((ms-214)/178);
  if (impact==null) {
    if (ms<500) openArms(p,king,target,ms,colour);
    else king.restore();
    const pos=piece?.root.position;
    const actor=pos ? p.project(p.point(pos.x,pos.y,pos.z)) : p.project(p.at(king.square));
    f.vignette(target.x,target.y,.73*ramp((ms-387)/114));
    const tile=squareToWorld(to,p.scene.flipped);
    p.terrain.print(0,tile.x/TILE_SIZE,-tile.z/TILE_SIZE,1.52,1.52,ms*.0017,.84*light);
    if (pos && b.hop && ms>471) {
      p.ink.floor.tile(pos.x,pos.z).spot(0,.26,.86,.46,0x131331,.8,1);
      p.front.print(3,actor.x,actor.y,1.58,.79,0,.93*ramp((ms-471)/106));
      pearlRay(p,p.project(p.at(king.square)),actor,-.36,(ms-451)/392,.37,colour);
    }
    return;
  }
  const age=ms-impact, grow=ramp(age/290), fade=1-ramp((age-83)/493);
  f.vignette(target.x,target.y,.73*fade);
  const tile=squareToWorld(to,p.scene.flipped), span=1.54+grow*2.09;
  p.terrain.print(0,tile.x/TILE_SIZE,-tile.z/TILE_SIZE,span,span,ms*.0017,.66*fade);
  if (b.hop) jewel(p,target,.78,1-ramp(age/142),colour);
  const pos=piece?.root.position;
  const source=pos ? p.project(p.point(pos.x,pos.y,pos.z)) : target;
  grant(p,b.saved,source,age,colour);
}
