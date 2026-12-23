import type { Brush } from '../../../render/papercraft/vfx/StrikeInk';
import type { Point } from '../board-cursor';

/** The side of the bend: around the soldier on a file, the other side on a rank or a diagonal. Only the two squares
 * choose it. The hand steps aside and the victim recoils, so a distance measured in flight can change its side. */
export const bendSide = (from: number, to: number) => (from & 7) === (to & 7) ? -1 : 1;

/** One quadratic in tile units, mirrored between the SVG (down) and the paper lens (up). */
export function shotCurve(a: Point, b: Point, tile: number, side: number, up = false) {
  const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy) || 1;
  const bend = side * (up ? -1 : 1) * tile * 1.25 / length;
  const bx = -dy * bend, by = dx * bend;
  return {
    x: (t: number) => a.x + t*dx + 2*t*(1-t)*bx,
    y: (t: number) => a.y + t*dy + 2*t*(1-t)*by,
    angle: (t: number) => Math.atan2(dy + 2*(1-2*t)*by, dx + 2*(1-2*t)*bx),
  };
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));

/** Draw into the match's warm strike buffer. Let the shaft turn with its tail on the curve.
 * Leave light on the original route when the victim recoils with the arrow still lodged. */
export function bowFlight(side: number, onLit?: () => void) {
  // A Pixel sprite keeps its screen size during the push in. Its chest moves
  // relative to the impact point, even while its feet stay on the same tile.
  const target = { x: 0, y: 0 };
  return { duration: 304, trace };
  function trace(air: Pick<Brush, 'spot' | 'quad' | 'streak'>, hand: Point, tip: Point, ms: number, flight: number, draw: number) {
    // At 0 the chest already recoils. The route keeps the point that the arrow flew to.
    if (ms < 0) { target.x = tip.x; target.y = tip.y; }
    const curve = shotCurve(hand, target, 1, side, true);
    const end = .235 + .765*flight + (1-draw)*.09;
    const x = curve.x(end), y = curve.y(end);
    const angle = curve.angle(end - .1175);
    const light = clamp((ms+452)/80) * clamp((330-ms)/150);
    // The arrow now paints the remaining dots in the moving camera. Retire the flat arc once.
    if (onLit && light >= .5) { onLit(); onLit = undefined; }
    if (light) {
      let ax = hand.x, ay = hand.y;
      for (let i = 1; i <= 24; i++) {
        const t = i / 24, cx = curve.x(t), cy = curve.y(t);
        if (t > end) {
          if (!(i % 2)) air.spot(cx,cy,.044,.044,0xfff2aa,light,.7,1);
        } else if (flight) {
          const w = .034 * (.54 + .46*t);
          const scale = w / (Math.hypot(cx-ax,cy-ay) || 1);
          const u = (cy-ay)*scale, v = (ax-cx)*scale;
          air.quad(ax+u,ay+v,cx+u,cy+v,cx-u,cy-v,ax-u,ay-v,0x09b5a2,light,.9);
          air.quad(ax+u*.48,ay+v*.48,cx+u*.48,cy+v*.48,cx-u*.48,cy-v*.48,ax-u*.48,ay-v*.48,0xe0ffdb,light,.82);
          air.spot(cx,cy,.16,.16,0x02e6ca,light*.21);
        }
        ax = cx; ay = cy;
      }
      if (flight && ms < 0) {
        air.spot(x,y,.23,.23,0x9fffe2,light*.88);
        air.streak(x-.18,y,.30,0,.023,0xfaffee,light);
        air.streak(x,y-.16,0,.28,.018,0xfaffee,light);
      }
    }
    return ms >= 0 ? { x: tip.x, y: tip.y, angle } : { x, y, angle };
  }
}
