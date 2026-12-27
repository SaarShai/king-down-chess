import * as THREE from 'three';
import type { RuntimeBank } from '../painted/character-runtime.mjs';
import { TILE_SIZE, type PaperPieceHandle } from './types';

export type Sole = readonly [left: number, right: number, lift: number, band?: number];
type Layout = Record<string, readonly Sole[]>;
const CENTRE: readonly Sole[] = [[-16, 16, 0]];
// The first match can open offline before the detailed impressions have been cached.
const BASIC: Layout = {
  rook: [[-50, -16, 0], [8, 31, 1]],
  guard: [[-22, -4, 1], [3, 21, 0]],
  queen: [[-29, 26, 0]],
  pawn: [[-31, -14, 0], [8, 30, 2]],
  ogre: [[-46, -24, 0], [11, 41, 1]],
};

// The two halves of a card share one footprint. A broad, soft penumbra connects the two soles
// to the directional shadow. The darker marks under the soles separate as the figure leaves the floor.
export function footLight(): THREE.InstancedMesh {
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    uniforms: { ink: { value: null }, bands: { value: 0 } },
    vertexShader: /* glsl */ `
varying vec2 point;
varying vec3 shade;
void main() {
  shade=instanceColor;
  point=vec2(uv.x,1.-uv.y);
  gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
}`,
    fragmentShader: /* glsl */ `
uniform sampler2D ink;
uniform float bands;
varying vec2 point;
varying vec3 shade;
void main() {
  if(shade.b>0.) {
    float a=texture2D(ink,vec2(point.x,(shade.b-1.+point.y)*bands)).r;
    gl_FragColor=vec4(.0008,.0004,.002,a*shade.r);
  } else {
    vec2 d=abs(point*2.-1.)-vec2(shade.g,0.);
    float s=max(0.,1.-dot(d,d));
    gl_FragColor=vec4(.005,.004,.012,s*s*s*shade.r);
  }
  #include <colorspace_fragment>
}`,
  });
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), material, 64 * 3);
  mesh.setColorAt(0, weight);
  mesh.userData.white = mesh.userData.black = BASIC;
  mesh.name = 'kd-foot-ao';
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  mesh.raycast = () => {};
  return mesh;
}
const matrix = new THREE.Matrix4(), weight = new THREE.Color();
const planted = new THREE.Vector3();
function print(mesh: THREE.InstancedMesh, x: number, y: number, z: number, w: number, d: number, opacity: number, pair = 0, row = 0): void {
  matrix.makeScale(w, 1, d).setPosition(x, y + 0.006, z);
  mesh.setMatrixAt(mesh.count, matrix);
  mesh.setColorAt(mesh.count++, weight.setRGB(opacity, pair, row));
}

export interface SoleProjection { foot: THREE.Vector3; stride: number; /** an approved film draws his shade so much wider or narrower than at rest */ wide?: number }
export interface GroundedPiece extends PaperPieceHandle {
  /** A screen-aligned figure supplies its projected sole and world units per hundredth of height. */
  projectFeet?(): SoleProjection;
  readonly currentBank?: (RuntimeBank & { planted?: readonly Sole[] }) | null;
  readonly footOpacity?: number;
  readonly yScale?: number;
}

export function addFootLight(mesh: THREE.InstancedMesh, p: GroundedPiece, stand: number, ground: number, sin = 0, cos = 1, stamp?: SoleProjection): void {
  stand *= p.footOpacity ?? 1;
  if (!stand) return;
  // During a strike the hinge steps away from the root while its logical square stays put.
  planted.copy(p.hingeGroup.position);
  if (planted.lengthSq() && p.hingeGroup.parent) planted.applyQuaternion(p.hingeGroup.parent.quaternion);
  const { x, y, z } = stamp?.foot ?? planted.multiplyScalar(p.root.scale.x).add(p.root.position);
  const bank = p.currentBank;
  const black = bank?.army === 'black' && bank.character !== 'symbol';
  const layout: Layout = black ? mesh.userData.black : mesh.userData.white;
  const feet = bank?.planted || layout[bank?.character ?? ''] || CENTRE;
  const hop = Math.min(1, Math.max(0, (y - ground) / (0.35 * TILE_SIZE)));
  const stride = stamp?.stride ?? p.height * p.root.scale.x * p.hingeGroup.scale.x / (p.yScale ?? 1) / 100;
  const unit = Math.abs(stride); // A mirrored fighter moves its soles, never the width of their shadows.
  const left = feet[0][0], right = feet[feet.length - 1][1];
  const span = (right - left) * unit;
  const atRest = bank?.kind === 'still' || bank?.kind === 'idle';
  const registered = atRest && feet[0][3];
  const shade = stand * (1 - hop * 0.65);
  // Offset in light space, even as the board underneath turns.
  print(mesh, x + (right + left) * 0.5 * stride - (.048 * cos + .026 * sin) * TILE_SIZE,
    ground, z + (.026 * cos - .048 * sin) * TILE_SIZE,
    (span + (registered ? .39 : .53) * TILE_SIZE) * (1 + hop * .25) * (stamp?.wide ?? 1), TILE_SIZE * ((registered ? .33 : .40) + hop * .13), 0.58 * shade);
  if (hop >= 1) return;
  // As a pose turns, use one softer shade under the shifting weight instead of stamping the idle feet.
  for (const [a, b, lift, band] of atRest ? feet : CENTRE) {
    print(mesh, x + (a + b) * 0.5 * stride, ground, z - lift * unit * (black ? 1.2 : 1),
      (b - a) * unit * 1.53 + TILE_SIZE * 0.115, TILE_SIZE * (0.158 + hop * 0.12),
      (1 - hop) * stand, atRest && bank.character === 'beast' && !black ? .225 : 0, band);
  }
}
