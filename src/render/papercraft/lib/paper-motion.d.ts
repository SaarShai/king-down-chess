import type * as THREE from 'three';

export function smootherstep(e0: number, e1: number, x: number): number;

export interface GlideDip { at?: number; u?: number; amount?: number; factor?: number; width?: number }
export interface GlideScheduleOptions { duration?: number; fps?: number; holdStart?: number; easeIn?: number; easeOut?: number; holdEnd?: number; dips?: GlideDip[] }
/** t (seconds) -> progress in [0, 1]. */
export interface GlideSchedule { (t: number): number; samples: Float64Array; duration: number; fps: number }
export function glideSchedule(opts?: GlideScheduleOptions): GlideSchedule;

export interface PolarCameraOptions { target?: [number, number, number]; azim?: number; pitchDeg?: number; dist?: number; time?: number; drift?: number }
export function polarCameraPos(opts?: PolarCameraOptions): [number, number, number];

export interface ContinuityIssue { t: number; kind: string; field: string; delta: number; seam?: boolean }
export interface ContinuityOptions {
  duration?: number; fps?: number; maxPosStep?: number | null; maxAngleStep?: number | null; maxDistStep?: number | null; maxPitchStep?: number | null;
  cuts?: number[]; loop?: boolean;
}
export function checkContinuity(evalFn: (t: number) => Record<string, unknown>, opts?: ContinuityOptions): { ok: boolean; issues: ContinuityIssue[]; jumps: ContinuityIssue[] };

/** Damped spring, sub-stepped at 240 Hz. hz = natural frequency, zeta = damping ratio. */
export class Spring {
  x: number;
  v: number;
  target: number;
  hz: number;
  zeta: number;
  constructor(opts?: { value?: number; hz?: number; zeta?: number });
  step(dt: number): number;
  set(target: number): void;
  /** Jump to a value at rest. */
  reset(x?: number): this;
  readonly p: number;
  readonly settled: boolean;
}

/** The paper flap: p 0 = flat, 1 = upright, > 1 = overshoot. */
export class FlapSpring {
  p: number;
  v: number;
  target: number;
  locked: boolean;
  atRest: boolean;
  constructor(opts?: { p?: number; size?: number; jitter?: number; quiverJitter?: number });
  /** Jump to p at rest: 0 = lying flat, 1 = standing. */
  reset(p?: number): this;
  set(target: number): void;
  step(dt: number): number;
}

export interface WindSwayOptions { amp?: number; hz?: number; phase?: number; dir?: number; heroHeight?: number }
export function windSway(t: number, x: number, z: number, opts?: WindSwayOptions): number;

export class FixedClock {
  h: number;
  maxSteps: number;
  acc: number;
  time: number;
  constructor(h?: number, maxSteps?: number);
  /** Returns the interpolation alpha for rendering between steps. */
  advance(dt: number, update: (h: number, time: number) => void): number;
}

export interface WalkSurface { heightAt(x: number, z: number): number | null }
export interface WalkPos { x: number; y: number; z: number }
export interface WalkRoute {
  reached: number; of: number; trace: [number, number, number][]; y: number; on: unknown;
  stuck?: [number, number, number]; waypoint?: number; blockedBy?: string;
}
export class WalkField {
  step: number;
  radius: number;
  constructor(opts?: { step?: number; radius?: number });
  add<T extends WalkSurface | THREE.Object3D>(surface: T): T;
  block(fn: (x: number, z: number) => boolean): void;
  solid(x: number, z: number, r: number, opts?: { base?: number; top?: number }): void;
  wall(x0: number, z0: number, x1: number, z1: number, opts?: { r?: number; base?: number; top?: number; name?: string }): void;
  why(x: number, z: number, y?: number, feet?: boolean): string | null;
  surface(x: number, z: number): { y: number; on: unknown } | null;
  /** True if pos moved (pos.y becomes the new ground height). */
  move(pos: WalkPos, dx: number, dz: number): boolean;
  route(pos: WalkPos, points: number[][], opts?: { speed?: number; dt?: number; maxTime?: number; near?: number }): WalkRoute;
}
