import type { Pace } from '../render/PaintedView';
import { GameRules } from '../game-rules';
import type { Move, Position } from '../rules/engine';
import type { Highlights } from '../render/marks';
import type { PlainMarks } from '../render/plain-marks';
import type { DaylightSceneHooks } from '../render/painted/scene.mjs';
import { deferBoard } from './deferred-board';
import type { PreparePieceDrag } from '../render/tap';

export type { Move, Position, Pace, DaylightSceneHooks };
export { GameRules };
export type BoardAction = Move | { kind: 'check' | 'fall'; square: number };
export interface Playback { durationMs: number; blockedMs: number; skipped: boolean }
export interface Board {
  /** Wait for the first board frame. Without progressive art, reject on an art error. */
  ready(): Promise<void>;
  /** Swap board art without changing square geometry. */
  setSkin(url: string): Promise<void>;
  /** Cancel playback and show a complete position. Omit rules to retain the current rules. */
  setPosition(position: Position, rules?: GameRules): void;
  /** Play one engine action, check mark, or king fall. Resolve after its final board frame. */
  play(action: BoardAction, after?: Position, onStand?: () => void): Promise<Playback>;
  /** Set a lasting mark. It draws only when the rules give the marking side Freeze or Ice Wall, or cards; return true then. */
  showEffect(effect: 'frozen' | 'protected', square: number, turns?: number): boolean;
  /** Remove the lasting mark at a square, or all marks. Restore the position's own marks. */
  clearEffect(square?: number): void;
  /** Set speed and reduced motion. Null follows the system setting. Reduced motion keeps slides. */
  setMotion(speed: Pace, reducedMotion?: boolean | null): void;
  /** End current playback at once. Its play promise still resolves and shows the final position. */
  skip(): void;
  /** Pause or resume the Daylight scene clock. Board input stays live. */
  pause(): void;
  resume(): void;
  /** Draw each piece as a symbol image in place of its figure, or clear with no argument. Symbols have no travel. */
  setSymbols(symbols?: (piece: number) => HTMLImageElement): void;
  /** Set or clear the imported selection, legal-action, and check drawings. */
  highlight(marks: Highlights): void;
  /** Draw Plain rings and paths below the figures when plainMarks is on. */
  mark(marks: PlainMarks): void;
  /** Tell the board the selected piece and its targets, with no drawing: the piece's idle plays and its move frames load. */
  select(square: number | null, targets?: number[], captures?: number[]): void;
  /** The match opening: the figures on `delays` (square: ms) fade in and rise into place, `ms` each. An empty map ends it. */
  arrive(delays: Map<number, number>, ms?: number, rise?: number): void;
  /** Remove the board. End playback and release input events, frames, and the size observer. */
  dispose(): void;
  /** Show the board from Dark's side (true) or Light's side. Square numbers and marks keep their engine squares. */
  flip(black: boolean): void;
  /** Show or hide the a-h and 1-8 labels that the board draws itself (the papercraft board). The painted board draws none: its page shows them. */
  setCoordinates(shown: boolean): void;
}
/** Mount one board. The callback receives a1=0 through h8=63. With liveInput, a board tap can end playback. */
/** `onArtError`: a rest still of a figure cannot load (no default: the old fallback stays). */
/** `engine: 'papercraft'` (the default board style) and `'pixel'`: the board loads as a lazy chunk; without WebGL2 (papercraft only) or without its files the painted board draws and `onEngineFallback` runs.
 *  A WebGL context that stays lost goes to `onArtError` ('webgl-context-lost') when the host gives one; else the painted board takes over in the same way. */
export interface MountOptions { liveInput?: boolean; quiet?: boolean; daylight?: boolean; sceneHooks?: DaylightSceneHooks; plainMarks?: boolean; initialBoardArt?: string; progressiveArt?: boolean; armourSounds?: boolean; onArtError?: (url: string) => void; engine?: 'painted' | 'papercraft' | 'pixel'; onEngineFallback?: (error: unknown) => void; prepareDrag?: PreparePieceDrag; soloResult?: () => boolean }
export function mountBoard(element: HTMLElement, onSquare: (square: number) => void = () => {}, options: MountOptions = {}): Board {
  const painted = () => import('./painted-board').then(m => m.mountPaintedBoard(element, onSquare, options));
  const fallback = (error: unknown) => { element.replaceChildren(); delete element.dataset.engine; try { options.onEngineFallback?.(error); } catch { /* the page keeps the painted board */ } return painted(); };
  if (options.engine === 'pixel') return deferBoard(() => import('../render/pixel/PixelBoard').then(m => m.mountPixelBoard(element, onSquare, options)), fallback, 'pixel');
  if (options.engine !== 'papercraft') return deferBoard(painted, undefined, 'painted');
  return deferBoard(
    lost => import('../render/papercraft/PapercraftView').then(async m => m.mountPapercraftBoard(element, onSquare, {
      figures: new URLSearchParams(globalThis.location?.search).get('figures') === 'pixel'
        ? await import('../render/papercraft/PixelFigures').then(p => p.loadFigures()) : undefined,
      ...options, onArtError: options.onArtError ?? (url => { if (url === 'webgl-context-lost') lost(new Error('The WebGL context stays lost.')); }),
    })),
    fallback,
  );
}
