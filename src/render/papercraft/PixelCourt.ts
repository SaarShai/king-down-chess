import * as THREE from 'three';
import type { DrawnBoard, PaperBoardScene } from './PaperBoardScene';
import { drawEdge, edgeHead, INKS, type Frame, type Quad } from '../lands/edge';
import { edge } from '../lands/light';
import { inPool } from '../lands/pool';
import { inkWith, poolNow, stoneKey } from '../lands/stone';
import { arrivals, wall, type Painting, type Sheet } from '../lands/painted';
import { QuakeGround, quakeInks, quakeStones, squareTones, TONES, type Parts, type Sink } from '../pixel/cast/quake-ground';
import type { LandName } from '../lands/pick';
import { glowHead, PixelGlow } from './PixelGlow';
import { BAYER } from './PixelPalette';
import { railInk, railStuds } from './PixelRail';
import { PixelMasonry, PixelStones } from './PixelStone';
import { landing, type Border } from './Stonework';
import { BOARD_HALF, BOARD_Y, squareToWorld, TILE_SIZE } from './types';
import { drawValley } from './PixelValley';

/** One pixel of the board, in device pixels, from the zoom of the figures: the same size as theirs,
 * rounded so that every pixel of the board has one size. */
export const blockOf = (zoom: number) => Math.max(1, Math.round(zoom));
const S = TILE_SIZE / 4;
/** The stone of an Earthquake on this screen: its map, where the lower left corner of it lies, and its tones. `stones`: the colours of the bits that fly. */
export interface Broken { ground: QuakeGround; at: readonly [x: number, y: number]; inks: readonly (readonly number[])[]; stones: Readonly<Record<string, string>> }

/** The shade under each figure: one flat disc. With cast shadows on, the disc casts one too and is not drawn,
 * so the two make one shape in one tone. It then stands a little toward the sun, clear of the shadow bias. */
const shade = (casts: boolean) => new THREE.ShaderMaterial({
  transparent: !casts, depthWrite: casts,
  vertexShader: `varying vec2 at; varying float weight;
    void main() {
      weight = instanceColor.r; at = uv * 2. - 1.;
      vec4 p = modelMatrix * instanceMatrix * vec4(position, 1.);
      ${casts ? 'vec3 sun = vec3(viewMatrix[0].z, viewMatrix[1].z, viewMatrix[2].z); p.xyz += sun * .13 / sun.y;' : ''}
      gl_Position = projectionMatrix * viewMatrix * p;
    }`,
  // The heavier prints under the soles belong to the soft shade of the printed board.
  fragmentShader: `varying vec2 at; varying float weight;
    void main() { if (weight < .12 || weight > .6 || dot(at, at) > .4) discard; gl_FragColor = vec4(.012, .02, .05, .46); }`,
});

/** Draws the ground at the size of the figures' own pixels: one sample for each pixel and no smoothing.
 * It lies over every mark on the ground and under the figures, which keep each of their texels.
 * The ground is drawn before the figures' pass and stays out of it. Its picture is kept while only the figures breathe. */
export class PixelCourt {
  private shown = false;
  private readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly stones = new PixelStones(.16 * S);
  private readonly ground = new THREE.WebGLRenderTarget(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, colorSpace: THREE.SRGBColorSpace, internalFormat: 'RGBA8' });
  private readonly eye = new THREE.PerspectiveCamera();
  private width = 0;
  private height = 0;
  private valley = 0;
  /** Everything in the ground picture. The figures' pass leaves it out. */
  private below: THREE.Object3D[] = [];
  /** Something other than the breathing asked for a frame. */
  private stale = true;
  private breath = false;
  private last = 0;
  private readonly ask = () => Object.getPrototypeOf(this.scene).requestRender.call(this.scene);
  /** What a great moment does to the stones: light, dusk, a wave. */
  readonly glow = new PixelGlow();
  private readonly uniforms = { ground: { value: this.ground.texture }, zoom: { value: 1 }, ...this.glow.uniforms,
    edge: { value: null as THREE.DataTexture | null }, edgeInk: { value: Array.from({ length: INKS }, () => new THREE.Vector3()) }, edgeNow: { value: new THREE.Vector4() }, edgeOn: { value: 0 },
    edgeB: { value: null as THREE.DataTexture | null }, edgeInkB: { value: Array.from({ length: INKS }, () => new THREE.Vector3()) }, edgeBox: { value: new THREE.Vector4() }, edgeTake: { value: -1 },
    paintOn: this.stones.paint.paintOn, paintAt: this.stones.paint.paintAt, paintRim: { value: null as THREE.Texture | null }, paintStones: this.stones.paint.paintStones, paintStonesB: this.stones.paint.paintStonesB, paintInk: { value: null as THREE.Texture | null },
    paintRimB: { value: null as THREE.Texture | null }, paintInkB: { value: null as THREE.Texture | null }, paintWhen: this.stones.paint.paintWhen, paintGrow: this.stones.paint.paintGrow, paintCool: { value: 0 }, paintBare: { value: 0 },
    quakeOn: { value: 0 }, quakeMap: { value: null as THREE.DataTexture | null }, quakeAt: { value: new THREE.Vector2() }, quakeInk: { value: Array.from({ length: TONES }, () => new THREE.Vector3()) } };
  /** The painting that hangs now, its letters for this side of the table, and the parts of the drawn frame that it takes the place of. */
  private hung?: Painting;
  private rival?: Painting;
  private lies?: [number, number];
  private readonly unshaded = new Set<THREE.Object3D>();
  private side?: Sheet; private inked = 0; private pool?: readonly number[]; private lit?: Sheet;
  private withLetters = true;
  private unlettered?: Sheet;
  private dims?: Border;
  private places: [number, number, number][] = [];
  private level = 0;
  private rail?: THREE.Mesh;
  /** The frame as it was when its life was drawn, and the wait before the next drawing: the land of the match, then the land of the winner. */
  private readonly edged = [0, 1].map(() => ({ key: '', x: 0, y: 0, lay: 0, laying: '' }));
  private around = 0;
  private readonly drawn: DrawnBoard;

  constructor(private readonly scene: PaperBoardScene, private readonly zoom: () => number) {
    const { stones } = this;
    this.drawn = {
      slab: stones.slab, tiles: stones.tiles, letters: railInk(stones), shade: scene.renderer.shadowMap.enabled ? new THREE.ShaderMaterial({ colorWrite: false, depthWrite: false, transparent: true, shadowSide: THREE.DoubleSide }) : shade(false), caster: shade(true),
      trim: (d, top) => {
        const rail = new PixelMasonry(stones, 'frame');
        rail.ring(d.corners ? d.grout : TILE_SIZE * 4, d.frame, d.rimOffset, top - .12 * S, .4 * S, '#38434f');
        rail.ring(d.frame, d.mat, d.rimOffset, top - .3 * S, .8 * S, '#4a382c', 0);
        const inner = d.corners ? d.grout : TILE_SIZE * 4, out = (o: number) => (inner + d.frame + o) / 2, o = d.rimOffset, y = top - .12 * S;
        const studs = d.frame + o - inner < .3 ? [] : [-3, -2, -1, 0, 1, 2, 3].flatMap(i => {
          const at = i * TILE_SIZE;
          return [[at, y, out(o)], [-out(o), y, at], [at, y, -out(-o)], [out(-o), y, at]] as [number, number, number][];
        });
        this.dims = d; this.places = studs; this.level = y; this.rail = rail.mesh(null, 'kd-board-frame');
        return { board: [this.rail, ...studs.length ? [railStuds({ cells: stones.cells, scale: { value: 1 } }, studs)] : []], landing: landing(d, top - .9 * S, null!, null!, new PixelMasonry(stones, 'landing')) };
      },
    };
    // The same light and colour as on the screen itself, so both share one program for each material.
    Object.assign(this.ground, { isXRRenderTarget: true });
    this.eye.layers.set(1);
    const triangle = new THREE.BufferGeometry();
    triangle.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.mesh = new THREE.Mesh(triangle, new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, blending: THREE.NoBlending, depthTest: false, depthWrite: false,
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: /* glsl */ `
        uniform sampler2D ground;
        uniform float zoom;
        const float order[16] = float[16](${BAYER.map(n => n + '.').join(',')});
        ${glowHead}
        ${edgeHead}
        uniform float paintOn, paintGrow, paintCool, paintBare; uniform mat3 paintAt; uniform sampler2D paintRim, paintInk, paintRimB, paintInkB, paintWhen, paintStones, paintStonesB;
        uniform float quakeOn; uniform sampler2D quakeMap; uniform vec2 quakeAt; uniform vec3 quakeInk[${TONES}];
        // The stone of the board. In an Earthquake a dot is a tone of the break, or the dot so many rows below it: the stone has risen.
        vec4 stone(ivec2 cell) {
          if (quakeOn > .5) {
            ivec2 at = cell - ivec2(quakeAt), size = textureSize(quakeMap, 0);
            if (all(greaterThanEqual(at, ivec2(0))) && all(lessThan(at, size))) { int n = int(texelFetch(quakeMap, at, 0).r * 255. + .5); if (n > ${TONES}) cell.y -= n - 100; else if (n > 0) return vec4(quakeInk[n - 1], 1.); }
          }
          return texelFetch(ground, cell, 0);
        }
        void main() {
          ivec2 cell = ivec2(gl_FragCoord.xy / zoom);
          float up = floor(raised(vec2(cell)) + .5);
          if (paintOn > .5) {
            // The frame and its letters lie over the squares, and where nothing is painted the place behind the board shows.
            vec3 spot = paintAt * vec3(vec2(cell - ivec2(0, int(up))) + .5, 1.);
            ivec2 dot2 = ivec2(floor(spot.xy / spot.z)), most = textureSize(paintRim, 0);
            bool there = all(greaterThanEqual(dot2, ivec2(0))) && all(lessThan(dot2, most));
            vec4 ink = stone(cell - ivec2(0, int(up))); bool said = false;
            if (there) { bool his = paintGrow > 0. && texelFetch(paintWhen, dot2, 0).r < paintGrow; vec4 rim = his ? texelFetch(paintRimB, dot2, 0) : texelFetch(paintRim, dot2, 0), word = his ? texelFetch(paintInkB, dot2, 0) : texelFetch(paintInk, dot2, 0); if (rim.a > .5) ink = paintBare > .5 && !his ? vec4(0.) : rim; 
              // A sign in the stone lies under the shade of the figure on it: the ring of PixelStone.ts that darkens the bare stone here.
              if (word.a > .5) { vec3 bare = (his ? texelFetch(paintStonesB, dot2, 0) : texelFetch(paintStones, dot2, 0)).rgb, now = ink.a < .5 ? bare : ink.rgb / ink.a; const vec3 blue = vec3(.07, .086, .165); float left = (dot(now, vec3(1.)) - dot(blue, vec3(1.))) / max(.02, dot(bare - blue, vec3(1.))); if (left < .9 && rim.a < .5) word.rgb = mix(blue, word.rgb, left > .42 ? .61 : left > .13 ? .235 : .025); ink = word; said = true; } }
            ivec2 k = cell & 3;
            gl_FragColor = ink.a < .5 ? vec4(0.) : vec4(lit(ink.rgb / ink.a * (1. + .065 * up), vec2(cell), (order[k.y*4 + k.x] + .5) / 16.), 1.);
            // After a loss the squares and the frame grow cool and quiet. The letters and the marks of the mate keep their tone.
            if (paintCool > 0. && !said) gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(mix(vec3(dot(gl_FragColor.rgb, vec3(.299, .587, .114))), gl_FragColor.rgb, .39) * .835, vec3(.063, .086, .149), .145), paintCool * step(.5, ink.a));
            return;
          }
          vec4 c = stone(cell - ivec2(0, int(up))), e = edgeHere(cell - ivec2(0, int(up)));
          bool cloud = hangs(e);
          // The landing breaks up into the valley at its outer edge.
          vec2 at = (vec2(cell) + .5) / vec2(textureSize(ground, 0));
          vec2 rim = smoothstep(vec2(0.), vec2(.0145,.04), min(at, vec2(1. - at.x, at.y)));
          // A cloud stays whole: two dark dots in it would look like eyes.
          float solid = cloud ? 1. : step(.5, c.a) * rim.x * rim.y * smoothstep(.03, .1, 1. - at.y);
          ivec2 q = cell & 3;
          float grain = (order[q.y*4 + q.x] + .5) / 16.;
          gl_FragColor = solid <= grain ? vec4(0.) : vec4(lit(edged(cloud ? vec3(0.) : c.rgb / c.a, e) * (1. + .065 * up), vec2(cell), grain), 1.);
        }`,
    }));
    this.mesh.name = 'kd-pixel-court';
    this.mesh.renderOrder = 2.9;
    this.mesh.frustumCulled = false;
    this.mesh.raycast = () => {};
  }

  /** The stone of a square will break: its map is cut for the dots of this screen. `seen` goes from the board to the screen; `column` and `row` count from the left and from above. */
  quake(seen: THREE.Matrix4, parts: Parts, column: number, row: number, deep: boolean, free: boolean, sinks: readonly Sink[]): Broken {
    const { width, height } = this.scene.canvas, block = blockOf(this.zoom()), m = seen.elements, v = new THREE.Vector3(), plane = new THREE.Matrix3().set(...[0, 1, 3].flatMap(k => [m[k], m[8 + k], m[4 + k] * BOARD_Y + m[12 + k]]) as Parameters<THREE.Matrix3['set']>), back = plane.clone().invert();
    const around = (at: number) => [Math.max(0, at - 2), Math.min(8, at + 3)], corners = around(column).flatMap(c => around(row).map(r => { v.set((c - 4) * TILE_SIZE, (r - 4) * TILE_SIZE, 1).applyMatrix3(plane); return [(v.x / v.z + 1) * width / 2 / block, (v.y / v.z + 1) * height / 2 / block]; }));
    // Above the last row there is room for the stone that comes up.
    const left = Math.floor(Math.min(...corners.map(c => c[0]))) - 1, right = Math.ceil(Math.max(...corners.map(c => c[0]))) + 1, low = Math.floor(Math.min(...corners.map(c => c[1]))) - 2, high = Math.ceil(Math.max(...corners.map(c => c[1]))) + 34;
    const ground = new QuakeGround(right - left, high - low, (x, y, at) => { v.set((left + x + .5) * block * 2 / width - 1, (high - y - .5) * block * 2 / height - 1, 1).applyMatrix3(back); at[0] = v.x / v.z / TILE_SIZE + 4; at[1] = v.y / v.z / TILE_SIZE + 4; return at[0] >= 0 && at[0] < 8 && at[1] >= 0 && at[1] < 8; }, parts, column, row, deep, free, sinks);
    const sheet = wall.now?.squares; if (sheet && this.toned?.sheet !== sheet) this.toned = { sheet, ...squareTones(sheet) }; const { deep: dark, pale } = this.toned ?? { deep: [107, 126, 149], pale: [206, 210, 195] } as const;
    return { ground, at: [left, low], inks: quakeInks(dark, pale, deep), stones: quakeStones(dark, pale, deep) };
  }
  private toned?: { sheet: Sheet } & ReturnType<typeof squareTones>; private broken?: Broken;
  /** The stone in the next picture: broken as at this moment, or whole. */
  breaks(broken?: Broken, ms = 0): void {
    const { quakeOn, quakeMap, quakeAt, quakeInk } = this.uniforms; quakeOn.value = Number(!!broken); if (!broken) return; const { ground } = broken, other = this.broken !== broken;
    if (other) {
      this.broken = broken; quakeMap.value?.dispose(); quakeMap.value = new THREE.DataTexture(ground.codes, ground.wide, ground.tall, THREE.RedFormat); quakeMap.value.unpackAlignment = 1;
      quakeAt.value.set(...broken.at as [number, number]); broken.inks.forEach((ink, i) => { quakeInk.value[i].set(ink[0] / 255, ink[1] / 255, ink[2] / 255); });
    }
    if (ground.at(ms) || other) quakeMap.value!.needsUpdate = true;
  }

  /** Only the idle clock knows that no move is playing. A recent ground draw
   * must not force every subsequent idle pose to draw the ground again.
   * Other requests, shadows and resizes still invalidate it in drawGround. */
  breathe(source?: 'idle'): void {
    if (source === 'idle' || performance.now() - this.last > 200) this.breath = true; else this.stale = true;
    this.ask();
  }

  private readonly stir = () => this.breathe();

  private drawGround(renderer: THREE.WebGLRenderer, world: THREE.Object3D, camera: THREE.Camera): void {
    const { scene, stones } = this, { width, height } = scene.canvas, block = blockOf(this.zoom());
    const kept = this.breath && !this.stale && !renderer.shadowMap.needsUpdate && this.width === width && this.height === height && this.uniforms.zoom.value === block;
    this.breath = this.stale = false;
    this.uniforms.edgeNow.value.x = edge.beat; this.uniforms.edgeNow.value.y = edge.wind;
    // A board at rest keeps its picture, but the light can still go out over it (a lost match, and its clip).
    this.uniforms.paintCool.value = edge.cool?.() ?? 0;
    this.uniforms.edgeTake.value = edge.next && this.edged[1].key ? edge.front * this.around : -1;
    // A land can open while the board is at rest.
    if (kept) { if ([edge.land, edge.next].some((land, i) => (land ?? '') !== this.edged[i].key.split(',')[0])) this.dress(this.ground.width, this.ground.height); return; }
    this.last = performance.now();
    if (this.width !== width || this.height !== height) {
      this.width = width; this.height = height;
      if (renderer.shadowMap.enabled) renderer.shadowMap.needsUpdate = true;
      window.clearTimeout(this.valley);
      const { canvas } = scene, host = canvas.parentElement;
      if (host) this.valley = window.setTimeout(() => void drawValley(host, blockOf(this.zoom()) * canvas.clientWidth / canvas.width), 60);
    }
    const wide = Math.ceil(width / block), tall = Math.ceil(height / block);
    this.ground.setSize(wide, tall);
    stones.cells.value.set(wide, tall);
    // Letters stay readable where a pixel of the board is very small.
    stones.scale.value = block / renderer.getPixelRatio() < .6 ? 2 : 1;
    this.uniforms.zoom.value = block;
    this.below.length = 0;
    world.traverse(o => {
      const { material, isLight } = o as THREE.Mesh & { isLight?: boolean };
      const ground = !!material && o !== this.mesh && (o.renderOrder < 2.9 || !(material as THREE.Material).transparent);
      if (ground) this.below.push(o);
      if (isLight || ground) o.layers.enable(1); else o.layers.disable(1);
    });
    const { eye } = this, layers = eye.layers.mask, target = renderer.getRenderTarget();
    eye.copy(camera as THREE.PerspectiveCamera, false);
    eye.layers.mask = layers;
    // Whole pixels, counted from the lower left corner. The last row and column may pass the canvas.
    eye.setViewOffset(width, height, 0, height - tall * block, wide * block, tall * block);
    this.hang(wide, tall, block);
    renderer.setRenderTarget(this.ground);
    renderer.render(world, eye);
    renderer.setRenderTarget(target);
    this.dress(wide, tall);
  }

  /** Hide the coordinates alone. The last move, clues and check also use
   * this layer. Never erase the shared lettering when the switch changes. */
  private labels(sheet: Sheet): Sheet {
    if (this.withLetters) return sheet;
    const { width, height } = sheet;
    if (this.unlettered?.width !== width || this.unlettered.height !== height) {
      this.unlettered = { width, height, data: new Uint8Array(width * height * 4) };
    }
    return this.unlettered;
  }

  /** A painted board: its squares and its frame, dot for dot at rest. When the camera moves they move with the plane of the board. */
  private hang(wide: number, tall: number, block: number): void {
    const { scene, stones: { paint }, uniforms: u, eye } = this, now = this.rail ? wall.now : undefined, side = now && (scene.flipped ? now.turned : now.letters);
    const map = (sheet: Sheet) => { const t = new THREE.DataTexture(sheet.data, sheet.width, sheet.height); t.needsUpdate = true; return t; };
    if (now !== this.hung) { paint.paintGrow.value = 0; for (const at of [paint.paintStones, u.paintRim]) at.value?.dispose(); paint.paintStones.value = now ? map(now.squares) : null; u.paintRim.value = now ? map(now.near ?? now.rim) : null; this.hung = now; this.pool = this.lit = undefined; }
    paint.paintOn.value = Number(!!now);
    for (const o of this.below) if (/^kd-(board-(frame|coords|grout|mat|drop-shade)|stone-landing|pixel-studs)$|^(sign-sheet|selected-ring)$/.test(o.name)) { if (now) o.layers.disable(1); } // the signs lie in the painted stone
    // Only the disc of a figure throws a shade here. A lifted square or the line of a check would paint a hard black bar.
    if (now) { for (const o of this.below) if (o.castShadow && o.name !== 'kd-foot-ao') { o.castShadow = false; this.unshaded.add(o); } } else { for (const o of this.unshaded) o.castShadow = true; this.unshaded.clear(); this.lies = undefined; }
    if (!now) { if (this.side) { u.paintInk.value?.dispose(); u.paintInk.value = null; this.side = undefined; } return; }
    const { canvas } = scene, box = canvas.getBoundingClientRect();
    // A close-up or a jolt moves the whole picture on the page. The painting keeps the place that it has at rest.
    if (!this.lies || Math.abs(box.width - canvas.clientWidth) < .5 && !canvas.parentElement?.parentElement?.getAnimations().length) this.lies = [Math.round(box.left / now.dot), Math.round((box.top + canvas.height / block * now.dot) / now.dot)];
    const [left, foot] = this.lies, rest = new THREE.PerspectiveCamera();
    rest.copy(scene.restingCamera(), false); if (eye.view) rest.setViewOffset(eye.view.fullWidth, eye.view.fullHeight, eye.view.offsetX, eye.view.offsetY, eye.view.width, eye.view.height);
    // From the plane of the board (x, z, 1) to a pixel of the ground, counted from the lower left.
    const plane = (camera: THREE.PerspectiveCamera) => {
      camera.updateMatrixWorld();
      const m = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements, y = this.level + .12 * S;
      const row = (k: number) => [m[k], m[8 + k], m[4 + k] * y + m[12 + k]], [X, Y, W] = [row(0), row(1), row(3)];
      return new THREE.Matrix3().set(...X.map((v, i) => (v + W[i]) * wide / 2) as [number, number, number], ...Y.map((v, i) => (v + W[i]) * tall / 2) as [number, number, number], ...W as [number, number, number]);
    };
    // The ground is sampled in whole device pixels, the painting in original
    // dots. Map each ground sample back to the reference camera, even at a
    // fractional device scale. The same matrix positions ink and danger marks.
    const shift = new THREE.Matrix3().set(1, 0, left, 0, -1, foot, 0, 0, 1);
    if (now.fit) {
      // The desktop renderer adds a landing on both sides of the host.
      // Its samples span the entire canvas, including that margin.
      const { board, dot, top, y, cols } = now.fit;
      const span = board / dot * canvas.clientWidth / scene.size.width, scale = span * block / canvas.width;
      shift.set(scale, 0, (cols - span) / 2, 0, -scale, Math.round((top - y + board) / dot), 0, 0, 1);
    }
    const here = plane(eye), home = plane(rest), way = home.clone().multiply(here.clone().invert());
    way.multiplyScalar(1 / way.elements[8]);
    const still = way.elements.every((v, i) => Math.abs(v - (i % 4 ? 0 : 1)) < (i > 5 && i < 8 ? .02 : 1e-4));
    if (still) way.identity();
    else if (scene.cameraKickActive) { const mid = new THREE.Vector3(wide / 2, tall / 2, 1).applyMatrix3(way); way.set(1, 0, Math.round(mid.x / mid.z - wide / 2), 0, 1, Math.round(mid.y / mid.z - tall / 2), 0, 0, 1); }
    paint.paintAt.value.copy(shift).multiply(way); u.paintBare.value = Number(still && !!wall.bare);
    // The last move and a check lie in the stone, below the figures (lands/stone.ts).
    const inked = stoneKey(), pool = poolNow(), moved = pool !== this.pool, changed = side !== this.side || inked !== this.inked || moved || scene.coordinatesVisible !== this.withLetters, { next } = now;
    if (changed || next !== this.rival) {
      const place = shift.clone().multiply(home), spot = new THREE.Vector3(), dot = (x: number, z: number) => { spot.set(x, z, 1).applyMatrix3(place); return [spot.x / spot.z, spot.y / spot.z] as const; }, h = TILE_SIZE / 2;
      const where = (square: number) => { const { x, z } = squareToWorld(square, scene.flipped); return { points: [dot(x - h, z - h), dot(x + h, z - h), dot(x + h, z + h), dot(x - h, z + h)], foot: dot(x, z + h * .5) }; };
      if (moved) { this.pool = pool; this.lit = pool && inPool(now.squares, pool.map(square => where(square).foot)); paint.paintStones.value?.dispose(); paint.paintStones.value = map(this.lit ?? now.squares); }
      if (changed) {
        u.paintInk.value?.dispose();
        this.side = side; this.inked = inked; this.withLetters = scene.coordinatesVisible;
        const labels = this.labels(side!);
        u.paintInk.value = map(inked ? inkWith(labels, this.lit ?? now.squares, where) : labels);
      }
      // The checkmate stays marked when the board of the winner comes over it.
      if (next) { const his = this.labels(scene.flipped ? next.turned : next.letters); u.paintInkB.value?.dispose(); u.paintInkB.value = map(inked ? inkWith(his, next.squares, where) : his); }
    }
    // The board of the winner. Its corners are the same, so each dot of it has the same place on the board.
    if (next && !now.when) {
      const back = shift.clone().multiply(home).invert(), at = new THREE.Vector3();
      now.when = arrivals(now, (x, y) => { at.set(x, y, 1).applyMatrix3(back); return [at.x / at.z / BOARD_HALF, at.y / at.z / BOARD_HALF]; });
    }
    if (next !== this.rival) {
      for (const at of [paint.paintStonesB, u.paintRimB, paint.paintWhen, ...next ? [] : [u.paintInkB]]) { at.value?.dispose(); at.value = null; }
      if (next) {
        paint.paintStonesB.value = map(next.squares); u.paintRimB.value = map(next.rim); paint.paintFront.value.set(...next.front);
        const when = paint.paintWhen.value = new THREE.DataTexture(now.when!, now.cols, now.rows, THREE.RedFormat, THREE.FloatType); when.needsUpdate = true;
      }
      this.rival = next;
    }
    paint.paintGrow.value = next ? edge.front : 0;
  }

  /** Lava, vines or ice on the frame, when the board lies in a land. It is drawn again only for another land or another size. */
  private dress(wide: number, tall: number): void {
    const { dims: d, uniforms: u, rail, eye, edged } = this, lands = [edge.land, edge.next];
    // While the board turns round, its frame is bare. A painted board has its own.
    if (this.hung || !edge.land || !d || !rail || Math.abs(rail.matrixWorld.elements[0] - 1) > .001) {
      u.edgeOn.value = 0;
      for (const layer of edged) { window.clearTimeout(layer.lay); layer.laying = ''; if (!edge.land) layer.key = ''; }
      return;
    }
    const at = new THREE.Vector3(), cell = (x: number, z: number, y = this.level): [number, number] => {
      at.set(x, y, z).applyMatrix4(rail.matrixWorld).project(eye);
      return [(at.x * .5 + .5) * wide, (.5 - at.y * .5) * tall];
    };
    const o = d.rimOffset, square = (h: number, off: number): Quad => [cell(-h - off, -h + off), cell(h - off, -h + off), cell(h - off, h + off), cell(-h - off, h + off)];
    const outer = square(d.mat, o), [far, , right, near] = outer;
    const size = [wide, tall, Math.round(right[0] - near[0]), Math.round(near[1] - far[1])].join(), keys = lands.map(land => land ? `${land},${size}` : '');
    if (keys[0] === edged[0].key || this.scene.cameraKickActive) { u.edgeNow.value.z = Math.round(near[0] - edged[0].x); u.edgeNow.value.w = -Math.round(near[1] - edged[0].y); u.edgeOn.value = Number(!!edged[0].key); } else u.edgeOn.value = 0;
    if (!keys[1]) { edged[1].key = ''; edge.ready = undefined; u.edgeTake.value = -1; }
    if (this.scene.cameraKickActive) return;
    keys.forEach((key, i) => {
      const layer = edged[i];
      if (key === layer.key || key === layer.laying) return;
      window.clearTimeout(layer.lay);
      layer.laying = key;
      if (!key) return;
      const rim = d.frame + o - d.grout, line = d.grout + rim / 2, big = this.stones.scale.value;
      const letters = d.corners ? [] : Array.from({ length: 16 }, (_, i) => { const n = ((i & 7) - 3.5) * TILE_SIZE; return [...(i < 8 ? cell(n, line) : cell(-line, n)), 7 * big, 10 * big] as const; });
      // The jewels of the far piers and the near wings, as Stonework.landing sets them.
      const gems = [[.32, -.45, .45, .53, .42, -1], [.48, -.03, .28, .29, .38, 1]].flatMap(([x, z, y, w, h, near]) => [-1, 1].map(side => {
        const px = side * (d.mat + x) - o, pz = near * d.mat + z + o, py = this.level - .78 * S + y, [cx, cy] = cell(px, pz, py);
        return [cx, cy, Math.abs(cell(px + w, pz, py)[0] - cx) + 2, Math.abs(cell(px, pz + h, py)[1] - cy) + 2] as const;
      }));
      const frame: Frame = { wide, tall, gems, inner: square(d.corners ? d.grout : TILE_SIZE * 4, 0), outer, keep: [...letters, ...this.places.map(([x, y, z]) => [...cell(x, z, y), 6, 5.5] as const)] };
      // Never in the way of a move: the board is ready first.
      layer.lay = window.setTimeout(() => {
        const { data, inks } = drawEdge(lands[i] as LandName, frame), map = new THREE.DataTexture(data, wide, tall), sheet = i ? u.edgeB : u.edge, colours = i ? u.edgeInkB : u.edgeInk;
        map.needsUpdate = true;
        sheet.value?.dispose(); sheet.value = map;
        inks.forEach((ink, n) => { const c = new THREE.Color().setStyle(ink, THREE.LinearSRGBColorSpace); colours.value[n].set(c.r, c.g, c.b); });
        const half = (right[0] - near[0]) / 2, low = tall - frame.inner[3][1], high = tall - frame.inner[0][1];
        u.edgeBox.value.set((right[0] + near[0]) / 2, low, high, half);
        this.around = half * 2 + high - low + 40;
        Object.assign(layer, { key, x: near[0], y: near[1], laying: '' });
        if (i) edge.ready = lands[1];
        this.scene.requestRender();
      }, 90);
    });
  }

  /** Letters and symbols keep the printed board. The page follows the board through `data-court`. */
  show(on: boolean): void {
    if (on === this.shown) return; // the next court can already stand here when this one goes
    this.shown = on;
    const host = this.scene.canvas.parentElement;
    if (on) host?.setAttribute('data-court', 'pixel'); else host?.removeAttribute('data-court');
    const { scene } = this, world = scene.scene, still = () => {};
    this.stale = true;
    if (on) { world.add(this.mesh); edge.ask = this.stir; } else { this.mesh.removeFromParent(); if (edge.ask === this.stir) edge.ask = undefined; }
    scene.requestRender = on ? () => { this.stale = true; this.ask(); } : this.ask; // each request for a frame passes here
    world.onBeforeRender = on ? (renderer, _, camera) => {
      if (camera !== scene.camera) return;
      this.drawGround(renderer, world, camera);
      for (const o of this.below) o.layers.disable(0);
    } : still;
    world.onAfterRender = on ? (_, __, camera) => { if (camera === scene.camera) for (const o of this.below) o.layers.enable(0); } : still;
    this.scene.setDrawn(on ? this.drawn : null);
  }

  dispose(): void {
    window.clearTimeout(this.valley); for (const { lay } of this.edged) window.clearTimeout(lay);
    this.uniforms.edge.value?.dispose(); this.uniforms.edgeB.value?.dispose();
    const { paint } = this.stones, u = this.uniforms; for (const at of [paint.paintStones, u.paintRim, u.paintInk, paint.paintStonesB, u.paintRimB, u.paintInkB, paint.paintWhen, u.quakeMap]) at.value?.dispose();
    this.show(false);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.drawn.letters.dispose();
    this.drawn.shade.dispose();
    this.drawn.caster.dispose();
    this.stones.dispose();
    this.ground.dispose();
  }
}
