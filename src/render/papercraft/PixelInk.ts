import * as THREE from 'three';
import { cells, onePixel, stepOf, type Cell } from './PixelGrid';

const ROOM = 512;

/** One colour on a drawing, from its light parts to its dark parts. The dark outline stays. */
export type Look = 'white' | 'ice' | 'char' | 'violet' | 'gold' | 'teal' | 'silver' | 'fire' | 'night' | 'frost' | 'stone' | 'feather' | 'ghost';
export const LOOKS: Record<Look, readonly [string, string, string, string]> = {
  white: ['#fffaec', '#fffaec', '#fffaec', '#fffaec'],
  ice: ['#f4fdff', '#b7e2f5', '#79b2d8', '#4a75a8'], char: ['#e2521e', '#8a261e', '#542228', '#3a2230'],
  violet: ['#f6e6ff', '#c79af0', '#7e46c0', '#43206e'], gold: ['#fffdeb', '#ffe68c', '#f5b838', '#a8641e'],
  teal: ['#e6fff8', '#7ae8d0', '#26a69c', '#105c64'], silver: ['#ffffff', '#ceddf0', '#8ca4cc', '#506296'],
  fire: ['#fffbe0', '#ffd24a', '#ff7a1a', '#c02a14'], night: ['#c79af0', '#6a34a6', '#371a5c', '#160a28'],
  frost: ['#f2ffff', '#8df1f2', '#36b4cc', '#124e70'], stone: ['#fbeed2', '#d6b98c', '#96704a', '#42291c'],
  feather: ['#ffffff', '#dcecfa', '#9dbbdc', '#3f5680'], ghost: ['#ffffff', '#f0e2f8', '#bfa3d6', '#75568f'],
};
const looks = Object.keys(LOOKS) as Look[];
/** The shapes that the card draws by itself, on the same grid and without a picture. */
const enum Shape { Light = 1, Shade, Burst, Beam, Blade, Flame, Bolt }

/** Drawn blocks and atlas cells on the figures' own grid. One draw call holds every pixel of an attack.
 * All sizes are art pixels from an anchor that lies on a whole device pixel; y goes up. */
export class PixelInk {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly place: THREE.InstancedBufferAttribute;
  private readonly source: THREE.InstancedBufferAttribute;
  private readonly paint: THREE.InstancedBufferAttribute;
  private readonly view = new THREE.Vector2();
  private readonly tone = new THREE.Color();
  private readonly tones = new Map<string, readonly [number, number, number]>();
  private readonly grain = { value: 1 };
  private x = 0;
  private y = 0;
  private count = 0;

  /** `order` is the place among the figures, which draw at 3: less is the floor, more is the air in front of everybody. */
  /** `table`: the cells of another sheet. Such a sheet can have thin colour, as ice and light have. */
  constructor(atlas: THREE.Texture, private readonly canvas: HTMLCanvasElement, order = 21, private readonly table?: Record<string, Cell>, room = ROOM) {
    const buffer = () => new THREE.InstancedBufferAttribute(new Float32Array(room * 4), 4);
    this.place = buffer(); this.source = buffer(); this.paint = buffer();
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
      // Light adds to the board; everything else covers it whole.
      defines: table ? { THIN: '' } : {},
      transparent: true, premultipliedAlpha: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        uniform vec2 view;
        uniform float zoom;
        attribute vec4 place, source, paint;
        varying vec4 from, tint;
        varying vec2 corner, size;
        void main() {
          from = source; tint = paint; size = place.zw/zoom;
          // A cell counts its texels from its exact corner, as the figures do. The drawn corner is rounded.
          corner = place.xy + (source.z < .5 ? vec2(0.) : paint.yz);
          gl_Position = vec4(2.*(place.xy + uv*place.zw)/view - 1., 0., 1.);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D atlas;
        uniform vec2 view;
        uniform float zoom;
        varying vec4 from, tint;
        varying vec2 corner, size;
        uniform vec3 inks[${looks.length * 4}];
        const float grid[16] = float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);
        // The tens hold the look, the units hold how much of the drawing is gone, in eighths.
        vec4 solid(int tone, vec2 t) {
          int look = int(tint.r + .5) / 10, gone = int(tint.r + .5) - look*10;
          if (gone > 0 && grid[(int(t.y)%4)*4 + int(t.x)%4] < float(gone*2)) discard;
          return vec4(inks[max(look-1,0)*4 + tone],1.);
        }
        vec4 shape(vec2 t) {
          int kind = int(from.x + .5);
          vec2 p = t + .5, v = p/size*2. - 1.;
          float r = length(v), step4 = (grid[(int(t.y)%4)*4 + int(t.x)%4] + .5)/16.;
          if (kind < 3) {
            // Three flat steps. Only a narrow edge between two steps is woven.
            float level = kind == 1 ? (1. - r)*3. : (r*size.x*.5 - from.y)/26.;
            if (level <= 0.) discard;
            float s = tint.a*min(3., floor(level) + step(step4, fract(level)/.4))/3.;
            // The picture ends in the sky, so dusk gets thin there: no straight line through the sun.
            if (kind == 2) { float up = (view.y - gl_FragCoord.y)/zoom/3.; s *= min(1., (floor(up) + step(step4, fract(up)))/9.); }
            return vec4(tint.rgb*s, s*from.w);
          }
          if (kind == 3) {
            float turn = atan(v.y,v.x)/6.2831853*from.w + .25, ray = abs(fract(turn) - .5)*2.;
            float d = r/(mix(from.y, 1., ray*ray)*(mod(floor(turn + .5),2.) < .5 ? 1. : .72));
            if (d >= 1.) discard;
            return solid(d < .5 ? 0 : d < .72 ? 1 : d < .88 ? 2 : 3, t);
          }
          if (kind == 4) {
            float d = abs(v.x)/(1. - from.w*fract(sin(floor(t.y/4.)*12.9898 + from.y)*43758.5453));
            if (from.w <= 0. && d > .8 && step4 > (1. - d)/.2) discard;
            if (d >= 1.) discard;
            return solid(d < .42 ? 0 : d < .64 ? 1 : d < .84 ? 2 : 3, t);
          }
          // A blade, a flame or a bolt: from its base to its point, light on one side, dark on the other.
          vec2 way = vec2(from.y,from.w), n = normalize(way), room = vec2(tint.g + abs(tint.b) + 1.);
          vec2 q = p - vec2(way.x < 0. ? size.x - room.x : room.x, way.y < 0. ? size.y - room.y : room.y);
          float s = dot(q,n)/length(way), a = q.y*n.x - q.x*n.y - tint.b*s*s, h = tint.g*(s < .3 ? .4 + 2.*s : (1. - s)/.7);
          if (kind == 7) {
            // Lightning, or a crack: one line that turns at uneven places.
            float k = s*6., own = way.x*.37 + way.y*.71, c0 = floor(k);
            vec2 turn = fract(sin(vec2(c0,c0 + 1.)*12.9898 + own)*43758.5453) - .5;
            float d = abs(q.y*n.x - q.x*n.y - mix(turn.x,turn.y,fract(k))*2.*tint.b*min(1.,k)), w = tint.g*(1. - .65*s);
            if (s < 0. || s > 1. || d > w) discard;
            return solid(d < w*.45 ? 0 : d < w*.72 ? 1 : 3, t);
          }
          if (kind == 6) {
            // A flame has ragged sides and a white heart.
            h *= .72 + .28*fract(sin(floor(s*length(way)/3.)*78.233 + tint.b*3. + sign(a))*43758.5453);
            float d = abs(a)/h + s*.34;
            if (s < 0. || s > 1. || abs(a) > h) discard;
            return solid(d < .42 ? 0 : d < .72 ? 1 : d < 1.05 ? 2 : 3, t);
          }
          if (s < 0. || s > 1. || abs(a) > h) discard;
          return solid(h > 2.2 && abs(a) > h - 1.1 ? 3 : a > 0. ? (s > .45 ? 0 : 1) : (s > .7 ? 1 : 2), t);
        }
        void main() {
          vec2 t = floor((gl_FragCoord.xy - corner)/zoom + .0001);
          if (from.z < .5) { gl_FragColor = from.x < .5 ? vec4(tint.rgb*tint.a,tint.a) : shape(t); return; }
          t = vec2(tint.a < 0. ? from.z - 1. - t.x : t.x, from.w - 1. - t.y);
          if (any(lessThan(t,vec2(0.))) || any(greaterThanEqual(t,from.zw))) discard;
          vec4 c = texelFetch(atlas, ivec2(from.xy + t), 0);
          #ifdef THIN
            if (c.a < .02 || int(tint.r + .5) > 0 && grid[(int(t.y)%4)*4 + int(t.x)%4] < float(int(tint.r + .5)*2)) discard;
            gl_FragColor = vec4(c.rgb*c.a, abs(tint.a) > 1.5 ? c.a*.62 : c.a); // light adds more than it covers
            return;
          #endif
          if (c.a < .5) discard;
          float luma = dot(c.rgb,vec3(.3,.59,.11)), side = abs(tint.a) - 3.;
          if (side > -1.5) {
            // Light from the left, from behind or from the right: only the edge that looks at it.
            vec2 o = t + (side == 0. ? vec2(0.,-2.) : vec2(2.*side*sign(tint.a),0.));
            if (o.x >= 0. && o.x < from.z && o.y >= 0. && texelFetch(atlas, ivec2(from.xy + o), 0).a > .5) discard;
            gl_FragColor = solid(luma > .4 ? 0 : 1, t);
            return;
          }
          vec4 dyed = solid(luma > .745 ? 0 : luma > .51 ? 1 : luma > .314 ? 2 : 3, t);
          gl_FragColor = vec4(tint.r > 9.5 && luma > .17 ? dyed.rgb : c.rgb,1.);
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
  at(x: number, y: number): this { const step = onePixel ? stepOf(this.grain.value) : 1; this.x = Math.round(x / step) * step; this.y = Math.round(y / step) * step; return this; }

  /** `cover`: below 1 the board shows through, as under a shade. */
  block(x: number, y: number, w: number, h: number, colour: string, cover = 1): void {
    const [r, g, b] = this.rgb(colour);
    this.push(x, y, w, h, 0, 0, 0, 0, r, g, b, cover);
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
    const [sx, sy, w, h, pivot, below = 0] = (this.table ?? cells)[key], high = Math.min(rows, h - Math.max(0, Math.round(sunk)));
    if (gone >= 8 || high <= 0) return;
    this.push(Math.round(x) - (flip ? w - pivot : pivot), Math.round(y) - (sunk > 0 ? 0 : below), w, high, sx, rows < h ? sy + h - high : sy, w, high,
      look ? this.dye(look, gone) : Math.max(0, Math.floor(gone)), 0, 0, flip ? -1 : 1);
  }

  /** Light on the edge of a cell that stands as in `stamp`. */
  rim(key: string, side: -1 | 0 | 1, flip: boolean, look: Look, gone = 0): void {
    const [sx, sy, w, h, pivot, below = 0] = cells[key];
    if (gone < 8) this.push(-(flip ? w - pivot : pivot), -below, w, h, sx, sy, w, h, this.dye(look, gone), 0, 0, (3 + side) * (flip ? -1 : 1));
  }

  /** Light of a fire that lies on the stone (a sheet with thin colour). */
  shine(key: string, flip = false): void {
    const [sx, sy, w, h, pivot, below = 0] = (this.table ?? cells)[key];
    this.push(-(flip ? w - pivot : pivot), -below, w, h, sx, sy, w, h, 0, 0, 0, flip ? -2 : 2);
  }

  // The shapes below come from the card itself: hard blocks on the figures' grid, in the four inks of one look.
  private dye(look: Look, gone: number): number { return (looks.indexOf(look) + 1) * 10 + Math.max(0, Math.floor(gone)); }
  private shape(kind: Shape, x: number, y: number, w: number, h: number, a: number, b: number, look: Look, gone: number): void {
    if (gone < 8 && w > 0 && h > 0) this.push(Math.round(x), Math.round(y), Math.round(w), Math.round(h), kind, a, 0, b, this.dye(look, gone), 0, 0, 1);
  }
  /** Light that falls on the board and the figures round a point, in three flat steps. `cover` is how much of their own colour it hides. */
  light(x: number, y: number, rx: number, ry: number, colour: string, strong: number, cover = .5): void {
    if (strong <= 0 || rx <= 0) return;
    const [r, g, b] = this.rgb(colour);
    this.push(Math.round(x - rx), Math.round(y - ry), Math.round(2 * rx), Math.round(2 * ry), Shape.Light, 0, 0, cover, r, g, b, strong);
  }
  /** Dusk over the whole board, but not within `hole` of a point. */
  shade(x: number, y: number, hole: number, colour: string, strong: number): void {
    if (strong <= 0) return;
    const [r, g, b] = this.rgb(colour), far = Math.round(Math.hypot(this.view.x, this.view.y) / this.grain.value);
    this.push(Math.round(x) - far, Math.round(y) - far, 2 * far, 2 * far, Shape.Shade, hole, 0, 1, r, g, b, strong);
  }
  /** A star with long and short points. `core` is the size of its middle, 0 to 1. */
  burst(x: number, y: number, rx: number, ry: number, points: number, core: number, look: Look, gone = 0): void { this.shape(Shape.Burst, x - rx, y - ry, 2 * rx, 2 * ry, core, points, look, gone); }
  /** A pillar from (x, y) to the top of the picture. `rough` sides belong to fire, straight ones to light. */
  beam(x: number, y: number, wide: number, seed: number, look: Look, rough = 0, gone = 0): void {
    this.shape(Shape.Beam, x - wide / 2, y, wide, (this.view.y - this.y) / this.grain.value - y, seed, rough, look, gone);
  }
  /** One feather, crystal or spark, from its base to its point. `bend` moves the point sideways. */
  blade(x: number, y: number, dx: number, dy: number, wide: number, look: Look, bend = 0, gone = 0, kind = Shape.Blade): void {
    const room = wide + Math.abs(bend) + 1;
    if (gone < 8 && Math.hypot(dx, dy) >= 2) this.push(Math.round(x + Math.min(0, dx) - room), Math.round(y + Math.min(0, dy) - room), Math.round(Math.abs(dx) + 2 * room), Math.round(Math.abs(dy) + 2 * room),
      kind, dx, 0, dy, this.dye(look, gone), wide, bend, 1);
  }
  /** A jagged line of lightning or a crack. It leaves the straight way by up to `swing`. */
  bolt(x: number, y: number, dx: number, dy: number, wide: number, look: Look, swing: number, gone = 0): void { this.blade(x, y, dx, dy, wide, look, swing, gone, Shape.Bolt); }
  flame(x: number, y: number, dx: number, dy: number, wide: number, bend: number, gone = 0): void { this.blade(x, y, dx, dy, wide, 'fire', bend, gone, Shape.Flame); }

  /** A part of a cell, `w` by `h` from its own upper left corner (px, py), about its middle. */
  chip(key: string, px: number, py: number, w: number, h: number, x: number, y: number, flip = false, gone = 0, look?: Look): void {
    const [sx, sy] = cells[key];
    this.push(Math.round(x) - (w >> 1), Math.round(y) - (h >> 1), w, h, sx + px, sy + py, w, h,
      look ? this.dye(look, gone) : Math.floor(gone), 0, 0, flip ? -1 : 1);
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
    if (this.count >= this.place.count) return;
    const z = this.grain.value, i = this.count++;
    // Round each edge, not each size: neighbours meet on every screen.
    const left = this.x + Math.round(x * z), low = this.y + Math.round(y * z);
    this.place.setXYZW(i, left, low, this.x + Math.round((x + w) * z) - left, this.y + Math.round((y + h) * z) - low);
    this.source.setXYZW(i, sx, sy, sw, sh);
    this.paint.setXYZW(i, r, sw ? this.x + x * z - left : g, sw ? this.y + y * z - low : b, a);
  }
}
