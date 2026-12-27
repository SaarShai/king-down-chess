/** The page gutter round a phone board (W <= 500) in the papercraft slim-lip build (BoardFit.ts 2); build 1 keeps 16 / 8. */
export const PHONE_EDGE = 4;

/** The board of 25 December (fb0ded6b3). The owner's fixed rule: nothing may ever make it smaller (board-floor.test.ts). */
export function floorStack(W: number, H: number, cards: boolean, fit: number): number {
  const broad = W >= 576, low = H < 760 && !broad || H < 700, full = Math.min(868, W - (W > 500 ? Math.round(W * (1 - .933)) : fit === 2 ? PHONE_EDGE : low && W <= 375 ? 8 : 16));
  return Math.max(8, Math.min(full, H - (broad ? (low ? 243 : 319) - Math.round(full * .078) : (low ? 199 : 358) + (cards ? low ? 83 : 104 : 0))));
}
