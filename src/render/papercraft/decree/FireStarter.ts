import { squareToWorld, TILE_SIZE, type PaperPieceHandle } from '../types';
import { gallery } from './Borrow';
import { impactFire, painting, pour } from './Fire';
import type { Paint } from './Paint';
import { clamp, ramp } from './path';

export const SPARK=358;

/** The painted charge leaves a fuse across the floor as the attacker rushes the back rank.
 * Draw the flame on the stone, under the two figures, even when a Knight leaps high. */
export function fireStarter(p:Paint, piece:PaperPieceHandle|undefined, from:number, to:number, ms:number, impact?:number) {
  const start=p.project(p.at(from)), target=p.project(p.at(to));
  const root=piece?.root.position;
  const feet=root && p.point(root.x,root.y,root.z);
  const rider=feet ? p.project(feet.clone()) : start;
  const a=squareToWorld(from,p.scene.flipped), b=squareToWorld(to,p.scene.flipped);
  const dx=(b.x-a.x)/TILE_SIZE, dy=(a.z-b.z)/TILE_SIZE, length=Math.hypot(dx,dy);
  const age=impact==null ? 0 : ms-impact;
  const light=ramp(ms/134)*(1-ramp((age-80)/385));
  p.focus.show(start,rider,target,.83*light);
  if (impact==null) {
    const {x,y,w}=gallery([start,target]);
    const rise=ramp(ms/128), burn=ramp((ms-312)/244);
    p.mural.show(p.get(painting('FireStarter')),x,y,w,w*.55,rise,burn,rise*(1-burn));
    const source={x:x+.047*w,y:y-.073*w};
    const side=Math.sign(source.x-start.x)||1;
    pour(p,source,{x:start.x+side*.24,y:start.y-.06},side*.83,(ms-90)/(SPARK-90),.53);
    const heat=ramp((ms-253)/105);
    // The fuse stays on the floor. A second, shorter tongue follows the boots into the air.
    if (feet && heat) {
      const begin=p.at(from);
      const distance=Math.hypot(feet.x-begin.x,feet.y-begin.y);
      const end={x:feet.x,y:feet.y+.13};
      p.back.plane(feet.z-.12).jet(begin,end,.13,Math.max(0,1-2.8/distance),1,.63,heat*ramp(distance/.87));
    }
    for (const s of [-1,1]) {
      const h=(.78+.17*Math.sin(ms*.023+s))*heat;
      p.front.print(0,rider.x+s*.395,rider.y+h*.32-.04,s*.53,h,-s*.42,heat);
    }
  } else impactFire(p,from,to,age);

  const heat=ramp((ms-273)/119)*(1-ramp(age/369));
  if (!heat || !length) return;
  const travel=impact!=null ? 1 : root ? clamp(((root.x-a.x)*dx+(a.z-root.z)*dy)/(TILE_SIZE*length*length)) : 0;
  const head=Math.min(1,travel+.09), tail=travel*ramp(age/306);
  const width=(head-tail)*length, mid=(head+tail)*.5;
  const x=a.x/TILE_SIZE,y=-a.z/TILE_SIZE, angle=Math.atan2(dy,dx);
  const floor=p.ink.floor.tile(a.x,a.z);
  floor.spot(0,0,1.6,1.2,0xff4800,heat*.86);
  floor.streak(dx*tail,dy*tail,dx*(head-tail),dy*(head-tail),.31,0xff5400,.92*heat);
  p.terrain.print(1,x+dx*mid,y+dy*mid,width*1.13,2.66,angle,heat);
  for (let i=0;i<32;i++) {
    const t=(i*.38197+ms*.00031)%1;
    const u=tail+(head-tail)*t;
    const spread=Math.sin(i*47)*(.26+.29*(1-t));
    floor.streak(dx*u-dy*spread/length,dy*u+dx*spread/length,dx*.44/length,dy*.44/length,
      .016+i%3*.009,i%2 ? 0xffc82d : 0xff5204,heat);
  }
}
