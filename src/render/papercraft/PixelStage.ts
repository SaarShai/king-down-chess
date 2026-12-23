import type { Vector3 } from 'three';
import type { PaperPieceHandle } from './types';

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
/** Draws one attack in place of its painted tracks. The effect player owns the clock. */
export interface DrawnStrike {
  /** Milliseconds from the contact; negative before it. */
  update(ms: number): void;
  /** True for each painted track that must stay away. */
  draws(type: string): boolean;
  /** Pixels are still due after every painted track is over. */
  readonly busy?: boolean;
  end(): void;
}
export interface PixelStage {
  sprite(layer?: 'ground' | 'air'): PixelSprite;
  /** The drawn form of a piece's own attack. Undefined for a power, which keeps its painted form. */
  strike(id: string, striker: PaperPieceHandle, victim: PaperPieceHandle | undefined, flight: number): DrawnStrike | undefined;
  /** The dust of a landing or a push, at a foot on the board. Undefined for every other effect. */
  dust(id: string, foot: Vector3 | undefined): DrawnStrike | undefined;
  /** The side of one block of the stone board, in CSS pixels. */
  readonly block: number;
  /** Blocks of the stone board along the side of one square. */
  readonly pitch: number;
  /** Show or remove the drawn stone board. */
  court(on: boolean): void;
  /** After the figures have found their places in this frame. */
  paint(): void;
}
