import * as THREE from 'three';
import { cells } from './PixelGrid';

const ROOM = 512;

/** One colour on a drawing, from its light parts to its dark parts. The dark outline stays. */
export type Look = 'white' | 'ice' | 'char' | 'violet' | 'gold' | 'teal' | 'silver';
export const LOOKS: Record<Look, readonly [string, string, string, string]> = {
  white: ['#fffaec', '#fffaec', '#fffaec', '#fffaec'],
  ice: ['#f4fdff', '#b7e2f5', '#79b2d8', '#4a75a8'], char: ['#e2521e', '#8a261e', '#542228', '#3a2230'],
  violet: ['#f6e6ff', '#c79af0', '#7e46c0', '#43206e'], gold: ['#fffdeb', '#ffe68c', '#f5b838', '#a8641e'],
  teal: ['#e6fff8', '#7ae8d0', '#26a69c', '#105c64'], silver: ['#ffffff', '#ceddf0', '#8ca4cc', '#506296'],
};
const looks = Object.keys(LOOKS) as Look[];

/** Drawn blocks and atlas cells on the figures' own grid. One draw call holds every pixel of an attack.
 * All sizes are art pixels from an anchor that lies on a whole device pixel; y goes up. */
export class PixelInk {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly place = new THREE.InstancedBufferAttribute(new Float32Array(ROOM * 4), 4);
  private readonly source = new THREE.InstancedBufferAttribute(new Float32Array(ROOM * 4), 4);
  private readonly paint = new THREE.InstancedBufferAttribute(new Float32Array(ROOM * 4), 4);
  private readonly view = new THREE.Vector2();
  private readonly tone = new THREE.Color();
  private readonly tones = new Map<string, readonly [number, number, number]>();
  private readonly grain = { value: 1 };
  private x = 0;
  private y = 0;
  private count = 0;

  /** `order` is the place among the figures, which draw at 3: less is the floor, more is the air in front of everybody. */
  constructor(atlas: THREE.Texture, private readonly canvas: HTMLCanvasElement, order = 21) {
    const geometry = new THREE.InstancedBufferGeometry(), quad = new THREE.PlaneGeometry();
    geometry.index = quad.index;
    geometry.setAttribute('position', quad.attributes.position);
    geometry.setAttribute('uv', quad.attributes.uv);
    for (const [name, buffer] of [['place', this.place], ['source', this.source], ['paint', this.paint]] as const)
      geometry.setAttribute(name, buffer.setUsage(THREE.DynamicDrawUsage));
    geometry.instanceCount = 0;
    this.mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      uniforms: {
        atlas: { value: atlas }, view: { value: this.view }, zoom: this.grain,
        inks: { value: looks.flatMap(look => LOOKS[look].map(c => { const [r, g, b] = this.rgb(c); return new THREE.Vector3(r, g, b); })) },
      },
      transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        uniform vec2 view;
        attribute vec4 place, source, paint;
        varying vec4 from, tint;
        varying vec2 corner;
        void main() {
          from = source; tint = paint;
          // A cell counts its texels from its exact corner, as the figures do. The drawn corner is rounded.
          corner = place.xy + (source.z < .5 ? vec2(0.) : paint.yz);
          gl_Position = vec4(2.*(place.xy + uv*place.zw)/view - 1., 0., 1.);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D atlas;
        uniform float zoom;
        varying vec4 from, tint;
        varying vec2 corner;
        uniform vec3 inks[${looks.length * 4}];
        const float grid[16] = float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);
        void main() {
          if (from.z < .5) { gl_FragColor = vec4(tint.rgb,1.); return; }
          vec2 t = floor((gl_FragCoord.xy - corner)/zoom + .0001);
          t = vec2(tint.a < 0. ? from.z - 1. - t.x : t.x, from.w - 1. - t.y);
          if (any(lessThan(t,vec2(0.))) || any(greaterThanEqual(t,from.zw))) discard;
          vec4 c = texelFetch(atlas, ivec2(from.xy + t), 0);
          if (c.a < .5) discard;
          // The tens hold the look, the units hold how much of the drawing is gone, in eighths.
          int look = int(tint.r + .5) / 10, gone = int(tint.r + .5) - look*10;
          if (gone > 0 && grid[(int(t.y)%4)*4 + int(t.x)%4] < float(gone*2)) discard;
          float luma = dot(c.rgb,vec3(.3,.59,.11));
          if (look > 0 && luma > .17) c.rgb = inks[(look-1)*4 + (luma > .745 ? 0 : luma > .51 ? 1 : luma > .314 ? 2 : 3)];
          gl_FragColor = vec4(c.rgb,1.);
        }`,
    }));
    this.mesh.name = 'kd-pixel-ink';
    this.mesh.renderOrder = order;
    this.mesh.frustumCulled = this.mesh.visible = false;
    this.mesh.raycast = () => {};
  }

  start(zoom: number): void {
    this.count = 0;
    this.grain.value = zoom;
    this.view.set(this.canvas.width, this.canvas.height);
  }

  /** Set the anchor, in device pixels from the lower left. */
  at(x: number, y: number): this { this.x = Math.round(x); this.y = Math.round(y); return this; }

  block(x: number, y: number, w: number, h: number, colour: string): void {
    const [r, g, b] = this.rgb(colour);
    this.push(x, y, w, h, 0, 0, 0, 0, r, g, b, 1);
  }

  /** A square dot of `size` about a point. The point rounds to the grid once, so its edges stay whole. */
  dot(x: number, y: number, size: number, colour: string): void {
    const half = Math.floor(size / 2);
    this.block(Math.round(x) - half, Math.round(y) - half, size, size, colour);
  }

  /** One atlas cell about its middle. */
  cell(key: string, x: number, y: number, flip = false): void {
    const [sx, sy, w, h] = cells[key];
    this.push(Math.round(x) - Math.floor(w / 2), Math.round(y) - Math.floor(h / 2), w, h, sx, sy, w, h, 0, 0, 0, flip ? -1 : 1);
  }

  /** One atlas cell on its own pivot and foot line, as a figure stands. `gone` takes it away in eighths.
   * `sunk` rows are under the floor. `rows` keeps only that many rows from the bottom. */
  stamp(key: string, x = 0, y = 0, flip = false, gone = 0, look?: Look, sunk = 0, rows = Infinity): void {
    const [sx, sy, w, h, pivot, below = 0] = cells[key], high = Math.min(rows, h - Math.max(0, Math.round(sunk)));
    if (gone >= 8 || high <= 0) return;
    this.push(Math.round(x) - (flip ? w - pivot : pivot), Math.round(y) - (sunk > 0 ? 0 : below), w, high, sx, rows < h ? sy + h - high : sy, w, high,
      (look ? looks.indexOf(look) + 1 : 0) * 10 + Math.max(0, Math.floor(gone)), 0, 0, flip ? -1 : 1);
  }

  /** A part of a cell, `w` by `h` from its own upper left corner (px, py), about its middle. */
  chip(key: string, px: number, py: number, w: number, h: number, x: number, y: number, flip = false, gone = 0, look?: Look): void {
    const [sx, sy] = cells[key];
    this.push(Math.round(x) - (w >> 1), Math.round(y) - (h >> 1), w, h, sx + px, sy + py, w, h,
      (look ? looks.indexOf(look) + 1 : 0) * 10 + Math.floor(gone), 0, 0, flip ? -1 : 1);
  }

  finish(): void {
    const { geometry } = this.mesh;
    this.mesh.visible = this.count > 0;
    geometry.instanceCount = this.count;
    if (!this.count) return;
    for (const buffer of [this.place, this.source, this.paint]) {
      buffer.clearUpdateRanges();
      buffer.addUpdateRange(0, this.count * 4);
      buffer.needsUpdate = true;
    }
  }

  dispose(): void { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }

  private rgb(colour: string) {
    let c = this.tones.get(colour);
    // The canvas takes these numbers as they are, as it takes the figures' texels.
    if (!c) { this.tone.setStyle(colour, THREE.LinearSRGBColorSpace); this.tones.set(colour, c = [this.tone.r, this.tone.g, this.tone.b]); }
    return c;
  }

  private push(x: number, y: number, w: number, h: number, sx: number, sy: number, sw: number, sh: number, r: number, g: number, b: number, a: number): void {
    if (this.count >= ROOM) return;
    const z = this.grain.value, i = this.count++;
    // Round each edge, not each size: neighbours meet on every screen.
    const left = this.x + Math.round(x * z), low = this.y + Math.round(y * z);
    this.place.setXYZW(i, left, low, this.x + Math.round((x + w) * z) - left, this.y + Math.round((y + h) * z) - low);
    this.source.setXYZW(i, sx, sy, sw, sh);
    this.paint.setXYZW(i, r, sw ? this.x + x * z - left : g, sw ? this.y + y * z - low : b, a);
  }
}
