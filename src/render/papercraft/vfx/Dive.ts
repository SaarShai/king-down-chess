import type { Vector2, Vector3 } from 'three';
import type { StrikeInk } from './StrikeInk';

const clamp = (v: number) => Math.min(1, Math.max(0, v));

/** Use the room over the back rank, and arc out on the approach side even if the victim falls inward. */
export function knightArc(from: number, to: number, flipped: boolean) {
  const rank = (sq: number) => flipped ? 7-(sq>>3) : sq>>3;
  const y = rank(to)-rank(from);
  const room = 7 - rank(from) - .36*y;
  const height = Math.min(y>0 ? 3.65 : 1.98, .69 + .85*room);
  const bow = Math.sign(((to&7)-(from&7))*((from>>3)-(to>>3))) * .36;
  return { height, bow };
}

/** The Knight's weight leaves the tile, then the plume and a point of steel come down together. */
export function dive(ink: StrikeInk, ms: number, lead: number, side: number, at: Vector2, feet: Vector3, target: Vector3) {
  if (ms > 261) return;
  const { air, floor } = ink;
  const flight = clamp(1 + ms/lead), height = 4*flight*(1-flight);
  const down = clamp(1 + ms/137);
  const fade = (1-clamp(ms/205))**2;
  if (ms<0) {
    floor.tile(feet.x, feet.z);
    floor.spot(0,0,.67+height*.42,.32+height*.34,0x110e24,.84*height,1);
    // The wake is tethered to the moving figure, not the target. Leave the painted cloak uncovered.
    for (let j=-1;j<=1;j+=2) {
      for (let i=0;i<3;i++) {
        const x = at.x+side*.19+j*(.26+i*.095), y = at.y-.55+.17*i;
        const dy = (flight-.6)*height*(6.1-i*.86), dx = -side*(.5-i*.08)*height;
        air.streak(x,y,dx,dy,.017-i*.003,i===1 ? 0x97aaff : 0xe0e6ff,.79*height);
        air.streak(x,y,dx,dy,.063,0x4b6dfa,.29*height);
      }
    }
  }
  if (down<=0) return;
  // The point pivots out of the rider's hand, through the opposing chest.
  const swing = 1-down*down;
  const x = (at.x+side*.6)*swing, y = (at.y+1.12)*swing;
  const vx = at.x-x, vy = at.y-y, l = Math.hypot(vx,vy) || 1;
  const nx = vy/l*.091, ny = -vx/l*.091;
  air.streak(x+vx*1.16,y+vy*1.16,-vx*1.16,-vy*1.16,.074,0x13132d,fade*down,1);
  air.streak(x+vx*1.16,y+vy*1.16,-vx*1.16,-vy*1.16,.053,0xf6faff,fade*down,.73);
  air.quad(x,y,x+vx*.35+nx,y+vy*.35+ny,x+vx*.54,y+vy*.54,x+vx*.35-nx,y+vy*.35-ny,0xd6e2ff,fade*down,.75);
  air.spot(x,y,.33,.45,0x788eff,fade*down*.71);
  air.streak(x,y,-side*.46,1.16,.027,0xb5c7ff,fade*down);
  if (ms<0) return;
  floor.tile(target.x,target.z);
  const run = 1-(1-clamp((ms+18)/280))**3;
  for (let i=0;i<18;i++) {
    const a = 2.4*i, w = Math.cos(a), h = Math.sin(a), l = (1.43+.36*Math.sin(7*i))*run;
    floor.streak(w*.23,h*.23,w*l,h*l,.065*(1-run),i%3 ? 0xcee1ff : 0x23336f,1-run,.55);
  }
}
