export function smootherstep(e0: number, e1: number, x: number): number;
export function glideSchedule(opts?: Record<string, any>): any;
export function polarCameraPos(opts?: Record<string, any>): any;
export function windSway(t: number, x: number, z: number, opts?: Record<string, any>): number;
export class Spring {
  value: number;
  velocity: number;
  target: number;
  constructor(initial?: number, stiffness?: number, damping?: number);
  step(dt: number, target?: number): number;
  kick(v: number): void;
  settled(eps?: number): boolean;
  [key: string]: any;
}
export class FlapSpring {
  value: number;
  velocity: number;
  target: number;
  constructor(opts?: Record<string, any>);
  step(dt: number, target?: number): number;
  kick(v: number): void;
  settled(eps?: number): boolean;
  [key: string]: any;
}
export class FixedClock {
  constructor(fps?: number);
  [key: string]: any;
}
