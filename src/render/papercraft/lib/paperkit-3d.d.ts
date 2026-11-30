import type * as THREE from 'three';
import type { FlapSpring, Spring } from './paper-motion.js';

export { Spring, FlapSpring, windSway, WalkField } from './paper-motion.js';
export function rng(seed: number): () => number;

// ----- paper surface -----------------------------------------------------------------------------------------------
export interface PaperTextureSet {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  sheet: HTMLCanvasElement;
  /** Paper units one 512 px tile covers. */
  unitsPerTile?: number;
}
export interface PaperTextureOptions { color?: string; seed?: number; size?: number; unitsPerTile?: number; normalStrength?: number; fibres?: number; mottle?: number }
export function paperTextures(renderer: THREE.WebGLRenderer, opts?: PaperTextureOptions): PaperTextureSet & { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture; unitsPerTile: number };

/** The paper BRDF's shared uniforms (change values at runtime). */
export const PAPER_LIGHT: {
  wrap: { value: number };
  leak: { value: THREE.Color };
  trans: { value: number };
  transTint: { value: THREE.Color };
};

export interface PaperMaterialOptions {
  color?: THREE.ColorRepresentation;
  map?: THREE.Texture | null;
  normalMap?: THREE.Texture | null;
  normalScale?: number;
  side?: THREE.Side;
  emissive?: THREE.ColorRepresentation | null;
  emissiveIntensity?: number;
  vertexColors?: boolean;
  alphaTest?: number;
}
/** Dead-matte paper: a patched MeshLambertMaterial (wrap light, coloured shadow leak, back-lit glow). */
export function paperMaterial(opts?: PaperMaterialOptions): THREE.MeshLambertMaterial;
export function cloneMaterial<T extends THREE.Material>(m: T): T;
export function edgeColorFor(printColor: string, core?: string): string;
export function setPrintScale(k?: number): void;
export function printScale(): number;

// ----- cards -------------------------------------------------------------------------------------------------------
export type Outline = number[][];
export interface CardBox { x0: number; y0: number; x1: number; y1: number; w: number; h: number }
/** paperkit-2d's printer (fill, gradient, layer, marks, rim, ...): the methods are many and loose. */
export interface CardPainter {
  box: CardBox;
  fill(color: string): void;
  draw(fn: (g: CanvasRenderingContext2D, P: CardPainter) => void): void;
  [method: string]: any;
}
export type CardPaint = (P: CardPainter) => void;
export type FoldSpec = ('bottom' | 'top' | 'left' | 'right')[] | ((x0: number, y0: number, x1: number, y1: number) => boolean);
export interface MakeCardOptions {
  paint?: CardPaint | null;
  paper?: PaperTextureSet;
  thickness?: number;
  edgeWidth?: number;
  edgeColor?: string;
  ink?: string;
  keyline?: boolean;
  contact?: { amount: number; height: number; color?: string } | null;
  pxPerUnit?: number;
  backRes?: number;
  seed?: number;
  back?: 'kraft' | 'mirror' | CardPaint | false;
  tone?: number;
  geomPts?: Outline | null;
  materials?: THREE.Material[] | null;
  folds?: FoldSpec;
  rimLight?: [number, number];
  glowColor?: string;
  glow?: number;
  effects?: number;
  holes?: Outline[] | null;
}
/** A cut card in the XY plane facing +Z: one mesh (front, side and back material groups). */
export function makeCard(pts: Outline, opts?: MakeCardOptions): THREE.Mesh;
export function foldSkip(folds: FoldSpec, box: CardBox): (x0: number, y0: number, x1: number, y1: number) => boolean;
export function cardClips(root: THREE.Object3D, opts?: { tol?: number; grid?: number }): unknown[];
export function clipHalf(pts: Outline, side?: number): Outline;
export function clipBelow(pts: Outline, ymax: number): Outline;

// ----- motion ------------------------------------------------------------------------------------------------------
export type HingeSpring = Spring | FlapSpring;
export interface HingeOptions<S extends HingeSpring = FlapSpring> {
  at?: THREE.Vector3;
  yaw?: number;
  open?: number;
  size?: number;
  flat?: number;
  rest?: number;
  delay?: number;
  spring?: S | null;
}
/** What hinge() returns: a plain handle, not an Object3D (add `group` to the scene). */
export interface PaperHinge<S extends HingeSpring = FlapSpring> {
  group: THREE.Group;
  pivot: THREE.Group;
  spring: S;
  delay: number;
  wait: number;
  pending: boolean;
  open: number;
  onStart: ((h: PaperHinge<S>) => void) | null;
  /** Extra angle about the same fold line (wind). */
  sway: number;
  set(open: number, delay?: number): void;
  reset(p?: number): void;
  update(dt: number): number;
  readonly p: number;
}
export function hinge<S extends HingeSpring = FlapSpring>(child: THREE.Object3D, opts?: HingeOptions<S>): PaperHinge<S>;

// ----- structures --------------------------------------------------------------------------------------------------
export interface StructurePrint { pxPerUnit?: number; effects?: number }
export interface PrismFoldOptions {
  h?: number;
  roof?: 'flat' | 'pyramid' | 'none';
  roofH?: number;
  paper?: PaperTextureSet;
  seed?: number;
  thickness?: number;
  edgeWidth?: number;
  paints?: { wall?: CardPaint | CardPaint[]; roof?: CardPaint | CardPaint[] };
  holes?: Record<number, Outline[]>;
  rimLight?: [number, number];
  print?: StructurePrint;
  center?: boolean;
}
/** userData: follow(p), footprint, centroid, top (a flat lid's frame). */
export function prismFold(footprint: Outline, opts?: PrismFoldOptions): THREE.Group;
export function crossCard(pts: Outline, opts?: Record<string, unknown>): THREE.Group;
export function boxFold(opts?: Record<string, unknown>): THREE.Group;
export function layeredCard(layers: unknown[], opts?: Record<string, unknown>): THREE.Group;
export function fanCard(pts: Outline, opts?: Record<string, unknown>): THREE.Group;
export function platform(opts?: Record<string, unknown>): THREE.Group;
export function clusterLayout(x: number, z: number, opts?: { n?: number; size?: number; seed?: number; spread?: number }): { x: number; z: number; scale: number; yaw: number }[];
export function imageCard(img: HTMLImageElement | HTMLCanvasElement, opts?: Record<string, unknown>): THREE.Group;

export interface LayerSpec { depth?: number; color?: string; z?: number; scale?: number; edgeColor?: string; faceCanvas?: HTMLCanvasElement }
export interface ExtrudedLayerStackOptions {
  scale?: number;
  layers?: LayerSpec[];
  holes?: (Outline | THREE.Path)[] | null;
  paper?: PaperTextureSet | null;
  edgeColor?: string;
  bevel?: number;
  curveSegments?: number;
  seed?: number;
}
/** userData: follow(p) (the layers telescope from flat), bounds. */
export function extrudedLayerStack(shape2d: THREE.Shape | Outline, opts?: ExtrudedLayerStackOptions): THREE.Group;

// ----- light -------------------------------------------------------------------------------------------------------
export interface SoftShadowOptions { softness?: number; maxPenumbra?: number; minPenumbra?: number; sheet?: number; blockerSamples?: number; filterSamples?: number }
/** Patches three's BASIC shadow path into PCSS; false when the shader chunk no longer matches. */
export function enableSoftShadows(light: THREE.DirectionalLight, opts?: SoftShadowOptions): boolean;
export interface PaperLightOptions {
  key?: THREE.ColorRepresentation; keyIntensity?: number; keyDir?: [number, number, number];
  fill?: THREE.ColorRepresentation; fillIntensity?: number; fillDir?: [number, number, number];
  sky?: THREE.ColorRepresentation; ground?: THREE.ColorRepresentation; skyIntensity?: number;
  target?: THREE.Vector3; shadowExtent?: number; mapSize?: number; distance?: number;
}
export interface PaperLightRig { key: THREE.DirectionalLight; fill: THREE.DirectionalLight; sky: THREE.HemisphereLight }
export function paperLights(scene: THREE.Scene, opts?: PaperLightOptions): PaperLightRig;
export function fitShadow(lights: { key: THREE.DirectionalLight; fill?: THREE.DirectionalLight | null }, center: THREE.Vector3): void;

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
