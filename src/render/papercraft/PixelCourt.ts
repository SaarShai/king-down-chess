import * as THREE from 'three';
import type { PaperBoardScene } from './PaperBoardScene';
import { BAYER, CUBE, paletteCube } from './PixelPalette';
import { railInk } from './PixelRail';
import { drawValley } from './PixelValley';

/** One block of the board, in device pixels, from the zoom of the figures: two of their art pixels,
 * rounded so that every block on the screen has the same size. A 2x phone rounds up: its letters
 * need the room. */
export const blockOf = (zoom: number) => Math.max(1, Math.round(2 * zoom + .2));
const SIDE = 32;
const RAMPS = [['#6d5647', '#8e7460', '#ab8f76', '#b89d81', '#d9c09c'], ['#22333f', '#31485a', '#40606f', '#507486', '#6d93a0']] as const;

/** One stone face, drawn in five tones of its ramp: worn patches, pits, a crack and cut edges. */
function drawStone(index: number): THREE.CanvasTexture | null {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIDE;
  const g = canvas.getContext('2d');
  if (!g) return null;
  const ramp = RAMPS[index < 3 ? 0 : 1];
  let seed = 97 + index * 131;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647, upTo = (n: number) => Math.floor(random() * n);
  const block = (x: number, y: number, w: number, h: number, tone: number) => { g.fillStyle = ramp[tone]; g.fillRect(x, y, w, h); };
  block(0, 0, SIDE, SIDE, 2);
  // Worn patches are wider than tall, so they lie flat on the tilted board.
  for (let i = 0; i < 4; i++) {
    let x = 3 + upTo(20), w = 4 + upTo(4);
    const y = 4 + upTo(22), tone = i % 2 ? 1 : 3, rows = 2 + upTo(2);
    for (let j = 0; j < rows; j++) {
      block(x, y + j, Math.min(w, SIDE - 3 - x), 1, tone);
      x = Math.max(3, x + upTo(4) - 1);
      w = Math.max(2, w + upTo(4) - 2);
    }
  }
  // The low sun lights the near lip of each pit.
  for (let i = 0; i < 3; i++) {
    const x = 4 + upTo(23), y = 4 + upTo(22);
    block(x, y, 2, 1, 0);
    block(x, y + 1, 2, 1, 3);
  }
  if (index % 3) {
    const way = index % 2 ? 1 : -1;
    let x = way > 0 ? 4 : 26, y = 7 + upTo(8);
    for (let i = 0; i < 7; i++, x += way * 2) {
      block(x, y, 2, 1, 0);
      block(x, y + 1, 2, 1, 3);
      if (random() < .55) y++;
    }
  }
  // Cut edges. The sun is behind the far right corner.
  block(0, 0, SIDE, 2, 4); block(SIDE - 2, 0, 2, SIDE, 4);
  block(0, SIDE - 2, SIDE, 2, 1); block(0, 0, 2, SIDE, 1);
  block(0, SIDE - 1, SIDE, 1, 0); block(SIDE - 2, SIDE - 2, 2, 2, 2); block(0, 0, 2, 2, 2);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = map.minFilter = THREE.NearestFilter;
  map.generateMipmaps = false;
  return map;
}

/** Brings the finished stone board to blocks of two art pixels, in one palette. It draws after every
 * mark on the ground and before the figures, so the approved figures keep each of their texels. */
export class PixelCourt {
  private readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly stones: THREE.Texture[] = [];
  private readonly palette = new THREE.Data3DTexture(paletteCube(), CUBE, CUBE, CUBE);
  private ground?: THREE.FramebufferTexture;
  private valley = 0;
  private readonly uniforms = { ground: { value: null as THREE.Texture | null }, palette: { value: this.palette }, size: { value: new THREE.Vector2() }, zoom: { value: 1 } };

  private readonly ink = railInk(this.uniforms);

  constructor(private readonly scene: PaperBoardScene, zoom: () => number) {
    for (let i = 0; i < 6; i++) { const stone = drawStone(i); if (stone) this.stones.push(stone); }
    this.palette.needsUpdate = true;
    const triangle = new THREE.BufferGeometry();
    triangle.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.mesh = new THREE.Mesh(triangle, new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, blending: THREE.NoBlending, depthTest: false, depthWrite: false,
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: /* glsl */ `
        precision highp sampler3D;
        uniform sampler2D ground;
        uniform sampler3D palette;
        uniform vec2 size;
        uniform float zoom;
        const float order[16] = float[16](${BAYER.map(n => n + '.').join(',')});
        void main() {
          vec2 cell = floor(gl_FragCoord.xy / zoom);
          vec4 c = vec4(0.);
          for (int i = 0; i < 4; i++) c += texture2D(ground, (cell + vec2(i & 1, i >> 1)*.5 + .25) * zoom / size);
          c *= .25;
          // The landing breaks up into the valley at its outer edge.
          vec2 at = (cell + .5) * zoom / size;
          vec2 rim = smoothstep(vec2(0.), vec2(.0145,.04), min(at, vec2(1. - at.x, at.y)));
          float solid = step(.5, c.a) * rim.x * rim.y * smoothstep(.03, .1, 1. - at.y);
          ivec2 q = ivec2(cell) & 3;
          if (solid <= (order[q.y*4 + q.x] + .5) / 16.) { gl_FragColor = vec4(0.); return; }
          ivec3 k = ivec3(min(c.rgb / c.a, vec3(.999)) * ${CUBE}.);
          gl_FragColor = vec4(texelFetch(palette, k, 0).rgb, 1.);
        }`,
    }));
    this.mesh.name = 'kd-pixel-court';
    this.mesh.renderOrder = 2.9;
    this.mesh.frustumCulled = false;
    this.mesh.raycast = () => {};
    this.mesh.onBeforeRender = renderer => {
      const { width, height } = scene.canvas;
      if (this.ground?.image.width !== width || this.ground.image.height !== height) {
        this.ground?.dispose();
        this.uniforms.ground.value = this.ground = new THREE.FramebufferTexture(width, height);
        this.ground.minFilter = this.ground.magFilter = THREE.LinearFilter;
        this.uniforms.size.value.set(width, height);
        // The letters and the cast shadows came before this pass, at the old size.
        scene.markShadowsDirty();
        scene.requestRender();
        window.clearTimeout(this.valley);
        const { canvas } = scene, host = canvas.parentElement;
        if (host) this.valley = window.setTimeout(() => void drawValley(host, blockOf(zoom()) * canvas.clientWidth / canvas.width), 60);
      }
      this.uniforms.zoom.value = blockOf(zoom());
      renderer.copyFramebufferToTexture(this.ground);
    };
  }

  /** Letters and symbols keep the printed board. The page follows the board through `data-court`. */
  show(on: boolean): void {
    const host = this.scene.canvas.parentElement;
    if (on) host?.setAttribute('data-court', 'pixel'); else host?.removeAttribute('data-court');
    if (on) this.scene.scene.add(this.mesh); else this.mesh.removeFromParent();
    this.scene.setStones(on && this.stones.length ? this.stones : null, on ? this.ink : null);
  }

  dispose(): void {
    window.clearTimeout(this.valley);
    this.show(false);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.palette.dispose();
    this.ink.dispose();
    this.ground?.dispose();
    for (const stone of this.stones) stone.dispose();
  }
}
