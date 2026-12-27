import { squareToWorld, TILE_SIZE, type PaperPieceHandle } from '../types';
import { gallery } from './Borrow';
import { painting } from './Fire';
import type { Paint } from './Paint';
import { arc, clamp, ramp, type Point } from './path';

export const SNARE='/ui/decree/snare.webp';

/** Join short lengths of real painted chain along a hanging curve. Tension straightens the links. */
function chain(p:Paint,a:Point,b:Point,sag:number,start:number,end:number,amount:number) {
  if (end<=start || amount<=0) return;
  const count=Math.ceil((end-start)*(Math.hypot(b.x-a.x,b.y-a.y)+Math.abs(sag))*.62);
  let prev=arc(a,b,sag,start);
  for (let i=1;i<=count;i++) {
    const next=arc(a,b,sag,start+(end-start)*i/count);
    const dx=next.x-prev.x,dy=next.y-prev.y,l=Math.hypot(dx,dy);
    p.front.print(1,(prev.x+next.x)/2,(prev.y+next.y)/2,Math.min(1.4,l+.21),l+.12,Math.atan2(-dx,dy),amount);
    p.ink.air.streak(prev.x,prev.y,dx,dy,.15,0xae36ff,.33*amount);
    prev=next;
  }
}

/** The card casts a hook. A fist breaks through the ground and hauls the resisting enemy by the ankles. */
export function bind(p:Paint, actor:PaperPieceHandle|undefined, from:number, to:number, ms:number, impact?:number) {
  const a=p.project(p.at(from)), b=p.project(p.at(to)), f=p.ink.air;
  const ankle=actor?.root.position;
  const foot=ankle ? p.point(ankle.x,ankle.y,ankle.z) : p.at(to);
  const at=p.project(foot.clone()), clasp={x:at.x,y:at.y+.12};
  const end=impact==null ? 0 : ms-impact;
  const fade=1-ramp((end-77)/275);
  const open=ramp(ms/127), close=ramp((ms-271)/204), held=open*(1-close);
  const rise=ramp((ms-239)/220), fist=rise*fade;
  const side=b.x<a.x || b.x===a.x && a.x>0 ? -1 : 1;
  const {x,y,w}=gallery([a,b]), tip=ramp((ms-82)/242);
  const hook={x:x+.038*w,y:y-.042*w};
  p.focus.show(a,b,at,.83*open*fade,.85);
  if (held>0) p.mural.show(p.get(painting('Curse')),x,y,w*(.94+.06*open),w*.50,open*(1-close),0,held,false);
  const tail=ramp((ms-286)/112), bow=-side*(.81-.73*rise);
  if (tail<tip) {
    const bridle=arc(hook,clasp,bow,tip);
    f.spot(bridle.x,bridle.y,1.26,1.16,0xc552ff,.44*fade*(1-rise));
    chain(p,hook,clasp,bow,tail,tip,1-ramp((ms-395)/69));
    p.front.print(3,bridle.x,bridle.y,1.59-.79*rise,1.12-.55*rise,-.18*side*(1-tip),ramp(tip*6)*(1-rise));
  }
  if (!rise) return;
  const stone=squareToWorld(to,p.scene.flipped);
  const whirl=rise*(1-ramp((end-107)/223));
  const mouth=.87+1.06*whirl;
  p.terrain.plane(p.scene.getTileLift(to)/TILE_SIZE).print(2,stone.x/TILE_SIZE,-stone.z/TILE_SIZE,mouth,mouth,ms*.003,whirl);
  p.ink.floor.tile(stone.x,stone.z).spot(0,0,2.39,2.24,0x9000ff,whirl*.68);
  const stretched=clamp((ms-386)/126);
  chain(p,b,clasp,.29*side*(1-stretched),0,1,fist);
  const shake=rise*(1-ramp((ms-492)/187))*Math.sin(ms*.054);
  const grip=2.89*fist+.20*shake;
  const reach=side*Math.min(.67,Math.hypot(b.x-at.x,b.y-at.y)*.54);
  const angle=-reach+.05*shake;
  const u=.122*side*grip, v=.168*grip;
  p.halo.print(0,at.x-u*Math.cos(angle)+v*Math.sin(angle),at.y+.434-v*Math.cos(angle)-u*Math.sin(angle),side*grip,grip,angle,fist);
  p.front.print(3,clasp.x,clasp.y-.056,.99*fist,.54*fist,shake*.17,fist);
  f.spot(at.x,at.y,.96,.63,0xc64fff,.22*fist);
  for (let i=0;i<22;i++) {
    const n=(ms*(.0012+.00046*(i%5))+i*.879)%1, angle=i*2.4+n*1.8, r=.53+.67*n;
    const x=at.x+r*Math.cos(angle),y=at.y+.38*r*Math.sin(angle)+n*n*1.59;
    const light=4*n*(1-n)*fist;
    f.spot(x,y,.18,.18,0xa723ff,light*.86);
    f.streak(x,y,.06*Math.cos(angle),.06+.12*n,.022,0xe1b5ff,light);
  }
}
