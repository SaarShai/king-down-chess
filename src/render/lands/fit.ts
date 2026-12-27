import { wideFit } from './wide';
import { lookOf } from './look';

// Home hands over to the renderer about 0.7 s after Play. Allow about eight
// seconds in all for a first visit. An actual load error still falls back now.
export const PAINT_LIMIT = 7500;

// Start at mount, before the board renderer and its imports. Settle a little
// early so the next pair of frames can uncover a playable board before the cover lifts.
const starts = new WeakMap<HTMLElement, { late: Promise<undefined>; timer: number }>();
export function startPainting(game: HTMLElement, keepPlain = false, available?: Promise<boolean>): void {
  if (!fitting() || starts.has(game)) return;
  if (keepPlain) {
    // A retry inherits the expired deadline. Land keeps the fallback for
    // this table even if the original request finishes during the retry.
    game.dataset.plain = '';
    starts.set(game, { late: Promise.resolve(undefined), timer: 0 });
    return;
  }
  let timer = 0;
  const late = new Promise<undefined>(resolve => {
    const uncover = () => {
      if (starts.get(game)?.timer !== timer) return;
      clearTimeout(timer);
      if (game.isConnected && !game.matches('[data-board], [data-symbols]')) game.dataset.plain = '';
      resolve(undefined);
    };
    timer = window.setTimeout(uncover, PAINT_LIMIT - 150);
    // A first offline return may lack the optional painting module itself.
    void available?.then(ok => { if (!ok) uncover(); }, uncover);
  });
  starts.set(game, { late, timer });
}
export function finishPainting(game: HTMLElement): void {
  const start = starts.get(game);
  if (start) { clearTimeout(start.timer); starts.delete(game); }
}

/** Share one deadline across resizes. If the first request failed or took
 * too long, only a new match may use a late picture from the cache. */
export async function beforeDeadline<T>(game: HTMLElement, picture: Promise<T>): Promise<T | undefined> {
  startPainting(game);
  const start = starts.get(game);
  try { return await (start ? Promise.race([start.late, picture]) : picture); }
  catch { return undefined; }
}

/** The board, scenery and pieces share the painter's coordinates. Offsets and lengths
 * here are CSS pixels relative to the safe rectangle of .play-game. The bottom
 * group has its own origin so the paper, cards, blade and buttons travel together. */
export interface MatchFit {
  cols: number; rows: number; dot: number; x: number; y: number;
  board: number; top: number;
  lower: { dot: number; x: number; y: number };
  /** The first row of squares in visible dots. */
  horizon: number;
  wide?: boolean;
}

export function fitting(): boolean {
  if (!globalThis.document?.documentElement?.hasAttribute?.('data-kingdown-site')) return false;
  const look = lookOf();
  return look.get('look') !== 'before' && look.get('boards') === 'lower' && look.get('bar') === 'sword'
    && look.get('land') !== 'off' && look.get('boardfit') !== '1';
}

export function matchFit(width: number, height: number, dpr: number): MatchFit | undefined {
  const snap = (px: number) => Math.round(px * dpr) / dpr;
  if (width > 500) {
    // The portrait tablet uses the window drawing. Keep whole device pixels
    // when the difference is small. A different camera draws the slim phone.
    if (width > height) return wideFit(width, height, dpr);
    const full = Math.min(width / 718, height / 937), whole = Math.floor(full * dpr + .001) / dpr;
    const dot = whole >= .97 * full ? whole : full;
    if (dot < .78) return;
    const x = snap((width - 718 * dot) / 2), y = snap((height - 937 * dot) / 2);
    return { cols: 718, rows: 937, x, y, dot, top: y + 105.22 * dot, board: 694.306 * dot, lower: { x, y, dot }, horizon: 175 };
  }

  const dot = width / 585, high = height / dot;
  // Rows 0..135 are sky. The King starts in row 140. The sword ends at
  // 1213 and the letters of the board end by 820. Leave a lip below the blade.
  if (width < 340 || high < 975) return;
  const tight = Math.max(0, 1222 - 136 - high);
  const crop = Math.min(136, Math.max(0, 1266 - high)) + Math.min(42, Math.round(tight * .4));
  const y = snap(-crop * dot), horizon = 318 + Math.round(y / dot);
  const base = y + 820 * dot, k = Math.min(dot, (height - base) / (1222 - 820));
  if (k * 84 < 44) return; // four open cards beside the rival's name
  const lower = { dot: k, x: snap((width - 585 * k) / 2), y: snap(base - 820 * k) };
  return { cols: 585, rows: 1266, dot, x: 0, y, lower, horizon, board: width - 4, top: y + 188.29 * 1.5 * dot };
}
