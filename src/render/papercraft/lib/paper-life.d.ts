import type * as THREE from 'three';

export const cuts: Record<string, () => number[][]>;
export function createLife(opts: {
  scene: THREE.Scene;
  camera: THREE.Camera;
  heroHeight?: number;
  seed?: number;
  wind?: [number, number];
  box?: { w: number; d: number; h: number };
  groundY?: ((x: number, z: number) => number) | null;
}): {
  group: THREE.Group;
  fallers(opts?: Record<string, any>): any;
  motes(opts?: Record<string, any>): any;
  puffs(opts?: Record<string, any>): any;
  burst(opts?: Record<string, any>): any;
  update(dt: number, target?: THREE.Vector3): void;
  reset(target?: THREE.Vector3): void;
  [key: string]: any;
};
