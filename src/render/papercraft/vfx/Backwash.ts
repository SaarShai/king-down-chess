import type { PaperPieceHandle } from '../types';
import { TILE_SIZE } from '../types';
import type { Brush } from './StrikeInk';
import type { Vector3 } from 'three';

/** The impulse reaches a neighbour's feet before its shoulders. Keep the foot fixed and
 *  restore only the turn that this strike contributed. A second bite can start early. */
export function recoilAt(ms: number, distance: number): number {
  const t = (ms-32*distance)/280;
  if (t<=0 || t>=1) return 0;
  return Math.sin(Math.PI*2*t)*(1-t)**2 * 1.55;
}

export class Flinch {
  private tilt = 0;
  private readonly distance: number;
  constructor(readonly piece: PaperPieceHandle, private readonly dx: number, private readonly dy: number) {
    this.distance = Math.hypot(dx,dy);
  }

  update(ms: number, power: number, floor: Brush, tint?: string, echo = 0, glow?: string): void {
    const p = this.piece;
    const hit = power * recoilAt(ms,this.distance) / this.distance;
    const side = this.dx || .54*this.dy;
    if (tint) {
      // Light arrives before the physical flinch. Warm the facing edge without
      // bleaching the whole piece or making it look like another target.
      const face = -Math.sign(side);
      const flash = Math.max(0,1-ms/174);
      const rim = Math.min(.84,(echo ? .49*echo : .59*flash)*power/this.distance);
      p.setFlash(.072*Math.max(0,hit)+.036*rim,echo ? glow : tint,face*rim);
    }
    const angle = -side*.18*hit;
    p.hingeGroup.rotation.z += angle - this.tilt;
    this.tilt = angle;
    if (hit > .01) {
      const { x,z } = p.root.position;
      floor.tile(x,z);
      for (let i=1; i<=3; i++) {
        const d = (.16*i+.04)*hit;
        floor.spot(side*d,this.dy*d,.36-.027*i,.17+.02*i,0x0a0920,.37*hit,1);
      }
    }
  }

  reset(lit: boolean): void {
    this.piece.hingeGroup.rotation.z -= this.tilt;
    if (lit) this.piece.setFlash(0);
    this.tilt = 0;
  }
}

/** Reflections run across individual tiles and break at the grout. Leave an uneven
 *  rim on the side nearest the light. No white disc across the figures. */
export function tileGlints(floor: Brush, foot: Vector3, ms: number, color: number, power: number, x: number, y: number): void {
  if (ms < 0 || ms > 295) return;
  for (let i=-2; i<=2; i++) for (let j=-2; j<=2; j++) {
    const d = Math.hypot(i,j);
    if (!d || d > 2.25 || !inBoard(foot.x+i*TILE_SIZE,foot.z-j*TILE_SIZE)) continue;
    const t = Math.max(0, Math.min(1, (ms-48*(d-.93))/217));
    const strength = (1+(x*i+y*j)*.26) * power / d;
    const k = Math.sin(Math.PI*t)*(1-t)**2 * strength;
    if (k < .02) continue;
    const offset = .51-.47*t, h = .476;
    const fx = Math.sign(i), fy = Math.sign(j);
    if (fx) {
      const u = i-offset*fx;
      floor.spot(u,j,.56,.72,color,k*.47);
      floor.streak(i-h*fx,j-.45,0,.90,.016,color,k*.52);
    }
    if (fy) {
      const v = j-offset*fy;
      floor.spot(i,v,.72,.56,color,k*.47);
      floor.streak(i-.45,j-h*fy,.90,0,.016,color,k*.52);
    }
  }
}

function inBoard(x: number, z: number): boolean {
  return Math.max(Math.abs(x),Math.abs(z)) <= TILE_SIZE * 3.52;
}
