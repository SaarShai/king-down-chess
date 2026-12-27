export function hashSeed(...parts: unknown[]): number;
export function noiseGen(seed: number): () => number;
export const FLAP_PRESETS: { warm: Record<string, any>; crisp: Record<string, any>; soft: Record<string, any> };
export const FLAP: Record<string, any>;
export const SURFACES: Record<'grass' | 'path' | 'wood' | 'water', Record<string, any>>;
export function flapParams(opts?: Record<string, any>, voicing?: Record<string, any>): { st: number; pitch: number; dur: number; level: number; synthSeed: number };
export function synthFlap(opts?: Record<string, any>, voicing?: Record<string, any>): Float32Array;
export function synthStep(opts?: Record<string, any>): { buf: Float32Array; level: number };
export interface PaperFlapEvent { prepared?: AudioBuffer; size?: number; up?: boolean; pan?: number; distance?: number; gain?: number; seed?: number | null; key?: string | null }
export interface PaperStepEvent { surface?: 'grass' | 'path' | 'wood' | 'water'; foot?: number; pan?: number; seed?: number | null }
export class PaperSound {
  ctx: AudioContext | null;
  muted: boolean;
  volume: number;
  spacing: number;
  constructor(opts?: { spacing?: number; spacingJitter?: number; maxVoices?: number; falloff?: number; volume?: number; groupWindow?: number; flap?: Record<string, any> });
  /** With `existing`, the player uses that context; unless `owns`, dispose() does not close it. */
  unlock(existing?: AudioContext | null, owns?: boolean): AudioContext;
  readonly ownsCtx: boolean;
  /** Close an owned context, or disconnect only this player's output from a shared one. */
  dispose(): void;
  setMuted(muted: boolean): void;
  flap(ev?: PaperFlapEvent): boolean;
  step(ev?: PaperStepEvent): boolean;
  [key: string]: any;
}
export function createFlapCollector(sfx: PaperSound | ((ev: Record<string, any>) => void), opts?: { falloff?: number; groupWindow?: number }): {
  add(ev: Record<string, any> | null | undefined): void;
  flush(t?: number | null): Record<string, any> | null;
  reset(): void;
};
export function renderOffline(events: Record<string, any>[], duration: number, opts?: Record<string, any>): Promise<AudioBuffer>;
export function encodeWav16(buffer: AudioBuffer | Record<string, any>): Uint8Array;
