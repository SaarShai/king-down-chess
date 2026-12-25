import type { Vector3 } from 'three';
import { colorOf, typeOf, R } from '../../../rules/engine';
import { COLLAPSE_MS } from '../MomentSheets';
import { BOARD_Y, TILE_SIZE } from '../types';
import { GROUND, REBOUND, RIM, glance, plates, scraps } from './PlateFlight';
import type { Brush, StrikeInk } from './StrikeInk';

const clamp = (t: number) => Math.max(0,Math.min(t,1));
export const SHATTER_MS = COLLAPSE_MS*.49;
/** The leading plate touching the tile sets the start of the clatter. */
export const CLATTER_MS = SHATTER_MS + plates[0].landing;
const LAST_SCRAP_MS = Math.max(...scraps.map(p => p.lag+p.life));

/** Start at the fold, rebound once at the stone and lie flat for the fade. */
export function paperHeight(t: number, height: number) {
  if (t < GROUND) {
    const k = clamp(t/GROUND);
    return (1-k)*(height+1.62*k);
  }
  const bounce = clamp((t-GROUND)/REBOUND);
  return .29*bounce*(1-bounce);
}

// Three folds make a curved, banded plate. The bend comes into silhouette
// when it turns edge-on. Stone chips show the unpolished face instead.
function plate(air: Brush, a: number, r: number, spin: number, flat: number, alpha: number,
               dark: boolean, stone: boolean, light: number, taper: number) {
  const cs = Math.cos(a)*r, sn = Math.sin(a)*r;
  const pitch = Math.cos(spin), turn = Math.sin(spin);
  const w = (.52+.24*taper)*(pitch*(1-flat)+flat);
  const up = 1-.54*flat;
  const x = (u: number, v: number) => u*cs-sn*(v*w-.37*(1-Math.abs(v))*turn);
  const y = (u: number, v: number) => (u*sn+cs*(v*w-.37*(1-Math.abs(v))*turn))*up;
  const broken = (v: number) => 1-(v>0 ? .24 : .83)*Math.abs(v)+taper*v*.4;
  const band = (s: number, t: number, color: number) => {
    const b = broken(s), c = broken(t);
    const a = -.82-.23*s, d = -.82-.23*t;
    air.quad(x(a,s),y(a,s), x(b,s),y(b,s), x(c,t),y(c,t), x(d,t),y(d,t),color,alpha);
  };
  const black = dark ? 0x110f20 : 0x734026;
  const face = dark ? 0x43415a : 0xffebc1;
  const shade = dark ? 0x231d34 : 0xbc8d64;
  band(-1,0,black);
  band(0,1,pitch>0 ? shade : black);
  band(-.82,-.05,pitch>0 ? face : shade);
  band(.08,.72,pitch>0 ? 0x726977 : face);
  if (!stone) {
    band(.68,.83,0xd2954d);
    band(.82,.9,0xffdfa3);
    air.spot(x(-.62,.46),y(-.62,.46),r*.115,r*.115,0xffdf8d,alpha,.88,1);
    // The curled edge catches the fire as it turns out of the shadow.
    const glint = alpha*(1-flat)*pitch**4;
    const span = broken(.83)+.82;
    air.streak(x(-.82,.83),y(-.82,.83),span*cs,span*sn*up,.024,0xffe8a8,glint);
    air.spot(x(.4,.83),y(.4,.83),r*.98,r*.72,0xff9324,.72*glint);
  }
  air.streak(x(-.82,0),y(-.82,0),1.82*cs,1.82*sn*up,.011,light,alpha*(.4+.6*Math.abs(turn)));
}

/** When a card breaks, carry the two faces of the printed paper out of the
 * silhouette. Keep the shadows on the board as the creases catch the light. */
export function fragments({air,floor}: StrikeInk, at: Vector3, ms: number, code: number,
                          dx: number, dy: number, light: number) {
  const age = ms-SHATTER_MS;
  if (age<0 || age>LAST_SCRAP_MS) return;
  const dark = !!colorOf(code), stone = typeOf(code)===R;
  const col = at.x/TILE_SIZE, row = -at.z/TILE_SIZE;
  floor.tile(at.x,at.z);
  for (let i=0;i<scraps.length;i++) {
    const p = scraps[i], broad = p.broad;
    const t = (age-p.lag)/p.life;
    if (t<=0 || t>=1) continue;
    const out = 1-(1-t)**2;
    const h = paperHeight(t,p.height);
    // Leave room for the airborne arc over the bevel. The plate comes
    // back inside the lip as it drops, clear of the defender's face.
    const lip = RIM+.53*h;
    const x = glance(col+p.x*(.22+p.range*out)+dx*.53*out,lip)-col;
    const z = glance(row+p.y*(.11+p.range*.64*out)+dy*.51*out,lip)-row;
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
    if (broad) {
      const length = (.046+p.length*1.22)*(1-.28*flat);
      plate(air,angle,length,angle*1.87,flat,alpha,dark,stone,light,p.y);
      floor.spot(x,z,.33,.16,0x0b0c23,alpha*(.35+.48*flat),1);
      const bounce = clamp(1-Math.abs(t-GROUND)/.09);
      floor.spot(x,z,.39,.26,light,alpha*bounce*.65);
      continue;
    }
    air.quad(-u,-v,a,b,u,v,c,d,back,alpha);
    air.quad(-u,-v,a,b,u,v,-u*.31,-v*.31,front,alpha);
    air.streak(-u,-v,u*2,v*2,.011,i%3 ? 0xffc778 : light,alpha*(.46+heat));
    air.spot(a,b,.2,.16,light,alpha*heat*.56);
    floor.spot(x,z,.17,.065,0x110d20,alpha*(.23+.41*flat),1);
    if (flat>0 && t<.76) floor.streak(x-u,z-v,2*u,2*v,.015,light,alpha*flat);
  }
}
