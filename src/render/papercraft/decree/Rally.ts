import type { Move, Position } from '../../../rules/engine';
import type { PaperPieceHandle } from '../types';
import { gallery } from './Borrow';
import { painting } from './Fire';
import type { Paint } from './Paint';
import { arc, ramp, type Point } from './path';

export const HERALD='/ui/decree/herald.webp';

/** The held turn stores the first piece's landing square. The second play has no power tag. */
export function relay(before:Position,move:Move) {
  if (!move.pass && !move.power && before.rage===3) return before.haste;
}

/** Choose the outside shoulder on a diagonal so that the cloth never flies across the landing. */
export function shoulder(from:Point,to:Point) {
  if (to.x!==from.x && Math.abs(to.y-from.y)<2.47) {
    const side=to.y>=from.y ? Math.sign(from.x-to.x) : Math.sign(to.x-from.x);
    const base=to.y>=from.y ? from.x : to.x;
    if (Math.abs(base+side*1.65)<4.3) return side;
  }
  return from.x+to.x>0 ? -1 : 1;
}

/** The first rider keeps the standard until the player chooses the other piece or passes. */
export function planted(p:Paint,sq:number,amount:number) {
  if (!amount) { p.standard.hide(); return; }
  p.orient();
  const at=p.project(p.at(sq)), side=at.x<-3 ? 1 : at.x>3 ? -1 : p.scene.flipped ? 1 : -1;
  p.standard.start(p.get(HERALD));
  p.standard.print(2,at.x+side*.33,at.y+.047,.49*side,.62,.06*side,amount);
  p.standard.finish();
}

export function flagSize(at:Point, side:number, want:number) {
  return Math.max(.65, Math.min(want,4.36-at.y,(4.25-side*at.x)/.81));
}

function fly(p:Paint, source:Point, goal:Point, side:number, u:number, ms:number, length:number) {
  const bend=side*Math.min(1.1,.32*Math.hypot(source.x-goal.x,source.y-goal.y));
  const head=ramp((ms-37)/length);
  const tail=ramp((ms-length-31)/(length*.72));
  if (tail>=head) return;
  const flag=arc(source,goal,bend,head);
  const trail=arc(source,goal,bend,tail);
  const dir=Math.atan2(trail.x-flag.x,flag.y-trail.y);
  const reach=Math.hypot(trail.x-flag.x,trail.y-flag.y);
  p.halo.print(3,(trail.x+flag.x)*.5,(trail.y+flag.y)*.5,.91,1.15*reach,dir,1-tail);
  p.ink.air.spot(flag.x,flag.y,1.33,1.01,0xff7044,u*.76);
  // Keep the pole in the board frame when the handoff runs down an outside file.
  const size=flagSize(flag,side,2.19+.73*Math.sin(Math.PI*head));
  p.front.print(2,flag.x+side*.25*size,flag.y+.43*size,side*size,size,side*(1-head)*.49,u*(1-ramp(tail*4)));
}

/** The same banner rides both moves. On the second, send it from the first ally, without reopening the card. */
export function rally(p:Paint,actor:PaperPieceHandle|undefined,move:Move,first:number|undefined,ms:number,impact?:number) {
  const from=p.project(p.at(move.from)), to=p.project(p.at(move.to));
  const ankle=actor?.root.position;
  const foot=ankle ? p.point(ankle.x,ankle.y,ankle.z) : p.at(move.to);
  const at=p.project(foot.clone());
  const handoff=first!=null;
  const lead=handoff ? 246 : 323, flip=shoulder(from,to);
  const age=impact==null ? 0 : ms-impact;
  const up=ramp(ms/(handoff ? 65 : 127)), held=up*(1-ramp((age-44)/267));
  const {x,y,w}=gallery([from,to]);
  const source=handoff ? p.project(p.at(first)) : {x:x+.05*w,y:y-.159*w};
  p.focus.show(handoff ? source : from,at,to,held*.78,.84);
  if (!handoff && ms<422) {
    const leave=1-ramp((ms-217)/205);
    p.mural.show(p.get(painting('Rally')),x,y,w,w*.517,up*leave,0,up*leave,false);
  }
  const h=flagSize({x:at.x+flip*.24,y:at.y},flip,2.28+.19*Math.sin(ms*.013))*held;
  const root={x:at.x+.24*flip,y:at.y};
  if (ms<lead*1.8) fly(p,source,root,flip,up,ms,lead-37);
  const lift=ramp((ms-lead+6)/58)*held;
  const waver=.925+.094*Math.sin(ms*.017);
  const width=flip*h*waver;
  p.back.plane(foot.z-.12).print(2,foot.x+.24*flip+.249*width,foot.y+.445*h,width,h,flip*Math.sin(ms*.015)*.079,lift);
  p.ink.air.spot(at.x,at.y,.71,.32,0xff9633,lift*.63);
  for (let i=0;i<17;i++) {
    const n=(ms*.0023+i*.618)%1;
    const x=at.x+flip*(.25+n*(1.08+i%4*.28)), y=at.y+1.59-n*n*1.26+Math.sin(i*17+n*7)*.37;
    const a=lift*4*n*(1-n);
    p.ink.air.streak(x,y,flip*.12,-.13*n,.026,0xffc861,a);
    if (i%3===1) p.front.print(3,x,y,.18,.32,n*3,a);
  }
}
