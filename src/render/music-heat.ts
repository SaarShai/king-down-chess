import type { GameRules } from '../game-rules';
import type { Position } from '../rules/engine';

export const HEATS = ['calm', 'tense', 'battle', 'last'] as const;
export type Heat = typeof HEATS[number];

export interface PublicTurn {
  readonly pieces: number;
  readonly contacts: number;
  readonly captures: number;
  readonly cast: boolean;
  readonly check: boolean;
}

/** Count first capture targets from both armies. No cards, lookahead, values, or judgement of a move.
 * Count a promotion square or a Beast's first bite once per attacker, however many paths follow. */
export function boardPressure(rules: Pick<GameRules, 'pseudoMoves'>, { board, marks }: Pick<Position, 'board' | 'marks'>) {
  let pieces = 0;
  for (const piece of board) if (piece) pieces++;
  const targets = new Set<number>();
  for (const turn of [0, 1] as const) {
    const moves = rules.pseudoMoves({ board, marks, turn, halfmove: 0, ply: 0 }, 'captures');
    for (const move of moves) if (move.captures.length) targets.add(move.from * 64 + move.captures[0]);
  }
  return { pieces, contacts: targets.size };
}

export interface HeatState {
  readonly heat: Heat;
  readonly quieter: boolean;
  readonly hold: number;
  readonly recent: readonly PublicTurn[];
}
export const opening: HeatState = { heat: 'calm', quieter: false, hold: 0, recent: [] };

/** Rounded contact counts at five stages in the Bot match sample, shared by both armies. */
export function usualContacts(pieces: number): number {
  return pieces >= 29 ? 3 : pieces >= 21 ? 4 : pieces >= 17 ? 3 : pieces >= 13 ? 2 : 1;
}

const quiet = (t: PublicTurn) => t.contacts <= Math.max(2, usualContacts(t.pieces) - 1) && !t.captures && !t.cast && !t.check;

/** One sample per handover. Two quieter turns confirm a fall. Allow at most one change per three turns. */
export function musicHeat(state: HeatState, turn: PublicTurn): HeatState {
  const recent = [turn, ...state.recent.slice(0, 4)];
  const lastThree = recent.slice(0, 3);
  const hits = lastThree.reduce((n, t) => n + t.captures, 0);
  const checked = lastThree.some(t => t.check);
  const { pieces, contacts } = turn;
  const pressure = contacts - usualContacts(pieces);
  const last = recent.filter(t => t.check).length >= 2 || (pieces <= 14 && checked) || (pieces <= 8 && hits > 0);
  const battle = checked || hits >= 2 || turn.cast || pressure >= 4 || (hits > 0 && pressure >= 2);
  const tense = pressure >= 1 || hits > 0;
  const lull = recent.length >= 3 && lastThree.every(quiet);
  const target = lull ? 0 : last ? 3 : battle ? 2 : tense ? 1 : 0;
  const current = HEATS.indexOf(state.heat);
  const falling = target < current;
  const held = state.hold > 0 || (falling && !state.quieter);
  const settled = lull && recent.length >= 4 && quiet(recent[3]);
  const next = held ? current : falling && !settled ? current - 1 : target;
  const changed = next !== current;
  return { heat: HEATS[next], hold: changed ? 2 : Math.max(0, state.hold - 1), quieter: falling && !changed, recent };
}
