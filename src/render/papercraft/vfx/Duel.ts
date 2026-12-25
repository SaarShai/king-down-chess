import * as THREE from 'three';
import { TILE_SIZE } from '../types';
import { COLLAPSE_MS } from '../MomentSheets';
import type { PaperSceneHost } from '../types';
import type { PlainMarks } from '../../plain-marks';
import type { RuntimeBank } from '../../painted/character-runtime.mjs';

/** Optional overlay on this canvas. Report the same crop as the camera, in clip coordinates. */
export const duelCrop = new WeakMap<HTMLCanvasElement, (scale: number, x: number, y: number) => void>();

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

/** The shot follows the wind-up, holds while the defender resists, and opens
 * as the paper comes apart. All times use the strike clock including hit-stop. */
export function shotWeight(ms: number, lead: number, depth: number): number {
  const inTime = Math.max(1, lead);
  const gather = ramp(1+ms/inTime);
  const close = ramp(1+ms/Math.min(213,inTime));
  const open = depth<.5 ? ramp((ms-COLLAPSE_MS*.51)/194) : ramp((ms-COLLAPSE_MS*.68)/202);
  return (.69*gather+.31*close)*(1-open);
}

export class AttackHistory {
  private readonly seen = new Map<string,number>();

  take(id: string): number {
    const kind = id.startsWith('beast-maul') ? 'beast-maul' : id;
    const times = this.seen.get(kind) ?? 0;
    this.seen.set(kind,times+1);
    return times<2 ? 1 : .36;
  }

  clear(): void { this.seen.clear(); }
}

/** The sky is outside WebGL. Put shade behind the canvas, keeping the faces,
 * move panel and buttons above it. No layout reads or additional scene draws. */
class Dusk {
  private veil?: HTMLDivElement;
  private pennant?: HTMLElement | null;

  prepare(canvas?: HTMLCanvasElement) {
    if (!this.veil?.isConnected) {
      const host = canvas?.parentElement;
      const game = host?.closest?.('.play-game');
      if (!host || !game) return;
      this.veil ??= host.ownerDocument.createElement('div');
      this.veil.className = 'kd-duel-shade';
      this.veil.ariaHidden = 'true';
      game.append(this.veil);
      this.pennant = host.querySelector<HTMLElement>('.kd-standard');
    }
  }

  set(canvas: HTMLCanvasElement | undefined, strength: number) {
    if (strength>.012) this.prepare(canvas);
    if (!this.veil) return;
    this.veil.style.opacity = String(Math.min(1,strength*1.38));
    if (this.pennant) this.pennant.style.opacity = strength ? String(1-ramp(strength*4)) : '';
  }

  dispose() { this.veil?.remove(); }
}

// Screen-aligned props can sample the exact crop after the board sets its lens.
// World geometry already inherits this transform through the projection matrix.
const crops = new WeakMap<THREE.Camera,{ zoom: number; x: number; y: number }>();
export const attackZoom = (camera: THREE.Camera): number => crops.get(camera)?.zoom ?? 1;

/** Take the close-up of a capture out of a projected point. The marks of the page stand still while the camera moves,
 * and the page draws them some frames before the camera is back. */
export function atRest(camera: THREE.Camera, point: { x: number; y: number }): void {
  const crop = crops.get(camera);
  if (crop) { point.x = (point.x - crop.x) / crop.zoom; point.y = (point.y - crop.y) / crop.zoom; }
}

/** Compose an off-axis crop with the stage's current camera. The board owns
 * pitch, recoil, aspect, fit and resize. The inverse follows on the same tick. */
export class DuelLens {
  readonly history = new AttackHistory();
  private readonly focus = new THREE.Vector3();
  private readonly offset = new THREE.Vector3();
  private readonly scale = new THREE.Matrix4();
  private readonly dusk = new Dusk();
  private strength = 0;
  private depth = 0;
  private active = false;

  constructor(private readonly host: PaperSceneHost) {}

  prepare(): void { this.dusk.prepare(this.host.renderer?.domElement); }

  start(): void { this.strength = 0; this.depth = 0; }

  // Spells and the kneel keep their broad framing.
  lean(strength: number, a: THREE.Vector3, b: THREE.Vector3, along = .63): void {
    if (this.depth || strength <= this.strength) return;
    this.strength = strength;
    this.focus.lerpVectors(a,b,along);
  }

  track(amount: number, a: THREE.Vector3, b: THREE.Vector3, along: number, across: number, rise: number, depth: number) {
    if (amount<=0 || amount*depth<=this.strength*this.depth) return;
    this.strength = amount;
    this.depth = depth;
    this.offset.set(across*TILE_SIZE,rise*TILE_SIZE,0).applyQuaternion(this.host.camera.quaternion);
    this.focus.lerpVectors(a,b,along).add(this.offset);
  }

  finish(): void {
    const c = this.host.camera;
    if (!this.strength || this.host.reducedMotion) { this.reset(); return; }
    c.updateProjectionMatrix();
    this.active = true;
    this.focus.project(c);
    const {x,y} = this.focus;
    const travel = this.strength*this.depth;
    // At the edge use some of the rail as breathing room behind the defender.
    // A second, smaller push always leads back to the same point, without drift.
    const edge = ramp((Math.max(Math.abs(x),Math.abs(y))-.32)/.55);
    const push = this.depth ? travel*(1-.12*edge) : this.strength * (this.host.isPhone ? .065 : .12);
    const pan = this.depth ? push + Math.min(.86,this.depth)*this.strength*(.93-.22*edge) : push;
    this.scale.makeScale(1 + push, 1 + push, 1).setPosition(-x*pan,-y*pan,0);
    crops.set(c,{ zoom: 1 + push, x: -x*pan, y: -y*pan });
    c.projectionMatrix.premultiply(this.scale);
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    duelCrop.get(this.host.renderer?.domElement)?.(1 + push, -x * pan, -y * pan);
    this.dusk.set(this.host.renderer?.domElement,this.strength*Math.min(1,this.depth*1.4));
  }

  reset(): void {
    this.start();
    if (this.active) {
      crops.delete(this.host.camera);
      this.host.camera.updateProjectionMatrix();
      duelCrop.get(this.host.renderer?.domElement)?.(1, 0, 0);
      this.dusk.set(this.host.renderer?.domElement,0);
    }
    this.active = false;
  }

  dispose(): void { this.reset(); this.dusk.dispose(); }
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
