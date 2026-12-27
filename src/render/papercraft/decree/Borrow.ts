import type { GameRules } from '../../../game-rules';
import { colorOf, K, P, typeOf, type Move, type Position } from '../../../rules/engine';
import { cardLender } from '../../effects/card-action';
import { pieceNameOf } from '../PaperCombat';
import { squareToWorld, type PaperPieceHandle } from '../types';
import { painting } from './Fire';
import type { Paint } from './Paint';
import { arc, clamp, ramp, type Point } from './path';

export const ECHO='/ui/decree/echo.webp';
export interface Loan { square: number; portrait: string; control: boolean; orbit?: ReturnType<typeof orbit> }
export const figure=(value:number)=>'/ui/pieces/'+pieceNameOf(value)+'-'+(colorOf(value) ? 'b' : 'w')+'.webp';

export function prepareLenders(p: Paint, pos: Position) {
  for (const v of pos.board) if (v && typeOf(v)!==K && typeOf(v)!==P) p.load(figure(v));
}

/** Match the same legal shape as the painted board, including all victims of a borrowed shot. */
export function borrow(context: GameRules | undefined, before: Position, move: Move): Loan | undefined {
  if (!context || (move.power!=='mimic' && move.power!=='control')) return;
  const square=cardLender(context,before,move);
  if (square!=null) return {square,portrait:figure(before.board[square]),control:move.power==='control'};
}

const lerp=(from:number,to:number,t:number)=>from+(to-from)*t;

const gap=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
function distance(at:Point,a:Point,b:Point) {
  const x=b.x-a.x,y=b.y-a.y;
  const k=clamp(((at.x-a.x)*x+(at.y-a.y)*y)/(x*x+y*y || 1));
  return Math.hypot(at.x-a.x-k*x,at.y-a.y-k*y);
}

/** Keep the copy beside the route. Only the luminous thread crosses the mover's path. */
export function orbit(source:Point, from:Point, to:Point, control:boolean) {
  let start=source,end=source,score=Infinity;
  const edge=control ? 3.12 : 2.94;
  for (let i=0;i<20;i++) {
    const a=i*Math.PI/10;
    const shift=(v:number)=>Math.max(-edge,Math.min(edge,v));
    const offset=(v:Point)=>({x:shift(v.x+1.91*Math.cos(a)),y:shift(v.y+1.91*Math.sin(a))});
    const u=offset(control ? source : from), v=control ? u : offset(to);
    const clear=Math.min(distance(source,u,v),distance(from,u,v),distance(to,u,v),distance(u,from,to),distance(v,from,to));
    const cost=gap(u,source)+gap(u,from)*.34+gap(v,to)*.07-.25*Math.sin(a)
      +16*Math.max(0,(control ? 1.41 : 1.59)-clear);
    if (cost<score) {score=cost;start=u;end=v;}
  }
  return {start,end};
}

/** Find the free edge for the painting. A pawn about to be captured should remain in sight. */
export function gallery(points: Point[]) {
  let best={x:0,y:2.55,w:5.42}, loss=Infinity;
  for (const w of [5.42,4.1,3.1]) for (const edge of [1,-1]) for (const offset of [0,-1,1]) {
    const y=edge*(3.94-w*.255), x=offset*(3.98-w*.5);
    let cost=Math.abs(x)*.1+5.42-w;
    for (const at of points) {
      const dx=w*.5+.48-Math.abs(at.x-x),dy=w*.255+.6-Math.abs(at.y+.34-y);
      cost+=Math.max(0,Math.min(dx,dy))*6;
    }
    if (cost<loss) { loss=cost; best={x,y,w}; }
  }
  return best;
}

/** Hold the lender's portrait at its opening screen size when a strike fills the frame. */
export function frameEcho(at: Point, size: number, screen: ReturnType<Paint['frame']>, figures: Point[]) {
  const width=size/Math.max(1,screen.zoom);
  const fit=(v:number,c:number,span:number)=>{
    const extent=Math.max(0,span*.9-width*.64);
    return Math.max(c-extent,Math.min(c+extent,v));
  };
  const centre={x:fit(at.x,screen.x,screen.w),y:fit(at.y,screen.y,screen.h)};
  const clearance=Math.min(...figures.map(f=>gap(centre,f)));
  return {centre,width:Math.max(0,Math.min(width,(clearance-.48)*1.64))};
}

function thread(p: Paint, from: Point, to: Point, curve: number, start: number, end: number, control: boolean, amount: number, width: number, time: number) {
  if (end<=start || amount<=.004) return;
  const f=p.ink.air, color=control ? 0x41ffab : 0xd58aff;
  p.front.jet(from,to,curve,start,end,width,amount,control ? 1 : 0);
  let last=arc(from,to,curve,start);
  for (let i=1;i<=12;i++) {
    const at=arc(from,to,curve,lerp(start,end,i/12));
    f.streak(last.x,last.y,at.dx*(end-start)/8,at.dy*(end-start)/8,.021,color,amount*.87);
    last=at;
  }
  for (let i=0;i<29;i++) {
    const v=(i*.343+time*.00136)%1, a=arc(from,to,curve,lerp(start,end,v));
    const fall=Math.sin(v*Math.PI)*amount;
    const x=a.x+.14*Math.sin(i*14), y=a.y+.16*Math.cos(i*47);
    f.spot(x,y,width*.97,width*.97,color,.27*fall);
    f.streak(x,y,.035*a.dx,.035*a.dy,.017,control ? 0xfff4b8 : 0xffdeff,fall);
  }
}

/** Mimic carries a moonlit double. Control leaves the neighbour in command of a living braid. */
export function lend(p: Paint, loan: Loan | undefined, actor: PaperPieceHandle | undefined, move: Move, ms: number, impact?: number) {
  const contact=move.captures[0] ?? move.to;
  const control=move.power==='control', from=p.project(p.at(move.from)), to=p.project(p.at(contact));
  const foot=loan && p.scene.getPiece(loan.square)?.root.position;
  const source=foot ? p.project(p.point(foot.x,foot.y,foot.z)) : loan ? p.project(p.at(loan.square)) : from;
  const pos=actor?.root.position, at=pos ? p.project(p.point(pos.x,pos.y,pos.z)) : from;
  const t=impact==null ? 0 : ms-impact;
  const rise=ramp(ms/124), fade=1-ramp((ms-245)/202), gleam=rise*fade;
  const light=rise*(1-ramp((t-30)/369));
  const f=p.ink.air, floor=p.ink.floor;
  const colour=control ? 0x51ffab : 0xbe58ff;
  const origin=squareToWorld(loan?.square ?? move.from,p.scene.flipped);
  const end=squareToWorld(contact,p.scene.flipped);
  const moveAt={x:at.x,y:at.y+.35}, gift={x:source.x,y:source.y+.39};
  p.focus.show(gift,moveAt,to,light*.83);
  floor.tile(origin.x,origin.z).spot(0,0,1.34,1.26,colour,light);
  floor.tile(end.x,end.z).spot(0,0,1.13,1.1,colour,ramp((ms-343)/200)*light*.43);
  if (pos) floor.tile(pos.x,pos.z).spot(0,0,1.42,1.39,colour,ramp((ms-210)/162)*light*.64);

  const {x,y,w}=gallery([source,from,to]), h=w*.494;
  p.mural.show(p.get(painting(control ? 'Control' : 'Mimic')),x,y,w,h,.04+.96*rise,0,gleam,false);
  const motif={x:x+(control ? -.156 : .233)*w,y:y+(control ? .206 : .361)*h};
  const cross=(gift.x-motif.x)*(from.y-motif.y)-(gift.y-motif.y)*(from.x-motif.x);
  const bent=-(Math.sign(cross)||1)*.91;
  thread(p,motif,gift,bent,ramp((ms-197)/127),ramp((ms-63)/153),control,gleam,.32,ms);
  if (!loan) return;
  const open=ramp((ms-164)/153), hand=ramp((ms-303)/230);
  const scale=control ? 1.67 : 1.94;
  const shrink=1-ramp(t/260);
  const size=scale*open*(.61+.39*shrink);
  const away=Math.sign(source.x-from.x) || Math.sign(from.x-to.x) || 1;
  const {start, end:finish}=loan.orbit ??= orbit(gift,{x:from.x,y:from.y+.32},{x:to.x,y:to.y+.32},control);
  const carry=hand*clamp(gap(from,at)/(gap(from,to)||1));
  const path={x:lerp(start.x,finish.x,carry),y:lerp(start.y,finish.y,carry)};
  const {centre,width}=frameEcho(path,size,p.frame(),[moveAt,gift,{x:to.x,y:to.y+.32}]);
  const shade=open*shrink, figureArt=p.get(loan.portrait);
  // The image rises off its owner's stone, while both standing figures keep their original colours.
  const anchor=centre;
  const contract=ramp(t/205);
  thread(p,gift,anchor,-.17*away,contract,open,control,shade,.315,ms);
  thread(p,anchor,moveAt,away*.35,contract,ramp((ms-245)/(control ? 155 : 221)),control,shade,.32,ms);
  if (control) {
    const pull={x:moveAt.x-.24*away,y:moveAt.y+.06};
    thread(p,anchor,pull,-away*.15,contract,ramp((ms-271)/145),true,.87*shade,.172,ms);
  }
  if (shade) {
    f.spot(centre.x,centre.y,width,width,colour,.66*shade);
    p.front.print(control ? 3 : 2,centre.x,centre.y,width*1.44,width*1.44,0,shade);
    if (figureArt) {
      const image=figureArt.image as HTMLImageElement;
      const ratio=image.width/image.height, height=width/Math.max(1,ratio);
      p.echo.start(figureArt);
      p.echo.print(-1,centre.x,centre.y+.04*height,height*ratio,height,0,shade*(control ? .98 : .84));
    }
  }
  for (let i=0;i<28;i++) {
    const a=i*2.4+ms*.0016, u=(i*.347+ms*.00143)%1;
    const r=width*(.5+.29*u), dx=Math.cos(a), dy=Math.sin(a);
    const alpha=shade*4*u*(1-u);
    f.streak(centre.x+dx*r,centre.y+dy*r,.14*dx,.14*dy,.021,colour,alpha);
  }
  if (impact!=null) {
    const u=clamp(t/493),k=1-(1-u)**3, a=1-ramp(u);
    for (let i=0;i<18;i++) {
      const angle=i*2.4, dx=Math.cos(angle),dy=Math.sin(angle), r=k*(.78+.62*Math.cos(i*73)**2);
      f.streak(to.x+dx*r,to.y+.12+dy*r,dx*.28,dy*.28,.043,colour,a);
    }
  }
}
