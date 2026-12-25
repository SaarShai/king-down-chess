import type { Vector3 } from 'three';
import type { StrikeInk, Brush } from './StrikeInk';
import { TILE_SIZE } from '../types';

// Cold light follows the kicked-up card. One stream runs off the top edge of the silver
// cut, the second starts from the fold as it lands. The two have different weight.
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const random = (i: number) => {
  const a = Math.sin(i*4.36 + 1.11) * 5711.64;
  return a - Math.floor(a);
};
const spray = Array.from({ length: 108 }, (_, i) => {
  const spread = (random(i)-.5) * (i%5 ? 1.67 : 5.4);
  return {
    cos: Math.cos(spread), sin: Math.sin(spread),
    speed: .46 + random(i+109), size: .4 + .85*random(i+330),
    life: .26 + .31*random(i+207), wobble: random(i+443),
  };
});

function fold(air: Brush, x: number, y: number, a: number, w: number, alpha: number): void {
  const u = w*Math.cos(a), v = w*Math.sin(a);
  const h = Math.sin(2*a);
  const bx = x+u*.36+v*.46*h, by = y+v*.36-u*.46*h;
  const cx = x-u*.55-v*.4*h, cy = y-v*.55+u*.4*h;
  air.quad(x-u,y-v,bx,by,x+u,y+v,cx,cy,0x171533,alpha);
  air.quad(x-.91*u,y-.91*v,bx,by,x+.89*u,y+.89*v,x,y,h>0 ? 0xe2fbff : 0x6db4e6,alpha);
}

export function silverWake(ink: StrikeInk, tile: Vector3, body: Vector3, ms: number, dx: number, dy: number, side: number): void {
  const { air, floor } = ink;
  const t = ms/1000;
  const vx = (body.x-tile.x)/TILE_SIZE, vy = (tile.z-body.z)/TILE_SIZE;
  const arc = Math.sin(Math.PI*clamp(t/.32));
  const landing = clamp((t-.192)/.108) * (1-clamp((t-.295)/.254))**2;
  const wake = arc*.84 + landing*.79;
  const x = vx+side*(.16+.15*arc), y = vy+.18+.53*arc;
  floor.tile(tile.x,tile.z);
  // Put light on the far side of the figure. The paper stays in silhouette through the turn.
  floor.spot(x,y,1.89,1.61,0x1140ec,.78*wake);
  floor.spot(x,y,1.21,1.05,0x2abbff,.82*wake);
  floor.spot(x,y,.76,.69,0xc3fdff,.58*wake);
  floor.spot(x,vy,.87,.27,0x281736,.85*arc,1);
  // A shard of reflected light travels down the line of the flying silhouette.
  const a = Math.atan2(dy+.29,dx + side*1.26), u = Math.cos(a), v = Math.sin(a);
  for (let i = 0; i < spray.length; i++) {
    const p = spray[i], ground = i>=78;
    const dt = t + .037 - (ground ? .298 + .06*p.wobble : .122*p.wobble);
    if (dt <= 0) continue;
    const k = clamp(dt / (p.life * (ground ? .56 : 1)));
    if (k >= 1) continue;
    const f = 1-k, out = 1-f*f*f;
    const len = (.21 + out*(ground ? 1.34 : 1.83))*p.speed;
    const ax = ground ? Math.cos(i*2.39) : u*p.cos - v*p.sin;
    const ay = ground ? Math.sin(i*2.39)*.48 : u*p.sin + v*p.cos;
    const tx = (ground ? vx : .23*side*p.wobble) + ax*len, ty = (ground ? vy : .22) + ay*len;
    // A handful of sparks strike the stone while the rest are still in flight.
    // The bounce pencils a blue streak across the tile, then dies into slate.
    const skate = !ground && i%4===0;
    const drop = skate ? clamp((k-.49)/.51) : 0;
    const h = skate ? .57*clamp(1-k*k*4.16) + .48*drop*(1-drop)
      : (ground ? 0 : .45*f) + 4*f*k*(ground ? .39 : .83)*p.wobble;
    if (drop>0) {
      floor.spot(tx,ty,.22,.17,0x278cff,1.46*f);
      floor.streak(tx-ax*.28,ty-ay*.28,.32*ax,.32*ay,.017,0xc2feff,1.76*f);
    }
    const opacity = Math.min(1,2.4*f);
    const w = (.018 + .022*f)*p.size;
    air.at(tile.x+tx*TILE_SIZE, tile.y+h*TILE_SIZE, tile.z-ty*TILE_SIZE);
    if (i%4 === 2 || ground && i%2 === 1) {
      fold(air,0,0,p.wobble*6+out*7,w*(ground ? 3.94 : 3.42),opacity);
      floor.spot(tx,ty,w*3.8,w*1.76,0x190c25,.51*f,1);
    } else {
      const l = (.025+.41*f*f)*p.size;
      const light = i%3 ? 0x66eaff : 0xd9fbff;
      const width = w*(i%3 ? .44 : 1.16);
      air.spot(0,0,width*3.9,width*3.1,0x257bff,.55*opacity);
      air.streak(-ax*l,-ay*l,ax*l,ay*l,width*.46,light,opacity);
      if (i%4 === 0) air.spot(0,0,width*1.35,width*1.22,0xfefffc,opacity);
    }
  }
}
