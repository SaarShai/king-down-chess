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
