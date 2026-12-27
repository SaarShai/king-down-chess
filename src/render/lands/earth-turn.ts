import type { KingTurn } from './king-turn';

// One sheet of solid poses. The light reaches the stone before the arm settles.
// At the top the chest eases through 24 more drawings and back every 1.6 s.
const UP = 30, BREATH = 24, STEP = 1000 / 60;
export const EARTH_ACROSS = 8;
type Crossing = ReturnType<KingTurn['at']>;

/** Enter the return at the drawing actually on screen, even halfway through
 * a breath. A skipped reply uses the same short deadline as the lights. */
export function earthFrame(from: number, rising: boolean, { elapsed, duration, shortened }: Crossing): number {
  if (!duration) return rising ? UP : 0;
  if (shortened && elapsed < duration) return Math.round(from + ((rising ? UP : 0) - from) * elapsed / duration);
  if (!rising) {
    if (shortened) return 0;
    // Exhale the last few pixels of the chest over at most 72 ms, then
    // release the grip. The light leaves before the fingers come to rest.
    const exhale = Math.max(0, from - UP) * 3;
    if (elapsed < exhale) return Math.round(from - elapsed / 3);
    const step = STEP - exhale / UP;
    return Math.max(0, Math.round(Math.min(from, UP) - (elapsed - exhale) / step));
  }
  const lift = shortened ? duration : (UP - from) * (from > UP ? 2 * STEP : STEP);
  if (elapsed < lift) return Math.round(from + elapsed / STEP);
  // Quantise to a display refresh first. Millisecond rounding at half a
  // breath tick would alternate one refresh and three on the same pose.
  const refresh = Math.round((elapsed - lift) / STEP);
  const beat = Math.floor(refresh / 2) % (2 * BREATH);
  return UP + BREATH - Math.abs(BREATH - beat);
}
