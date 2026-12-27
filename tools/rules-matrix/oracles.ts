/**
 * Independent oracles: each one states a rule from its text and reads the live `RULES` of the
 * bundle, not the engine helper that implements the rule. Ported from the rule battery
 * (gameplay/tools/rule-battery.ts) and the formal invariant fuzzer (live-checks.mjs).
 */
import type { CardName, PowerName, Rules } from '../../src/rules/rules';
import { canon, type Api, type Color, type Move, type Position } from './types';

export const other = (c: Color): Color => (c ^ 1) as Color;

/** The tags that set or renew a mark. */
const MARK_TAGS = new Set(['freeze', 'ward', 'firewall', 'rescue']);
/** The tags whose move changes no square. */
export const stillMove = (m: Move): boolean => m.pass === true || MARK_TAGS.has(m.power ?? '') || m.power === 'growth' || m.power === 'growthb';
/** The tags after which the mover keeps the turn (the rule text of Haste, Rage, RageB, Rally, GrowthB and a free mark). */
export const tagHolds = (r: Readonly<Rules>, m: Move): boolean =>
  ['haste', 'rage', 'rageb', 'rally', 'growthb', 'giftring'].includes(m.power ?? '') || (r.markFree && MARK_TAGS.has(m.power ?? ''));

/**
 * `secondPlayerDoubleFirstTurn` from the rule text: Black is to move at full move 1 and has not made the
 * first of its two opening moves (`Position.doubled` absent). That move holds the turn and may not give check.
 */
export const doubleFirstOracle = (api: Pick<Api, 'RULES' | 'moveNumber'>, pos: Position): boolean =>
  !!api.RULES.secondPlayerDoubleFirstTurn && pos.turn === 1 && api.moveNumber(pos) === 1 && !pos.doubled;

/** The union of `genPiece(..., 'attacks')` of side `by` on the bare board hits `target`. */
export function attackOracle(api: Api, board: Uint8Array, target: number, by: Color): boolean {
  const out: Move[] = [];
  for (let s = 0; s < 64; s++) if (board[s] && api.colorOf(board[s]) === by) api.genPiece(board, s, 'attacks', out);
  return out.some(m => m.captures[0] === target);
}

/** Side `by`, to move with no marks, haste or free mark, has an ordinary pseudo-legal capture of `target`. */
export function pseudoOracle(api: Api, pos: Position, target: number, by: Color): boolean {
  const flipped: Position = { ...pos, turn: by, marks: undefined, haste: undefined, rage: undefined, free: undefined };
  return api.pseudoMoves(flipped, 'all').some(m => !m.power && m.captures.includes(target));
}

/** The status from the rule text: no king, then no legal action, then fifty moves, then material. */
export function predictedStatus(api: Api, pos: Position, legal: readonly Move[]): string {
  const k = api.findKing(pos.board, pos.turn);
  if (k < 0) return 'checkmate';
  if (legal.length === 0) return attackOracle(api, pos.board, k, other(pos.turn)) ? 'checkmate' : 'stalemate';
  if (api.RULES.fiftyMove && pos.halfmove >= 100) return 'draw50';
  if (api.materialDraw(pos.board, pos.used, pos.lost, pos.waiting, pos.drawn, pos.last, !!pos.marks)) return 'drawMaterial';
  return 'playing';
}

/** The fifty-move clock after `m`: 0 after a capture or a pawn move, shove or push (not a drop, not a still move), the same after a free mark or GrowthB, else one more. */
export function expectedHalfmove(api: Pick<Api, 'RULES' | 'typeOf' | 'P'>, pos: Position, m: Move): number {
  if (m.power === 'giftring') return pos.halfmove;
  const mark = MARK_TAGS.has(m.power ?? '');
  const isPawn = (s: number): boolean => pos.board[s] !== 0 && api.typeOf(pos.board[s]) === api.P;
  const reset = !stillMove(m) && (m.captures.length > 0 || (!!m.shove && isPawn(m.shove.from))
    || (m.pushes ? m.pushes.some(x => isPawn(x.from)) : !m.drop && (isPawn(m.from) || (m.swap === true && isPawn(m.to)))));
  if (reset) return 0;
  return (m.power === 'growthb' || (api.RULES.markFree && mark)) ? pos.halfmove : pos.halfmove + 1;
}

/** The card (or king power) that a power move spends: the Mirror card for a move `via` one. */
export const cardOfMove = (api: Api, m: Move): string => m.via === 'mirror' ? 'Mirror' : m.via === 'mirrorb' ? 'MirrorB' : api.TAG_POWER[m.power!];

/** The cards side `c` holds in `pos`: its hand, then the cards drawn from its pile. */
export const heldCards = (r: Readonly<Rules>, pos: Position, c: Color): CardName[] =>
  [...r.hands[c], ...r.piles[c].slice(0, pos.drawn?.[c] ?? 0)];

/** Uses of side `c`'s king power: n > 0 counted, 0 unlimited, -1 not a spendable power. */
export function usesOf(api: Api, c: Color): number {
  const power = api.RULES.kings[c]?.power;
  const key = power ? (api.USES_RULE as Record<string, keyof Rules | undefined>)[power] : undefined;
  return key ? Number(api.RULES[key]) : -1;
}

/** Is `m` an Ogre two-square step or hop (an ordinary move of an Ogre two squares on a line, no shove, no capture)? */
function ogreLong(api: Api, pos: Position, m: Move): 'step2' | 'hop' | null {
  if (m.power || m.drop || m.shove || m.captures.length || api.typeOf(pos.board[m.from]) !== api.O) return null;
  const df = (m.to & 7) - (m.from & 7), dr = (m.to >> 3) - (m.from >> 3);
  if (Math.max(Math.abs(df), Math.abs(dr)) !== 2 || !(df === 0 || dr === 0 || Math.abs(df) === Math.abs(dr))) return null;
  return pos.board[m.from + Math.sign(dr) * 8 + Math.sign(df)] ? 'hop' : 'step2';
}

/** The capital squares d4 e4 d5 e5, from the rule text of guardNoCapital. */
const CAPITAL_SQUARES: readonly number[] = [27, 28, 35, 36];

/**
 * The guard landing rules, from their text: under `guardNoSecondRank` a guard never finishes a move on
 * its own second rank, and under `guardNoCapital` never on d4 e4 d5 e5. Every guard that ends the move on
 * a new square obeys them: the piece that moves (its own move, a card or power move of it, a drop of a
 * guard), the type a move gives it in place (a Morph to a guard), and a piece that the move shoves, pushes
 * or swaps (docs/RULES.md engine limits: "A Guard must obey its landing rule after a swap"). Its own second
 * rank is the rank of its own colour, read from its byte. A guard that stays on its square lands nowhere.
 */
export function guardLanding(api: Api, pos: Position, m: Move): string | null {
  const r = api.RULES;
  if ((!r.guardNoSecondRank && !r.guardNoCapital) || stillMove(m)) return null;
  const banned = (byte: number, to: number, who: string): string | null => {
    if (!byte || api.typeOf(byte) !== api.G) return null;
    if (r.guardNoCapital && CAPITAL_SQUARES.includes(to)) return `${who} lands on the capital square ${api.sqName(to)} while guardNoCapital is on`;
    if (r.guardNoSecondRank && api.rank(to) === (api.colorOf(byte) === 0 ? 1 : 6)) return `${who} lands on its second rank ${api.sqName(to)} while guardNoSecondRank is on`;
    return null;
  };
  if (!m.selfRemove && !m.pushes && (m.to !== m.from || m.drop || m.promo !== undefined)) {
    const c: Color = m.drop ? pos.turn : api.colorOf(pos.board[m.from]) as Color;
    const byte = m.drop ? api.piece(m.drop, c) : m.promo !== undefined ? api.piece(m.promo, c) : pos.board[m.from];
    const why = banned(byte, m.to, 'a guard');
    if (why) return why;
  }
  if (m.shove) { const why = banned(pos.board[m.shove.from], m.shove.to, 'a shoved guard'); if (why) return why; }
  for (const p of m.pushes ?? []) { const why = banned(pos.board[p.from], p.to, 'a pushed guard'); if (why) return why; }
  if (m.swap) { const why = banned(pos.board[m.to], m.from, 'a swapped guard'); if (why) return why; }
  return null;
}

/** Why the live rules forbid legal move `m` (an Ogre pattern that a rule switches off, a power the side does not hold, a guard landing the rules bar), or null. */
export function gateReason(api: Api, pos: Position, m: Move): string | null {
  const r = api.RULES;
  const long = ogreLong(api, pos, m);
  if (long === 'step2' && !r.ogreStep2) return 'an Ogre two-square step while ogreStep2 is off';
  if (long === 'hop' && !r.ogreHop) return 'an Ogre hop while ogreHop is off';
  if (m.shove && !m.power && !m.drop && api.typeOf(pos.board[m.from]) === api.O) {
    const repel = m.to === m.from;
    if (repel !== (r.ogreMode === 'repel')) return `an Ogre ${repel ? 'repel' : 'push'} while ogreMode is ${r.ogreMode}`;
    const friend = api.colorOf(pos.board[m.shove.from]) === pos.turn;
    if (r.ogreShoveFriends === 'enemies' && friend) return 'an Ogre shoves a friend while ogreShoveFriends is enemies';
    if (r.ogreShoveFriends === 'friends' && !friend) return 'an Ogre shoves an enemy while ogreShoveFriends is friends';
  }
  if (m.drop && !m.power && (r.guardReserve === 'off' || m.drop !== api.G)) return `a drop with no power while guardReserve is ${r.guardReserve}`;
  const landing = guardLanding(api, pos, m);
  if (landing) return landing;
  if (m.power) {
    const c = pos.turn, card = cardOfMove(api, m);
    if (r.hands[c].length) {
      const held = heldCards(r, pos, c);
      if (!held.includes(card as CardName)) return `a ${card} move but the held cards are ${held.join(',')}`;
    } else if (m.via) return `a move via ${m.via} outside card mode`;
    else if (r.kings[c]?.power !== card) return `a ${card} move but the king power is ${r.kings[c]?.power ?? 'none'}`;
    if ((r.fromMove[card as CardName] ?? 0) > api.moveNumber(pos)) return `a ${card} move before move ${r.fromMove[card as CardName]}`;
  }
  return null;
}

/**
 * The spent state of both sides after `m`, from the rule text: a counted power spends one use; a
 * card spends the bit of the first unplayed held copy of that card (of the Mirror, for a move via
 * one). Returns a message when the card is not held unplayed.
 */
export function expectedUsed(api: Api, pos: Position, m: Move): [number, number] | string {
  const u: [number, number] = [pos.used?.[0] ?? 0, pos.used?.[1] ?? 0];
  if (!m.power) return u;
  const c = pos.turn, r = api.RULES;
  if (!r.hands[c].length) { u[c]++; return u; }
  const card = cardOfMove(api, m), held = heldCards(r, pos, c);
  const slot = held.findIndex((x, i) => x === card && !(u[c] >> i & 1));
  if (slot < 0) return `${card} has no unplayed copy (held ${held.join(',')}, played bits ${u[c]})`;
  u[c] |= 1 << slot;
  return u;
}

/** The kind of a mark set by `by`, from the rule text: a card mark by its ward flag, else the marker's king power. */
export function markKindOracle(r: Readonly<Rules>, by: Color, ward: boolean | undefined): 'frozen' | 'warded' | '' {
  if (r.hands[by].length) return ward ? 'warded' : 'frozen';
  const p: PowerName | undefined = r.kings[by]?.power;
  return p === 'Freeze' ? 'frozen' : p === 'IceWall' ? 'warded' : '';
}

/**
 * An independent board after `m`: every transfer reads the old board at once (the fuzzer's
 * expectedBoard, extended with `drop2`, the Morph and Sacrifice promotions and both SPENT rules).
 */
export function expectedBoard(api: Api, pos: Position, m: Move): Uint8Array {
  const b = pos.board, out = new Uint8Array(b);
  if (stillMove(m)) return out;
  const r = api.RULES;
  let body = m.drop ? m.drop | (pos.turn << 4) : b[m.from];
  if (m.power === 'giftring') body ^= 16;
  const plain = body;
  if (m.promo) body = m.promo | (body & 16);
  else if (m.captures.length && (body & 15) === api.G && r.guardCaptureLimit) body |= api.SPENT;
  else if (m.captures.length && (body & 15) === api.T && r.design?.rules.some(x => x.when.on === 'afterFirstCapture' || x.when.on === 'firstTake')) body |= api.SPENT;
  const transfers: [number, number][] = [];
  if (m.shove) transfers.push([m.shove.from, m.shove.to]);
  if (m.castle) transfers.push([m.castle.from, m.castle.to]);
  if (m.pushes) for (const v of m.pushes) transfers.push([v.from, v.to]);
  if (m.swap) transfers.push([m.to, m.from]);
  for (const s of m.captures) out[s] = 0;
  if (!m.pushes && !m.drop) out[m.from] = 0;
  for (const [s] of transfers) out[s] = 0;
  for (const [s, t] of transfers) out[t] = b[s];
  if (!m.pushes && !m.selfRemove) out[m.to] = body;
  if (m.drop2 !== undefined) out[m.drop2] = plain;
  return out;
}

/**
 * The piece transfer model of one move, from the rule text (docs/RULES.md: a mark holds a piece, not
 * a square, and goes with it when the piece moves, swaps, is shoved or pushed, or castles; it ends
 * when the piece leaves the board). For each occupied square of `pos`, the square where that piece
 * stands after `m`, or -1 when it leaves the board. It reads only the move's fields and the old board:
 * - a still move (a pass, a mark, a Rescue, a draw) moves no piece;
 * - a captured piece leaves; a paladin that removes itself leaves;
 * - an Earth Quake moves only the pushed pieces, each one square away;
 * - an ogre's shove moves the shoved piece first, then the ogre moves as any mover;
 * - a castle moves the rook as well as the king;
 * - a swap (a maester, SkyLift, FirewallB, MorphS) puts the partner on the mover's old square;
 * - any other move carries the mover from `from` to `to` (a shot or a morph keeps it in place; a
 *   Curse moves the enemy piece on `from`); a drop brings a new piece and moves none.
 */
export function pieceTransfer(pos: Position, m: Move): Map<number, number> {
  const out = new Map<number, number>();
  for (let s = 0; s < 64; s++) if (pos.board[s]) out.set(s, s);
  if (stillMove(m)) return out;
  if (m.pushes) {
    for (const p of m.pushes) out.set(p.from, p.to);
  } else if (!m.drop) {
    if (m.shove) out.set(m.shove.from, m.shove.to);
    if (m.castle) out.set(m.castle.from, m.castle.to);
    if (m.swap) out.set(m.to, m.from);
    out.set(m.from, m.selfRemove ? -1 : m.to);
  }
  for (const s of m.captures) out.set(s, -1);
  return out;
}

/**
 * Check the transfer model against the board after the move: each piece that stays on the board
 * lands on its own square, keeps its colour, and keeps its type unless it is the mover of a
 * promotion (a promotion, a Sacrifice, a Morph). No two pieces land on one square. Returns the first
 * disagreement, or null.
 */
export function transferAgrees(api: Api, pos: Position, m: Move, after: Position, map: ReadonlyMap<number, number>): string | null {
  const seen = new Map<number, number>();
  for (const [s, t] of map) {
    if (t < 0) continue;
    if (seen.has(t)) return `two pieces (${api.sqName(seen.get(t)!)}, ${api.sqName(s)}) land on ${api.sqName(t)}`;
    seen.set(t, s);
    const a = pos.board[s], b = after.board[t];
    if (!b) return `the piece of ${api.sqName(s)} should stand on ${api.sqName(t)}, which is empty`;
    const changesSide = m.power === 'giftring' && s === m.from;
    if ((api.colorOf(a) !== api.colorOf(b)) !== changesSide) return `the piece of ${api.sqName(s)} should stand on ${api.sqName(t)}, which holds another side's piece`;
    if (api.typeOf(a) !== api.typeOf(b) && !(m.promo && s === m.from)) return `the piece of ${api.sqName(s)} should stand on ${api.sqName(t)}, which holds another type`;
  }
  return null;
}

/** Pieces of side `c` (kings included) on a board. */
export function countSide(api: Api, board: Uint8Array, c: Color): number {
  let n = 0;
  for (let s = 0; s < 64; s++) if (board[s] && api.colorOf(board[s]) === c) n++;
  return n;
}

/** The pawns on rank 1 or 8. */
export function edgePawns(api: Api, board: Uint8Array): number[] {
  const out: number[] = [];
  for (let s = 0; s < 64; s++) if (board[s] && api.typeOf(board[s]) === api.P && (s < 8 || s >= 56)) out.push(s);
  return out;
}

/** The difference of two move lists as multisets of canonical move objects (LAN is not unique). */
export function moveSetDiff(a: readonly Move[], b: readonly Move[]): { missing: string[]; extra: string[] } {
  const count = new Map<string, number>();
  for (const m of a) { const k = canon(m); count.set(k, (count.get(k) ?? 0) + 1); }
  for (const m of b) { const k = canon(m); count.set(k, (count.get(k) ?? 0) - 1); }
  const missing: string[] = [], extra: string[] = [];
  for (const [k, n] of count) { for (let i = 0; i < n; i++) missing.push(k); for (let i = 0; i < -n; i++) extra.push(k); }
  return { missing: missing.sort(), extra: extra.sort() };
}

/** A short text of a move-set difference, or null when the sets are equal. */
export function diffText(d: { missing: string[]; extra: string[] }): string | null {
  if (!d.missing.length && !d.extra.length) return null;
  return `missing ${d.missing.length} [${d.missing.slice(0, 3).join(' ')}], extra ${d.extra.length} [${d.extra.slice(0, 3).join(' ')}]`;
}

/** Undefined or non-finite fields of a position, by path (typed arrays and the empty mark and last slots aside). */
export function badFields(v: unknown, path = '', out: string[] = []): string[] {
  if (v === undefined) { if (!/^(marks|last)\.[01]$/.test(path)) out.push(path); }
  else if (typeof v === 'number' && !Number.isFinite(v)) out.push(path);
  else if (v && typeof v === 'object' && !ArrayBuffer.isView(v)) for (const [k, x] of Object.entries(v)) badFields(x, path ? `${path}.${k}` : k, out);
  return out;
}
