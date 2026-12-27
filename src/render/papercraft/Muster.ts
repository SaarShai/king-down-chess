import type { AnimatedPaperPiece } from './AnimatedPaperPiece';
import type { PaperBoardScene } from './PaperBoardScene';
import type { RuntimeBank } from '../painted/character-runtime.mjs';

export interface Figure { piece: AnimatedPaperPiece; character: string; army: 'white' | 'black' }

/** Borrow the mounted figures without sending a position or an action through the board API. */
export interface Stage {
  scene: PaperBoardScene;
  cards: ReadonlyMap<number, Figure>;
  begin(): boolean;
  extra(square: number, code: number): Figure;
  drop(card: Figure): void;
  rest(card: Figure): RuntimeBank;
  walk(card: Figure, dx: number, dz: number): Promise<RuntimeBank | null>;
  stride(piece: AnimatedPaperPiece, dx: number, steps: number, u: number): void;
  dust(square: number): void;
  clear(): void;
  finish?: () => void;
}
export const stages = new WeakMap<HTMLElement, Stage>();
