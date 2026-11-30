import type * as THREE from 'three';

/** Unit cut outlines (about 1 across, centred). */
export const cuts: Record<string, () => number[][]>;

type Range = number | [number, number];
type Cut = string | number[][];
type Pos3 = [number, number, number] | number[] | { x: number; y: number; z: number };

export interface LifeKind { mesh?: THREE.InstancedMesh; day?: number; night?: number; reset(r: () => number): void; update(dt: number): void }
export interface FallerOptions { count?: number; colors?: string[]; cut?: Cut; size?: Range; fall?: Range; sway?: number; tumble?: number; land?: number; wind?: number; streak?: boolean; ground?: number; day?: number; night?: number }
export interface MoteOptions { count?: number; colors?: string[]; cut?: Cut; size?: Range; speed?: Range; height?: [number, number]; rise?: number; glow?: number; near?: number; day?: number; night?: number }
export interface BurstOptions { capacity?: number; cut?: Cut; colors?: string[]; size?: Range; gravity?: number; drag?: number; glow?: number }
export interface BurstSpawnOptions { count?: number; colors?: string[]; speed?: Range; upBoost?: number; scale?: number; life?: Range; spreadZ?: number }
/** A pool of paper bits (confetti, flakes, sparks) that spawn() throws from a point. */
export interface LifeBursts extends LifeKind {
  mesh: THREE.InstancedMesh;
  spawn(at: Pos3, opts?: BurstSpawnOptions): void;
}

export interface LifeOptions {
  scene: THREE.Scene | THREE.Object3D;
  camera: THREE.Camera;
  heroHeight?: number;
  seed?: number;
  wind?: [number, number];
  box?: { w: number; d: number; h: number };
  groundY?: ((x: number, z: number) => number | null | undefined) | null;
}
export interface Life {
  /** Holds every kind's instanced mesh; already added to the scene. */
  group: THREE.Group;
  fallers(opts?: FallerOptions): LifeKind;
  motes(opts?: MoteOptions): LifeKind;
  flyers(opts?: Record<string, unknown>): LifeKind;
  flock(opts?: Record<string, unknown>): LifeKind;
  puffs(opts?: Record<string, unknown>): LifeKind;
  mist(opts?: Record<string, unknown>): LifeKind;
  cloudShadows(opts?: Record<string, unknown>): LifeKind;
  bursts(opts?: BurstOptions): LifeBursts;
  critter(node: THREE.Object3D, opts?: Record<string, unknown>): LifeKind;
  update(dt: number, at?: THREE.Vector3 | null): void;
  reset(at?: THREE.Vector3 | null): void;
  /** 0 = day, 1 = night. */
  setNight(k: number): void;
  readonly time: number;
}
export function createLife(opts: LifeOptions): Life;
