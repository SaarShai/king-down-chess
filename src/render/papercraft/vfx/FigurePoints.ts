import { Vector3 } from 'three';
import type { RuntimeBank } from '../../painted/character-runtime.mjs';
import { isMomentBank } from '../MomentSheets';
import { TILE_SIZE, type PaperPieceHandle } from '../types';
import { onSurface } from './Brace';
import { castingPoint, weaponPoint } from './Aim';

export type StrikePoint = 'hand' | 'tip' | 'chest';
export interface StrikeFigure extends PaperPieceHandle {
  readonly currentBank?: RuntimeBank | null;
  /** Write foot-relative fractions of the standing height before hinge, mirror or board transforms. */
  strikePoint?(part: StrikePoint, phase: number, side: number, out: Vector3): boolean;
}

/** All requests use the same clock and return world coordinates. A missing socket
 * leaves control to the figure's bank, then the attack's geometric fallback. */
export function figurePoint(p: StrikeFigure, part: StrikePoint, phase: number, side: number,
                            out: Vector3, elapsed?: number): boolean {
  if (p.strikePoint?.(part,phase,side,out)) {
    p.hingeGroup.localToWorld(out.multiplyScalar(p.height));
    return true;
  }
  const bank = p.currentBank;
  if (part === 'chest') {
    if (elapsed != null) {
      const t = Math.min(1,Math.max(0,(elapsed-108)/244));
      const h = isMomentBank(bank) ? .52-.36*t*t*(3-2*t) : .52;
      p.cardMesh.localToWorld(onSurface(p.cardMesh,out.set(0,h*p.height/(p.cardMesh.parent?.scale.y || 1),0)));
    } else p.hingeGroup.localToWorld(out.set(0,.53*p.height,0));
    return true;
  }
  if (!bank) return false;
  if (part === 'hand' && bank.character==='archer') {
    const socket = bank.kind==='attack' && bank.effectAnchors?.[(elapsed ?? 0)<144 ? 0 : 1]?.point;
    const u = p.height/(p.cardMesh.parent?.scale.y || 1);
    if (!socket) { fallbackPoint(p,'paper-shot',side,out); return true; }
    const x = (socket[0]-bank.pivot[0])/bank.registrationHeightPx;
    const y = (bank.pivot[1]-socket[1])/bank.registrationHeightPx;
    p.cardMesh.localToWorld(out.set(x*u,y*u,0));
    return true;
  }
  const xy = part==='tip' ? weaponPoint(bank,phase) : castingPoint(bank,phase,side);
  if (!xy) return false;
  const extension = bank.kind==='still' && bank.character==='knight' && phase===1 ? .46 : 0;
  p.hingeGroup.localToWorld(out.set((xy[0]-bank.pivot[0])*p.width/bank.canvasSize[0],
    ((bank.pivot[1]-xy[1])/bank.registrationHeightPx+extension)*p.height,0));
  return true;
}

/** Last resort for a still figure without a socket. These distances describe
 * a reach on the board. They never move the figure to register a weapon tip. */
export function fallbackPoint(p: StrikeFigure, id: string, side: number, out: Vector3) {
  if (id === 'paper-shot') {
    const u = p.height/(p.cardMesh.parent?.scale.y || 1);
    return p.cardMesh.localToWorld(out.set(-.318*u,.845*u,0));
  }
  const beast = id.startsWith('beast-maul'), pawn = id==='paper-lunge', chime = id==='maester-chime';
  const x = beast ? .34 : id==='queen-sweep' ? side*.202 : id==='paladin-lance' ? .638 : pawn ? .664 : chime ? .095 : .17;
  const y = beast ? .58 : id==='queen-sweep' ? .636 : chime ? .93 : pawn ? .54 : .57;
  return p.hingeGroup.localToWorld(out.set(x*TILE_SIZE,y*p.height,0));
}

export function impactPoint(p: StrikeFigure): Vector3 {
  const out = new Vector3();
  figurePoint(p,'chest',1,0,out);
  return out;
}

export function releasePoint(p: StrikeFigure): Vector3 {
  const out = new Vector3();
  if (!figurePoint(p,'hand',0,0,out)) p.hingeGroup.localToWorld(out.set(0,p.height*.61,0));
  return out;
}
