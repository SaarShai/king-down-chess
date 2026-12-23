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
export function dive(ink: StrikeInk, ms: number, lead: number, side: number, at: Vector2, boots: Vector2, feet: Vector3, target: Vector3, standing: boolean) {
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
        const x = boots.x+j*(.26+i*.095), y = boots.y+.06+.17*i;
        const dy = (flight-.6)*height*(6.1-i*.86), dx = -side*(.5-i*.08)*height;
        air.streak(x,y,dx,dy,.017-i*.003,i===1 ? 0x97aaff : 0xe0e6ff,.79*height);
        air.streak(x,y,dx,dy,.063,0x4b6dfa,.29*height);
      }
    }
  }
  if (down<=0) return;
  // A cold or offline card still has its spear. Extend only its glint.
  const edge = standing ? down**3*fade : 0;
  if (edge) {
    air.streak(at.x,at.y,-at.x*edge,-at.y*edge,.105,0x6885ff,edge*.54);
    air.streak(at.x,at.y,-at.x*edge,-at.y*edge,.038,0xe6f9ff,edge);
  } else if (!standing) {
    // A flash on the descending edge keeps the steel in front as the
    // shoulder of a broad opponent crosses the point of the painted spear.
    const k = down**2*fade;
    air.streak(at.x-side*.34,at.y+.41,side*.34,-.41,.035,0x657cef,k*.86);
    air.streak(at.x-side*.37,at.y+.45,side*.37,-.45,.013,0xf3fbff,k);
  }
  air.spot(at.x,at.y,.33,.45,0x788eff,fade*down*.71);
  if (ms<0) return;
  floor.tile(target.x,target.z);
  const run = 1-(1-clamp((ms+18)/280))**3;
  for (let i=0;i<18;i++) {
    const a = 2.4*i, w = Math.cos(a), h = Math.sin(a), l = (1.43+.36*Math.sin(7*i))*run;
    floor.streak(w*.23,h*.23,w*l,h*l,.065*(1-run),i%3 ? 0xcee1ff : 0x23336f,1-run,.55);
  }
}
