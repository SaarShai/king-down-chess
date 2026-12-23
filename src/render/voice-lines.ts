/**
 * `tap`: you pick it up. `poke`: you press it five times. `move`: it walks. `take`: it takes a piece. `again`: the Beast's second and third bite.
 * `leave`: the Paladin goes after his blow. `fall`: it is taken. `check`, `power`, `win`, `lose`: its king's own moments.
 */
export type VoiceMoment = 'tap' | 'poke' | 'move' | 'take' | 'again' | 'leave' | 'fall' | 'check' | 'power' | 'win' | 'lose';
/** How many recorded lines each figure has for each moment. The files are /audio/cast/<figure>-<moment>-<number>.mp3, numbered from 1. */
export const VOICE_LINES: Readonly<Record<string, Readonly<Partial<Record<VoiceMoment, number>>>>> = {
  'ogre': { tap: 4, poke: 2, move: 2, take: 2, fall: 1 },
  'pawn': { tap: 3, poke: 4, move: 2, take: 2, fall: 1 },
  'archer': { tap: 2, poke: 2, move: 2, take: 4, fall: 1 },
  'king-shadow': { tap: 4, poke: 3, move: 1, take: 1, check: 2, power: 4, win: 1, lose: 1 },
  'knight': { tap: 3, poke: 4, move: 2, take: 2, fall: 1 },
  'queen': { tap: 2, poke: 3, take: 1, fall: 1 },
  'bishop': { tap: 4, poke: 2, move: 1, take: 3, fall: 1 },
  'rook': { tap: 3, poke: 2, move: 2, take: 2, fall: 1 },
  'paladin': { tap: 3, poke: 4, move: 2, take: 2, leave: 3, fall: 1 },
  'guard': { tap: 4, poke: 3, move: 2, fall: 1, win: 1 },
  'maester': { tap: 3, poke: 2, move: 2, take: 4, fall: 1 },
  'beast': { tap: 3, poke: 2, move: 2, take: 2, again: 2 },
  'king-frost': { tap: 2, poke: 2, move: 1, take: 1, check: 2, power: 2, win: 1, lose: 1 },
  'king-flame': { tap: 2, poke: 2 },
  'king-sky': { tap: 2, poke: 2 },
  'king-earth': { tap: 2, poke: 2 },
  'king-spirit': { tap: 2, poke: 2 },
};
