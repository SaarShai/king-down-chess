import * as THREE from 'three';
import { BOARD_HALF } from '../types';
import type { PaperSceneHost } from '../types';

/** One short optical push. Keep the outside files in view on the narrowest phones.
 * The scene still places the camera, fits it on a resize, and drives the physical thump.
 * Compose with that public projection and give picking the matching inverse. */
export class DuelLens {
  private readonly focus = new THREE.Vector3();
  private readonly corner = new THREE.Vector3();
  private readonly scale = new THREE.Matrix4();
  private strength = 0;
  private active = false;

  constructor(private readonly host: PaperSceneHost) {}

  start(): void { this.strength = 0; }

  lean(strength: number, a: THREE.Vector3, b: THREE.Vector3): void {
    if (strength <= this.strength) return;
    this.strength = strength;
    this.focus.lerpVectors(a, b, 0.63);
  }

  finish(): void {
    const c = this.host.camera;
    if (!this.strength) { this.reset(); return; }
    c.updateProjectionMatrix();
    this.active = true;
    this.focus.project(c);
    const edge = this.corner.set(BOARD_HALF, 0, BOARD_HALF).project(c);
    const dx = THREE.MathUtils.clamp(this.focus.x, -0.31, 0.31);
    const dy = THREE.MathUtils.clamp(this.focus.y, -0.4, 0.4);
    const room = Math.max(0, 0.998 - Math.abs(edge.x));
    const push = this.strength * Math.min(this.host.isPhone ? 0.115 : 0.156, room / (Math.abs(edge.x) + Math.abs(dx)));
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
