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
  readonly recent: readonly PublicTurn[];
}
export const opening: HeatState = { heat: 'calm', quieter: false, recent: [] };

/** One sample per handover. A second quiet turn confirms a fall. A single lull cannot undo a rise. */
export function musicHeat(state: HeatState, turn: PublicTurn): HeatState {
  const recent = [turn, ...state.recent.slice(0, 4)];
  const lastThree = recent.slice(0, 3);
  const hits = lastThree.reduce((n, t) => n + t.captures, 0);
  const checked = lastThree.some(t => t.check);
  const { pieces, contacts } = turn;
  const current = HEATS.indexOf(state.heat);
  const last = pieces <= 8 || recent.filter(t => t.check).length >= 2 || (checked && (pieces <= 14 || current === 3));
  const battle = checked || hits >= 2 || turn.cast || contacts >= 8 || (hits > 0 && (contacts >= 5 || current >= 2));
  const tense = contacts >= (current > 0 ? 3 : 4) || hits > 0 || pieces <= 16;
  const level = last ? 3 : battle ? 2 : tense ? 1 : 0;
  const quieter = level < current && !state.quieter;
  return { heat: quieter ? state.heat : HEATS[Math.max(current - 1, level)], quieter, recent };
}
