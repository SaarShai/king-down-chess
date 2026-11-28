import type * as THREE from 'three';

export interface PaperTextureSet {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  sheet: HTMLCanvasElement;
  dispose?: () => void;
}
export const PAPER_LIGHT: Record<string, any>;
export const LENS_DEFAULTS: Record<string, any>;
export function paperTextures(renderer: THREE.WebGLRenderer, opts?: Record<string, any>): PaperTextureSet;
export function paperMaterial(opts?: Record<string, any>): THREE.MeshStandardMaterial;
export function cloneMaterial(m: THREE.Material): THREE.Material;
export function edgeColorFor(printColor: string, core?: string): string;
export function setPrintScale(k?: number): void;
export function printScale(): number;
export function makeCard(pts: number[][], opts?: Record<string, any>): THREE.Group;
export function hinge(child: THREE.Object3D, opts?: Record<string, any>): THREE.Group & { userData: Record<string, any> };
export function crossCard(pts: number[][], opts?: Record<string, any>): THREE.Group;
export function boxFold(opts?: Record<string, any>): THREE.Group;
export function layeredCard(layers: any[], opts?: Record<string, any>): THREE.Group;
export function fanCard(pts: number[][], opts?: Record<string, any>): THREE.Group;
export function prismFold(footprint: number[][], opts?: Record<string, any>): THREE.Group;
export function platform(opts?: Record<string, any>): THREE.Group;
export function imageCard(img: HTMLImageElement | HTMLCanvasElement, opts?: Record<string, any>): THREE.Group;
export function extrudedLayerStack(shape2d: any, opts?: Record<string, any>): THREE.Group;
export function enableSoftShadows(light: THREE.DirectionalLight, opts?: Record<string, any>): void;
export function paperLights(scene: THREE.Scene, opts?: Record<string, any>): Record<string, any>;
export function fitShadow(lights: Record<string, any>, center: THREE.Vector3): void;
export class PaperPost {
  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, opts?: Record<string, any>);
  setSize(w: number, h: number): void;
  render(dt?: number): void;
  dispose(): void;
  [key: string]: any;
}
