/** The drawn fall of a mated king: struck, his crown flies, his knees give, and he kneels on his own square.
 * Times are milliseconds at the normal pace. The knee meets the stone on the board's own impact (KNEEL_MS). */
export const CROWN_OFF_MS = 90;
const BUCKLE_MS = 230;
export const KNEEL_MS = 440;
export const FALLEN_MS = 900;

export function kneelFrame(character: string, army: string, ms: number) {
  return ms < CROWN_OFF_MS ? `${character}-${army}-0`
    : ms < BUCKLE_MS ? `${character}-bare-${army}`
    : ms < KNEEL_MS ? `${character}-buckle-${army}` : `${character}-kneel-${army}`;
}

/** Where the crown sits on each head: art pixels from his foot, so it leaves without a jump. */
const heads: Record<string, readonly [x: number, y: number]> = {
  'king-stratus': [3, 52], 'king-flame': [6, 53], 'king-frost': [4, 53], 'king-mud': [10, 52], 'king-shadow': [-4, 56], 'king-spirit': [1, 56],
};

// Each hop: from and to in time, along the ground and in height, and the rise above the line between them. The first starts at his head.
const hops = [
  { from: CROWN_OFF_MS, to: 520, x: [0, 21], y: [0, 0], rise: 38 },
  { from: 520, to: 700, x: [21, 26], y: [0, 0], rise: 9 },
  { from: 700, to: 790, x: [26, 27], y: [0, 0], rise: 2 },
];
const TURN_MS = 65;
/** The turn at which the crown lies on its side. */
const REST = 1;

/** Where the crown is, in art pixels from his foot, and which quarter turn shows. */
export function crownFall(character: string, ms: number) {
  const head = heads[character] ?? [3, 53];
  for (const { from, to, x: along, y: height, rise } of hops) {
    if (ms >= to) continue;
    const first = from === CROWN_OFF_MS, x = first ? [head[0], along[1]] : along, y = first ? [head[1], height[1]] : height;
    const t = Math.max(0, ms - from) / (to - from);
    return {
      x: Math.round(x[0] + (x[1] - x[0]) * (1 - (1 - t) ** 1.7)), y: Math.round(y[0] + (y[1] - y[0]) * t + 4 * rise * t * (1 - t)),
      turn: from < 700 ? Math.floor((ms - CROWN_OFF_MS) / TURN_MS) % 4 : REST,
    };
  }
  return { x: 27, y: 0, turn: REST };
}

/** What a drawn king does with his crown: the loser's fall, laying it down (resign), a salute to an equal (draw),
 * raising his arm (the winner) and being crowned (the start of a game). */
export type CrownAct = 'fall' | 'yield' | 'salute' | 'cheer' | 'crowned';
export interface CrownPose { frame: string; crown?: { x: number; y: number; turn: number }; white?: boolean }
export const ACT_MS: Readonly<Record<CrownAct, number>> = { fall: FALLEN_MS, yield: 1300, salute: 1900, cheer: 3000, crowned: 620 };
/** The loser stays down. Every other act ends with the king as he stood. */
export const HELD: ReadonlySet<CrownAct> = new Set(['fall', 'yield']);

const ease = (t: number) => t * t * (3 - 2 * t), part = (ms: number, from: number, to: number) => Math.min(1, Math.max(0, (ms - from) / (to - from)));

/** The picture of one moment. Undefined: he stands as usual. */
export function crownPose(act: CrownAct, character: string, army: string, ms: number, drawn: (frame: string) => boolean): CrownPose | undefined {
  if (act === 'fall') return { frame: kneelFrame(character, army, ms), white: ms < CROWN_OFF_MS, crown: ms < CROWN_OFF_MS ? undefined : crownFall(character, ms) };
  const [x, y] = heads[character] ?? [3, 53], bare = `${character}-bare-${army}`;
  if (act === 'yield') {
    // He lifts it off, goes down on one knee and sets it upright on the stone before him.
    if (ms < 120) return { frame: `${character}-${army}-0` };
    const lift = ease(part(ms, 120, 380)), down = ease(part(ms, 480, 1060));
    return {
      frame: ms < 600 ? bare : ms < 820 ? `${character}-buckle-${army}` : `${character}-kneel-${army}`,
      crown: { x: Math.round(x + (30 - x) * down), y: Math.round((y + 6 * lift) * (1 - down)), turn: 0 },
    };
  }
  if (act === 'salute') {
    // Both kings raise their crowns to each other and put them on again.
    if (ms < 120 || ms >= 1740) return;
    const up = ease(part(ms, 120, 400)) * (1 - ease(part(ms, 1420, 1660))), set = ms >= 1660 && ms < 1700 ? 1 : 0;
    // The hand with the crown is drawn: it takes over from the lift and gives the crown back at the same height.
    const greet = `${character}-greet-${army}`;
    if (drawn(greet) && ms >= 260 && ms < 1540) return { frame: greet };
    return { frame: bare, crown: { x, y: y + Math.round(9 * up) + set, turn: 0 } };
  }
  if (act === 'crowned') {
    // Before its time (ms < 0) he comes up through the stone with a bare head.
    if (ms >= 480) return;
    const t = part(ms, 0, 340), bounce = ms >= 340 ? Math.round(3 * Math.sin(Math.PI * part(ms, 340, 480))) : 0;
    return { frame: bare, crown: ms < 0 ? undefined : { x, y: y + Math.round(34 * (1 - t * t)) + bounce, turn: 0 } };
  }
  const cheer = `${character}-cheer-${army}`;
  if (!drawn(cheer) || ms >= 2900) return;
  // Up, a beat lower, and up again: the drawn arm pumps twice, then holds while the result comes in.
  return { frame: ms < 90 || ms >= 560 && ms < 660 || ms >= 2810 ? `${character}-${army}-1` : cheer };
}
