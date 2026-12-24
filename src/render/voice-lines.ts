/**
 * `tap`: you pick it up. `poke`: you press it five times. `move`: it walks. `take`: it takes a piece. `again`: the Beast's second and third bite.
 * `leave`: the Paladin goes after his blow. `fall`: it is taken. `check`, `power`, `win`, `lose`: its king's own moments.
 * The powers of the Earth, Spirit and Shadow Kings are always on and nothing announces them, so these kings have no `power` line.
 * Special moments, each line once in a match: `pushed` by a friendly Ogre; his own `shove`, `heave` (a heavy friend) and `shoo` (an enemy);
 * the Maester's `swap-…`, and a king who is `swapped`; `promote`; `given`: the pawn of a Sacrifice; `back`: it returns; `leap` over a piece; `castle`.
 */
export type VoiceMoment = 'tap' | 'poke' | 'move' | 'take' | 'again' | 'leave' | 'fall' | 'check' | 'power' | 'win' | 'lose' | Special;
export const SPECIAL = ['pushed', 'shove', 'heave', 'shoo', 'swap-king', 'swap-guard', 'swap-pawn', 'swap-friend', 'swapped', 'promote', 'given', 'back', 'leap', 'castle'] as const;
export type Special = (typeof SPECIAL)[number];
/** How many recorded lines each figure has for each moment. The files are /audio/cast/<figure>-<moment>-<number>.mp3, numbered from 1. */
export const VOICE_LINES: Readonly<Record<string, Readonly<Partial<Record<VoiceMoment, number>>>>> = {
  'ogre': { tap: 4, poke: 2, move: 2, take: 2, fall: 1, shove: 1, shoo: 1, heave: 1 },
  'pawn': { tap: 4, poke: 4, move: 2, take: 2, fall: 2, pushed: 1, promote: 1, given: 1 },
  'archer': { tap: 2, poke: 2, move: 2, take: 4, fall: 1, pushed: 1 },
  'king-shadow': { tap: 4, poke: 3, move: 3, take: 3, check: 2, win: 1, lose: 1 },
  'knight': { tap: 3, poke: 4, move: 2, take: 2, fall: 1, pushed: 1, back: 1 },
  'queen': { tap: 2, poke: 3, take: 1, fall: 1, back: 1 },
  'bishop': { tap: 4, poke: 2, move: 1, take: 3, fall: 1, back: 1, leap: 1 },
  'rook': { tap: 3, poke: 2, move: 2, take: 2, fall: 1, pushed: 2, leap: 2, castle: 1 },
  'paladin': { tap: 3, poke: 4, move: 2, take: 2, leave: 3, fall: 1, back: 1 },
  'guard': { tap: 4, poke: 3, move: 2, fall: 1, win: 1, pushed: 1 },
  'maester': { tap: 3, poke: 2, move: 2, take: 4, fall: 1, 'swap-king': 2, 'swap-friend': 1, 'swap-guard': 1, 'swap-pawn': 1 },
  'beast': { tap: 3, poke: 2, move: 2, take: 2, again: 2 },
  'king-frost': { tap: 2, poke: 2, move: 1, take: 1, check: 2, power: 2, win: 1, lose: 1, swapped: 1 },
  'king-flame': { tap: 4, poke: 3, move: 1, take: 2, check: 2, power: 2, win: 1, lose: 1 },
  'king-sky': { tap: 4, poke: 3, move: 1, take: 2, check: 2, power: 2, win: 1, lose: 1 },
  'king-earth': { tap: 4, poke: 3, move: 3, take: 2, check: 2, win: 1, lose: 1 },
  'king-spirit': { tap: 4, poke: 3, move: 3, take: 2, check: 2, win: 1, lose: 1 },
};
