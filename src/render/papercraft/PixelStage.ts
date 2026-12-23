import type { Vector3 } from 'three';

/** Optional on the shared stone board. Import as a type so Paper never downloads the atlas. */
export type PixelPart = 'foot' | 'chest' | 'hand' | 'tip';
export interface PixelPose {
  readonly frame: string;
  readonly flip: boolean;
  /** World space, with the current drawing, camera, facing and motion applied. */
  point(part: PixelPart, out: Vector3): Vector3;
}
export interface PixelSprite {
  /** Atlas key and world pivot. Movement and timing belong to the caller. */
  show(key: string, at: Vector3, flip?: boolean, opacity?: number): void;
  hide(): void;
  dispose(): void;
}
export interface PixelStage {
  sprite(layer?: 'ground' | 'air'): PixelSprite;
}
