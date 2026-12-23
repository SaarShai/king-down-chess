import { colorOf, type Position } from '../../../rules/engine';
import type { BoardState } from '../../effects/states';
import { squareToWorld } from '../types';
import { painting, pour } from './Fire';
import type { Paint, Prints } from './Paint';
import { ramp, type Point } from './path';

export const BASTION='/ui/decree/bastion.webp';
export const KINDLE=379;

/** Spread outward from the king. The far corner still receives the shield inside the beat. */
export function garrison(pos:Position, king:number) {
  const soldiers:{square:number;arrival:number}[]=[];
  pos.board.forEach((piece,square)=>{
    if (!piece || colorOf(piece)!==pos.turn) return;
    const r=Math.hypot((square&7)-(king&7),(square>>3)-(king>>3));
    soldiers.push({square,arrival: Math.min(316,r*56)});
  });
  return soldiers;
}

function guard(layer:Prints,at:Point,open:number) {
  layer.print(3,at.x,at.y+.021,.958,.82*open,0,open);
  layer.print(2,at.x-.241,at.y+.033,.391*open,.387*open,0,open);
}

/** One draw for the entire army, attached to the feet on the free move. */
export function wall(p:Paint, states:BoardState[]) {
  p.orient();
  p.guard.start(p.get(BASTION));
  for (const piece of p.scene.allPieces()) {
    if (piece.square<0 || !states.some(s=>s.owner===colorOf(piece.pieceCode))) continue;
    const a=piece.root.position;
    guard(p.guard,p.project(p.point(a.x,a.y,a.z)),1);
  }
  p.guard.finish();
}

/** The painting gives its flame to the king. The barrier rolls through the ranks from his feet. */
export function kindle(p:Paint,king:number,army:ReturnType<typeof garrison>,ms:number,impact?:number) {
  const origin=p.project(p.at(king)), f=p.ink.air;
  const rise=ramp(ms/132), side=origin.y>.36 ? -1 : 1, x=-origin.x*.19,y=side*2.29;
  const t=impact==null ? ms-KINDLE : ms-impact;
  const leave=1-ramp((t+91)/204);
  const spread=ramp((t+33)/377), light=rise*(1-ramp((t-259)/324));
  p.focus.show({x:origin.x-1.06,y:origin.y},origin,{x:origin.x+1.06,y:origin.y},light*.77,.84-.4*spread);
  p.mural.show(p.get(painting('Firewall')),x,y,6.12,2.94,.04+.96*rise,1-leave,leave*rise);
  if (leave>0) {
    pour(p,{x:x-.12,y:y-.31},origin,.56,(ms-91)/(KINDLE-91),.49);
    pour(p,{x:x-1.64,y:y+.08},origin,-1.03,(ms-137)/(KINDLE-120),.34);
  }
  const flare=ramp((t+61)/146)*(1-ramp((t-123)/261));
  const badge=p.at(king);
  p.back.plane(badge.z-.13).print(2,badge.x,badge.y+.77*side,2.28*flare,2.27*flare,0,flare);
  if (impact==null) return;
  for (const {square,arrival} of army) {
    const age=t-arrival;
    if (age<0) continue;
    const a=p.at(square), at=p.project(a.clone());
    const burst=ramp(age/91)*(1-ramp((age-107)/192));
    const latch=ramp((age-68)/121);
    const pos=squareToWorld(square,p.scene.flipped);
    p.ink.floor.tile(pos.x,pos.z).spot(0,0,1.7,1.44,0xff4810,burst*.93);
    // Keep fire off the feet of an unprotected piece in the next rank.
    const rear=square+(p.scene.flipped ? -8 : 8);
    const crowded=rear>=0 && rear<64 && p.scene.getPiece(rear);
    const h=(crowded ? 1.04 : 1.84+.27*Math.cos(square*23+ms*.012))*burst;
    p.back.plane(a.z-.07).print(0,a.x,a.y+.253*h,square%2 ? 1.18 : -1.18,h,0,burst);
    p.front.print(3,at.x,at.y-.016,1.16,(crowded ? 1.64 : 2.19)*burst,0,burst);
    for (let i=0;i<5;i++) {
      const k=(age+i*51)/383;
      if (k>1) continue;
      const dx=.52*Math.cos(i*5.7+square);
      f.streak(at.x+dx,at.y+k*.94,dx*.13,.105,.017,0xffc343,burst);
    }
    const feet=p.scene.getPiece(square)?.root.position;
    if (feet && t<511) guard(p.front,p.project(p.point(feet.x,feet.y,feet.z)),latch);
  }
}
