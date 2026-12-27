import { P, O, G, B, A, N, M, S, L, R, Q, K, colorOf, typeOf, type Move } from '../../rules/engine';

// Four step takes per piece. First take for White one/two squares, then Black one/two.
// Counts include any final foot contact as the piece settles after arrival.
const walks = {
  [P]: { name: 'pawn', gain: 2.931680, plants: [2, 4, 0, 8], first: [1, 1, 3, 3] },
  [O]: { name: 'ogre', gain: 3.044119, plants: [3, 5, 7, 9, 11, 13, 15], first: [4, 4, 2, 2] },
  [G]: { name: 'guard', gain: 2.153965, plants: [6, 10, 14, 18, 22, 26, 30], first: [1, 3, 3, 1] },
  [B]: { name: 'bishop', gain: 0.337162, plants: [3, 5, 7, 9, 11, 13, 15], first: [4, 4, 2, 2] },
  [A]: { name: 'archer', gain: -4.920387, plants: [4, 6, 8, 10, 12, 14, 16], first: [3, 3, 1, 1] },
  [N]: { name: 'knight', gain: 4.452850, plants: [3, 3, 3, 3, 3, 3, 3], first: [4, 4, 2, 2] },
  [M]: { name: 'maester', gain: 1.811927, plants: [3, 5, 7, 9, 11, 13, 15], first: [4, 4, 2, 2] },
  [S]: { name: 'beast', gain: 6.629048, plants: [2, 2, 2, 2, 2, 2, 2], first: [1, 3, 3, 1] },
  [L]: { name: 'paladin', gain: 2.968166, plants: [3, 5, 7, 9, 11, 13, 15], first: [4, 4, 2, 2] },
  [Q]: { name: 'queen', gain: 3.249273, plants: [3, 5, 7, 9, 11, 13, 15], first: [4, 4, 2, 2] },
  [R]: { name: 'rook', gain: 8.647578, plants: [3, 5, 7, 9, 11, 13, 15], first: [4, 4, 2, 2] },
} as const;
type Walk = typeof walks[keyof typeof walks];
type KingCue = `walk-king-a-${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`;
type Take = 1 | 2 | 3 | 4;
export type WalkCue = KingCue | `walk-${Exclude<Walk['name'], 'rook' | 'queen'>}-a-${Take}` | `walk-queen-b-${Take}` | `walk-rook-c-${Take}`;
export const walkOf = (code: number): Walk | undefined => walks[typeOf(code) as keyof typeof walks];
export const takes = (walk: Walk): WalkCue[] => ([1, 2, 3, 4] as const).map<WalkCue>(i =>
  walk.name === 'rook' ? `walk-rook-c-${i}` : walk.name === 'queen' ? `walk-queen-b-${i}` : `walk-${walk.name}-a-${i}`);

// King walks use the original 225 ms movement. Frame at 60 Hz, take, dB and pan.
// Three Kings glide, so a footfall alone cannot mark all these sounds.
const kingSteps = {
  flame: [[7, 1, -1, -.02], [13, 2, 0, .13]],
  frost: [[8, 3, -1, -.02], [13, 4, 0, .13]],
  mud: [[7, 1, -1, -.02], [13, 4, 0, .13]],
  shadow: [[3, 5, -4, -.09], [9, 8, -12, .26], [16, 2, -2.5, .13]],
  stratus: [[3, 6, -2, -.09]],
  spirit: [[2, 7, -2, -.09]],
} as const;
export function kingWalk(code: number, king?: string) {
  if (typeOf(code) !== K || !king || !Object.hasOwn(kingSteps, king)) return;
  const steps: ReadonlyArray<typeof kingSteps[keyof typeof kingSteps][number]> = kingSteps[king as keyof typeof kingSteps];
  const clips = steps.map(([, take]): KingCue => `walk-king-a-${take}`);
  return { timed: true as const, name: 'king-' + king, clips, count: steps.length, next: (i: number) => {
    const [frame, , db, pan] = steps[i];
    return { cue: clips[i], at: frame / (60 * .225), gain: 10 ** ((5.280507 + db) / 20), pan: colorOf(code) === 1 ? -pan : pan };
  } };
}

export function walkPlan(code: number, move: Move, king?: string) {
  if (move.pass || move.power || move.drop !== undefined || move.pushes || move.swap || move.captures.length) return;
  if (typeOf(code) === K) return kingWalk(code, king);
  const walk = walkOf(code);
  const distance = Math.max(Math.abs((move.from & 7) - (move.to & 7)), Math.abs((move.from >> 3) - (move.to >> 3)));
  const count = walk?.plants[distance - 1];
  if (!walk || !count) return;
  const black = colorOf(code) === 1, first = walk.first[(black ? 2 : 0) + (distance === 1 ? 0 : 1)];
  const span = (black ? -1 : 1) * (distance === 1 ? .13 : .23);
  const clips = takes(walk);
  return { timed: false as const, name: walk.name, clips, next: (i: number) => {
    const middle = walk.name === 'guard' ? (i % 2 ? -9.4 : -4) : walk.name === 'knight' ? -3.8 : (i % 2 ? -3.4 : -2);
    const start = walk.name === 'beast' ? -4.2 : -1.2;
    const db = i === count - 1 ? 0 : i === 0 ? start : middle;
    // The leap returns to its first take on landing (4, 3, 4 or 2, 1, 2).
    const shift = walk.name === 'knight' && distance > 1 && i > 0 ? 2 : 0;
    return { cue: clips[(first - 1 + i + shift) % 4], gain: 10 ** ((walk.gain + db) / 20), pan: span * (2 * i / Math.max(1, count - 1) - 1) };
  }, count };
}
