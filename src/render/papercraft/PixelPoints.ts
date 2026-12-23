import type { Vector3 } from 'three';
import type { PixelPart } from './PixelStage';
import { attacks, cells, facing } from './PixelGrid';

// Offsets from the atlas pivot, in the original drawing. A weapon may be on
// either side of the body. The rest poses have the same soles on both beats.
type Grip = readonly [handX: number, handY: number, tipX: number, tipY: number, chestX: number, chestY: number];
const ready: Record<string, Grip> = {
  knight: [-9,32,-9,64,5,35], pawn: [12,22,29,23,-2,22], paladin: [8,32,30,38,-6,36],
  archer: [2,29,13,24,1,36], maester: [-6,22,-17,33,3,21], ogre: [23,31,30,34,2,34],
  bishop: [10,22,20,20,0,33], beast: [20,11,30,20,4,24], rook: [24,20,29,14,5,34],
  guard: [15,13,19,10,0,27], queen: [7,36,19,39,0,38],
  'king-flame': [13,30,22,32,1,34], 'king-frost': [9,32,18,52,0,35],
  'king-mud': [15,31,22,29,4,36], 'king-shadow': [4,32,20,2,-4,34],
  'king-spirit': [3,31,9,39,0,36], 'king-stratus': [9,35,17,44,0,36],
};
const reach: Record<string, Grip> = {
  knight: [30,30,66,30,21,32], pawn: [20,19,66,19,7,20], paladin: [18,29,66,26,7,36],
  archer: [26,41,46,45,4,35], maester: [22,28,66,28,9,23], ogre: [52,36,66,36,13,32],
  bishop: [24,32,66,32,9,35], beast: [45,10,66,22,23,22], rook: [49,31,66,31,17,33],
  queen: [28,47,66,47,7,38], 'king-shadow': [24,30,66,30,8,29],
};

export function atlasPoint(frame: string, character: string, part: PixelPart, out: Vector3) {
  if (part === 'foot') return out.set(0,0,0);
  const a = ready[character] ?? ready.pawn;
  const index = part === 'tip' ? 2 : part === 'chest' ? 4 : 0;
  const [,,w,h,pivot,below=0] = cells[frame];
  const split = frame.indexOf('-attack-');
  if (split < 0) return out.set(a[index],a[index+1] - Number(frame.endsWith('-1')),0);
  const key = frame.slice(0,split), plan = attacks[key], hit = reach[key];
  const i = Number(frame.slice(frame.lastIndexOf('-')+1));
  const stretch = Math.max(0, Math.min(1, i - plan.hit + 2, (plan.ms.length-1-i)/2));
  const x = hit?.[index] ?? (part === 'tip' ? plan.tip?.[0] ?? plan.reach : part === 'hand' ? 25 : 8);
  const y = hit?.[index+1] ?? (part === 'tip' ? plan.tip?.[1] ?? plan.up : part === 'hand' ? plan.up : a[5]);
  const dx = a[index] + (x*facing(character)-a[index])*stretch, dy = a[index+1] + (y-a[index+1])*stretch;
  return out.set(Math.min(w-pivot,Math.max(-pivot,dx)), Math.min(h-below,Math.max(-below,dy)),0);
}
