import {
  A, K, M, P, colorOf, isAttacked, legalMoves, makeMove, moverOf, typeOf, type Color, type Move, type Position,
} from '../rules/engine';

/**
 * Perception of the Bot Brain at the Friendly and Focused levels (docs/specs/perception-skill-dial/spec.md).
 *
 * A person does not see every move on the board. In King Down four kinds of move are hard to see:
 * - `archerShot`: an Archer captures from where it stands, often over other pieces.
 * - `beastBite`: one action captures two or more pieces (a Beast chain).
 * - `longSwap`: a Maester trades squares with a friendly piece three or more squares away.
 * - `cardFork`: a card play that attacks two or more enemy pieces (or gives check and attacks one).
 *
 * Each level notices each kind with a fixed chance (`ATTENTION`). The Bot Brain can miss two things:
 * its own good move of a hard kind (the move is `hidden`), and an enemy reply of a hard kind that its
 * move allows (the move is a `trap`: it looks as good as the best move). Fierce and Sovereign Boss
 * have no attention table, so they see everything, and their choice is the same as before.
 *
 * The weights are design priors, not fitted to human games: no King Down human game records exist
 * yet. Each weight is the chance to notice; a lower level notices less.
 */
export type Motif = 'archerShot' | 'beastBite' | 'longSwap' | 'cardFork';
export const MOTIFS: readonly Motif[] = Object.freeze(['archerShot', 'beastBite', 'longSwap', 'cardFork']);
export type Attention = Readonly<Record<Motif, number>>;

export const ATTENTION: Readonly<{ beginner: Attention; casual: Attention }> = Object.freeze({
  beginner: Object.freeze({ archerShot: 0.45, beastBite: 0.5, longSwap: 0.35, cardFork: 0.4 }),
  casual: Object.freeze({ archerShot: 0.5, beastBite: 0.55, longSwap: 0.4, cardFork: 0.45 }),
});

/** A Maester trade at this Chebyshev distance or more is a long swap. */
export const LONG_SWAP = 3;

const distance = (a: number, b: number) => Math.max(Math.abs((a & 7) - (b & 7)), Math.abs((a >> 3) - (b >> 3)));

/** Enemy pieces (not a pawn and not a king) that `side` attacks on `board`. */
function attackedOfficers(board: Uint8Array, side: Color): Set<number> {
  const out = new Set<number>(), enemy = (side ^ 1) as Color;
  for (let s = 0; s < 64; s++) {
    const pc = board[s];
    if (pc && colorOf(pc) === enemy && typeOf(pc) !== P && typeOf(pc) !== K && isAttacked(board, s, side)) out.add(s);
  }
  return out;
}

function kingAttacked(board: Uint8Array, side: Color): boolean {
  const enemy = (side ^ 1) as Color;
  for (let s = 0; s < 64; s++) {
    const pc = board[s];
    if (pc && colorOf(pc) === enemy && typeOf(pc) === K) return isAttacked(board, s, side);
  }
  return false;
}

/** The hard kind of `move` for the side to move on `pos`, or undefined for a plain move. */
export function moveMotif(pos: Position, move: Move, spends = false): Motif | undefined {
  if (move.pass) return;
  const side = pos.turn, kind = typeOf(moverOf(pos.board, move, side));
  if (!move.power && kind === A && move.from === move.to && move.captures.length) return 'archerShot';
  if (move.captures.length >= 2) return 'beastBite';
  if (move.swap && !move.power && kind === M && distance(move.from, move.to) >= LONG_SWAP) return 'longSwap';
  if (spends && move.power) {
    try {
      const after = makeMove(pos, move).board;
      const before = attackedOfficers(pos.board, side), now = attackedOfficers(after, side);
      let fresh = 0;
      for (const s of now) if (!before.has(s)) fresh++;
      if (now.size >= 2 && fresh >= 1 || (fresh >= 1 && kingAttacked(after, side))) return 'cardFork';
    } catch { return; }
  }
  return;
}

/**
 * The hard kind of the enemy reply that `move` allows: an enemy Archer shot or Beast bite that captures
 * a piece of the mover (not a pawn) that no plain enemy reply can capture. Undefined when there is none.
 */
export function threatMotif(pos: Position, move: Move): Motif | undefined {
  if (move.pass) return;
  let after: Position;
  try { after = makeMove(pos, move); } catch { return; }
  if (after.turn === pos.turn) return; // the turn has not passed (Haste, Rage): no enemy reply yet
  let replies: Move[];
  try { replies = legalMoves(after); } catch { return; }
  const plain = new Set<number>(), hard = new Map<number, Motif>();
  for (const r of replies) {
    const motif = r.power ? undefined : moveMotif(after, r);
    for (const s of r.captures) {
      const pc = after.board[s];
      if (!pc || typeOf(pc) === P) continue;
      if (motif === 'archerShot' || motif === 'beastBite') { if (!hard.has(s)) hard.set(s, motif); }
      else plain.add(s);
    }
  }
  for (const [s, motif] of hard) if (!plain.has(s)) return motif;
  return;
}

export interface Percept { motif?: Motif; threat?: Motif; hidden: boolean; trap: boolean }

/**
 * Roll what the mover sees for each candidate, in order. Each candidate reads `rng` exactly twice (own kind,
 * then enemy kind), so the stream stays in step. A plain move is always seen and is never a trap.
 */
export function perceive(attention: Attention, rows: readonly { motif?: Motif; threat?: Motif }[], rng: () => number): Percept[] {
  return rows.map(row => {
    const own = rng(), enemy = rng();
    return {
      motif: row.motif, threat: row.threat,
      hidden: row.motif !== undefined && own >= attention[row.motif],
      trap: row.threat !== undefined && enemy >= attention[row.threat],
    };
  });
}
