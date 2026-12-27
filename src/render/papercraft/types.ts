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
  shadowMapSize: 4096 | 2048 | 1024 | 0;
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

/**
 * The start speed that gives a damped spring at rest (x = 0, target 0) a first peak of `peak`:
 * x(t) = v0 / wd * e^(-zeta w t) sin(wd t) peaks where tan(wd t) = wd / (zeta w). zeta is held below 1.
 */
export function springImpulse(peak: number, hz: number, zeta: number): number {
  const w = 2 * Math.PI * hz, z = Math.min(0.999, Math.max(0, zeta)), r = Math.sqrt(1 - z * z);
  return (peak * w) / Math.exp((-z * Math.atan2(r, z)) / r);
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
  readonly pixel?: import('./PixelStage').PixelPose;
  square: number;
  pieceCode: number;
  readonly root: THREE.Group;
  readonly hingeGroup: THREE.Group;
  readonly cardMesh: THREE.Mesh;
  readonly height: number;
  readonly width: number;
  /** The hinge: 0 lying flat, 1 standing (a flat card does not take taps). */
  readonly hingeP?: number;
  /**
   * The gap (board units) from a point of the card frame (a uv of cardMesh) to the drawn figure: 0 on the figure,
   * Infinity past `reach`. A handle without it has no clear frame: its whole card is the figure.
   */
  figureGap?(uv: THREE.Vector2, reach: number): number;
  setFlash(amount: number, color?: string, rim?: number): void;
  setTint(color: string | null, amount?: number): void;
  setLift(worldUnits: number): void;
  /** Its move waits for End turn: it hovers a little over its square, and lands when the turn ends. */
  setWait?(on: boolean): void;
  /** It stands on its square already and is seen on the way there from this place (Undo). */
  /** `past`: someone stands again where he comes from, so he is beside that figure from the first picture. */
  comeFrom?(x: number, z: number, past?: boolean): void;
  /** One small jump on the spot after `wait` milliseconds: this piece can still play. */
  hop?(wait: number): void;
  setLean(rx: number, rz?: number): void;
  setWorldPos(x: number, y: number, z: number): void;
  triggerTremble(active: boolean): void;
  triggerRefusalShudder?(): void;
  triggerHitFallFoldSlide(dirX: number, dirZ: number, onLand?: () => void): Promise<void>;
  /** A short forward lean kick on a heavy or leap landing (AnimatedPaperPiece; skipped under reduced motion). */
  triggerLandingSettle?(strength?: number): void;
  /** A tilt against a shove while the card slides along (dirX, dirZ), then a settle to rest (skipped under reduced motion). */
  triggerSkidLean?(dirX: number, dirZ: number, amount?: number, durationMs?: number): void;
  /** The lean spring (a checkmate bow's feel); resetLeanSpring() puts the default back. */
  setLeanSpring?(hz: number, zeta: number): void;
  resetLeanSpring?(): void;
  dispose(): void;
}

/** Minimal board-scene surface shared by PaperMarks, PaperStates, PaperPicker, and PaperVfx. */
export interface PaperSceneHost {
  readonly pixels?: import('./PixelStage').PixelStage;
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
  /** Juice (PaperBoardScene). Optional: hosts with no loop or camera of their own omit them. */
  setPaused?(paused: boolean): void;
  triggerHitStop?(ms: number): void;
  clearHitStop?(): void;
  kickCamera?(strength: number, dirX?: number, dirZ?: number): void;
  pulseTileDip?(square: number, depth?: number): void;
  requestRender(): void;
  getPiece(square: number): PaperPieceHandle | undefined;
  allPieces(): Iterable<PaperPieceHandle>;
}
