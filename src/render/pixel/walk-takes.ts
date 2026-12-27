import { P, O, G, B, A, colorOf, typeOf, type Move } from '../../rules/engine';

// Four step takes per piece. First take for White one/two squares, then Black one/two.
// Counts include any final foot contact as the piece settles after arrival.
const walks = {
  [P]: { name: 'pawn', gain: 2.931680, plants: [2, 4, 0, 8], first: [1, 1, 3, 3] },
  [O]: { name: 'ogre', gain: 3.044119, plants: [3, 5, 7, 9, 11, 13, 15], first: [4, 4, 2, 2] },
  [G]: { name: 'guard', gain: 2.153965, plants: [6, 10, 14, 18, 22, 26, 30], first: [1, 3, 3, 1] },
  [B]: { name: 'bishop', gain: 0.337162, plants: [3, 5, 7, 9, 11, 13, 15], first: [4, 4, 2, 2] },
  [A]: { name: 'archer', gain: -4.920387, plants: [4, 6, 8, 10, 12, 14, 16], first: [3, 3, 1, 1] },
} as const;
type Walk = typeof walks[keyof typeof walks];
export type WalkCue = `walk-${Walk['name']}-a-${1 | 2 | 3 | 4}`;
export const walkOf = (code: number): Walk | undefined => walks[typeOf(code) as keyof typeof walks];
export const takes = (walk: Walk): WalkCue[] => ([1, 2, 3, 4] as const).map<WalkCue>(i => `walk-${walk.name}-a-${i}`);

export function walkPlan(code: number, move: Move) {
  if (move.pass || move.power || move.drop !== undefined || move.pushes || move.swap || move.captures.length) return;
  const walk = walkOf(code);
  const distance = Math.max(Math.abs((move.from & 7) - (move.to & 7)), Math.abs((move.from >> 3) - (move.to >> 3)));
  const count = walk?.plants[distance - 1];
  if (!walk || !count) return;
  const black = colorOf(code) === 1, first = walk.first[(black ? 2 : 0) + (distance === 1 ? 0 : 1)];
  const span = (black ? -1 : 1) * (distance === 1 ? .13 : .23);
  const clips = takes(walk);
  return { name: walk.name, clips, next: (i: number) => {
    const db = i === count - 1 ? 0 : i === 0 ? -1.2 : walk.name === 'guard' ? i % 2 ? -9.4 : -4 : i % 2 ? -3.4 : -2;
    return { cue: clips[(first - 1 + i) % 4], gain: 10 ** ((walk.gain + db) / 20), pan: span * (2 * i / Math.max(1, count - 1) - 1) };
  }, count };
}
