import type { Vector3 } from 'three';
import { BOARD_Y, TILE_SIZE } from '../types';
import { SHATTER_MS } from './Fragments';
import type { Brush, StrikeInk } from './StrikeInk';

const clamp = (t: number) => Math.min(1,Math.max(0,t));
const smooth = (t: number) => { const s = clamp(t); return s*s*(3-2*s); };
export const COOL_MS = SHATTER_MS+725;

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

// The light source moves with the blow. Broken horizontal highlights
// extend towards the viewer, separated at the seams between tiles.
function sheen(floor: Brush, x: number, y: number, ms: number, tint: typeof metal, strength: number) {
  const u = clamp((ms-SHATTER_MS)/237), a = flare(ms)*strength;
  if (a<.002) return;
  floor.reflection(x,y,1.98,1.36,tint.heat,.66*a);
  floor.reflection(x,y,.84,.46,tint.edge,.61*a);
  floor.reflection(x,y-.44,.41,1.18,tint.heat,.37*a);
  for (const p of grain) {
    const row = y+.13-p.y*1.61;
    const col = x + p.x*(.46+.56*p.y);
    if (Math.abs(row)>3.95 || Math.abs(col)>3.94) continue;
    const k = (.69+.31*Math.sin(p.phase+6*u))*(1-.87*p.y);
    const reach = Math.min(.478-Math.abs(col-Math.round(col)),.086+.39*k);
    if (reach>.028) floor.spot(col,row,reach,.014+.03*k,tint.edge,a*k);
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
      const vx = dx*p.x-dy*p.y, vy = dy*p.x+dx*p.y;
      const f = clamp(t/p.flight), slide = clamp(land/156);
      const run = p.range*(.16+.84*(1-(1-f)**2)+.11*slide*(2-slide));
      const x = this.x+vx*run, y = this.y+vy*run;
      const margin = 3.98-Math.max(Math.abs(x),Math.abs(y));
      if (margin<=0) continue;
      const h = emberHeight(land,p.flight,p.lift);
      const strike = 1-smooth(Math.abs(land)/46);
      const cooling = 1-clamp(land/p.cooling);
      const heat = smooth(t/42)*clamp(margin*5)*cooling*(.71+.29*cooling);
      const light = heat*(1-.55*f+.74*strike);
      const radius = p.bloom*(1+.59*strike)*(.48+.52*cooling);
      // Each spark has a matching pool on the tile. Close it up and
      // brighten the hot bevel for one sharp flash at the first bounce.
      const near = clamp(1-h*2.4)*light;
      if (near>.007) {
        floor.reflection(x,y,.28+strike*.14,.17+strike*.1,this.light.heat,near*.72);
        floor.reflection(x,y-.066,.14,.044,this.light.edge,near);
        if (strike>.12) floor.streak(x-vx*.11,y-vy*.11,.24*vx,.24*vy,.017,0xffebad,near*strike);
      }
      air.at(x*TILE_SIZE,BOARD_Y+h*TILE_SIZE,-y*TILE_SIZE);
      air.spot(0,0,5*radius,4*radius,this.light.heat,.55*light);
      air.spot(0,0,1.47*radius,1.3*radius,this.light.edge,light,0,1.4);
      const u = .16*(1-f)+.034, v = .134*f*(1-slide);
      air.streak(-vx*u,-vy*u+v,vx*u,vy*u-v,.52*radius,0xfff7c7,light);
    }
  }
}
