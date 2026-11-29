import type * as THREE from 'three';
import type { PaperTextureSet } from './lib/paperkit-3d.js';

/** Canonical board geometry constants shared across all papercraft modules (1 square = TILE_SIZE world units). */
export const TILE_SIZE = 2.6;
export const BOARD_SIZE = TILE_SIZE * 8; // 20.8 world units
export const BOARD_HALF = BOARD_SIZE / 2;
export const BOARD_Y = 0; // Top surface of the paper-stone tiles
export const PAPER_BG = '#f5f0e4';

export type ShadowTier = 'pcss' | 'pcf' | 'contact';
export type QualityTier = 'desktop' | 'mobile' | 'low';

export interface DeviceProfile {
  tier: QualityTier;
  shadows: ShadowTier;
  shadowMapSize: 4096 | 2048 | 0;
  lensPost: boolean;
  maxDpr: number;
  pcssBlockerSamples: number;
  pcssFilterSamples: number;
}

/** Convert engine square (a1=0..h8=63) to board world coordinates (x, z) honoring flip. */
export function squareToWorld(square: number, flipped: boolean): { x: number; z: number; col: number; row: number } {
  const file = square & 7;
  const rank = square >> 3;
  const col = flipped ? 7 - file : file;
  const row = flipped ? rank : 7 - rank;
  const x = (col - 3.5) * TILE_SIZE;
  const z = (row - 3.5) * TILE_SIZE;
  return { x, z, col, row };
}

/** Convert board world (x, z) back to engine square (0..63), or null if outside board. */
export function worldToSquare(x: number, z: number, flipped: boolean): number | null {
  const col = Math.floor((x + BOARD_HALF) / TILE_SIZE);
  const row = Math.floor((z + BOARD_HALF) / TILE_SIZE);
  if (col < 0 || col > 7 || row < 0 || row > 7) return null;
  const file = flipped ? 7 - col : col;
  const rank = flipped ? row : 7 - row;
  return (rank << 3) | file;
}

/** Read-only view of a standee piece exposed to PaperPicker, PaperMarks, PaperStates, and PaperVfx. */
export interface PaperPieceHandle {
  square: number;
  pieceCode: number;
  readonly root: THREE.Group;
  readonly hingeGroup: THREE.Group;
  readonly cardMesh: THREE.Mesh;
  readonly height: number;
  readonly width: number;
  /** The hinge: 0 lying flat, 1 standing (a flat card does not take taps). */
  readonly hingeP?: number;
  setFlash(amount: number, color?: string): void;
  setTint(color: string | null, amount?: number): void;
  setLift(worldUnits: number): void;
  setLean(rx: number, rz?: number): void;
  setWorldPos(x: number, y: number, z: number): void;
  triggerTremble(active: boolean): void;
  triggerRefusalShudder?(): void;
  triggerHitFallFoldSlide(dirX: number, dirZ: number, onLand?: () => void): Promise<void>;
  dispose(): void;
}

/** Minimal board-scene surface shared by PaperMarks, PaperStates, PaperPicker, and PaperVfx. */
export interface PaperSceneHost {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  readonly paper: PaperTextureSet;
  readonly boardGroup: THREE.Group;
  readonly boardPlane: THREE.Object3D;
  readonly flipped: boolean;
  readonly reducedMotion: boolean;
  readonly isPhone: boolean;
  readonly profile: DeviceProfile;
  setTileLift(square: number | null, worldUnits?: number): void;
  /** The live lift of a square's tile above BOARD_Y (world units; 0 at rest). Optional: hosts without tile springs omit it. */
  getTileLift?(square: number): number;
  setBoardRecoil(dx: number, dz: number): void;
  requestRender(): void;
  getPiece(square: number): PaperPieceHandle | undefined;
  allPieces(): Iterable<PaperPieceHandle>;
}
