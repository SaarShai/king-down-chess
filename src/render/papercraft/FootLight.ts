import * as THREE from 'three';
import type { RuntimeBank } from '../painted/character-runtime.mjs';
import { TILE_SIZE, type PaperPieceHandle } from './types';

// Outer edges of the planted soles (or hem) and their heights above the pivot. Measured in hundredths
// of the painted body height, before the camera projects the figure.
export type Sole = readonly [left: number, right: number, lift: number];
const FEET: Record<string, readonly Sole[]> = {
  archer: [[-12, 3, 0], [6, 12, 4]],
  beast: [[-18, 16, 0]],
  bishop: [[-20, 16, 0]],
  guard: [[-22, -4, 1], [3, 21, 0]],
  knight: [[-22, -9, 0], [2, 19, 5]],
  maester: [[-24, -4, 3], [12, 26, 0]],
  ogre: [[-46, -24, 0], [11, 41, 1]],
  paladin: [[-14, -4, 0], [0, 15, 3]],
  pawn: [[-31, -14, 0], [8, 30, 2]],
  queen: [[-29, 26, 0]],
  rook: [[-51, -16, 0], [8, 31, 1]],
  'king-flame': [[-18, -7, 0], [4, 21, 4]],
  'king-frost': [[-18, 18, 0]],
  'king-mud': [[-34, -23, 5], [-7, 7, 0]],
  'king-shadow': [[-10, 8, 0]],
  'king-spirit': [[-33, -6, 0], [1, 27, 2]],
  'king-stratus': [[-23, 9, 0], [12, 19, 0]],
};
// The black paintings have different boot positions. Keep the dark cores on the lowest
// opaque part of each foot, even where the nearer foot partly hides the other one.
const BLACK_FEET: Record<string, readonly Sole[]> = {
  beast: [[-15, 4, 0], [5, 16, 2]],
  bishop: [[-20, -11, 3], [8, 17, 0]],
  guard: [[-22, -8, 0], [8, 22, 0]],
  knight: [[-22, -9, 0], [3, 19, 4]],
  pawn: [[-31, -15, 0], [12, 31, 2]],
  ogre: [[-46, -23, 0], [16, 41, 2]],
  paladin: [[-14, -4, 0], [5, 16, 2]],
  rook: [[-49, -16, 0], [9, 30, 0]],
};
const CENTRE: readonly Sole[] = [[-16, 16, 0]];

// The two halves of a card share one footprint. A broad, soft penumbra connects the two soles
// to the directional shadow. The darker marks under the soles separate as the figure leaves the floor.
export function footLight(): THREE.InstancedMesh {
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    vertexShader: /* glsl */ `
      varying vec2 vPoint;
      varying vec2 vWeight;
      void main() {
        vWeight = instanceColor.rg;
        vPoint = 2.0 * uv - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vPoint;
      varying vec2 vWeight;
      void main() {
        vec2 d = vec2(abs(vPoint.x) - vWeight.y, vPoint.y);
        float shade = max(0., 1. - dot(d, d));
        gl_FragColor = vec4(.005, .004, .012, shade * shade * shade * vWeight.x);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), material, 64 * 3);
  mesh.setColorAt(0, weight);
  mesh.name = 'kd-foot-ao';
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  mesh.raycast = () => {};
  return mesh;
}
const matrix = new THREE.Matrix4(), weight = new THREE.Color();
const planted = new THREE.Vector3();
function print(mesh: THREE.InstancedMesh, x: number, y: number, z: number, w: number, d: number, opacity: number, pair = 0): void {
  matrix.makeScale(w, 1, d).setPosition(x, y + 0.006, z);
  mesh.setMatrixAt(mesh.count, matrix);
  mesh.setColorAt(mesh.count++, weight.setRGB(opacity, pair, 0));
}

export interface GroundedPiece extends PaperPieceHandle {
  readonly currentBank?: (RuntimeBank & { planted?: readonly Sole[] }) | null;
  readonly footOpacity?: number;
  readonly yScale?: number;
}

export function addFootLight(mesh: THREE.InstancedMesh, p: GroundedPiece, stand: number, ground: number, sin = 0, cos = 1): void {
  stand *= p.footOpacity ?? 1;
  if (!stand) return;
  // During a strike the hinge steps away from the root while its logical square stays put.
  planted.copy(p.hingeGroup.position);
  if (planted.lengthSq() && p.hingeGroup.parent) planted.applyQuaternion(p.hingeGroup.parent.quaternion);
  const { x, y, z } = planted.multiplyScalar(p.root.scale.x).add(p.root.position);
  const bank = p.currentBank;
  const black = bank?.army === 'black' && bank.character !== 'symbol';
  const feet = bank?.planted || (black && BLACK_FEET[bank.character]) || FEET[bank?.character ?? ''] || CENTRE;
  const hop = Math.min(1, Math.max(0, (y - ground) / (0.35 * TILE_SIZE)));
  const stride = p.height * p.root.scale.x * p.hingeGroup.scale.x / (p.yScale ?? 1) / 100;
  const unit = Math.abs(stride); // A mirrored fighter moves its soles, never the width of their shadows.
  const left = feet[0][0], right = feet[feet.length - 1][1];
  const span = (right - left) * unit;
  const shade = stand * (1 - hop * 0.65);
  // Offset in light space, even as the board underneath turns.
  print(mesh, x + (right + left) * 0.5 * stride - (.048 * cos + .026 * sin) * TILE_SIZE,
    ground, z + (.026 * cos - .048 * sin) * TILE_SIZE,
    (span + 0.53 * TILE_SIZE) * (1 + hop * 0.25), TILE_SIZE * (0.40 + hop * 0.13), 0.58 * shade);
  if (hop >= 1) return;
  // As a pose turns, use one softer shade under the shifting weight instead of stamping the idle feet.
  const atRest = bank?.kind === 'still' || bank?.kind === 'idle';
  for (const [a, b, lift] of atRest ? feet : CENTRE) {
    print(mesh, x + (a + b) * 0.5 * stride, ground, z - lift * unit * (black ? 1.2 : 1),
      (b - a) * unit * 1.53 + TILE_SIZE * 0.115, TILE_SIZE * (0.158 + hop * 0.12),
      (1 - hop) * stand, atRest && bank.character === 'beast' && !black ? .225 : 0);
  }
}
