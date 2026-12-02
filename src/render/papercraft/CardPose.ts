// How an upright card stands: its lean back from vertical and its height stretch. The camera looks down at 56°, so a
// card at lean L shows its face (56 - L)° off the screen plane: at 22° the figures read 83 % tall, at 56° 100 %.
// ?lean=<deg> and ?yscale=<num> override the defaults for QA and live tuning.

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const DEG = Math.PI / 180;

/** The camera pitch (PaperBoardScene VIEW.pitch): a card at this lean faces the camera square on. */
export const CAMERA_PITCH_DEG = 56;
/** The default lean back from vertical (degrees): 56° faces the 56° camera square on (0° to screen). */
export const DEFAULT_LEAN_DEG = 56;
/** The default height stretch about the foot (1: exact painted proportions, no stretch). */
export const DEFAULT_Y_SCALE = 1;
export const LEAN_RANGE_DEG = [0, CAMERA_PITCH_DEG] as const;
export const Y_SCALE_RANGE = [0.8, 1.35] as const;

/** The default lean in radians. */
export const DEFAULT_CARD_LEAN = DEFAULT_LEAN_DEG * DEG;

const num = (search: string, key: string): number | null => {
  const raw = new URLSearchParams(search).get(key);
  if (raw === null || raw.trim() === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
};

/** ?lean=<deg> in radians, clamped to 0..56°; else DEFAULT_CARD_LEAN. */
export function cardLeanOf(search = globalThis.location?.search ?? ''): number {
  const n = num(search, 'lean');
  return n === null ? DEFAULT_CARD_LEAN : clamp(n, LEAN_RANGE_DEG[0], LEAN_RANGE_DEG[1]) * DEG;
}

/** ?yscale=<num>, clamped to 0.8..1.35; else DEFAULT_Y_SCALE. */
export function yScaleOf(search = globalThis.location?.search ?? ''): number {
  const n = num(search, 'yscale');
  return n === null ? DEFAULT_Y_SCALE : clamp(n, Y_SCALE_RANGE[0], Y_SCALE_RANGE[1]);
}

/** The extra lean that lays a card at `lean` flat on its back (away from the camera). */
export const flatBack = (lean = DEFAULT_CARD_LEAN): number => Math.PI / 2 - lean - 0.02;
/** The extra forward lean (as a positive angle) that lays a card at `lean` flat on its face. */
export const flatForward = (lean = DEFAULT_CARD_LEAN): number => Math.PI / 2 + lean - 0.02;
