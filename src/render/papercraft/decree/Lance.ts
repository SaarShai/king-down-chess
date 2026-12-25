import { squareToWorld, type PaperPieceHandle } from '../types';
import { painting } from './Fire';
import type { Paint } from './Paint';
import { arc, clamp, ramp, type Point } from './path';

export const LANCE = '/ui/decree/lance.webp';

function spear(p: Paint, at: Point, angle: number, length: number, alpha: number) {
  const ux=Math.cos(angle), uy=Math.sin(angle);
  p.front.print(1,at.x+ux*.16*length,at.y+uy*.16*length,length,length,angle,alpha);
  const tip={x:at.x+ux*length*.62,y:at.y+uy*length*.62};
  p.ink.air.spot(tip.x,tip.y,.57,.57,0xff7e24,.71*alpha);
  p.ink.air.streak(tip.x-.4*ux,tip.y-.4*uy,.53*ux,.53*uy,.051,0xfff8bd,alpha);
}

/** The charge carries the painted lancer's red pennant. As the cloth draws taut the point turns down the file. */
export function ride(p: Paint, piece: PaperPieceHandle | undefined, from: number, to: number, ms: number) {
  const start=p.project(p.at(from)), finish=p.project(p.at(to));
  const actor=piece ? p.project(p.point(piece.root.position.x,piece.root.position.y,piece.root.position.z)) : start;
  const side=start.y>1 ? -1 : 1;
  const dx=finish.x-start.x, dy=finish.y-start.y, angle=Math.atan2(dy,dx);
  const term=ramp((ms-403)/201), reveal=ramp(ms/137), alpha=reveal*(1-term);
  const x=-.21*start.x, y=side*(2.76+.12*reveal), w=5.85+.49*reveal+.21*term, h=w*.47;
  const f=p.ink.air;
  f.vignette(actor.x,actor.y,.76*ramp(ms/114)*(1-ramp((ms-601)/376)));
  p.mural.show(p.get(painting('Strike')),x,y,w,h,.02+.98*reveal*(1-term),0,alpha,false);
  const source={x:x-.208*w,y:y+.149*h};
  const tangent={x:Math.cos(angle),y:Math.sin(angle)};
  const couched={x:actor.x+.41*tangent.y,y:actor.y+.28-.41*tangent.x};
  const sweep=ramp((ms-90)/218), turn=ramp((ms-206)/156);
  const edge=Math.sign(tangent.y) || Math.sign(source.x-actor.x) || 1;
  const bend=edge*side*.68;
  const leading=arc(source,couched,bend,sweep);
  const light=ramp((ms-119)/68)*(1-ramp((ms-715)/233));
  if (light>0) {
    const grip={x:leading.x,y:leading.y};
    const flag={x:grip.x-.42*tangent.x*turn-.1*tangent.y,y:grip.y-.42*tangent.y*turn+.1*tangent.x};
    p.front.jet(source,flag,bend,ramp((ms-319)/107),1,.43,light,0);
    // Let go of the painting and draw the trailing end over the path just crossed.
    const distance=Math.max(0,Math.hypot(actor.x-start.x,actor.y-start.y)-.22);
    const trail=Math.min(2.65,.5+distance*.89);
    const end={x:grip.x-tangent.x*trail,y:grip.y-tangent.y*trail};
    p.front.jet(end,flag,Math.sin(ms*.021)*.08,0,1,.35,light*ramp((ms-355)/98),0);
    spear(p,grip,angle,.55+1.36*turn,light*turn);
    const tile=squareToWorld(to,p.scene.flipped);
    p.ink.floor.tile(tile.x,tile.z).spot(0,0,1.26,1.26,0xff9d49,.87*turn);
    for (let i=0;i<18 && distance>.11;i++) {
      const u=((i/18+ms*.002)%1), k=Math.sin(i*5)*.62;
      const sx=actor.x-k*tangent.y-distance*tangent.x*u, sy=actor.y+k*tangent.x-distance*tangent.y*u;
      f.streak(sx,sy,tangent.x*.66,tangent.y*.66,.011,0xffd68d,light*(1-u));
    }
  }
}

/** The tip ploughs a single furrow. Dust fans out to the sides and exposes the arriving piece. */
export function plough(p: Paint, from: number, to: number, ms: number) {
  const a=p.project(p.at(from)), b=p.project(p.at(to)), tile=squareToWorld(to,p.scene.flipped);
  const angle=Math.atan2(b.y-a.y,b.x-a.x), ux=Math.cos(angle), uy=Math.sin(angle);
  const top=clamp(ms/387), out=1-ramp((ms-62)/409), spread=1-(1-top)**3;
  const f=p.ink.air, g=p.ink.floor.tile(tile.x,tile.z);
  f.vignette(b.x,b.y,.48*out);
  g.spot(0,0,1.72,1.47,0xff9940,out*.7);
  const point={x:b.x+.41*uy,y:b.y-.41*ux};
  spear(p,point,angle,1.78,1-ramp(ms/131));
  for (const s of [-1,1]) {
    const r=.35+.68*spread, size=.83+spread*1.27;
    p.front.print(2,b.x+s*r,b.y-.09+top*.59,-s*size,size,-s*.41,out*.87);
  }
  for (let i=0;i<33;i++) {
    const a=i*2.4, vx=Math.cos(a), vy=Math.sin(a), len=spread*(.79+.76*Math.sin(i*7));
    const x=b.x+vx*len+.49*ux*spread,y=b.y+vy*len+1.6*top*(1-top);
    f.streak(x,y,vx*.33,vy*.33,.028*(1-top),i%3 ? 0xfbd29c : 0x9b3212,out,.82);
  }
}
