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
  float fade = stamp.z < 0. ? smoothstep(.06, 1., r2) : stamp.z == 0. ? 1. : pow(falloff, stamp.z);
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
  private priming = true;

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
    this.mesh.onAfterRender = () => { this.priming = false; if (!this.n) this.mesh.visible = false; };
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

  /** Project a point in the layer onto this brush's plane in squares. */
  project(point: THREE.Vector3, out: THREE.Vector2): THREE.Vector2 {
    const x = point.x - this.x, y = point.y - this.y, z = point.z - this.z;
    const u = this.right, v = this.up;
    return out.set(x*u.x + y*u.y + z*u.z, x*v.x + y*v.y + z*v.z).divideScalar(TILE_SIZE*TILE_SIZE);
  }

  /** Invert the projected board axes. Return the horizontal slide in board
   * units that brings a painted point onto the centre of this brush. */
  slide(point: THREE.Vector2): void {
    const u = this.right, v = this.up, { x,y } = point;
    const det = u.x*v.z - u.z*v.x;
    if (Math.abs(det) < 1e-6) { point.set(0,0); return; }
    point.set(u.z*y-v.z*x, v.x*x-u.x*y).multiplyScalar(TILE_SIZE*TILE_SIZE/det);
  }

  /** Cool shadow on the tiles outside the duel. Clip to the playable board, leaving the rim untouched. */
  shade(x: number, z: number, amount: number): void {
    if (amount < 0.001 || this.n + 4 * STRIDE > this.data.length) return;
    const cx = x / TILE_SIZE, cy = -z / TILE_SIZE;
    this.tile(0, 0);
    for (const [u,v] of [[-4,-4],[4,-4],[4,4],[-4,4]]) {
      this.point(u, v, 0x0b1830, amount, (u-cx)/3.5, (v-cy)/3.3, -1, 1);
    }
  }

  // Shade the outside figures as well as the rim without touching scene lighting or allocating a texture.
  vignette(x: number, y: number, alpha: number, focus = 0): void {
    if (alpha < .001 || this.n + 4*STRIDE > this.data.length) return;
    const q = 12, u = q / (3.35-.62*focus), v = q / (3.16-.29*focus);
    this.point(x-q,y-q,0x041129,alpha,-u,-v,-1,1);
    this.point(x+q,y-q,0x041129,alpha,u,-v,-1,1);
    this.point(x+q,y+q,0x041129,alpha,u,v,-1,1);
    this.point(x-q,y+q,0x041129,alpha,-u,v,-1,1);
  }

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

  /** A pool on the stone, clipped at the inside of the frame. Coordinates
   * are in squares from board centre, so the falloff stays round at a corner. */
  reflection(x: number, y: number, w: number, h: number, color: number, alpha: number): void {
    if (alpha<.002 || this.n + 4*STRIDE>this.data.length) return;
    const l = Math.max(-3.98,x-w), r = Math.min(3.98,x+w);
    const b = Math.max(-3.98,y-h), t = Math.min(3.98,y+h);
    if (l>=r || b>=t) return;
    this.tile(0,0);
    this.point(l,b,color,alpha,(l-x)/w,(b-y)/h,3,0);
    this.point(r,b,color,alpha,(r-x)/w,(b-y)/h,3,0);
    this.point(r,t,color,alpha,(r-x)/w,(t-y)/h,3,0);
    this.point(l,t,color,alpha,(l-x)/w,(t-y)/h,3,0);
  }

  // A tapered stroke. A short bright end gives even the smallest ember a direction.
  streak(x: number, y: number, dx: number, dy: number, halfWidth: number, color: number, alpha: number, cover = 0): void {
    const w = halfWidth / (Math.hypot(dx, dy) || 1), u = -dy*w, v = dx*w;
    this.quad(x, y, x+dx*0.7+u, y+dy*0.7+v, x+dx, y+dy, x+dx*0.7-u, y+dy*0.7-v, color, alpha, cover);
  }

  discard(): void {
    this.data.fill(0,0,4*STRIDE);
    this.n = 0;
  }

  finish(): void {
    this.mesh.visible = this.priming || this.n > 0;
    if (!this.n) return;
    // A cancel before the first draw must never expose the data that replaced the priming quad.
    this.priming = false;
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
    // The kneel overlaps both landing clouds, the impact and fourteen folded vanes.
    this.floor = new Brush(layer, true, 384);
  }

  /** Exercise the brush data path once, before a player can strike. Keep
   * the priming quad degenerate even if preparation precedes the first draw. */
  prepare(): void {
    this.start();
    this.floor.shade(0,0,.5);
    this.floor.spot(0,0,1,1,0xd86523,.7);
    this.air.vignette(0,0,.8);
    this.air.streak(0,0,.1,.2,.01,0xffddb2,.6);
    this.air.discard();
    this.floor.discard();
  }

  start(): void {
    this.air.start(this.layer.getWorldQuaternion(this.rotation).invert().multiply(this.camera.quaternion));
    this.floor.start();
  }

  finish(): void { this.floor.finish(); this.air.finish(); }
  /** A clear has no vertices to project. Avoid updating the whole layer's world matrix on a tap. */
  clear(): void { this.air.start(); this.floor.start(); this.finish(); }
  dispose(): void { this.floor.dispose(); this.air.dispose(); }
}
