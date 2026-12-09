import { legalMoves, makeMove, ruleDiff, RULES, type Move, type Position } from '../../src/rules/engine';
import { toFen, toLan } from '../../src/rules/setup';

export const propertySeed = Number(process.env.PROP_SEED ?? 0x4b444348);
if (!Number.isSafeInteger(propertySeed)) throw new Error('PROP_SEED must be an integer');

type Violation = (positions: readonly Position[], moves: readonly Move[]) => boolean;

/** Try subsequences in order of length. Each candidate must still replay from the original FEN. */
export function shrinkMoveSequence(start: Position, line: readonly string[], violates: Violation): string[] {
  function replay(candidate: string[]): boolean {
    const positions = [start], moves: Move[] = [];
    for (const lan of candidate) {
      const p = positions[positions.length - 1];
      const m = legalMoves(p).find(m => toLan(p, m) === lan);
      if (!m) return false;
      positions.push(makeMove(p, m));
      moves.push(m);
    }
    return violates(positions, moves);
  }
  function choose(from: number, left: number, chosen: string[]): string[] | undefined {
    if (!left) return replay(chosen) ? chosen : undefined;
    for (let i = from; i <= line.length - left; i++) {
      const found = choose(i + 1, left - 1, [...chosen, line[i]]);
      if (found) return found;
    }
  }
  for (let n = 0; n <= line.length; n++) {
    const found = choose(0, n, []);
    if (found) return found;
  }
  throw new Error('The supplied line does not reproduce the violation');
}

/** Run the expensive shrink only on failure. Formal trees contain at most three plies. */
export function counterexample(invariant: string, positions: Position[], moves: Move[], violates: Violation): never {
  const line = moves.map((m, i) => toLan(positions[i], m));
  const shortest = shrinkMoveSequence(positions[0], line, violates);
  throw new Error(JSON.stringify({ invariant, seed: propertySeed, rules: ruleDiff(RULES), fen: toFen(positions[0]), line: shortest }));
}
