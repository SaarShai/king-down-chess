// The Queen draws the blade from her wrist. Its point travels through the chest at zero,
// continuing below the kicked-up feet. Leave a tapering ribbon in its wake.
import type { Vector2 } from 'three';
import type { Brush } from './StrikeInk';

const clamp = (n: number) => Math.min(1, Math.max(0, n));
const smooth = (n: number) => { const s = clamp(n); return s*s*(3-2*s); };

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
  const opacity = draw * (1 - smooth((ms-28)/155));
  const edge = ms < -33 ? 0x92d9ff : 0xdaffff;
  // The weapon foreshortens as it comes across. The hand never leaves the hilt.
  if (opacity) {
    const u = (tip.x-hand.x)*draw, v = (tip.y-hand.y)*draw;
    const px = hand.x + u, py = hand.y + v;
    const r = 0.48 * draw + 0.12 * heat;
    b.spot(px, py, r, r, heat < 0.4 ? 0x226bff : 0x43cbff, opacity*0.66);
    b.spot(px, py, r*.34, r*.34, edge, opacity*.72);
    const steel = opacity * (1 - smooth(ms/45));
    b.streak(hand.x, hand.y, u, v, 0.053, 0x402035, steel, 1);
    b.streak(hand.x, hand.y, u, v, 0.039, edge, steel, 0.86);
    b.streak(hand.x, hand.y, u, v, 0.018, 0xffffff, steel);
    b.streak(hand.x-v*0.11, hand.y+u*0.11, v*0.22, -u*0.22, 0.035, 0xd4ddfb, steel, 1);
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
  const fade = smooth((ms+124)/110) * (1 - smooth((ms-45)/190));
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
