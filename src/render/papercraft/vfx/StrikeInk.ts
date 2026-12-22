// Two transient batches on the existing board. The first paints light onto the tile plane (depth tested).
// The second holds the moving edge, folded paper and sparks, in a plane parallel to the camera.
// All brush sizes are in squares. One preallocated buffer per plane, no canvas, images or per-hit uploads.
import * as THREE from 'three';
import { BOARD_Y, TILE_SIZE } from '../types';

const STRIDE = 11;
const vertexShader = `
attribute vec4 paint;
attribute vec4 brush;
varying vec4 ink;
varying vec4 stamp;
void main() {
  ink = paint;
  stamp = brush;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}`;
const fragmentShader = `
varying vec4 ink;
varying vec4 stamp;
void main() {
  float r2 = dot(stamp.xy, stamp.xy);
  float falloff = max(0., 1. - r2);
  float fade = stamp.z == 0. ? 1. : pow(falloff, stamp.z);
  gl_FragColor = sRGBTransferEOTF(vec4(ink.rgb, 1.));
  #include <colorspace_fragment>
  // Premultiply the light separately from its coverage. A glint adds, a paper scrap occludes.
  gl_FragColor *= ink.a * fade;
  gl_FragColor.a *= stamp.w;
}`;

export class Brush {
  private readonly geometry = new THREE.BufferGeometry();
  private readonly material: THREE.ShaderMaterial;
  private readonly buffer: THREE.InterleavedBuffer;
  private readonly mesh: THREE.Mesh;
  private readonly data: Float32Array;
  private readonly up = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private x = 0;
  private y = 0;
  private z = 0;
  private n = 0;
  private warm = false;

  constructor(layer: THREE.Group, ground: boolean, quads: number) {
    this.data = new Float32Array(quads * 4 * STRIDE);
    this.buffer = new THREE.InterleavedBuffer(this.data, STRIDE).setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', new THREE.InterleavedBufferAttribute(this.buffer, 3, 0));
    this.geometry.setAttribute('paint', new THREE.InterleavedBufferAttribute(this.buffer, 4, 3));
    this.geometry.setAttribute('brush', new THREE.InterleavedBufferAttribute(this.buffer, 4, 7));
    const indices = new Uint16Array(quads * 6);
    for (let i = 0, j = 0; i < indices.length; i += 6, j += 4) indices.set([j, j+1, j+2, j, j+2, j+3], i);
    this.geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    this.material = new THREE.ShaderMaterial({
      vertexShader, fragmentShader, transparent: true, depthWrite: false, depthTest: ground,
      side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.material.forceSinglePass = true;
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.name = ground ? 'strike-reflection' : 'strike-edge';
    this.mesh.renderOrder = ground ? 1 : 24;
    layer.add(this.mesh);
    this.right.set(TILE_SIZE, 0, 0);
    this.up.set(0, 0, -TILE_SIZE);
    // A degenerate quad in the first board draw warms both buffers and the program. No extra frame at rest.
    this.geometry.setDrawRange(0, 6);
    this.mesh.onAfterRender = () => { this.warm = true; if (!this.n) this.mesh.visible = false; };
  }

  start(rotation?: THREE.Quaternion): void {
    this.n = 0;
    if (rotation) {
      this.right.set(TILE_SIZE, 0, 0).applyQuaternion(rotation);
      this.up.set(0, TILE_SIZE, 0).applyQuaternion(rotation);
    }
  }

  at(x: number, y: number, z: number): this { this.x = x; this.y = y; this.z = z; return this; }
  tile(x: number, z: number): this { return this.at(x, BOARD_Y + 0.045, z); }

  private point(a: number, b: number, rgb: number, alpha: number, u: number, v: number, power: number, coverage: number): void {
    const d = this.data, i = this.n;
    d[i] = this.x + a * this.right.x + b * this.up.x;
    d[i+1] = this.y + a * this.right.y + b * this.up.y;
    d[i+2] = this.z + a * this.right.z + b * this.up.z;
    d[i+3] = (rgb >> 16 & 255) / 255; d[i+4] = (rgb >> 8 & 255) / 255; d[i+5] = (rgb & 255) / 255;
    d[i+6] = alpha; d[i+7] = u; d[i+8] = v; d[i+9] = power; d[i+10] = coverage;
    this.n += STRIDE;
  }

  quad(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number,
       color: number, alpha: number, cover = 1, power = 0): void {
    if (alpha <= 0.001 || this.n + 4 * STRIDE > this.data.length) return;
    this.point(ax, ay, color, alpha, -1, -1, power, cover);
    this.point(bx, by, color, alpha,  1, -1, power, cover);
    this.point(cx, cy, color, alpha,  1,  1, power, cover);
    this.point(dx, dy, color, alpha, -1,  1, power, cover);
  }

  // Coloured light, or a soft pigment wash when cover = 1.
  spot(x: number, y: number, w: number, h: number, color: number, alpha: number, cover = 0, power = 3): void {
    this.quad(x-w, y-h, x+w, y-h, x+w, y+h, x-w, y+h, color, alpha, cover, power);
  }

  // A tapered stroke. A short bright end gives even the smallest ember a direction.
  streak(x: number, y: number, dx: number, dy: number, halfWidth: number, color: number, alpha: number, cover = 0): void {
    const w = halfWidth / (Math.hypot(dx, dy) || 1), u = -dy*w, v = dx*w;
    this.quad(x, y, x+dx*0.7+u, y+dy*0.7+v, x+dx, y+dy, x+dx*0.7-u, y+dy*0.7-v, color, alpha, cover);
  }

  finish(): void {
    this.mesh.visible = !this.warm || this.n > 0;
    if (!this.n) return;
    this.geometry.setDrawRange(0, this.n / (4 * STRIDE) * 6);
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0, this.n);
    this.buffer.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.material.dispose();
    this.geometry.dispose();
  }
}

export class StrikeInk {
  readonly air: Brush;
  readonly floor: Brush;
  private readonly rotation = new THREE.Quaternion();

  constructor(private readonly layer: THREE.Group, private readonly camera: THREE.Camera) {
    this.air = new Brush(layer, false, 512);
    this.floor = new Brush(layer, true, 224);
  }

  start(): void {
    this.air.start(this.layer.getWorldQuaternion(this.rotation).invert().multiply(this.camera.quaternion));
    this.floor.start();
  }

  finish(): void { this.floor.finish(); this.air.finish(); }
  dispose(): void { this.floor.dispose(); this.air.dispose(); }
}
