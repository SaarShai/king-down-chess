import { Vector2, Vector3 } from 'three';
import type { PaperPieceHandle } from '../types';
import type { PaperVfxEnv, PaperVfxInstance } from './PaperVfx';
import type { Brush } from './StrikeInk';

const clamp = (t: number) => Math.max(0,Math.min(1,t));
const smooth = (t: number) => { const k = clamp(t); return k*k*(3-2*k); };

/** A teaching board can aim its own shot. The same release beat drives pose, sound and flight. */
export const flightGuides = new WeakMap<HTMLCanvasElement, { duration: number;
  trace(air: Brush, hand: Vector2, tip: Vector2, ms: number, flight: number, draw: number): {x: number; y: number; angle: number};
}>();

/** Normal clock. Borrow draw time for a longer shot, without moving its impact beat. */
export function flightMs(from: number, to: number, canvas?: HTMLCanvasElement): number {
  return (canvas && flightGuides.get(canvas)?.duration) ?? Math.min(232, 132 + 26*Math.hypot((to&7)-(from&7), (to>>3)-(from>>3)));
}

/** Only carry the target past its square if another soldier or the rim won't catch it. */
export function clearBehind(board: ArrayLike<number>, from: number, to: number): boolean {
  const x = (to&7)+Math.sign((to&7)-(from&7));
  const y = (to>>3)+Math.sign((to>>3)-(from>>3));
  return x>=0 && x<8 && y>=0 && y<8 && !board[y*8+x];
}

function feather(air: Brush, x: number, y: number, u: number, v: number, alpha: number, lodged: boolean): void {
  const w = .023;
  // A straight spine, dark on one side, the upper edge catching light from the right.
  const a = x-u, b = y-v;
  air.quad(a+v*w,b-u*w,a-v*w,b+u*w,x-v*w,y+u*w,x+v*w,y-u*w,0x1c1423,alpha);
  air.quad(a+v*.007,b-u*.007,a-v*.013,b+u*.013,x-v*.013,y+u*.013,x+v*.007,y-u*.007,0xe6ceb1,alpha);
  for (const sign of [-1,1]) {
    const s = sign*.083;
    if (!lodged) {
      air.quad(x,y,x-u*.24+v*s,y-v*.24-u*s,x-u*.19,y-v*.19,x,y,0x172329,alpha);
      air.quad(x,y,x-u*.213+v*s*.72,y-v*.213-u*s*.72,x-u*.166,y-v*.166,x,y,sign>0 ? 0xb2fff5 : 0x52c6ba,alpha);
    }
    const cx = a-u*.05+v*s, cy = b-v*.05-u*s;
    air.quad(a,b,cx,cy,cx+.19*u,cy+.19*v,a+.28*u,b+.28*v,0x14242c,alpha);
    const fx = a-u*.018+v*s*.83, fy = b-v*.018-u*s*.83;
    air.quad(a+.043*u,b+.043*v,fx,fy,fx+.128*u,fy+.128*v,a+.24*u,b+.24*v,sign>0 ? 0x148473 : 0x22c995,alpha);
    for (let j=0;j<3;j++) {
      const k = .105+j*.041;
      air.streak(a+u*k,b+v*k,v*s*.72-u*.092,-u*s*.72-v*.092,.009,0xe8f8cc,alpha,.86);
    }
  }
  if (!lodged) air.streak(x-u*.24,y-v*.24,u*.24,v*.24,.016,0xfcffff,alpha);
}

/** Use the moving card face for the shaft, including the actual rock and the body folding over.
 * The card mesh is registered at the feet and its scale already includes the sprite's height correction. */
export class Arrow {
  private readonly hand = new Vector2();
  private readonly point = new Vector2();
  private readonly world = new Vector3();

  constructor(readonly flight: number) {}

  draw(env: PaperVfxEnv, inst: PaperVfxInstance, archer: PaperPieceHandle, ms: number, lead: number, dx: number, dy: number): void {
    if (ms >= 420) return;
    const { impact, foot, victimFoot } = inst.anchors;
    const { air, floor } = env.ink;
    air.at(impact.x,impact.y,impact.z);
    const flight = clamp(1 + ms/this.flight);
    const draw = smooth((ms+lead) / (lead-this.flight));
    const alpha = smooth((ms+lead)/90) * (1-smooth((ms-247)/100));
    const hit = inst.victim;
    const fall = smooth((ms-108)/244);
    const face = (piece: PaperPieceHandle, height: number, out: Vector2) => {
      const scale = piece.cardMesh.parent?.scale.y || 1;
      this.world.set(0,piece.height*height/scale,0);
      return air.project(env.layer.worldToLocal(piece.cardMesh.localToWorld(this.world)),out);
    };
    const hand = face(archer,.59,this.hand);
    const tip = hit && ms>=0 ? face(hit,.51-.36*fall,this.point) : this.point.set(0,0);
    // The arrow leaves the hand on the outside of the cheek, then rises across any intervening rank.
    const px = hand.x - dy*.43 + dx*(.77-.29*draw), py = hand.y + dx*.08 + dy*(.77-.29*draw);
    const ax = tip.x-px, ay = tip.y-py;
    const bend = (.34 + .22*Math.abs(dx)) * Math.min(1,Math.hypot(ax,ay));
    const curve = 4*bend*flight*(1-flight);
    const path = flightGuides.get(env.host.renderer.domElement)?.trace(air,hand,tip,ms,flight,draw);
    const x = path?.x ?? px+ax*flight - dy*curve, y = path?.y ?? py+ay*flight + Math.abs(dx)*curve;
    const flex = ms<0 ? 0 : (.21*Math.sin(ms*.114)*Math.exp(-ms/85) - .54*fall)*(dx<0 ? -1 : 1);
    const slope = 4*bend*(1-2*flight);
    const angle = (path?.angle ?? Math.atan2(ay + Math.abs(dx)*slope, ax - dy*slope)) + flex;
    const u = Math.cos(angle), v = Math.sin(angle);
    const glow = alpha * (1 - smooth(ms/115));
    // Green light skims the tiles below the shaft. The flight trail thins into two threads.
    floor.tile(foot.x+(victimFoot.x-foot.x)*flight,foot.z+(victimFoot.z-foot.z)*flight);
    floor.spot(0,.16,.85,.71,0x10e09c,glow*.55);
    air.spot(x,y,.37,.35,0x17f6ab,glow*.61);
    if (!path && flight && ms<65) {
      const trail = (1-smooth(ms/65))*smooth(flight*4);
      let lx = px, ly = py;
      for (let i=1;i<=14;i++) {
        const t = i*flight/14, h = 4*bend*t*(1-t);
        const bx = px+ax*t-dy*h, by = py+ay*t+Math.abs(dx)*h;
        const wide = .056*(1-.7*t);
        air.quad(lx+dy*wide,ly-dx*wide,bx+dy*wide,by-dx*wide,bx-dy*wide,by+dx*wide,lx-dy*wide,ly+dx*wide,0x3cfdc3,trail*.55*i/14,0);
        air.spot(bx,by,.23,.2,0x19e68b,trail*.22*i/14);
        lx=bx; ly=by;
      }
    }
    if (!flight) {
      const bow = draw*alpha*(1-smooth((ms+this.flight+45)/45));
      for (const side of [-1,1]) {
        const mx = x-u*.49+v*.42*side, my = y-v*.49-u*.42*side;
        air.streak(mx,my,x-u-mx,y-v-my,.011,0xefffd8,bow);
        air.streak(mx,my,x-u*.21-mx,y-v*.21-my,.032,0x1c2230,bow,1);
        air.streak(mx,my,x-u*.21-mx,y-v*.21-my,.013,0x72fbcb,bow);
      }
    }
    const length = ms < 0 ? 1 : .82 - .16*fall;
    feather(air,x,y,u*length,v*length,alpha,ms>=0);
  }
}
