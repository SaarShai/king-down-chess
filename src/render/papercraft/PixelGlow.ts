import * as THREE from 'three';

/** Light, dusk and one wave on the drawn stones. Every step falls on a whole pixel of the board and on its break-up
 * order, so a light is a drawn pool and not a smooth one. A great moment writes the numbers; the court shows them. */
const LIGHTS = 2;
/** The height of a circle on the ground on the screen, as a part of its width, and the width of the crest of a wave. */
const FLAT = .8, CREST = 15;

export class PixelGlow {
  private readonly place = Array.from({ length: LIGHTS }, () => new THREE.Vector4());
  private readonly tone = Array.from({ length: LIGHTS }, () => new THREE.Vector3());
  private readonly colour = new THREE.Color();
  private count = 0;
  readonly uniforms = { glowAt: { value: this.place }, glowTone: { value: this.tone }, ring: { value: new THREE.Vector4() }, dusk: { value: 0 } };

  /** Before each picture: nothing glows until a moment says so. */
  start(): void {
    this.count = this.uniforms.dusk.value = this.uniforms.ring.value.w = 0;
    for (const p of this.place) p.w = 0;
  }
  /** Places and sizes are in pixels of the board, from the lower left corner. */
  light(x: number, y: number, r: number, power: number, tone: string): void {
    if (power <= 0 || this.count >= LIGHTS) return;
    const c = this.colour.setStyle(tone, THREE.LinearSRGBColorSpace);
    this.tone[this.count].set(c.r, c.g, c.b);
    this.place[this.count++].set(x, y, r, power);
  }
  wave(x: number, y: number, r: number, high: number): void { this.uniforms.ring.value.set(x, y, r, high); }
  dusk(amount: number): void { this.uniforms.dusk.value = amount; }
  /** How dark a figure at (x, y) is: less near a light. */
  on(x: number, y: number): number {
    const { dusk } = this.uniforms; if (!dusk.value) return 0;
    let best = 0;
    for (const p of this.place) if (p.w) best = Math.max(best, Math.ceil(Math.max(0, 1 - Math.hypot(p.x - x, (p.y - y) / FLAT) / (p.z * 2 + 14)) * Math.min(1, p.w) * 5) / 5);
    return .34 * dusk.value * (1 - best);
  }
  get lit(): boolean { return this.count > 0 || this.uniforms.dusk.value > 0; }
}

export const glowHead = /* glsl */ `
  uniform vec4 glowAt[${LIGHTS}], ring;
  uniform vec3 glowTone[${LIGHTS}];
  uniform float dusk;
  float reach(vec2 p, vec2 c) { vec2 d = p - c; d.y /= ${FLAT.toFixed(2)}; return length(d); }
  // On a crest shows the stone below it, so the floor itself rises.
  float raised(vec2 p) {
    if (ring.w <= 0.) return 0.;
    float t = clamp(1. - abs(reach(p, ring.xy) - ring.z) / ${CREST.toFixed(1)}, 0., 1.);
    return ring.w * t * t * (3. - 2. * t);
  }
  vec3 lit(vec3 c, vec2 p, float grain) {
    vec3 sum = vec3(0.);
    float all = 0.;
    for (int i = 0; i < ${LIGHTS}; i++) if (glowAt[i].w > 0.) {
      float k = clamp(1. - reach(p, glowAt[i].xy) / glowAt[i].z, 0., 1.);
      // Three flat steps with a narrow broken edge, as the drawn pools of the powers.
      k = floor(min(1., k * 1.5) * 3. + .5 + (grain - .5) * .5) / 3. * glowAt[i].w;
      sum += glowTone[i] * k; all += k;
    }
    float dark = dusk * (1. - min(1., all * 1.4));
    c = mix(c, vec3(dot(c, vec3(.3,.59,.11))) * vec3(.82,.94,1.12), min(1., dark * 1.2)) * (1. - .72 * dark);
    if (all <= 0.) return c;
    // A strong light takes the stone's own colour away first, so gold stays gold on blue.
    float full = min(1., all);
    c = mix(c, vec3(dot(c, vec3(.3,.59,.11))) * 1.12, full * .86);
    return min(vec3(1.), c * mix(vec3(1.), sum / all * 2.15, full * .85) + sum * .1);
  }`;
