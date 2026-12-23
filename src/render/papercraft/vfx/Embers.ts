import type { Vector3 } from 'three';
import { BOARD_Y, TILE_SIZE } from '../types';
import { SHATTER_MS } from './Fragments';
import { glance, RESTITUTION, RIM } from './PlateFlight';
import type { Brush, StrikeInk } from './StrikeInk';

const clamp = (t: number) => Math.min(1,Math.max(0,t));
const smooth = (t: number) => { const s = clamp(t); return s*s*(3-2*s); };

/** The hot second reflection is the armour opening. The initial blow has
 * already faded from the stone before this reaches its peak. */
export function flare(ms: number) {
  const age = ms-SHATTER_MS;
  return smooth((age+24)/72)*(1-smooth((age-51)/221));
}

const metal = { heat:0xff4606, edge:0xffac39, tint:'#ff8328' };
const frost = { heat:0x3365ed, edge:0x62dfff, tint:'#48bfff' };
const crimson = { heat:0xf11a11, edge:0xff6c1e, tint:'#ff4120' };
export function temper(attack: string) {
  if (attack==='queen-sweep') return frost;
  if (attack==='beast-maul-3' || attack==='king-strike') return crimson;
  if (attack==='paper-shot' || attack==='knight-impact' || attack==='paladin-lance') return metal;
  return undefined;
}

const rand = (i: number) => { const n = 43758.5453*Math.sin(i*21.77+.13); return n-Math.floor(n); };
const sparks = Array.from({length:28},(_,i)=>{
  const a = (rand(i)-.5)*(i%4 ? 2.68 : 6.23);
  const slow = rand(90+i);
  return { x:Math.cos(a), y:Math.sin(a), delay:rand(46+i)*53,
    flight:164+slow*203, range:.56+rand(177+i)*1.58,
    bloom:.021+rand(218+i)**3*.046, lift:.26+slow*.48, cooling:152+rand(290+i)*149 };
});
export const COOL_MS = SHATTER_MS+Math.max(...sparks.map(p => p.delay+p.flight+p.cooling));

// The first arc starts at the split. The far edge skips once and loses
// most of its energy. Negative and positive times are relative to landing.
export function emberHeight(age: number, flight: number, lift: number) {
  if (age<0) {
    const k = clamp(1+age/flight);
    return (1-k)*(.34+4*lift*k);
  }
  const rebound = clamp(age/(flight*.37));
  return .48*lift*rebound*(1-rebound);
}

const grain = Array.from({length:27},(_,i)=>({
  x:rand(i+338)-.5, y:rand(i+424), phase:rand(i+540)*6.28,
}));

// A tile centre is a half-integer. Keep the sharp flecks off the dark grout.
const room = (v: number) => Math.abs(v-Math.round(v))-.021;

// The light source moves with the blow. A broad, dim red halo catches the
// neighbours. Only the stone directly below the split reflects yellow.
function sheen(floor: Brush, x: number, y: number, ms: number, tint: typeof metal, strength: number) {
  const u = clamp((ms-SHATTER_MS)/237), a = flare(ms)*strength;
  if (a<.002) return;
  floor.reflection(x,y,1.81,1.15,tint.heat,.57*a);
  floor.reflection(x,y,.53,.32,tint.edge,.64*a);
  floor.reflection(x,y-.28,.29,.86,tint.heat,.33*a);
  for (const p of grain) {
    const row = y+.11-p.y*1.18;
    const col = x + p.x*(.38+.39*p.y);
    if (Math.abs(row)>3.95 || Math.abs(col)>3.94) continue;
    const k = (.69+.31*Math.sin(p.phase+6*u))*(1-.87*p.y);
    const reach = Math.min(room(col),.064+.31*k);
    const width = Math.min(room(row),.011+.026*k);
    if (reach>.028 && width>.008) floor.spot(col,row,reach,width,tint.edge,a*k);
  }
}

/** The strike clock also owns the tail. A skip drops it with the two ink
 * buffers. No emitter, added draw call, texture or independent timer. */
export class Embers {
  private x?: number;
  private y = 0;
  constructor(readonly light: typeof metal, private readonly count: number) {}

  draw(ink: StrikeInk, at: Vector3, ms: number, dx: number, dy: number) {
    if (ms<SHATTER_MS-24 || ms>=COOL_MS) return;
    const { floor,air } = ink;
    const age = ms-SHATTER_MS, power = this.count/sparks.length;
    if (this.x==null || age<0) {
      this.x = Math.max(-3.73,Math.min(3.73,at.x/TILE_SIZE));
      this.y = Math.max(-3.73,Math.min(3.73,-at.z/TILE_SIZE));
    }
    const stride = .17+smooth((age+24)/240)*.54;
    sheen(floor,this.x+dx*stride,this.y+dy*stride+.13,ms,this.light,power);
    if (age<0) return;
    floor.tile(0,0);
    for (let i=0;i<this.count;i++) {
      const p = sparks[i], t = age-p.delay, land = t-p.flight;
      if (t<=0 || land>=p.cooling) continue;
      let vx = dx*p.x-dy*p.y, vy = dy*p.x+dx*p.y;
      const f = clamp(t/p.flight), slide = clamp(land/156);
      const run = p.range*(.16+.84*(1-(1-f)**2)+.11*slide*(2-slide));
      let x = this.x+vx*run, y = this.y+vy*run;
      // High sparks clear the rim. The low ones turn with their trails.
      if (p.lift<.5) {
        if (Math.abs(x)>RIM) { x = glance(x); vx *= -RESTITUTION; }
        if (Math.abs(y)>RIM) { y = glance(y); vy *= -RESTITUTION; }
      }
      const margin = 3.98-Math.max(Math.abs(x),Math.abs(y));
      if (margin<=0) continue;
      const h = emberHeight(land,p.flight,p.lift);
      const strike = 1-smooth(Math.abs(land)/36);
      const cooling = 1-clamp(land/p.cooling);
      const heat = smooth(t/42)*clamp(margin*5)*cooling*(.71+.29*cooling);
      const light = heat*(1-.55*f+.65*strike);
      const radius = p.bloom*(1+.25*strike)*(.48+.52*cooling);
      // Each spark has a matching pool on the tile. Close it up and
      // brighten the hot bevel for one sharp flash at the first bounce.
      const near = clamp(1-h*2.4)*light*(.54+6.6*p.bloom);
      if (near>.007) {
        floor.reflection(x,y,.12+radius*2.6,.09+radius*1.7,this.light.heat,near*.72);
        floor.reflection(x,y-.047,.065+radius,.033,this.light.edge,near);
        if (strike>.12 && margin>.14) floor.streak(x-vx*.11,y-vy*.11,.24*vx,.24*vy,.017,0xffebad,near*strike);
      }
      air.at(x*TILE_SIZE,BOARD_Y+h*TILE_SIZE,-y*TILE_SIZE);
      air.spot(0,0,5*radius,4*radius,this.light.heat,.55*light);
      air.spot(0,0,1.47*radius,1.3*radius,this.light.edge,light,0,1.4);
      // Draw the trail down the arc, then along the tile. A standing
      // vertical tail after the bounce would look like a lit square.
      const u = (.16*(1-f)+.072*p.range)*(1-slide);
      const v = .16*p.lift*(2*f-1)*(1-smooth((land+45)/53));
      air.streak(-vx*u,-vy*u+v,vx*u,vy*u-v,.52*radius,0xfff7c7,light);
    }
  }
}
