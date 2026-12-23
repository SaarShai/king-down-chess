import { B, N, piece, type Move, type Position } from '../../../rules/engine';
import { gallery, figure } from './Borrow';
import { painting } from './Fire';
import type { Paint } from './Paint';
import { reveal, replace, threshold, type Return } from './Return';
import { arc, clamp, ramp } from './path';

export function shells(p:Paint) {
  for (const type of [B,N] as const) for (const side of [0,1] as const) p.load(figure(piece(type,side)));
}

export function choice(before:Position,move:Move):Return|undefined {
  if (move.power==='morphp' && !move.pass && move.promo) return {fold:false, portrait:figure(piece(move.promo,before.turn))};
}

/** Two halves of one marble shell part at the promotion swap. The player's actual choice steps through. */
export function hatch(p:Paint,guest:Return,to:number,ms:number,impact?:number) {
  const goal=p.project(p.at(to)), f=p.ink.air, base=threshold(goal,2.89);
  const rise=ramp(ms/136), close=ramp((ms-229)/211);
  const age=impact==null ? 0 : ms-impact;
  const settle=ramp((age-184)/296), split=ramp(age/242);
  const shade=rise*(1-settle);
  const {x,y,w}=gallery([goal,base]);
  if (close<1) p.mural.show(p.get(painting('MorphP')),x,y,w,.50*w,rise*(1-close),0,rise*(1-close),false);
  p.focus.show(goal,base,{x:base.x,y:base.y+1},.88*shade,.78);
  const fall=ramp((ms-114)/274);
  const bottom=arc({x,y:y-.13*w},base,goal.x>0 ? .43 : -.43,fall);
  const foot={x:bottom.x+(goal.x-bottom.x)*settle,y:bottom.y+(goal.y-bottom.y)*settle};
  const ready=ramp((ms-112)/126);
  const h=(1.22+1.76*fall+.23*Math.sin(Math.PI*fall))*(1-.19*split);
  const lift=.41*h;
  f.spot(foot.x,foot.y+lift,1.11,1.49,0x230d1f,ready*shade*.89,1,.56);
  const glare=ready*(1-ramp((age-42)/234));
  f.spot(foot.x,foot.y+lift,1.87,1.96,0xff9679,.58*glare);
  f.spot(foot.x,foot.y+.09,2.63,.39,0xffde9a,.87*glare);
  const texture=p.get(guest.portrait);
  if (texture && ms>=363 && settle<.945) replace(p,guest,to);
  else reveal(guest);
  // Half-width crops stay rigid as the cracked pawn recoils to opposite sides.
  const travel=clamp(age/364), out=1-(1-travel)**2;
  for (const side of [-1,1]) {
    const offset=side*(.25*h+1.83*out), angle=-side*(out*1.31+.009*Math.sin(.04*ms)*fall);
    p.front.print(0,foot.x+offset,foot.y+lift+.28*Math.sin(Math.PI*travel)-travel*travel*1.27,h*.5,h,angle,
      ready*(1-ramp((travel-.5)*2)),side===1 ? .247 : 0,.247);
  }
  const bloom=ramp(age/142);
  if (texture && bloom>0 && guest.hidden) {
    const image=texture.image as HTMLImageElement;
    const size=.82+(1.38+.41*Math.sin(Math.PI*bloom))*bloom*(1-settle);
    p.echo.start(texture);
    p.echo.print(-1,foot.x,foot.y+.54*size,size*image.width/image.height,size,0,bloom);
  }
  if (!age) return;
  const shine=1-ramp(age/206);
  f.spot(foot.x,foot.y+1.26,1.54,1.72,0xffefc9,.92*shine);
  for (let i=0;i<41;i++) {
    const angle=i*2.4, dx=Math.cos(angle),dy=Math.sin(angle);
    const t=clamp(age/(371+i%6*47)), height=4*t*(1-t), r=(2-t)*t*(1.07+i%5*.56);
    const X=base.x+r*dx,Y=base.y+.47+r*.55*dy+height*(.83+.38*Math.sin(i))-.82*t*t;
    const s=i%3===0 ? .26 : .098;
    const a=ramp(t*7)*(1-ramp((t-.49)*1.98));
    p.front.print(1,X,Y,s,s,i+t*7,a);
    f.streak(X,Y,-dx*.38*height,-dy*.39*height,.011+i%3*.006,0xffd992,a);
    f.spot(X,Y,.21,.21,i%3 ? 0xffb16b : 0xff9cfa,.56*a);
  }
}
