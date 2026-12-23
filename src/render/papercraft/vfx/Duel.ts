import * as THREE from 'three';
import { BOARD_HALF, TILE_SIZE } from '../types';
import type { PaperSceneHost } from '../types';
import type { PlainMarks } from '../../plain-marks';
import type { RuntimeBank } from '../../painted/character-runtime.mjs';

// An authored turn or attack already faces the target. Only turn a standing
// cutout, including when the art is cold, the opponent moves or the board flips.
export function facingScale(bank: Pick<RuntimeBank,'character'|'kind'> | null | undefined, x: number) {
  if (!bank || bank.kind !== 'still' || !x) return 1;
  const name = bank.character;
  if (name === 'king-spirit' || name === 'guard' || name === 'symbol') return 1;
  const left = name === 'archer' || name === 'maester' || name === 'rook';
  return (x < 0) === left ? 1 : -1;
}

// An actor ring lifts its tile. Release it with the fighter's feet, or the stone
// hides the Archer's legs as she draws. Keep legal targets, check and shove landings.
export function fightingMarks(marks: PlainMarks, captures: readonly number[]): PlainMarks {
  if (!captures.length && !marks.paths.some(p => p.arc)) return marks;
  return {
    ...marks,
    paths: marks.paths.filter(p => !p.arc && !p.squares.some(s => captures.includes(s))),
    rings: marks.rings.filter(r => {
      if (r.role === 'actor') return !captures.length;
      return r.shape || (r.role !== 'focus' && r.role !== 'target') || !captures.includes(r.square);
    }),
  };
}

const ramp = (v: number) => {
  const t = Math.min(1,Math.max(0,v));
  return t*t*(3-2*t);
};

/** A quiet approach, then most of the push in the final swing. */
export function closeIn(ms: number, lead: number): number {
  return .22*ramp(1+ms/lead)+.78*ramp(1+ms/Math.min(158,lead));
}

/** One short optical push. Keep the outside files in view on the narrowest phones.
 * The scene still places the camera, fits it on a resize, and drives the physical thump.
 * Compose with that public projection and give picking the matching inverse. */
export class DuelLens {
  private readonly focus = new THREE.Vector3();
  private readonly corner = new THREE.Vector3();
  private readonly scale = new THREE.Matrix4();
  private strength = 0;
  private margin = 0;
  private active = false;

  constructor(private readonly host: PaperSceneHost) {}

  start(): void { this.strength = 0; }

  lean(strength: number, a: THREE.Vector3, b: THREE.Vector3, along = .63): void {
    if (strength <= this.strength) return;
    this.strength = strength;
    this.focus.lerpVectors(a, b, along);
  }

  finish(): void {
    const c = this.host.camera;
    if (!this.strength) { this.reset(); return; }
    c.updateProjectionMatrix();
    if (!this.active) {
      // At the nearest corners use the full square for a broad piece. Else the
      // outer bevel can just leave frame. Never crop a file or move the page.
      this.margin = .036;
      for (const p of this.host.allPieces()) {
        const { x, z } = p.root.position;
        if (Math.abs(x)>3*TILE_SIZE && z>3*TILE_SIZE) { this.margin = 0; break; }
      }
    }
    this.active = true;
    this.focus.project(c);
    const edge = this.corner.set(BOARD_HALF, 0, BOARD_HALF).project(c);
    const dx = THREE.MathUtils.clamp(this.focus.x, -0.31, 0.31);
    const dy = THREE.MathUtils.clamp(this.focus.y, -0.4, 0.4);
    const room = Math.max(0, .998 + this.margin - Math.abs(edge.x));
    const push = this.strength * Math.min(this.host.isPhone ? .084 : .166, room / (Math.abs(edge.x) + Math.abs(dx)));
    this.scale.makeScale(1 + push, 1 + push, 1).setPosition(-dx*push, -dy*push, 0);
    c.projectionMatrix.premultiply(this.scale);
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
  }

  reset(): void {
    this.strength = 0;
    if (this.active) this.host.camera.updateProjectionMatrix();
    this.active = false;
  }
}

/** Preserve the scale chosen by the board, even if a viewport change updates it during the fight. */
export class Stance {
  private readonly base: THREE.Vector3;
  private readonly last: THREE.Vector3;
  constructor(private readonly group: THREE.Group) {
    this.base = group.scale.clone();
    this.last = group.scale.clone();
  }

  set(x: number, y: number): void {
    const s = this.group.scale;
    if (s.x !== this.last.x) this.base.x = s.x;
    if (s.y !== this.last.y) this.base.y = s.y;
    s.x = this.base.x*x; s.y = this.base.y*y;
    this.last.copy(s);
  }

  reset(): void { this.set(1, 1); }
}
