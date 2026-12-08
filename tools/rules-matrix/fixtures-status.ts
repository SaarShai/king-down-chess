/**
 * The status fixtures: for each status id of scout/statuses.md part 1, base scenarios where the
 * status detector fires (most reuse a card shape under the product card patch; `waitingGuard`,
 * `castleRight` and `enPassant` need a lab key, named in `labKeys`), and for the pair composer one
 * function per status that puts a consistent status into a position.
 *
 * Consistent means what the state invariants ask (scout/statuses.md part 3 scope note): a mark holds
 * a piece of the right side (Freeze: the bound side; Ice Wall, Firewall: the marker; a Firewall sits
 * on its king), `left: 0` only on the marker's turn while a Rescue may renew it, a follow-up square
 * holds a piece of the side to move, `free` and `haste` never together, `last`, `lost` and `drawn`
 * only where the deck keeps them, castle bits only for a king and rook at home, `ep` only in classic
 * chess behind a pawn that just made a double step, the SPENT bit only on a guard or a design piece.
 * A put function returns null when the position or the rules cannot hold the status.
 */
import type { Mark } from '../../src/rules/engine';
import type { CardName, Rules } from '../../src/rules/rules';
import { drawsOnLostOf } from './detect-cards';
import type { StatusId } from './detect-status';
import { productCards, shapeFixture, shapeOf, type Fixture, type Step } from './fixtures-cards';
import type { Api, Color, Position } from './types';

const WHITE = 0 as Color;

/** A status fixture made from a card shape: the shape's White line, with the status item and its ply. */
function fromShape(api: Api, status: StatusId, card: string, fire: number, note: string): Fixture {
  const f = shapeFixture(api, shapeOf(card)!, WHITE);
  return { ...f, id: `status-${status}-${card}-${fire}`, item: { factor: 'status', id: status }, fire, bite: undefined, source: `${f.source}; ${note}` };
}

/** A status fixture from its own FEN under the product card patch plus lab keys. */
function own(api: Api, status: StatusId, fen: string, steps: Step[], fire: number, lab: Partial<Rules>, hand: CardName[], note: string): Fixture {
  const rules = { ...productCards(api, [hand, []]), ...lab };
  return { id: `status-${status}-${fire}`, item: { factor: 'status', id: status }, rules, fen, steps, fire, labKeys: Object.keys(lab), source: `scout/statuses.md 1.1; ${note}` };
}

/** Every status fixture. */
export function statusFixtures(api: Api): Fixture[] {
  return [
    fromShape(api, 'sideToMove', 'Haste', 0, 'every ply writes turn'),
    fromShape(api, 'halfmoveClock', 'Freeze', 1, 'every ply writes halfmove'),
    fromShape(api, 'plyCount', 'Strike', 0, 'every ply writes ply'),
    fromShape(api, 'moveNumber', 'Strike', 0, 'every ply writes move'),
    fromShape(api, 'usedPowers', 'Strike', 0, 'set: spend'),
    fromShape(api, 'usedPowers', 'Haste', 1, 'read: canSpend after a played card'),
    fromShape(api, 'frozen', 'Freeze', 0, 'set: a Freeze mark'),
    fromShape(api, 'frozen', 'Freeze', 2, 'read: filterMarks on the bound side'),
    fromShape(api, 'warded', 'IceWall', 0, 'set: an Ice Wall mark'),
    fromShape(api, 'warded', 'IceWall', 2, 'read: filterMarks on the bound side'),
    fromShape(api, 'firewalled', 'Firewall', 0, 'set: a Firewall mark'),
    fromShape(api, 'firewalled', 'Firewall', 2, 'read: filterMarks on the bound side'),
    fromShape(api, 'markLeft', 'Rescue', 0, 'read: left 0 before the Rescue'),
    fromShape(api, 'rescueWindow', 'Rescue', 0, 'read: genPowerMoves Rescue'),
    fromShape(api, 'freeMark', 'Freeze', 0, 'set: a free mark'),
    fromShape(api, 'freeMark', 'Freeze', 1, 'read: the free ply'),
    fromShape(api, 'hasted', 'Haste', 0, 'set'),
    fromShape(api, 'hasted', 'Haste', 1, 'read: the follow-up'),
    fromShape(api, 'raging', 'Rage', 0, 'set'),
    fromShape(api, 'raging', 'Rage', 1, 'read'),
    fromShape(api, 'rageMust', 'RageB', 0, 'set'),
    fromShape(api, 'rageMust', 'RageB', 1, 'read: the follow-up must take'),
    fromShape(api, 'rallying', 'Rally', 0, 'set'),
    fromShape(api, 'rallying', 'Rally', 1, 'read'),
    fromShape(api, 'lastCard', 'Mirror', 0, 'set: Black plays Freeze beside a Mirror deck'),
    fromShape(api, 'lastCard', 'Mirror', 2, 'read: the Mirror copies it'),
    fromShape(api, 'drawnCard', 'Growth', 0, 'set: a draw'),
    fromShape(api, 'drawnCard', 'Growth', 2, 'read: the drawn card is held'),
    fromShape(api, 'lostReserve', 'Sacrifice', 0, 'read and set: the reserve returns a knight'),
    fromShape(api, 'lostReserve', 'Salvation', 0, 'read and set: the reserve returns a knight'),
    own(api, 'waitingGuard', '4k3/8/8/8/8/8/8/4K3 w - - 0 1 g1.0', [{ lan: 'G@b1', power: null }], 0, { guardReserve: 'rank1' }, ['Strike'], 'a plain guard drop'),
    own(api, 'castleRight', '4k3/8/8/8/8/8/8/4K2R w K - 0 1', [{ lan: 'O-O', power: null }], 0, { classicChess: true }, ['Strike'], 'a plain castle'),
    own(api, 'enPassant', '4k3/3p4/8/4P3/8/8/8/4K3 b - - 0 1', [{ lan: 'd7-d5' }, { lan: 'e5xd6' }], 0, { classicChess: true }, ['Strike'], 'set: the double step'),
    own(api, 'enPassant', '4k3/3p4/8/4P3/8/8/8/4K3 b - - 0 1', [{ lan: 'd7-d5' }, { lan: 'e5xd6' }], 1, { classicChess: true }, ['Strike'], 'read: the en passant capture'),
    own(api, 'spent', '4k3/8/8/8/8/8/8/1H2K3 w - - 0 1', [{ lan: 'Ke1-d1' }], 0, {}, ['Strike'], 'read: a spent guard of the mover'),
    own(api, 'inCheck', '4k3/8/8/8/8/8/8/r3K3 w - - 0 1', [{ lan: 'Ke1-e2' }], 0, {}, ['Strike'], 'read: the mover is in check'),
    fromShape(api, 'markKind', 'Freeze', 2, 'read: filterMarks reads the kind'),
    fromShape(api, 'holdsTurn', 'Haste', 0, 'a Haste holds the turn'),
    fromShape(api, 'holdsTurn', 'Freeze', 0, 'a free mark holds the turn'),
  ];
}

// --- Consistent state for the pair composer ---------------------------------------------------------

/** The first square (a1 upward) holding a piece of `c` that passes `ok`, or -1. */
function firstPiece(api: Api, pos: Position, c: Color, ok: (t: number) => boolean): number {
  for (let s = 0; s < 64; s++) { const x = pos.board[s]; if (x && api.colorOf(x) === c && ok(api.typeOf(x))) return s; }
  return -1;
}

function withMark(pos: Position, by: Color, k: Mark): Position {
  const marks: [Mark | undefined, Mark | undefined] = [pos.marks?.[0], pos.marks?.[1]];
  marks[by] = k;
  return { ...pos, marks };
}

const anyDeck = (r: Readonly<Rules>, card: CardName): boolean => [0, 1].some(c => r.hands[c].includes(card) || r.piles[c].includes(card));

/**
 * Put status `id` into `pos` for side `by`, consistent with the rules `r` (the full rules in force).
 * `by` is the marker for a mark, the side that holds the follow-up or the free ply (it must be the side
 * to move), the owner of a counter, and the side that may take en passant. Null when no consistent
 * placement exists. The derived statuses have no field: null.
 */
export function putStatus(api: Api, r: Readonly<Rules>, pos: Position, id: StatusId, by: Color): Position | null {
  const o = (by ^ 1) as Color;
  const pair = (x: readonly [number, number] | undefined, v: number): [number, number] => { const p: [number, number] = [x?.[0] ?? 0, x?.[1] ?? 0]; p[by] = v; return p; };
  const toMove = pos.turn === by && pos.haste === undefined && !pos.free;
  switch (id) {
    case 'sideToMove': {
      // The side that does not move must not stand in check.
      const next = { ...pos, turn: by, ply: pos.ply + (pos.turn === by ? 0 : 1) };
      return api.inCheck(next, o) ? null : next;
    }
    case 'halfmoveClock': return { ...pos, halfmove: 99 };
    case 'plyCount': return pos.turn === 1 ? { ...pos, ply: 1, move: 1 } : null;
    case 'moveNumber': return { ...pos, move: 5, ply: 8 + pos.turn };
    case 'usedPowers': return r.hands[by].length ? { ...pos, used: pair(pos.used, 1) } : null;
    case 'frozen': {
      if (!(r.hands[by].length || r.kings[by]?.power === 'Freeze')) return null;
      const s = firstPiece(api, pos, o, t => t !== api.K);
      return s < 0 ? null : withMark(pos, by, { sq: s });
    }
    case 'warded': {
      const card = r.hands[by].length > 0;
      if (!(card || r.kings[by]?.power === 'IceWall')) return null;
      const s = firstPiece(api, pos, by, t => t !== api.K);
      return s < 0 ? null : withMark(pos, by, card ? { sq: s, ward: true } : { sq: s });
    }
    case 'firewalled': {
      if (!r.hands[by].length) return null;
      const s = api.findKing(pos.board, by);
      return s < 0 ? null : withMark(pos, by, { sq: s, ward: true, all: true });
    }
    case 'markLeft': {
      const k = pos.marks?.[by] ?? putStatus(api, r, pos, 'frozen', by)?.marks?.[by];
      return k ? withMark(pos, by, { ...k, left: 2 }) : null;
    }
    case 'rescueWindow': {
      if (pos.turn !== by || r.markTurns !== 1 || !anyDeck(r, 'Rescue')) return null;
      const k = pos.marks?.[by] ?? putStatus(api, r, pos, 'frozen', by)?.marks?.[by];
      return k ? withMark(pos, by, { ...k, left: 0 }) : null;
    }
    case 'freeMark': return toMove && r.markFree ? { ...pos, free: true } : null;
    case 'hasted': case 'raging': case 'rageMust': case 'rallying': {
      if (!toMove) return null;
      const s = firstPiece(api, pos, by, t => t !== api.K);
      if (s < 0) return null;
      const rage = id === 'raging' ? 1 : id === 'rageMust' ? 2 : id === 'rallying' ? 3 : undefined;
      const next: Position = { ...pos, haste: s };
      if (rage) next.rage = rage; else delete next.rage;
      return next;
    }
    case 'lastCard': {
      // A Mirror records the card it played as, so last never names a Mirror.
      const card = r.hands[by].find(x => x !== 'Mirror' && x !== 'MirrorB');
      if (!card || !anyDeck(r, 'Mirror')) return null;
      const last: [CardName | undefined, CardName | undefined] = [pos.last?.[0], pos.last?.[1]];
      last[by] = card;
      return { ...pos, last };
    }
    case 'drawnCard': {
      const d = pos.drawn?.[by] ?? 0;
      if (!r.hands[by].length || d >= r.piles[by].length || r.hands[by].length + d >= api.HAND_MAX) return null;
      return { ...pos, drawn: pair(pos.drawn, d + 1) };
    }
    case 'lostReserve': {
      if (!drawsOnLostOf(r, 0) && !drawsOnLostOf(r, 1)) return null;
      const lost = pos.lost ? [...pos.lost] : new Array<number>(32).fill(0);
      lost[by * 16 + api.N]++;
      return { ...pos, lost };
    }
    case 'waitingGuard': return r.guardReserve !== 'off' ? { ...pos, waiting: pair(pos.waiting, (pos.waiting?.[by] ?? 0) + 1) } : null;
    case 'castleRight': {
      if (!r.classicChess) return null;
      const bits = api.castleRights(pos.board) & (by === 0 ? 3 : 12);
      return bits ? { ...pos, castle: (pos.castle ?? 0) | bits } : null;
    }
    case 'enPassant': {
      // `by` may take: an enemy pawn on its fourth rank with an own pawn beside it and two empty squares behind it.
      if (!r.classicChess || pos.turn !== by) return null;
      const rank4 = o === 0 ? 3 : 4, back = o === 0 ? -8 : 8;
      for (let f = 0; f < 8; f++) {
        const s = rank4 * 8 + f;
        if (pos.board[s] !== api.piece(api.P, o) || pos.board[s + back] || pos.board[s + 2 * back]) continue;
        if ([f - 1, f + 1].some(g => g >= 0 && g < 8 && pos.board[rank4 * 8 + g] === api.piece(api.P, by))) return { ...pos, ep: s + back };
      }
      return null;
    }
    case 'spent': {
      const s = firstPiece(api, pos, by, t => t === api.G || t === api.T);
      if (s < 0) return null;
      const board = new Uint8Array(pos.board);
      board[s] |= api.SPENT;
      return { ...pos, board };
    }
    case 'inCheck': case 'markKind': case 'holdsTurn': return null;
  }
}

/** A base for each put function: rules, a FEN and the side, where the put succeeds (for the gate test). */
export function putBases(api: Api): { id: StatusId; rules: Partial<Rules>; fen: string; by: Color }[] {
  const cards = (hand: CardName[], lab: Partial<Rules> = {}) => ({ ...productCards(api, [hand, [...hand]]), ...lab });
  const mid = '4k3/2p5/1n6/8/8/1N6/2P5/R3K2R w - - 0 1';
  const ids: [StatusId, Partial<Rules>, string, Color][] = [
    ['sideToMove', cards(['Strike']), mid, 1], ['halfmoveClock', cards(['Strike']), mid, 0], ['plyCount', cards(['Strike']), mid.replace(' w ', ' b '), 1],
    ['moveNumber', cards(['Strike']), mid, 0], ['usedPowers', cards(['Strike', 'Haste']), mid, 0],
    ['frozen', cards(['Freeze']), mid.replace(' w ', ' b '), 0], ['warded', cards(['IceWall']), mid.replace(' w ', ' b '), 0],
    ['firewalled', cards(['Firewall']), mid.replace(' w ', ' b '), 0], ['markLeft', cards(['Freeze']), mid.replace(' w ', ' b '), 0],
    ['rescueWindow', cards(['Rescue']), mid, 0], ['freeMark', cards(['Freeze']), mid, 0], ['hasted', cards(['Haste']), mid, 0],
    ['raging', cards(['Rage']), mid, 0], ['rageMust', cards(['RageB']), mid, 0], ['rallying', cards(['Rally']), mid, 0],
    ['lastCard', cards(['Mirror', 'Freeze']), mid.replace(' w ', ' b '), 0], ['drawnCard', cards(['Growth'], { piles: [['Freeze'], ['Freeze']] }), mid, 0],
    ['lostReserve', cards(['Sacrifice']), mid, 0], ['waitingGuard', cards(['Strike'], { guardReserve: 'rank1' }), '4k3/8/8/8/8/8/8/4K3 w - - 0 1', 0],
    ['castleRight', cards(['Strike'], { classicChess: true }), mid, 0], ['enPassant', cards(['Strike'], { classicChess: true }), '4k3/8/8/3pP3/8/8/8/4K3 w - - 0 1', 0],
    ['spent', cards(['Strike']), '4k3/8/8/8/8/8/8/1G2K3 w - - 0 1', 0],
  ];
  return ids.map(([id, rules, fen, by]) => ({ id, rules, fen, by }));
}
