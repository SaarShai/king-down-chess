import type * as THREE from 'three';

// ----- the macro lens ----------------------------------------------------------------------------------------------
export interface LensOptions {
  focusBand: number; ramp: number; maxBlur: number; nearGain: number; farGain: number; depthWeight: number; taps: number; highlightBoost: number;
  falloff: number; falloffTint: number;
  edgeLine: number; edgeLineColor: string; edgeLinePx: number;
  ao: number; aoRadius: number; aoBias: number; aoTint: string;
  exposure: number; tint: [number, number, number] | number[]; saturation: number; contrast: number; greenDesat: number; shadowTint: string; shadowLift: number;
  haze: string; hazeStart: number; hazeEnd: number; hazeAmount: number;
  vignette: number; vignetteColor: string; grain: number; grainSize: number; chroma: number; sharpen: number;
}
export const LENS_DEFAULTS: LensOptions;
export class PaperPost {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** The live options; call apply() after changing them. */
  o: LensOptions;
  /** The world point that must be sharp. */
  focus: THREE.Vector3;
  /** 1 shows the circle of confusion. */
  view: number;
  bandScale?: number;
  magnify?: number;
  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, opts?: Partial<LensOptions>);
  dispose(): void;
  apply(): void;
  setSize(w: number, h: number): void;
  render(time?: number): void;
}
