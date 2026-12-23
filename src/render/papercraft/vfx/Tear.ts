// A claw opens the paper from the inside out. The red layer remains in each cut after the ivory edge moves on.
import type { Brush, StrikeInk } from './StrikeInk';
import type { Vector2, Vector3 } from 'three';

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const ease = (v: number) => 1 - (1 - clamp(v))**3;
const teeth = Array.from({length: 22}, (_, i) => Math.sin(i*32.76 + 1.76) * Math.cos(i*1.78));

// Hand the forward reach to the moving foot. Resetting the lean on a timer
// alone would make the Beast jump back before stepping onto a captured square.
export function biteCarry(ms: number, travel: number) {
  return clamp(ms/33)*(1-clamp(travel))*(1-clamp((ms-257)/105));
}

function tear(b: Brush, a: number, from: number, to: number, offset: number, width: number, t: number, tier: number, seed: number) {
  const dx = Math.cos(a), dy = Math.sin(a), alpha = clamp(1-t*t);
  for (let j=0;j<3;j++) {
    const c = j===0 ? 0x331322 : j===1 ? (tier ? 0xdd1e27 : 0xa53130) : 0xffead3;
    const w = width * (j===0 ? 1 : j===1 ? .74 : .21);
    let ax=0, ay=0, bx=0, by=0;
    for (let i=0;i<=15;i++) {
      const k = i/15, u = from + (to-from)*k;
      const bend = offset - .24*u*u;
      const x = dx*u - dy*bend, y = dy*u + dx*bend;
      const wide = Math.sin(k*Math.PI)*w;
      const out = wide * (1 + .57*teeth[i+seed]), inside = wide * (.7 + .31*teeth[17-i]);
      const cx = x - dy*out, cy = y + dx*out, ex = x + dy*inside, ey = y - dx*inside;
      if (i) b.quad(ax,ay,bx,by,ex,ey,cx,cy,c,j===2 ? alpha*(1-t) : alpha,j===2 ? .42 : 1);
      ax=cx; ay=cy; bx=ex; by=ey;
    }
  }
}

/** The light begins between the teeth. Two edges meet in the chest, then
 * spring apart as the paper parts. A single jaw still reads at phone size. */
export function fangs(b: Brush, jaw: Vector2, ms: number, lead: number, tier: number) {
  if (ms >= 128) return;
  const burn = clamp((ms+lead)/100)*(1-clamp((ms-27)/101));
  const reach = clamp(1+ms/109)**2, pull = clamp(ms/116);
  const { x,y } = jaw;
  const d = Math.hypot(x,y) || 1, u = -x/d, v = -y/d;
  const heat = burn*(.77+.11*tier);
  b.spot(x,y,.43,.39,0xff2615,heat*(.73-.37*reach));
  b.spot(x,y,.136,.081,0xff9d52,heat*(1-reach));
  if (!reach) return;
  for (const s of [-1,1]) {
    const bite = (.145+.032*tier)*s;
    const h = Math.min(d*reach,1.26)*(1-pull*.5);
    const ax = x-bite*v, ay = y+bite*u;
    const dx = u*h + v*bite, dy = v*h - u*bite;
    b.streak(ax,ay,dx,dy,.064,0xb31a27,burn,.86);
    b.streak(ax,ay,dx,dy,.024,0xffd37b,burn);
  }
}

export function clawCut(ink: StrikeInk, chest: Vector3, foot: Vector3, ms: number, x: number, y: number, tier: number) {
  const { air, floor } = ink;
  const u = clamp((ms+28)/113), tail = ease((ms-39)/(240+35*tier));
  if (!u || tail >= 1) return;
  const dir = Math.atan2(y,x), side = x<0 ? -1 : 1;
  const reach = .89 + tier*.21;
  const angle = dir + side*(tier===1 ? .24 : tier===2 ? .71 : .46);
  const t = clamp((ms-15)/(285+35*tier));
  for (let j=-1;j<=1;j++) {
    const p = (j+1)*.045;
    const head = (-.5 + 1.18*ease((u-p)/(.93-p))) * reach * (1 - Math.abs(j)*.13);
    const base = (-.42 + 1.12*tail)*reach;
    if (head <= base) continue;
    air.at(chest.x,chest.y,chest.z);
    const offset = j*(.16+tier*.034) + side*.05;
    const size = .058 + .015*tier;
    tear(air, angle, base, head, offset, size, t, tier, j+1);
    if (tier===2 && ms>18) {
      // The final bite closes from the other side. Its teeth meet in front of the muzzle.
      const close = clamp((ms-18)/70);
      tear(air, dir-side*.31, -.32, -.31 + .86*close, offset*.83, size*.72, t, tier, j+2);
    }
    floor.tile(foot.x,foot.z);
    const mark = dir + side*.25, dx = Math.cos(mark), dy = Math.sin(mark);
    floor.streak(-.27*dx - dy*offset,-.27*dy + dx*offset,dx*reach*.65,dy*reach*.65,size*.68,0x420f20,(1-t)*.74,1);
  }
}
