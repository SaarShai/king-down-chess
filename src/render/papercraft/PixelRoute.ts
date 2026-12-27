import * as THREE from 'three';
import { guideFloor, type FloorRow } from './guide-floor';

/** The two colours of the arrow, as in table-game.css: your own way, and the last move of the rival. Both have one dark edge. */
const OWN = '#ffcf5a', REPLY = '#8bfff4', EDGE = '#132428', WASH = .13, INK = { own: 0, edge: 1, wash: 2, light: 3 };
const ink = (colour: string) => new THREE.Color().setStyle(colour, THREE.LinearSRGBColorSpace); // the canvas takes these numbers as they are

/** The arrow of a move, and the frame of the square where it ends, on the floor of the painted board: over the stones and the shades, under every figure. The page gives its blocks
 * (turn-guides.ts), and they stay where the page would draw them. */
export class PixelRoute {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private full = false; private fresh = true;
  constructor(private readonly canvas: HTMLCanvasElement, ask: () => void) {
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
      uniforms: { view: { value: new THREE.Vector2(1, 1) }, tone: { value: ink(OWN) }, rim: { value: ink(EDGE) } },
      transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: 'uniform vec2 view; attribute float ink; varying float kind; void main() { kind = ink; gl_Position = vec4(2.*position.xy/view - 1., 0., 1.); }',
      fragmentShader: `uniform vec3 tone, rim; varying float kind; void main() { gl_FragColor = kind > 1.5 ? vec4(kind > 2.5 ? vec3(1., .973, .824) : tone, kind > 2.5 ? 1. : ${WASH}) : vec4(kind > .5 ? rim : tone, 1.); }`,
    }));
    this.mesh.name = 'kd-pixel-route'; this.mesh.renderOrder = 2.93; this.mesh.frustumCulled = this.mesh.visible = false; this.mesh.raycast = () => {};
    this.lay([], { width: 1, height: 1 }); // without corners the shader that is built ahead is another one than that of the first arrow
    guideFloor.set(canvas, (rows, view) => { this.lay(rows, view); ask(); });
  }
  private lay(rows: readonly FloorRow[], { width, height }: { width: number; height: number }): void {
    const { geometry, material } = this.mesh, at = new Float32Array(rows.length * 18), inks = new Float32Array(rows.length * 6);
    rows.forEach(({ x, y, w, h, ink }, i) => {
      at.set([x, y, 0, x + w, y, 0, x + w, y + h, 0, x, y, 0, x + w, y + h, 0, x, y + h, 0], i * 18); inks.fill(INK[ink], i * 6, i * 6 + 6);
    });
    geometry.dispose(); geometry.setAttribute('position', new THREE.BufferAttribute(at, 3)); geometry.setAttribute('ink', new THREE.BufferAttribute(inks, 1));
    material.uniforms.view.value.set(width, height); this.full = rows.length > 0;
  }
  /** Before each picture: Look back hides the arrow, it waits for the end of a painted capture (PixelFigures.ts), and the answer of the rival has its own colour. */
  paint(): void {
    const { canvas, mesh } = this; mesh.visible = (this.full || this.fresh) && !canvas.closest?.('[data-looking], [data-acting]');
    this.fresh = false; // the first picture draws it without corners: its shader is asked for while the board opens, not at the first move
    if (this.full && mesh.visible) mesh.material.uniforms.tone.value.copy(canvas.closest('[data-trace-reply]') ? this.reply : this.own);
  }
  private readonly own = ink(OWN); private readonly reply = ink(REPLY);
  dispose(): void { guideFloor.delete(this.canvas); this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
