import type { Vector3 } from 'three';
import type { GameRules } from '../../game-rules';
import type { Move, Position } from '../../rules/engine';
import type { BoardState } from '../effects/states';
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
/** The board's own slide of a piece, which a tap can cut. */
export type Glide<P = PaperPieceHandle> = (piece: P, from: number, to: number, ms: number, hop: number, short: number, bow: { x: number; z: number }, curve: (u: number) => number) => Promise<void>;
/** What a power tells the board that plays its move. The board keeps the move, the contact and the sounds. */
export interface BoardCast {
  readonly lead: number;
  readonly pace: number;
  /** The figure stays where it is until the contact, `contact` milliseconds after its start. */
  readonly fixed: boolean;
  /** An approved film shows it: no dust, dip or sound of the board comes on top. */
  readonly filmed?: boolean;
  readonly contact?: number;
  readonly hold?: number;
  readonly quake?: { launch(square: number): { delay: number; hop: number; /** how long the way is */ ms?: number } | undefined };
  readonly stride?: (ms: number, position: () => number | undefined) => void;
  readonly lift?: {
    carry<P extends PaperPieceHandle>(glide: Glide<P>, piece: P, other?: P): Promise<unknown>;
    approach<P extends PaperPieceHandle>(glide: Glide<P>, piece: P, ms: number, short: number): Promise<unknown>;
  };
  hit(square: number): void;
}
/** The king powers and the cards in drawn pixels. */
export interface PixelMagic {
  readonly walkPace?: number;
  position(rules: GameRules): void;
  begin(before: Position, move: Move, pace: number): BoardCast | undefined;
  still(before: Position, move: Move): void;
  /** A moment that is no power: a pawn's promotion, or the Paladin who gives himself up. Call the answer at its contact. */
  moment(kind: 'Promotion' | 'Paladin', square: number, pace: number): (() => void) | undefined;
  /** Draw what the marks put round the figures, and return the marks that are not drawn. */
  states(list: BoardState[], animate?: boolean): BoardState[];
}
export interface PixelStage {
  readonly powers: PixelMagic;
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
