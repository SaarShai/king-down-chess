/**
 * His own gesture for his own kind of move (`ai/tempers.ts`): the Flame King taps twice when he captures, the
 * Spirit King bows when he has copied your move. One short beat, and only when the move is his kind.
 */
import type { KingName } from '../../../rules/engine';
import { onDrama, type DramaMove } from '../drama';

/** Your last move, for the king who copies it. */
let yours: DramaMove | null = null;
onDrama('matchStart', () => { yours = null; });
onDrama('moveCommitted', move => { yours = move; });

/** Is this action what this king is known for? It reads only what both players see. */
export function hisKind(king: KingName, move: DramaMove, last: DramaMove | null = yours): boolean {
  if (move.yours || move.cast) return false;
  const ahead = ((move.to >> 3) - (move.from >> 3)) * (move.by ? -1 : 1), row = move.by ? 7 - (move.to >> 3) : move.to >> 3;
  const figure = move.piece !== 'pawn' && move.piece !== 'king', quiet = !move.captured.length;
  switch (king) {
    case 'Flame': return !quiet;
    case 'Frost': return quiet && move.piece === 'pawn' && row === 2 && ahead === 1;
    case 'Mud': return quiet && move.piece === 'pawn';
    case 'Stratus': return figure && move.from !== move.to && row >= 4;
    case 'Spirit': return !!last && move.from !== move.to && move.from === (last.from ^ 56) && move.to === (last.to ^ 56);
    case 'Shadow': return move.piece === 'king' && ahead > 0;
  }
}

/** The beat of each king, in the manner of his figure on the board: moves in whole twelfths of his size, so that a pixel figure stays sharp. */
const BEATS: Readonly<Record<KingName, { ms: number; frames: readonly (readonly [at: number, x: number, y: number])[] }>> = {
  Flame: { ms: 620, frames: [[0, 0, 0], [.2, 0, 1], [.42, 0, 0], [.62, 0, 1], [1, 0, 0]] }, // he taps twice, too loud
  Frost: { ms: 560, frames: [[0, 0, 0], [.15, -.5, 0], [.3, .5, 0], [.45, -.5, 0], [.6, 0, -.5], [1, 0, 0]] }, // a shiver, then straight
  Mud: { ms: 700, frames: [[0, 0, 0], [.3, 0, -1], [.45, 0, 1], [1, 0, 0]] }, // he lifts himself and stamps
  Stratus: { ms: 760, frames: [[0, 0, 0], [.4, 0, -1.5], [.7, 0, -1], [1, 0, 0]] }, // he floats up and stays a moment
  Spirit: { ms: 760, frames: [[0, 0, 0], [.5, 0, .5], [1, 0, 0]] }, // he bows a little
  Shadow: { ms: 1100, frames: [[0, 0, 0], [.6, 0, 1], [1, 0, 0]] }, // he leans in and never hurries
};

export function beat(king: KingName, pixel: boolean): { frames: Keyframe[]; options: KeyframeAnimationOptions } {
  const { ms, frames } = BEATS[king];
  return {
    frames: frames.map(([offset, x, y]) => ({ offset, transform: `translate(${(x * 100 / 12).toFixed(2)}%, ${(y * 100 / 12).toFixed(2)}%)`, ...(pixel ? { easing: 'steps(1, end)' } : {}) })),
    options: { duration: ms, easing: pixel ? 'linear' : 'ease-out' },
  };
}

/** Play the beat on his portrait. False: the move is not his kind, or nothing may move now. */
export function ownGesture(portrait: HTMLElement, king: KingName, move: DramaMove): boolean {
  const { motion, boardStyle } = document.documentElement.dataset;
  if (!hisKind(king, move) || document.hidden || motion === 'reduce' || matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  const { frames, options } = beat(king, boardStyle === 'pixel');
  portrait.animate(frames, motion === 'fast' ? { ...options, duration: Number(options.duration) / 2 } : options);
  return true;
}
