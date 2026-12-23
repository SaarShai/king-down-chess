import type { Vector3 } from 'three';
import { colorOf } from '../../../rules/engine';
import { COLLAPSE_MS } from '../MomentSheets';
import { BOARD_Y, TILE_SIZE } from '../types';
import type { StrikeInk } from './StrikeInk';

const clamp = (t: number) => Math.max(0,Math.min(t,1));
const seed = (n: number) => {
  const a = Math.sin(n*23.06+17)*7447.62;
  return a-Math.floor(a);
};
const scraps = Array.from({length:22},(_,i) => ({
  x: Math.cos(2.4*i), y: Math.sin(2.4*i), lag: seed(i)*52, length: .07+seed(i+27)*.104,
  height: .17+seed(i+52)*.79, life: 258+seed(i+83)*91, spin: 8.5*(seed(i+108)-.5),
  range: .48+seed(i+131)*.77,
}));

/** Start at the fold, rebound once at the stone and lie flat for the fade. */
export function paperHeight(t: number, height: number) {
  if (t < .67) {
    const k = clamp(t/.67);
    return (1-k)*(height+1.62*k);
  }
  const bounce = clamp((t-.67)/.21);
  return .29*bounce*(1-bounce);
}

/** When a card breaks, carry the two faces of the printed paper out of the
 * silhouette. Keep the shadows on the board as the creases catch the light. */
export function fragments({air,floor}: StrikeInk, at: Vector3, ms: number, code: number,
                          dx: number, dy: number, light: number) {
  const age = ms-COLLAPSE_MS*.49;
  if (age<0 || age>410) return;
  const dark = colorOf(code);
  floor.tile(at.x,at.z);
  for (let i=0;i<scraps.length;i++) {
    const p = scraps[i], t = (age-p.lag)/p.life;
    if (t<=0 || t>=1) continue;
    const out = 1-(1-t)**2;
    const h = paperHeight(t,p.height);
    const x = p.x*(.22+p.range*out)+dx*.53*out, z = p.y*(.11+p.range*.64*out)+dy*.51*out;
    const alpha = clamp(6*t)*clamp((1-t)*4);
    const flat = clamp((t-.52)*3.1);
    const reach = p.length*(1-.44*flat);
    const angle = p.spin*(1+out*2.8);
    const spread = Math.cos(angle*1.87);
    const u = reach*Math.cos(angle), v = reach*Math.sin(angle)*(1-.73*flat);
    const w = (i%4 ? .55 : .78)*spread;
    const front = spread>0 ? dark ? 0x343344 : 0xffecc5 : 0xc87c44;
    const back = dark ? 0x17142b : 0x9a6239;
    const heat = (1-t)**3;
    const a = .32*u-w*v, b = .32*v+w*u;
    const c = -.61*u+w*v, d = -.61*v-w*u;
    air.at(at.x+TILE_SIZE*x,BOARD_Y+TILE_SIZE*h,at.z-TILE_SIZE*z);
    air.quad(-u,-v,a,b,u,v,c,d,back,alpha);
    air.quad(-u,-v,a,b,u,v,-u*.31,-v*.31,front,alpha);
    air.streak(-u,-v,u*2,v*2,.011,i%3 ? 0xffc778 : light,alpha*(.46+heat));
    air.spot(a,b,.2,.16,light,alpha*heat*.56);
    floor.spot(x,z,.17,.065,0x110d20,alpha*(.23+.41*flat),1);
    if (flat>0 && t<.76) floor.streak(x-u,z-v,2*u,2*v,.015,light,alpha*flat);
  }
}
