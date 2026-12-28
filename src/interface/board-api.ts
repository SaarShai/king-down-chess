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
export type BoardAction = Move | { kind: 'check'; square: number } | { kind: 'fall'; square: number; still?: boolean };
export interface Playback { durationMs: number; blockedMs: number; skipped: boolean }
export interface Board {
  /** Keep the same table and the complete live position. False leaves the current figures in place. */
  setFigures?(style: 'paper' | 'pixel'): Promise<boolean>;
  /** Wait for the first board frame. Without progressive art, reject on an art error. */
  ready(): Promise<void>;
  /** Swap board art without changing square geometry. */
  setSkin(url: string): Promise<void>;
  /** Cancel playback and show a complete position. Omit rules to retain the current rules. */
  setPosition(position: Position, rules?: GameRules): void;
  /** Play one engine action, check mark, or king fall. Resolve after its final board frame. */
  play(action: BoardAction, after?: Position, onStand?: () => void, placed?: boolean): Promise<Playback>;
  /** The Pixel kings act with their crowns: a resignation or a draw. 'fall' lays a mated king down in Review. 'rise': he plays on, so he stands again. `still` shows the last picture only. Other boards have none. */
  crown?(square: number, act: 'yield' | 'rise' | 'salute' | 'fall', still?: boolean): void;
  /** Set a lasting mark. It draws only when the rules give the marking side Freeze or Ice Wall, or cards; return true then. */
  showEffect(effect: 'frozen' | 'protected', square: number, turns?: number): boolean;
  /** Remove the lasting mark at a square, or all marks. Restore the position's own marks. */
  clearEffect(square?: number): void;
  /** Set speed and reduced motion. Null follows the system setting. Reduced motion keeps slides. */
  /** This move comes when its card has landed: the board gets ready for it in small slices. */
  foresee?(move: Move): void;
  setMotion(speed: Pace, reducedMotion?: boolean | null): void;
  /** End current playback at once. Its play promise still resolves and shows the final position. */
  /** `counts` false: Undo takes the move back, and a blow that has not landed stays silent. */
  skip(counts?: boolean): void;
  /** Play the rest of the move at twice the speed. False: nothing plays that can go faster, and the page skips it. */
  rush?(): boolean;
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
  /** The piece on this square made a move that waits for End turn: it hovers until null sets it down. A board without figures ignores it. */
  hold?(square: number | null): void;
  /** Undo: the piece that stands on `to` again goes back there from `from`. False when this board has no way to show it. */
  back?(from: number, to: number): boolean;
  /** The pieces on these squares jump once, each after its wait in ms: they can still play. A board without figures ignores it. */
  rally?(squares: ReadonlyMap<number, number>): void;
  /** The match opening: the figures on `delays` (square: ms) fade in and rise into place, `ms` each. An empty map ends it. */
  arrive(delays: Map<number, number>, ms?: number, rise?: number): void;
  /** Remove the board. End playback and release input events, frames, and the size observer. */
  dispose(): void;
  /** Show the board from Dark's side (true) or Light's side. Square numbers and marks keep their engine squares. */
  flip(black: boolean): void;
  /** Show or hide the a-h and 1-8 labels that the board draws itself (the papercraft board). The painted board draws none: its page shows them. */
  setCoordinates(shown: boolean): void;
}
/** How long a match in Painted waits for the code of its board, and then for the code of the flat Pixel board in its place:
 *  a slow line brings the 110 KB of Painted in two seconds. */
const CODE_MS = 8000;
/** Mount one board. The callback receives a1=0 through h8=63. With liveInput, a board tap can end playback. */
/** `onArtError`: a rest still of a figure cannot load (no default: the old fallback stays). */
/** Paper and Pixel share one stone board. Without WebGL2 each retains its own flat fallback. */
export interface MountOptions { liveInput?: boolean; quiet?: boolean; daylight?: boolean; sceneHooks?: DaylightSceneHooks; plainMarks?: boolean; initialBoardArt?: string; progressiveArt?: boolean; armourSounds?: boolean; onArtError?: (url: string) => void; engine?: 'painted' | 'papercraft' | 'pixel'; onEngineFallback?: (error: unknown) => void; prepareDrag?: PreparePieceDrag; soloResult?: () => boolean }
export function mountBoard(element: HTMLElement, onSquare: (square: number) => void = () => {}, options: MountOptions = {}): Board {
  const flatCode = () => import('../render/pixel/PixelBoard');
  const putFlat = async (code: ReturnType<typeof flatCode>) => {
    // A stone board that could not start leaves its canvas here, and this board would stand under it.
    element.replaceChildren();
    const { mountPixelBoard } = await code;
    element.nextElementSibling?.removeAttribute('data-projected');
    return mountPixelBoard(element, onSquare, options);
  };
  const flatPixel = () => putFlat(flatCode());
  // The offline install does not hold the code of the Painted board (public/sw.js). When it does not come, the player plays
  // on the flat Pixel board, which the install holds. A browser can say that it is online on a line that is dead, and a line
  // can hold the file with no answer and no error: then the match opens there after a wait.
  // Before the install is complete the line can hold that board too. No board is left then, so the page gets an error and
  // offers Try again. The limit is on the code alone: a board that comes later must not draw under that message.
  const inTime = <T>(code: Promise<T>) => Promise.race([code, new Promise<never>((_, fail) => setTimeout(fail, CODE_MS, new Error('The code of the board does not come.')))]);
  const painted = () => inTime(import('./painted-board')).then(m => m.mountPaintedBoard(element, onSquare, options), () => putFlat(inTime(flatCode())));
  const fallback = (error: unknown) => { element.replaceChildren(); delete element.dataset.engine; try { options.onEngineFallback?.(error); } catch { /* the page keeps the painted board */ } return painted(); };
  if (options.engine !== 'papercraft' && options.engine !== 'pixel') return deferBoard(painted, undefined, 'painted');
  let pixel = options.engine === 'pixel';
  // A browser that cannot unpack the Pixel figures (PixelBoardSheet.ts) still gets a board: Painted here, Paper's figures on the stone board.
  if (pixel && typeof globalThis.WebGL2RenderingContext !== 'function') return deferBoard(flatPixel, fallback, 'pixel');
  return deferBoard(
    lost => import('../render/papercraft/PapercraftView').then(async m => {
      const figures = pixel ? await m.pixelFactory().catch(() => undefined) : undefined;
      pixel = !!figures;
      return m.mountPapercraftBoard(element, onSquare, {
        ...options, figures,
        onFiguresChanged: isPixel => { pixel = isPixel; },
        onArtError: url => {
          // Every page falls back to the flat board. Try again would only open the same renderer on a device that lost it.
          if (url === 'webgl-context-lost') lost(new Error('The WebGL context stays lost.'));
          else options.onArtError?.(url);
        },
      });
    }),
    error => pixel ? flatPixel() : fallback(error), 'papercraft', () => pixel ? 'pixel' : 'painted',
  );
}
