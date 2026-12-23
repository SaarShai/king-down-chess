import { Vector2, Vector3 } from 'three';
import type { RuntimeBank } from '../../painted/character-runtime.mjs';
import { isMomentBank } from '../MomentSheets';
import { TILE_SIZE, type PaperPieceHandle } from '../types';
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

/** Step around the soldier under the shot. Use the open side on either
 * orientation, and shorten the step if both shoulders are crowded. */
export function drawStep(from: number, dy: number, flipped: boolean, pieces: Iterable<{square:number}>) {
  if (!dy) return 0;
  const file = flipped ? 7-(from&7) : from&7;
  let left = file>0, right = file<7;
  const step = flipped ? -1 : 1;
  for (const p of pieces) {
    if (p.square===from-step) left = false;
    if (p.square===from+step) right = false;
  }
  const preferred = dy>0 ? -1 : 1;
  const side = file===0 ? 1 : file===7 ? -1 : left===right ? preferred : left ? -1 : 1;
  return side*Math.abs(dy)*(left || right ? .438 : .235);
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

// A bow of green light opens from the two carved limbs. The string snaps back
// as the bolt clears the stock, then its last glint stays at the launching hand.
function spring(air: Brush, hand: Vector2, u: number, v: number, draw: number, since: number, alpha: number): void {
  const snap = smooth(since/52);
  const shine = alpha * (1-smooth((since-45)/254));
  const bend = .13 + .23*draw - .25*snap;
  const rise = .71 + .29*draw;
  const nock = -.28 - .28*draw + .62*snap;
  for (const side of [-1,1]) {
    let x = hand.x, y = hand.y;
    for (let j=1;j<=9;j++) {
      const t = j/9, a = t*(.09 - bend*t) + .035*smooth((t-.88)/.12);
      const b = side * .56*t*rise;
      const bx = hand.x + u*a - v*b, by = hand.y + v*a + u*b;
      const w = .022 + Math.sin(t*Math.PI)*.016;
      air.quad(x-u*w,y-v*w,bx-u*w,by-v*w,bx+u*w,by+v*w,x+u*w,y+v*w,0x113035,shine);
      air.quad(x,y,bx,by,bx+u*w*.7,by+v*w*.7,x+u*w*.7,y+v*w*.7,0xc6ffdd,shine);
      if (j%2) air.spot(bx,by,.154,.154,0x02ffaa,shine*.39);
      x=bx; y=by;
    }
    air.streak(x,y,hand.x+u*nock-x,hand.y+v*nock-y,.012,0xdeffdc,shine);
    air.spot(x,y,.082,.082,0xfcffd6,shine);
  }
  air.spot(hand.x,hand.y,.42,.4,0x16eeb1,shine*(.25+.56*snap));
}

/** Trace the shot from the same hand as its shaft. Use a shallow rise across a rank.
 * On a file, the line seen at contact points directly back to the shooter. */
export function arrowPath(hand: Vector2, tip: Vector2, flight: number, draw: number) {
  const dx = tip.x-hand.x, dy = tip.y-hand.y, distance = Math.hypot(dx,dy) || 1;
  const lift = .167*(dx/distance)**2;
  const end = flight + (1-flight)*Math.min(.46,(.44-.24*draw)/distance);
  const x = hand.x + dx*end;
  const y = hand.y + dy*end + 4*lift*end*(1-end);
  return { x, y, end, lift, angle:Math.atan2(y-hand.y,x-hand.x) };
}

// Two narrow wakes unwind in opposite directions, following the same parabola
// through the shoulders. No extra mesh, material, image or animation clock.
function slipstream(air: Brush, hand: Vector2, tip: Vector2, path: ReturnType<typeof arrowPath>, ms: number, flight: number): void {
  const strength = (1-smooth((ms-37)/160))*smooth(flight*5);
  if (!strength) return;
  const dx = tip.x-hand.x, dy = tip.y-hand.y;
  const dist = Math.hypot(dx,dy) || 1, u = dx/dist, v = dy/dist;
  const width = .11 + .061*smooth(ms/160);
  for (const side of [0,-1,1]) {
    let x = hand.x, y = hand.y;
    for (let i=1;i<=18;i++) {
      const t = path.end*i/18, k = Math.sin(Math.PI*t);
      const wind = side*width*k*Math.sin(t*6.2-ms*.014);
      const bx = hand.x+t*dx-v*wind, by = hand.y+t*dy+4*path.lift*t*(1-t)+u*wind;
      const w = (side ? .011 : .029)*(.22+.78*k), h = strength*(.37+.63*k);
      air.quad(x+v*w,y-u*w,bx+v*w,by-u*w,bx-v*w,by+u*w,x-v*w,y+u*w,side ? 0x91f7ca : 0x15e5bc, h*(side ? .63 : .86),.54);
      if (!side) air.spot(bx,by,.29,.22,0x00ce8d,h*.21);
      else if (!((i+side*2)%5)) air.streak(bx,by,u*.11-v*wind,v*.11+u*wind,.016,0xfffec5,h);
      x=bx; y=by;
    }
  }
}

/** Distance to the inside of the frame in the direction of a reflected streak. */
export function echoRoom(x: number, y: number, dx: number, dy: number) {
  return Math.max(0,Math.min(dx ? (3.91 - Math.sign(dx)*x)/Math.abs(dx) : Infinity,
                           dy ? (3.91 - Math.sign(dy)*y)/Math.abs(dy) : Infinity));
}

// The warm core of the flash reflects toward the viewer. Break up the
// highlight on the stone so the tile under the target still reads as slate.
export function glimmer(floor: Brush, foot: Vector3, ms: number) {
  if (ms<0 || ms>=356) return;
  const t = ms/356, strength = (1-t)**1.6;
  const room = Math.min(1.55,3.93-foot.z/TILE_SIZE);
  floor.spot(0,.19,1.88,1.72,0x008570,strength*.67);
  floor.spot(0,.05,.65,.86,0x22f5ce,strength*.54);
  floor.spot(0,-.32,.34,1.12,0xff8925,strength*.54);
  for (let i=0;i<22;i++) {
    const d = i/22, y = -.01-room*d;
    const pulse = .53+.46*Math.sin(2.1*i-6.3*t);
    const x = (.07+.3*d)*Math.cos(i*23.77);
    const w = (.16+.16*pulse)*(1-.4*d);
    if (Math.abs(x+foot.x/TILE_SIZE)+w>3.98) continue;
    floor.spot(x,y,w,.022+pulse*.013,i%4===1 ? 0xb6fffa : 0xffbc54,strength*pulse*(1-d));
  }
}

// A few broad reflections open behind the target like the vanes of the
// arrow. Narrow filings flash inside them, skate across a tile and go dark.
const filings = Array.from({length:49},(_,i)=>{
  const a = .85*Math.sin(2.4*i+.34) * (.32+.68*Math.abs(Math.sin(i*8.91)));
  return { u:Math.cos(a), v:Math.sin(a), size:.89+.48*Math.cos(14.57*i),
           life:184+131*Math.sin(31.27*i)**2, lag:70*Math.cos(i*21.71)**2 };
});
function through(floor: Brush, foot: Vector3, direction: number, ms: number) {
  if (ms>=315) return;
  const u=Math.cos(direction), v=Math.sin(direction);
  const x=foot.x/TILE_SIZE, y=Math.min(3.59,-foot.z/TILE_SIZE+.47);
  floor.tile(foot.x,-y*TILE_SIZE);
  for (let i=0;i<filings.length;i++) {
    const p=filings[i], wide=i<9;
    const t=(ms+49-p.lag)/p.life;
    if (t<=0 || t>=1) continue;
    const f=1-t, age=1-f*f*f, shine=smooth(t*6)*f**1.23;
    const dx=u*p.u-v*p.v, dy=v*p.u+u*p.v;
    const room=echoRoom(x,y,dx,dy);
    // A low angle sends the reflection farther along the file.
    const d=Math.min(room,.75+1.76*p.size)*(.23+.77*age);
    const w=wide ? .21*f : .011*p.size;
    const length=d*(wide ? .95 : .052+.28*f*f);
    const warm=i%5===1;
    floor.streak(dx*(d-length),dy*(d-length),dx*length,dy*length,w,
      wide ? 0x05b5bc : warm ? 0xffc557 : 0xccffe7,shine*(wide ? .29 : 1));
    const glow=Math.min(3.97-Math.max(Math.abs(x+dx*d),Math.abs(y+dy*d)),(wide ? .67 : .092)*p.size);
    if (glow>.05) floor.spot(dx*d,dy*d,glow,glow,warm ? 0xff6829 : 0x0be5b9,shine*(wide ? .4 : .73));
  }
}

/** Use the moving card face for the shaft, including the rock and the body folding over.
 * The card mesh is registered at the feet. The parent includes the height correction. */
export class Arrow {
  private readonly hand = new Vector2();
  private readonly point = new Vector2();
  private readonly world = new Vector3();
  bearing?: number;

  constructor(readonly flight: number, readonly step: number) {}

  draw(env: PaperVfxEnv, inst: PaperVfxInstance, archer: PaperPieceHandle & { currentBank?: RuntimeBank | null },
       ms: number, lead: number, dx: number): void {
    if (ms >= 360) return;
    const { impact, foot, victimFoot } = inst.anchors;
    const { air, floor } = env.ink;
    air.at(impact.x,impact.y,impact.z);
    const since = ms + this.flight, flight = clamp(since/this.flight);
    const draw = smooth((ms+lead)/(lead-this.flight));
    const alpha = smooth((ms+lead)/90)*(1-smooth((ms-247)/100));
    const hit = inst.victim as (PaperPieceHandle & { currentBank?: RuntimeBank | null }) | undefined;
    const fall = smooth((ms-108)/244);
    const face = (piece: PaperPieceHandle, height: number, out: Vector2, across = 0) => {
      const unit = piece.height/(piece.cardMesh.parent?.scale.y || 1);
      this.world.set(unit*across,unit*height,0);
      return air.project(env.layer.worldToLocal(piece.cardMesh.localToWorld(this.world)),out);
    };
    const guide = flightGuides.get(env.host.renderer.domElement);
    const bank = archer.currentBank;
    const socket = bank?.kind === 'attack' && bank.effectAnchors?.[ms+lead<144 ? 0 : 1]?.point;
    // The guided arc starts on the same painted hand as an ordinary shot.
    const hand = bank && socket
      ? face(archer,(bank.pivot[1]-socket[1])/bank.registrationHeightPx,this.hand,(socket[0]-bank.pivot[0])/bank.registrationHeightPx)
      : face(archer,guide ? .59 : .845,this.hand,guide ? 0 : -.318);
    // A still card recoils as one rigid panel. Only the painted sequence
    // lowers the chest within that panel when the knees give way.
    const chest = isMomentBank(hit?.currentBank) ? .52-.36*fall : .52;
    const tip = hit && ms>=0 ? face(hit,chest,this.point) : this.point.set(0,0);
    const line = arrowPath(hand,tip,flight,draw);
    const path = guide?.trace(air,hand,tip,ms,flight,draw) ?? line;
    if (ms<=0) this.bearing = path.angle;
    if (ms>=0 && !guide) through(floor,victimFoot,this.bearing ?? path.angle,ms);
    const flex = ms<0 ? 0 : (.108*Math.sin(ms*.114)*Math.exp(-ms/85) - .54*fall)*(dx<0 ? -1 : 1);
    const angle = path.angle + flex, u = Math.cos(angle), v = Math.sin(angle);
    const { x,y } = path;
    const glow = alpha*(1-smooth((ms+57)/78));
    floor.tile(foot.x+(victimFoot.x-foot.x)*flight,foot.z+(victimFoot.z-foot.z)*flight);
    floor.spot(this.step*(1-flight),.16,.95,.78,0x10e09c,glow*.39);
    floor.tile(foot.x,foot.z).spot(this.step,.04,.72,.5,0x13fbaf,(1-smooth(since/202))*alpha*.39);
    air.spot(x,y,.39,.37,0x17f6ab,glow*.66);
    if (!guide && flight) slipstream(air,hand,tip,line,ms,flight);
    if (since < 299) spring(air,hand,u,v,draw,since,alpha);
    const length = (ms < 0 ? .76 + .16*flight : .79 - .16*fall);
    feather(air,x,y,u*length,v*length,alpha,ms>=0);
    if (ms>=0 && ms<153) {
      const spark = 1-smooth(ms/153);
      air.spot(x,y,.45,.41,0xff9217,spark*.36);
      air.spot(x,y,.176,.154,0xffdb83,spark);
      air.streak(x-.51*v,y+.51*u,v*.88,-u*.88,.021,0xfff4ce,spark);
    }
  }
}
