// The Queen draws the blade from her wrist. Its point travels through the chest at zero,
// continuing below the kicked-up feet. Leave a tapering ribbon in its wake.
import type { Vector2 } from 'three';
import type { Brush } from './StrikeInk';

const clamp = (n: number) => Math.min(1, Math.max(0, n));
const smooth = (n: number) => { const s = clamp(n); return s*s*(3-2*s); };

// Her planted foot stays behind the blow. The shoulder follows the wrist, then
// the step onto the empty square brings her back upright.
export function followCut(ms: number): number {
  return smooth((ms+62)/153) * (1-smooth((ms-205)/207));
}

export function sabrePoint(t: number, x: number, y: number, side: number) {
  const bend = Math.sign(y || 1) * side;
  const forward = t * (t < 0 ? .2 - 1.08*t : .15 - .79*t), across = bend * (1.51*t + 0.28*t*t);
  return { x: x*forward - y*across, y: y*forward + x*across };
}

export function drawSabre(b: Brush, ms: number, lead: number, dx: number, dy: number, side: number, hand: Vector2) {
  const draw = smooth((ms + lead) / (lead * 0.45));
  const cut = clamp(ms / 125);
  const head = ms < 0 ? -0.95 * (1 - clamp((ms+130) / 130)**2) : 1 - (1-cut)**2;
  const tail = -0.98 + smooth((ms+43) / 325) * 2;
  const tip = sabrePoint(head, dx, dy, side);
  const heat = smooth((ms + 88)/86);
  const opacity = draw * (1 - smooth((ms-8)/59)) * (1-.43*smooth((ms+38)/38));
  const edge = ms < -33 ? 0x92d9ff : 0xdaffff;
  // As the point sweeps through the defender it rises again. Keep a cold blade
  // attached to the hand long after the bright reflection has gone.
  const extend = smooth((ms-4)/123), recover = smooth((ms-207)/179);
  const steel = draw * (1-recover);
  if (steel) {
    const angle = Math.atan2(.75*dy+.31,dx-side*.99*Math.abs(dy)) - side*recover*.36;
    const u = ((tip.x-hand.x)*(1-extend)+Math.cos(angle)*1.16*extend)*steel;
    const v = ((tip.y-hand.y)*(1-extend)+Math.sin(angle)*1.16*extend)*steel;
    const norm = Math.hypot(u,v) || 1, x = u/norm, y = v/norm;
    const a = hand.x, h = hand.y, w = .052;
    const tx = a+u, ty = h+v;
    b.quad(a-y*w,h+x*w,a+y*w,h-x*w,tx+y*.013,ty-x*.013,tx,ty,0x1c2248,steel);
    b.quad(a-y*w,h+x*w,a,h,tx,ty,a+.82*u-y*.036,h+.82*v+x*.036,0xc7efff,steel,.92);
    b.quad(a,h,a+y*w*.69,h-x*w*.69,tx,ty,tx,ty,0x5f9abf,steel,.85);
    b.streak(a-.038*y,h+.038*x,u+.038*y,v-.038*x,.019,0xf6ffff,steel);
    b.streak(a-.18*x,h-.18*y,x*.22,y*.22,.037,0x3d2533,steel,1);
    b.streak(a-y*.156,h+x*.156,y*.312,-x*.312,.045,0x3d273c,steel,1);
    b.streak(a-y*.14,h+x*.14,y*.28,-x*.28,.028,0xf1d7b6,steel,.87);
    const glint = smooth((ms-55)/214), spark = Math.sin(Math.PI*glint);
    b.spot(a+u*glint,h+v*glint,.174,.127,0x4ab7ff,.73*spark);
    b.streak(a+u*glint-y*.15,h+v*glint+x*.15,y*.3,-x*.3,.02,0xffffff,spark);
  }
  // The weapon foreshortens as it comes across. The hand never leaves the hilt.
  if (opacity) {
    const u = (tip.x-hand.x)*draw, v = (tip.y-hand.y)*draw;
    const px = hand.x + u, py = hand.y + v;
    const r = 0.48 * draw + 0.12 * heat;
    b.spot(px, py, r, r, heat < 0.4 ? 0x226bff : 0x43cbff, opacity*0.66);
    b.spot(px, py, r*.34, r*.34, edge, opacity*.72);
    if (ms < -45) {
      for (let i = 0; i < 11; i++) {
        const angle = i*2.4, life = ((ms + lead)*0.004 + i*0.382) % 1;
        const ux = Math.cos(angle), uy = Math.sin(angle);
        const d = 0.09 + (1-life)**2 * 0.81;
        b.streak(px+ux*d, py+uy*d, -ux*0.115, -uy*0.115, 0.015, 0x8eeaff, opacity*Math.sin(life*Math.PI));
      }
    }
    const star = (0.14 + 0.21 * draw) * (1 + heat*.58);
    b.streak(px-star, py, star*1.4, 0, 0.018, 0xffffff, opacity);
    b.streak(px, py-star, 0, star*1.48, 0.026, 0xffffff, opacity);
  }
  if (head - tail < 0.06) return;
  const fade = smooth((ms+124)/110) * (1 - smooth((ms-34)/119));
  if (!fade) return;
  const span = head - tail;
  // Independent edges produce the folded dark underside, glowing bevel, and the stray thread of silver.
  for (let pass = 0; pass < 5; pass++) {
    const width = [.23,.092,.068,.033,.012][pass];
    const color = [0x425aff,0x25205d,0x55beff,0xf4ffff,0xffe2f8][pass];
    const cover = [0,1,0.73,0.3,0.1][pass];
    let ax = 0, ay = 0, bx = 0, by = 0;
    for (let i = 0; i <= 22; i++) {
      const k = i/22, t = tail + span * k, p = sabrePoint(t, dx, dy, side);
      const taper = Math.sin(Math.PI * k) * (0.55 + k);
      const thickness = width * taper * Math.min(1,span*1.2);
      const shift = pass === 4 ? 0.16*taper + 0.03 : pass === 3 ? 0.025*taper : 0;
      const x = p.x + dx*shift, y = p.y + dy*shift;
      const cx = x + dx*thickness, cy = y + dy*thickness;
      const ex = x - dx*thickness, ey = y - dy*thickness;
      if (i) b.quad(ax, ay, bx, by, ex, ey, cx, cy, color, pass === 0 ? 0.32*fade*taper : fade, cover);
      ax = cx; ay = cy; bx = ex; by = ey;
    }
  }
}
