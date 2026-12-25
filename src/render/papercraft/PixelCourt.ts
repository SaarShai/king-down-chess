import * as THREE from 'three';
import type { DrawnBoard, PaperBoardScene } from './PaperBoardScene';
import { BAYER } from './PixelPalette';
import { railInk, railStuds } from './PixelRail';
import { PixelMasonry, PixelStones } from './PixelStone';
import { landing } from './Stonework';
import { TILE_SIZE } from './types';
import { drawValley } from './PixelValley';

/** One pixel of the board, in device pixels, from the zoom of the figures: the same size as theirs,
 * rounded so that every pixel of the board has one size. */
export const blockOf = (zoom: number) => Math.max(1, Math.round(zoom));
const S = TILE_SIZE / 4;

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
  private readonly uniforms = { ground: { value: this.ground.texture }, zoom: { value: 1 } };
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
        return { board: [rail.mesh(null, 'kd-board-frame'), ...studs.length ? [railStuds({ cells: stones.cells, scale: { value: 1 } }, studs)] : []], landing: landing(d, top - .9 * S, null!, null!, new PixelMasonry(stones, 'landing')) };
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
        void main() {
          ivec2 cell = ivec2(gl_FragCoord.xy / zoom);
          vec4 c = texelFetch(ground, cell, 0);
          // The landing breaks up into the valley at its outer edge.
          vec2 at = (vec2(cell) + .5) / vec2(textureSize(ground, 0));
          vec2 rim = smoothstep(vec2(0.), vec2(.0145,.04), min(at, vec2(1. - at.x, at.y)));
          float solid = step(.5, c.a) * rim.x * rim.y * smoothstep(.03, .1, 1. - at.y);
          ivec2 q = cell & 3;
          gl_FragColor = solid <= (order[q.y*4 + q.x] + .5) / 16. ? vec4(0.) : vec4(c.rgb / c.a, 1.);
        }`,
    }));
    this.mesh.name = 'kd-pixel-court';
    this.mesh.renderOrder = 2.9;
    this.mesh.frustumCulled = false;
    this.mesh.raycast = () => {};
  }

  /** The figures take their next breath. The kept picture serves only if the board has been at rest: a breath itself does not disturb it. */
  breathe(): void {
    if (performance.now() - this.last > 200) this.breath = true; else this.stale = true;
    this.ask();
  }

  private drawGround(renderer: THREE.WebGLRenderer, world: THREE.Object3D, camera: THREE.Camera): void {
    const { scene, stones } = this, { width, height } = scene.canvas, block = blockOf(this.zoom());
    const kept = this.breath && !this.stale && !renderer.shadowMap.needsUpdate && this.width === width && this.height === height && this.uniforms.zoom.value === block;
    this.breath = this.stale = false;
    if (kept) return;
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
    renderer.setRenderTarget(this.ground);
    renderer.render(world, eye);
    renderer.setRenderTarget(target);
  }

  /** Letters and symbols keep the printed board. The page follows the board through `data-court`. */
  show(on: boolean): void {
    if (on === this.shown) return; // the next court can already stand here when this one goes
    this.shown = on;
    const host = this.scene.canvas.parentElement;
    if (on) host?.setAttribute('data-court', 'pixel'); else host?.removeAttribute('data-court');
    const { scene } = this, world = scene.scene, still = () => {};
    this.stale = true;
    if (on) world.add(this.mesh); else this.mesh.removeFromParent();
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
    window.clearTimeout(this.valley);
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
