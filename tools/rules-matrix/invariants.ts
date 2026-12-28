/**
 * The invariant registry (SPEC 5): one entry per general law of one ply. Each check is a pure
 * function of the ply (before, move, after, legal list before) and the live rules, so a 1-move test
 * can fail it. No check names a planted fault. Ported and merged from the rule battery, the formal
 * invariant fuzzer and the status scout (scout/statuses.md part 3, scout/tooling.md section 1).
 */
import {
  attackOracle, badFields, countSide, doubleFirstOracle, edgePawns, expectedBoard, expectedHalfmove, expectedUsed, gateReason, heldCards,
  markKindOracle, moveSetDiff, diffText, other, pieceTransfer, predictedStatus, pseudoOracle, stillMove, tagHolds, transferAgrees, usesOf,
} from './oracles';
import { probeAfterDiff, probeKeys, searchLegalDiff } from './zobrist';
import { NOT_APPLICABLE, canon, findLegal, type Api, type CheckContext, type CheckResult, type Color, type Invariant, type InvariantClass, type LayerId, type Move, type Ply, type Position } from './types';

const WHITE = 0 as Color, BLACK = 1 as Color;

function inv(id: string, cls: InvariantClass, layer: LayerId, cost: Invariant['cost'], text: string,
  check: (api: Api, ply: Ply, ctx: CheckContext) => CheckResult): Invariant {
  return { id, class: cls, layer, cost, text, check };
}

const pair = (x: readonly [number, number] | undefined): [number, number] => [x?.[0] ?? 0, x?.[1] ?? 0];
const sqn = (api: Api, s: number): string => (s >= 0 && s < 64 ? api.sqName(s) : String(s));
/** The FEN round trip of `pos` with `ply` restored: FEN has no ply field by design (see `key.fen-fields`). */
const roundTrip = (api: Api, pos: Position): Position => ({ ...api.fromFen(api.toFen(pos)), ply: pos.ply });
const movesOf = (api: Api, pos: Position): Move[] => api.legalMoves(pos);
/** Sample by position so that replaying a one-move witness tests the same neighbours. */
function sample(index: number, len: number, n: number): number[] {
  const out = new Set<number>();
  for (let k = 0; out.size < Math.min(n, len) && k < 4 * n; k++) out.add((index * 7919 + k * 104729) % len);
  return [...out];
}
function guardStock(api: Api, pos: Position, c: Color): number {
  let n = pos.waiting?.[c] ?? 0;
  for (let s = 0; s < 64; s++) if (pos.board[s] && api.colorOf(pos.board[s]) === c && api.typeOf(pos.board[s]) === api.G) n++;
  return n;
}
/** May a deck of either side hold `card` (hand or pile)? */
const anyDeck = (api: Api, card: string): boolean => [0, 1].some(c => [...api.RULES.hands[c], ...api.RULES.piles[c]].includes(card as never));
const deckHas = (api: Api, c: number, card: string): boolean => [...api.RULES.hands[c], ...api.RULES.piles[c]].includes(card as never);
/** The reserve is kept while a side draws on it: a Sacrifice power, a Sacrifice or Salvation card, or a Mirror beside one. */
const reserveKept = (api: Api): boolean => [0, 1].some(c => api.RULES.kings[c]?.power === 'Sacrifice' || deckHas(api, c, 'Sacrifice') || deckHas(api, c, 'Salvation')
  || (deckHas(api, c, 'Mirror') && (anyDeck(api, 'Sacrifice') || anyDeck(api, 'Salvation'))));

/** The search check runs on the plies whose index is a multiple of this (index 0 too, so a 1-move replay runs it). */
export const SEARCH_EVERY = 100;
/** The fixed depth and node cap of the search check (the rule battery's defaults: depth 2, 1,500,000 nodes). */
export const SEARCH_DEPTH = 2;
export const SEARCH_NODES = 1_500_000;

/** Run `fn` with an evaluator, then restore the neutral linear one. */
function withEvaluator<X>(api: Api, e: 'linear' | 'residual', fn: () => X): X {
  try { api.setEvaluator(e); return fn(); } finally { api.setEvaluator('linear'); }
}

/** The transcript round trip runs on the plies whose index is a multiple of this (it replays the game twice). */
export const TRANSCRIPT_EVERY = 32;

/** The repetition counts of a Game (a private field: the formal fuzzer compared it the same way). */
const seenOf = (g: object): Map<string, number> => (g as { seen: Map<string, number> }).seen;

/** The top-level keys where two canonical texts of an object differ. */
function diffKeys(a: string, b: string): string {
  const x = JSON.parse(a) as Record<string, unknown>, y = JSON.parse(b) as Record<string, unknown>;
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].filter(k => JSON.stringify(x[k]) !== JSON.stringify(y[k])).join(', ') || 'nothing named';
}

const square = (n: number): boolean => Number.isInteger(n) && n >= 0 && n < 64;
const delta = (a: number, b: number): [number, number] => [Math.abs((a & 7) - (b & 7)), Math.abs((a >> 3) - (b >> 3))];
const ray = ([x, y]: [number, number]): boolean => !x || !y || x === y;
const adjacent = (a: number, b: number): boolean => Math.max(...delta(a, b)) === 1;

/** The shape of a legal move from the rule text of its piece (the formal fuzzer's board geometry). */
function moveShape(api: Api, pos: Position, m: Move): boolean {
  const all = [m.from, m.to, ...m.captures];
  for (const v of [m.shove, m.castle, ...(m.pushes ?? [])]) if (v) all.push(v.from, v.to);
  if (m.drop2 !== undefined) all.push(m.drop2);
  if (!all.every(square)) return false;
  for (const v of [m.shove, ...(m.pushes ?? [])]) if (v && !adjacent(v.from, v.to)) return false;
  if (m.shove && !adjacent(m.from, m.shove.from)) return false;
  if (m.power || m.pass || m.drop || m.swap || m.castle) return true;
  const t = api.typeOf(pos.board[m.from]), d = delta(m.from, m.to), [x, y] = d;
  if (t === api.C || t === api.V || t === api.T) return true;
  if (t === api.N) return x * y === 2;
  if (t === api.P) return x <= 1 && y >= 1 && y <= 2 && (!x || y === 1);
  if (t === api.A) return Math.max(x, y) <= 1 && m.captures.every(s => Math.max(...delta(m.from, s)) <= 2);
  if (t === api.S && m.captures.length) return m.captures.every((s, i) => adjacent(i ? m.captures[i - 1] : m.from, s));
  if (t === api.B) return x === y;
  if (t === api.R) return !x || !y;
  if (t === api.L || t === api.Q) return ray(d);
  return ray(d) && Math.max(x, y) <= 2;
}

/** The position with files a and h exchanged (the formal fuzzer's reflectFiles). */
function reflectFiles(pos: Position): Position {
  const board = new Uint8Array(64);
  for (let s = 0; s < 64; s++) board[s ^ 7] = pos.board[s];
  const v: Position = { ...pos, board };
  if (pos.haste !== undefined) v.haste = pos.haste ^ 7;
  if (pos.beastRun) v.beastRun = { ...pos.beastRun, sq: pos.beastRun.sq ^ 7 };
  if (pos.ep !== undefined) v.ep = pos.ep ^ 7;
  if (pos.marks) v.marks = pos.marks.map(k => k && { ...k, sq: k.sq ^ 7, ...(k.ring && { ring: k.ring.map(q => q ^ 7) }) }) as unknown as Position['marks'];
  return v;
}

const swapPair = <X>(x: readonly [X, X]): [X, X] => [x[1], x[0]];

/** The colour mirror: ranks reflected, colours swapped, each two-side field swapped (the formal fuzzer's mirrored). */
function mirrored(pos: Position): Position {
  const board = new Uint8Array(64);
  for (let i = 0; i < 64; i++) if (pos.board[i]) board[i ^ 56] = pos.board[i] ^ 16;
  const flip: Position = { ...pos, board, turn: other(pos.turn) };
  if (pos.used) flip.used = swapPair(pos.used);
  if (pos.drawn) flip.drawn = swapPair(pos.drawn);
  if (pos.last) flip.last = swapPair(pos.last);
  if (pos.waiting) flip.waiting = swapPair(pos.waiting);
  if (pos.marks) flip.marks = swapPair(pos.marks).map(k => k && { ...k, sq: k.sq ^ 56, ...(k.ring && { ring: k.ring.map(q => q ^ 56) }) }) as unknown as Position['marks'];
  if (pos.lost) flip.lost = [...pos.lost.slice(16), ...pos.lost.slice(0, 16)];
  if (pos.haste !== undefined) flip.haste = pos.haste ^ 56;
  if (pos.beastRun) flip.beastRun = { ...pos.beastRun, sq: pos.beastRun.sq ^ 56 };
  if (pos.ep !== undefined) flip.ep = pos.ep ^ 56;
  if (pos.castle) flip.castle = ((pos.castle & 3) << 2) | (pos.castle >> 2);
  return flip;
}

/** The live rules with the two sides' kings, hands and piles swapped, as a GameRules (one per rules text). */
const FLIPPED = new Map<string, InstanceType<Api['GameRules']>>();
function flippedRules(api: Api): InstanceType<Api['GameRules']> {
  const r = api.RULES, key = canon(r);
  let g = FLIPPED.get(key);
  if (!g) {
    if (FLIPPED.size > 256) FLIPPED.clear();
    g = new api.GameRules({ ...structuredClone(r), kings: swapPair(r.kings), hands: swapPair(r.hands), piles: swapPair(r.piles) } as never);
    FLIPPED.set(key, g);
  }
  return g;
}

export const INVARIANTS: readonly Invariant[] = [
  // --- determinism ----------------------------------------------------------------------------------
  inv('det.make-move', 'determinism', 'L3', 'fast', 'makeMove gives the same position twice, equal to the walked position', (api, p) => {
    const a = api.makeMove(p.before, p.move), b = api.makeMove(p.before, p.move);
    return canon(a) === canon(b) && canon(a) === canon(p.after) ? null : 'two makeMove calls differ';
  }),
  inv('det.no-mutate', 'determinism', 'L3', 'fast', 'makeMove and legalMoves leave the input position and move unchanged', (api, p) => {
    const pos = canon(p.before), move = canon(p.move);
    api.makeMove(p.before, p.move);
    api.legalMoves(p.before);
    return canon(p.before) !== pos ? 'the position changed' : canon(p.move) !== move ? 'the move changed' : null;
  }),
  inv('det.legal-list', 'determinism', 'L2', 'fast', 'legalMoves returns the same list in the same order twice', (api, p) =>
    canon(api.legalMoves(p.before)) === canon(p.legalBefore) ? null : 'two legalMoves calls differ'),
  inv('det.key', 'determinism', 'L4', 'fast', 'positionKey gives one value twice', (api, p) =>
    api.positionKey(p.after) === api.positionKey(p.after) ? null : 'two positionKey calls differ'),

  // --- conservation --------------------------------------------------------------------------------
  inv('cons.board', 'conservation', 'L3', 'fast', 'The board after a move equals an independent board: captures cleared, shove, castle, pushes and swap read from the old board, promotion, drop, drop2 and the SPENT bit applied', (api, p) => {
    const want = expectedBoard(api, p.before, p.move);
    const bad: string[] = [];
    for (let s = 0; s < 64; s++) if (want[s] !== p.after.board[s]) bad.push(`${sqn(api, s)} want ${want[s]} got ${p.after.board[s]}`);
    return bad.length ? bad.slice(0, 4).join('; ') : null;
  }),
  inv('cons.pieces', 'conservation', 'L3', 'fast', 'Piece count after = before - captures - self-removal + drop + drop2; a still move changes nothing', (api, p) => {
    const m = p.move, n = (pos: Position) => countSide(api, pos.board, WHITE) + countSide(api, pos.board, BLACK);
    const want = stillMove(m) ? n(p.before) : n(p.before) - m.captures.length - (m.selfRemove ? 1 : 0) + (m.drop ? 1 : 0) + (m.drop2 !== undefined ? 1 : 0);
    return n(p.after) === want ? null : `count ${n(p.after)}, want ${want}`;
  }),
  inv('cons.enemy-captures', 'conservation', 'L3', 'fast', "The opponent loses captured pieces and gains any piece given by Gift Ring", (api, p) => {
    const o = other(p.before.turn), lost = countSide(api, p.before.board, o) - countSide(api, p.after.board, o);
    const gifts = p.move.power === 'giftring' ? 1 : 0;
    const captures = stillMove(p.move) ? 0 : p.move.captures.length;
    return lost === captures - gifts ? null : `opponent lost ${lost}, captures ${captures}, gifts ${gifts}`;
  }),
  inv('cons.captures-enemy', 'conservation', 'L3', 'fast', 'Each captured square holds an enemy piece that is not a king', (api, p) => {
    for (const s of p.move.captures) {
      const x = p.before.board[s];
      if (!x || api.colorOf(x) === p.before.turn || api.typeOf(x) === api.K) return `capture square ${sqn(api, s)} holds ${x}`;
    }
    return null;
  }),
  inv('cons.kings', 'conservation', 'L3', 'fast', 'Each side has exactly one king after a legal move', (api, p) => {
    const k = [0, 0];
    for (const x of p.after.board) if (x && api.typeOf(x) === api.K) k[api.colorOf(x)]++;
    return k[0] === 1 && k[1] === 1 ? null : `kings ${k.join('/')}`;
  }),
  inv('cons.guards', 'conservation', 'L4', 'fast', 'For each side, guards on the board plus waiting guards never rise (a promotion or a Morph to a guard aside)', (api, p) => {
    for (const c of [WHITE, BLACK]) {
      if (c === p.before.turn && p.move.promo === api.G) continue;
      const a = guardStock(api, p.before, c), b = guardStock(api, p.after, c);
      if (b > a) return `side ${c}: guards and waiting ${a} -> ${b}`;
    }
    return null;
  }),
  inv('cons.waiting', 'conservation', 'L4', 'fast', 'waiting[c] falls by one exactly on a drop with no power; the other side is unchanged (restates engine.ts makeMove; cheap)', (_api, p) => {
    const c = p.before.turn, a = pair(p.before.waiting), b = pair(p.after.waiting);
    const want = [...a]; if (p.move.drop && !p.move.power) want[c]--;
    return b[0] === want[0] && b[1] === want[1] ? null : `waiting ${a} -> ${b}, want ${want}`;
  }),
  inv('cons.used', 'conservation', 'L4', 'fast', 'Position.used after a move equals the rule text: one more use of a counted power, or the bit of the first unplayed held copy of the card (the Mirror for a move via one)', (api, p) => {
    const want = expectedUsed(api, p.before, p.move);
    if (typeof want === 'string') return want;
    const got = pair(p.after.used);
    return got[0] === want[0] && got[1] === want[1] ? null : `used ${got}, want ${want}`;
  }),
  inv('cons.uses-limit', 'conservation', 'L4', 'fast', 'A counted power never passes its uses; card bits stay inside the held cards', (api, p) => {
    const u = pair(p.after.used);
    for (const c of [WHITE, BLACK]) {
      if (api.RULES.hands[c].length) { if (u[c] < 0 || u[c] >= 2 ** heldCards(api.RULES, p.after, c).length) return `side ${c}: card bits ${u[c]}`; }
      else { const n = usesOf(api, c); if (n > 0 && u[c] > n) return `side ${c}: used ${u[c]} of ${n}`; }
    }
    return null;
  }),
  inv('cons.rule-gate', 'conservation', 'L2', 'fast', 'The played move uses no pattern that the live rules switch off and no power or card the side does not hold', (api, p) => gateReason(api, p.before, p.move)),
  inv('cons.rule-gate-all', 'conservation', 'L2', 'full', 'No legal move uses a pattern that the live rules switch off or a power or card the side does not hold', (api, p) => {
    for (const m of p.legalBefore) { const r = gateReason(api, p.before, m); if (r) return `${api.toLan(p.before, m)}: ${r}`; }
    return null;
  }),
  inv('cons.drawn', 'conservation', 'L4', 'fast', 'drawn[c] rises by one exactly on Growth or GrowthB (restates engine.ts makeMove; cheap)', (_api, p) => {
    const c = p.before.turn, a = pair(p.before.drawn), b = pair(p.after.drawn);
    const want = [...a]; if (p.move.power === 'growth' || p.move.power === 'growthb') want[c]++;
    return b[0] === want[0] && b[1] === want[1] ? null : `drawn ${a} -> ${b}`;
  }),
  inv('cons.lost', 'conservation', 'L4', 'fast', 'The reserve holds integers >= 0 and exists only while a side draws on it (a Sacrifice power, a Sacrifice or Salvation card, or a Mirror beside one)', (api, p) => {
    const lost = p.after.lost;
    if (!lost) return null;
    if (!lost.every(n => Number.isInteger(n) && n >= 0)) return `reserve ${lost}`;
    return reserveKept(api) ? null : 'a reserve while no side draws on it';
  }),
  inv('cons.reserve', 'conservation', 'L4', 'fast', "While a side draws on the reserve, each count after a move equals the count before, plus each piece the move captures (its owner and type, read from the old board) and a paladin that removes itself (the side of the piece on from), minus the piece a Sacrifice or a Salvation returns to the mover's side; a still move changes nothing. The sacrificed pawn leaves play and does not join the reserve (engine.ts Sacrifice text). Rule text of docs/RULES.md Sacrifice and Salvation; it reads no engine helper", (api, p) => {
    if (!reserveKept(api)) return NOT_APPLICABLE;
    const m = p.move, b = p.before.board, c = p.before.turn;
    const want = p.before.lost ? [...p.before.lost] : new Array<number>(32).fill(0);
    if (!stillMove(m)) {
      for (const s of m.captures) if (b[s]) want[api.colorOf(b[s]) * 16 + api.typeOf(b[s])]++;
      if (m.selfRemove && b[m.from]) want[api.colorOf(b[m.from]) * 16 + api.typeOf(b[m.from])]++;
      if (m.power === 'sacrifice' && m.promo) want[c * 16 + m.promo]--;
      if (m.power === 'salvation' && m.drop) want[c * 16 + m.drop]--;
    }
    const got = p.after.lost ? [...p.after.lost] : new Array<number>(32).fill(0);
    const bad: string[] = [];
    for (let i = 0; i < Math.max(32, want.length, got.length); i++) {
      if ((want[i] ?? 0) !== (got[i] ?? 0)) bad.push(`side ${i >> 4} ${api.LETTERS[i & 15] ?? i & 15} ${got[i] ?? 0}, want ${want[i] ?? 0}`);
    }
    return bad.length ? `reserve: ${bad.slice(0, 4).join('; ')}` : null;
  }),

  inv('cons.self-removal-reserve', 'conservation', 'L4', 'full', 'Every legal self-removal credits the mover when a reserve is in use', (api, p) => {
    const moves = p.legalBefore.filter(m => m.selfRemove);
    if (!moves.length) return NOT_APPLICABLE;
    // A future Salvation enables reserve accounting without changing any piece or spending a card.
    const rules = api.RULES;
    const game = reserveKept(api) ? null : new api.GameRules({ ...rules, piles: [[...rules.piles[0], 'Salvation'], rules.piles[1]] });
    for (const m of moves) {
      const index = p.before.turn * 16 + api.typeOf(p.before.board[m.from]);
      const after = game ? game.makeMove(p.before, m) : api.makeMove(p.before, m);
      if (after.lost?.[index] !== (p.before.lost?.[index] ?? 0) + 1) return `${api.toLan(p.before, m)} omits the mover from reserve`;
    }
    return null;
  }),

  // --- key integrity -------------------------------------------------------------------------------
  inv('key.probe-played', 'key', 'L4', 'fast', "The search's incremental key equals positionKey after the played move and after its undo (probeApply)", (api, p) =>
    probeKeys(api, p.before, p.move, p.after)),
  inv('key.probe-all', 'key', 'L4', 'full', "The search's incremental key equals positionKey after every legal move and after its undo (probeApply)", (api, p) => {
    const base = api.positionKey(p.before);
    for (const m of p.legalBefore) { const r = probeKeys(api, p.before, m, api.makeMove(p.before, m), base); if (r) return `${api.toLan(p.before, m)}: ${r}`; }
    return null;
  }),
  inv('key.search-legal', 'key', 'L2', 'fast', 'searchLegal(before) equals legalMoves(before) as a multiset of move objects', (api, p) => searchLegalDiff(api, p.before, p.legalBefore)),
  inv('key.probe-after', 'key', 'L2', 'full', 'Search agrees on the replies to the played move, all moves on small branches, and two stable neighbours on wider branches', (api, p, ctx) => {
    const r = probeAfterDiff(api, p.before, p.move, ctx.legalAfter);
    if (r) return `${api.toLan(p.before, p.move)}: ${r}`;
    const n = p.legalBefore.length;
    const neighbours = n <= 8 ? p.legalBefore.keys() : sample(api.positionKey(p.before) % n, n, 2);
    for (const i of neighbours) {
      const m = p.legalBefore[i], d = probeAfterDiff(api, p.before, m, movesOf(api, api.makeMove(p.before, m)));
      if (d) return `${api.toLan(p.before, m)}: ${d}`;
    }
    return null;
  }),
  inv('key.sensitive', 'key', 'L4', 'fast', 'positionKey changes when one square changes or the side to move changes (halfmove, ply and move are outside the key by design: see EXCLUSIONS)', (api, p) => {
    const key = api.positionKey(p.after), board = new Uint8Array(p.after.board);
    const s = board.findIndex(x => x !== 0 && api.typeOf(x) !== api.K);
    const at = s >= 0 ? s : board.findIndex(x => !x);
    board[at] = board[at] ? 0 : api.P;
    if (api.positionKey({ ...p.after, board }) === key) return `square ${sqn(api, at)} changed, key equal`;
    return api.positionKey({ ...p.after, turn: other(p.after.turn) }) === key ? 'turn changed, key equal' : null;
  }),
  inv('key.fen-key', 'key', 'L4', 'fast', 'positionKey survives the FEN round trip', (api, p) => {
    const a = api.positionKey(p.after), b = api.positionKey(roundTrip(api, p.after));
    return a === b ? null : `key ${a} -> ${b} (${api.toFen(p.after)})`;
  }),
  inv('key.fen-fields', 'key', 'L4', 'fast', 'Every Position field survives the FEN round trip, except ply: FEN has no ply field by design (fromFen rebuilds it from the full-move number, setup.ts), so the check restores ply first', (api, p) => {
    const rt = roundTrip(api, p.after);
    const keys = [...new Set([...Object.keys(rt), ...Object.keys(p.after)])].filter(k => canon((rt as never)[k]) !== canon((p.after as never)[k]));
    return keys.length ? `fields ${keys.join(',')} differ (${api.toFen(p.after)})` : null;
  }),
  inv('key.fen-legal', 'key', 'L2', 'fast', 'The legal list survives the raw FEN round trip (ply not restored; the double first turn travels as FEN token s)', (api, p, ctx) => {
    const d = diffText(moveSetDiff(ctx.legalAfter, movesOf(api, api.fromFen(api.toFen(p.after)))));
    return d ? `${d} (${api.toFen(p.after)})` : null;
  }),
  inv('key.fen-status', 'key', 'L4', 'fast', 'status survives the raw FEN round trip (ply not restored)', (api, p, ctx) => {
    const a = api.status(p.after, () => ctx.legalAfter), b = api.status(api.fromFen(api.toFen(p.after)));
    return a === b ? null : `status ${a} -> ${b}`;
  }),
  inv('key.fen-idempotent', 'key', 'L4', 'fast', 'toFen(fromFen(toFen(pos))) equals toFen(pos)', (api, p) => {
    const f = api.toFen(p.after), g = api.toFen(api.fromFen(f));
    return f === g ? null : `${f} -> ${g}`;
  }),

  // --- check legality ------------------------------------------------------------------------------
  inv('check.own-king-safe', 'check', 'L2', 'fast', "After the played move the mover's king stands and no enemy piece attacks it (independent attack oracle)", (api, p) => {
    const c = p.before.turn, k = api.findKing(p.after.board, c);
    return k < 0 ? 'own king gone' : attackOracle(api, p.after.board, k, other(c)) ? `own king on ${sqn(api, k)} attacked` : null;
  }),
  inv('check.opponent-king', 'check', 'L2', 'fast', "A legal move leaves the opponent's king on the board", (api, p) =>
    api.findKing(p.after.board, other(p.before.turn)) >= 0 ? null : 'opponent king gone'),
  inv('check.attack-oracle', 'check', 'L1', 'fast', 'For each king, isAttacked and inCheck equal the union of genPiece attacks of the other side', (api, p) => {
    for (const c of [WHITE, BLACK]) {
      const k = api.findKing(p.after.board, c);
      if (k < 0) continue;
      const oracle = attackOracle(api, p.after.board, k, other(c));
      if (api.isAttacked(p.after.board, k, other(c)) !== oracle) return `isAttacked on ${sqn(api, k)} != oracle ${oracle}`;
      if (api.inCheck(p.after, c) !== oracle) return `inCheck(${c}) != oracle ${oracle}`;
    }
    return null;
  }),
  inv('check.pseudo-oracle', 'check', 'L1', 'fast', 'For each king, isAttacked equals: the other side, to move with no marks, haste or free mark, has an ordinary pseudo-legal capture of it (skipped under the capital rules: see EXCLUSIONS)', (api, p) => {
    if (api.RULES.capitalSanctuary || api.RULES.capitalNoCapture) return NOT_APPLICABLE;
    for (const c of [WHITE, BLACK]) {
      const k = api.findKing(p.after.board, c);
      if (k < 0) continue;
      const oracle = pseudoOracle(api, p.after, k, other(c));
      if (api.isAttacked(p.after.board, k, other(c)) !== oracle) return `isAttacked on ${sqn(api, k)} != pseudo oracle ${oracle}`;
    }
    return null;
  }),
  inv('check.legal-all-safe', 'check', 'L2', 'full', "Every legal move leaves the mover's king safe, the opponent's king on the board and no pawn on an edge rank", (api, p) => {
    const c = p.before.turn;
    for (const m of p.legalBefore) {
      const a = api.makeMove(p.before, m), k = api.findKing(a.board, c);
      if (k < 0 || attackOracle(api, a.board, k, other(c))) return `${api.toLan(p.before, m)}: own king unsafe`;
      if (api.findKing(a.board, other(c)) < 0) return `${api.toLan(p.before, m)}: opponent king gone`;
      if (edgePawns(api, a.board).length) return `${api.toLan(p.before, m)}: pawn on an edge rank`;
    }
    return null;
  }),
  inv('check.rejected-unsafe', 'check', 'L2', 'full', 'Each pseudo move that legality drops leaves the own king captured or attacked, or gives check on the first of two opening moves under secondPlayerDoubleFirstTurn', (api, p) => {
    const c = p.before.turn, left = new Map<string, number>();
    for (const m of p.legalBefore) { const k = canon(m); left.set(k, (left.get(k) ?? 0) + 1); }
    for (const m of api.pseudoMoves(p.before)) {
      const key = canon(m), n = left.get(key) ?? 0;
      if (n > 0) { left.set(key, n - 1); continue; }
      const a = api.makeMove(p.before, m), k = api.findKing(a.board, c);
      const unsafe = k < 0 || attackOracle(api, a.board, k, other(c))
        || (doubleFirstOracle(api, p.before) && api.inCheck(a, other(c)));
      if (!unsafe) return `${api.toLan(p.before, m)} dropped but safe`;
    }
    return null;
  }),

  // --- termination ---------------------------------------------------------------------------------
  inv('term.status', 'termination', 'L4', 'fast', 'status(after) equals the rule text: no king, then no legal action (mate or stalemate by the attack oracle), then fifty moves, then material', (api, p, ctx) => {
    const want = predictedStatus(api, p.after, ctx.legalAfter), got = api.status(p.after, () => ctx.legalAfter);
    return want === got ? null : `status ${got}, want ${want}`;
  }),
  inv('term.game-list', 'termination', 'L2', 'full', 'Game.legal of a Game loaded at the position equals legalMoves (GameRules scopes its own copy of the rules)', (api, p, ctx) => {
    const g = new api.Game(api.CLASSIC_CHESS, ctx.patch);
    g.load(p.after);
    return diffText(moveSetDiff(ctx.legalAfter, g.legal));
  }),
  inv('term.game-status', 'termination', 'L4', 'full', 'Game.status of a Game loaded at the position equals status (one visit: threefold repetition needs the game history and is not judged here)', (api, p, ctx) => {
    const g = new api.Game(api.CLASSIC_CHESS, ctx.patch);
    g.load(p.after);
    const want = api.status(p.after, () => ctx.legalAfter);
    return g.status === want ? null : `Game.status ${g.status}, status ${want}`;
  }),
  inv('term.search-no-move', 'termination', 'L4', 'fast', 'search returns no move on a terminal position (checkmate, stalemate, draw50, drawMaterial)', (api, p, ctx) => {
    const st = api.status(p.after, () => ctx.legalAfter);
    if (st === 'playing') return NOT_APPLICABLE;
    api.setEvaluator('linear');
    api.resetSearchState();
    const r = api.search(p.after, { maxDepth: 1, nodeBudget: 200_000 });
    return r.move ? `search plays ${api.toLan(p.after, r.move)} at ${st}` : null;
  }),
  inv('term.halfmove', 'termination', 'L4', 'fast', 'The fifty-move clock: 0 after a capture or a pawn move, shove or push (not a drop, not a still move), the same after a pass, free mark or GrowthB, else one more', (api, p) => {
    const want = expectedHalfmove(api, p.before, p.move);
    return p.after.halfmove === want ? null : `halfmove ${p.after.halfmove}, want ${want}`;
  }),
  inv('term.hold', 'termination', 'L4', 'fast', 'The mover keeps the turn exactly when the move holds it (Haste, Rage, RageB, Rally, GrowthB, a free mark) or it is the first of Black\'s two opening moves under secondPlayerDoubleFirstTurn (Black at full move 1, no doubled)', (api, p) => {
    const c = p.before.turn, want = tagHolds(api.RULES, p.move) || doubleFirstOracle(api, p.before);
    return (p.after.turn === c) === want ? null : `turn ${p.after.turn} after ${c} at ply ${p.before.ply}, hold expected ${want}`;
  }),
  inv('term.held-exit', 'termination', 'L2', 'fast', 'A held follow-up (haste or free) offers a pass, offers no power move, and every reply ends the follow-up', (api, p, ctx) => {
    const a = p.after;
    if (!a.free && a.haste === undefined) return NOT_APPLICABLE;
    if (!ctx.legalAfter.some(x => x.pass && !x.power)) return 'no pass';
    if (ctx.legalAfter.some(x => x.power)) return 'a power move in a follow-up';
    for (const x of ctx.legalAfter) { const n = api.makeMove(a, x); if (n.free || n.haste !== undefined) return `${api.toLan(a, x)} keeps the follow-up`; }
    return null;
  }),
  inv('term.chain-bound', 'termination', 'L4', 'fast', 'A turn holds for at most one ply in a row, or three during the doubled Black opening (needs the held count of the walk)', (api, p, ctx) => {
    if (ctx.heldBefore === undefined) return NOT_APPLICABLE;
    if (p.after.turn !== p.before.turn) return null;
    const held = ctx.heldBefore + 1, bound = api.RULES.secondPlayerDoubleFirstTurn && p.before.turn === 1 && api.moveNumber(p.before) === 1 ? 3 : 1;
    return held <= bound ? null : `${held} held plies in a row, bound ${bound}`;
  }),

  // --- state ---------------------------------------------------------------------------------------
  inv('state.ply', 'state', 'L4', 'fast', 'ply rises by one; the full-move number rises by one exactly when a Black turn ends', (_api, p) => {
    if (p.after.ply !== p.before.ply + 1) return `ply ${p.before.ply} -> ${p.after.ply}`;
    const mn = (x: Position) => x.move ?? (x.ply >> 1) + 1;
    const want = mn(p.before) + (p.before.turn === BLACK && p.after.turn !== BLACK ? 1 : 0);
    return mn(p.after) === want ? null : `move ${mn(p.before)} -> ${mn(p.after)}, want ${want}`;
  }),
  inv('state.follow-up', 'state', 'L4', 'fast', 'haste or free keeps the mover to move; rage needs haste; never haste and free together; the haste square holds a piece of the side to move', (api, p) => {
    const a = p.after, c = p.before.turn;
    if ((a.haste !== undefined || a.free) && a.turn !== c) return 'follow-up for the other side';
    if (a.rage !== undefined && a.haste === undefined) return 'rage without haste';
    if (a.free && a.haste !== undefined) return 'haste and free together';
    if (a.haste !== undefined && (!a.board[a.haste] || api.colorOf(a.board[a.haste]) !== a.turn)) return `haste square ${sqn(api, a.haste)} empty or foreign`;
    return null;
  }),
  inv('state.marks', 'state', 'L4', 'fast', 'Each mark holds a piece of the right side (Freeze: the bound side; Ice Wall, Firewall: the marker), a Firewall sits on its king, left is absent, 0, 2 or 3, and left 0 needs a Rescue under one-turn marks on the marker\'s turn', (api, p) => {
    const a = p.after;
    for (const by of [WHITE, BLACK]) {
      const k = a.marks?.[by];
      if (!k) continue;
      if (!a.board[k.sq]) return `mark of ${by} on empty ${sqn(api, k.sq)}`;
      const kind = markKindOracle(api.RULES, by, k.ward);
      if (!kind) return `mark of ${by} with no marking power`;
      const owner = api.colorOf(a.board[k.sq]);
      if (kind === 'frozen' ? owner === by : owner !== by) return `${kind} mark of ${by} on a piece of ${owner}`;
      if (k.all && k.sq !== api.findKing(a.board, by)) return `firewall of ${by} not on its king`;
      if (k.left !== undefined && ![0, 2, 3].includes(k.left)) return `left ${k.left}`;
      if (k.left === 0 && !(api.RULES.markTurns === 1 && anyDeck(api, 'Rescue'))) return 'left 0 without a Rescue';
      if (k.left === 0 && a.turn !== by) return 'left 0 off the marker\'s turn';
    }
    return null;
  }),
  inv('state.mark-follows', 'state', 'L4', 'fast', 'Each mark stands where the transfer model of the rule text puts its piece (moved, swapped, shoved, pushed, castled); it ends when the piece leaves the board, lasts through its own side\'s moves and through a held turn, and a new mark names the marked piece', (api, p) => {
    const map = pieceTransfer(p.before, p.move);
    const model = transferAgrees(api, p.before, p.move, p.after, map);
    if (model) return `transfer model: ${model}`;
    const c = p.before.turn, tag = p.move.power ?? '';
    for (const by of [WHITE, BLACK]) {
      const k = p.before.marks?.[by], now = p.after.marks?.[by];
      const fresh = by === c && ['freeze', 'ward', 'firewall'].includes(tag);
      if (fresh) {
        if (!now) return `the new mark of ${by} is missing`;
        if (now.sq !== p.move.to) return `the new mark of ${by} on ${sqn(api, now.sq)}, the marked piece on ${sqn(api, p.move.to)}`;
        continue;
      }
      if (!k) continue;
      const want = map.get(k.sq);
      if (want === undefined) return `the mark of ${by} on ${sqn(api, k.sq)} holds no piece before the move`;
      if (want < 0) { if (now) return `the piece of the mark of ${by} leaves the board, the mark stays on ${sqn(api, now.sq)}`; continue; }
      if (now && now.sq !== want) return `the mark of ${by} on ${sqn(api, now.sq)}, its piece on ${sqn(api, want)} (from ${sqn(api, k.sq)})`;
      if (!now && k.left !== 0 && (p.after.turn === c || by === c)) return `the mark of ${by} on ${sqn(api, k.sq)} ends while its piece stays and the turn of its side goes on`;
    }
    return null;
  }),
  inv('state.frozen-stays', 'state', 'L2', 'full', 'No legal move of the bound side changes the square of its frozen piece', (api, p, ctx) => {
    const a = p.after, by = other(a.turn), k = a.marks?.[by];
    if (!k || k.left === 0 || markKindOracle(api.RULES, by, k.ward) !== 'frozen') return NOT_APPLICABLE;
    for (const x of ctx.legalAfter) if (api.makeMove(a, x).board[k.sq] !== a.board[k.sq]) return `${api.toLan(a, x)} moves the frozen piece on ${sqn(api, k.sq)}`;
    return null;
  }),
  inv('state.warded-safe', 'state', 'L2', 'fast', 'No legal move of the bound side captures a warded piece (under a Firewall, no capture at all)', (api, p, ctx) => {
    const a = p.after, by = other(a.turn), k = a.marks?.[by];
    if (!k || k.left === 0 || markKindOracle(api.RULES, by, k.ward) !== 'warded') return NOT_APPLICABLE;
    const bad = ctx.legalAfter.find(x => k.all ? x.captures.length > 0 : x.captures.includes(k.sq));
    return bad ? `${api.toLan(a, bad)} captures under a ward` : null;
  }),
  inv('state.spent', 'state', 'L4', 'fast', 'The SPENT bit stands only on a guard or a design piece', (api, p) => {
    for (let s = 0; s < 64; s++) {
      const x = p.after.board[s];
      if (x & api.SPENT && api.typeOf(x) !== api.G && api.typeOf(x) !== api.T) return `SPENT on ${sqn(api, s)} (${x})`;
    }
    return null;
  }),
  inv('state.castle-ep', 'state', 'L4', 'fast', 'Castle bits name a king and rook on their home squares; en passant exists only in classic chess', (api, p) => {
    const a = p.after, r = a.castle ?? 0;
    for (let i = 0; i < api.CASTLES.length; i++) {
      if (!(r >> i & 1)) continue;
      const c = i < 2 ? 0 : 1, row = api.CASTLES[i];
      if (a.board[row.king] !== api.piece(api.K, c as Color) || a.board[row.rook] !== api.piece(api.R, c as Color)) return `castle bit ${i} without king and rook`;
    }
    return a.ep !== undefined && !api.RULES.classicChess ? 'en passant outside classic chess' : null;
  }),
  inv('state.pawn-edge', 'state', 'L4', 'fast', 'No pawn stands on rank 1 or 8 after a move', (api, p) => {
    const e = edgePawns(api, p.after.board);
    return e.length ? `pawn on ${e.map(s => sqn(api, s)).join(',')}` : null;
  }),
  inv('state.fields', 'state', 'L4', 'fast', 'Every field is defined and finite (the empty slot of marks or last is a design choice: see EXCLUSIONS), turn is 0 or 1, counters are safe integers and every board byte is a piece', (_api, p) => {
    const a = p.after, bad = badFields(a);
    if (bad.length) return `bad fields ${bad.join(',')}`;
    if (a.turn !== 0 && a.turn !== 1) return `turn ${a.turn}`;
    if (![a.ply, a.halfmove, a.move ?? 0].every(Number.isSafeInteger)) return 'counter not an integer';
    return a.board.length === 64 && a.board.every(x => x === 0 || ((x & 15) > 0 && x < 64)) ? null : 'bad board byte';
  }),
  // --- search (the rule battery's search class) -----------------------------------------------------
  inv('search.result', 'search', 'L4', 'full', `On every ${SEARCH_EVERY}th ply (index 0 too) where the game goes on, a depth-${SEARCH_DEPTH} search under the neutral linear evaluator does not throw, completes inside its node cap, gives a finite score and a legal move`, (api, p, ctx) => {
    if (p.index % (ctx.searchEvery ?? SEARCH_EVERY) !== 0) return NOT_APPLICABLE;
    if (api.status(p.after, () => ctx.legalAfter) !== 'playing') return NOT_APPLICABLE;
    let r: ReturnType<Api['search']>;
    try {
      r = withEvaluator(api, 'linear', () => { api.resetSearchState(); return api.search(p.after, { maxDepth: SEARCH_DEPTH, nodeBudget: SEARCH_NODES }); });
    } catch (error) { return `search throws: ${error instanceof Error ? error.message : String(error)}`; }
    if (r.incomplete) return `search incomplete after ${r.nodes} nodes`;
    if (!Number.isFinite(r.score)) return `search score ${r.score}`;
    if (!r.move) return 'search gives no move';
    return ctx.legalAfter.some(x => canon(x) === canon(r.move)) ? null : `search plays ${canon(r.move)}, not a legal move`;
  }),
  inv('search.eval-finite', 'search', 'L4', 'full', 'The static evaluation of the position is finite under the linear evaluator (evaluate) and under the residual net (evalBoard, when the bundle holds the net)', (api, p) => {
    const linear = withEvaluator(api, 'linear', () => api.evaluate(p.after));
    if (!Number.isFinite(linear)) return `linear evaluation ${linear}`;
    let residual: number;
    try { residual = withEvaluator(api, 'residual', () => api.evalBoard(p.after.board, p.after.turn)); }
    catch (error) { if (error instanceof Error && /holds no net|wants a/.test(error.message)) return null; throw error; }
    return Number.isFinite(residual) ? null : `residual evaluation ${residual}`;
  }),

  inv('state.lan-unique', 'state', 'L4', 'fast', 'No two legal moves of one position share a LAN (the message names the power tag of each of the two moves, or none)', (api, p, ctx) => {
    const seen = new Map<string, Move>();
    for (const x of ctx.legalAfter) {
      const l = api.toLan(p.after, x), first = seen.get(l);
      if (first) return `LAN ${l} twice (tags ${first.power ?? 'none'}, ${x.power ?? 'none'})`;
      seen.set(l, x);
    }
    return null;
  }),

  // --- the Game class, the transcript and symmetry (the formal fuzzer's families 3, 4, 6, 10 and 12) ---
  inv('term.threefold', 'termination', 'L4', 'fast', 'Game.status of a Game that played the whole line is drawRepetition exactly when status is playing, threefold is on and the position after occurs three times in the line (the rule battery\'s terminal.game-status with history; it needs the line, so a 1-move case does not apply)', (api, p, ctx) => {
    if (!ctx.history || ctx.visits === undefined || ctx.visits < 2) return NOT_APPLICABLE;
    const g = new api.Game(api.CLASSIC_CHESS, ctx.patch);
    g.load(ctx.history.start);
    for (const m of [...ctx.history.moves, p.move]) {
      const x = findLegal(g.legal, m);
      if (!x) return `the line move ${api.toLan(g.pos, m)} is not in Game.legal`;
      g.play(x);
    }
    const st = api.status(p.after, () => ctx.legalAfter);
    const want = st === 'playing' && api.RULES.threefold && ctx.visits >= 3 ? 'drawRepetition' : st;
    return g.status === want ? null : `Game.status ${g.status} at visit ${ctx.visits}, want ${want}`;
  }),
  inv('game.undo-redo', 'determinism', 'L4', 'full', 'A Game loaded at the position before plays the move to the position after; undo restores the position, status, history and repetition counts before; a replay of the move restores those after', (api, p, ctx) => {
    const g = new api.Game(api.CLASSIC_CHESS, ctx.patch);
    g.load(p.before);
    const x = findLegal(g.legal, p.move);
    if (!x) return 'the move is not in Game.legal';
    const snap = () => canon({ pos: g.pos, status: g.status, history: g.history, seen: [...seenOf(g)] });
    const pre = snap();
    g.play(x);
    if (canon(g.pos) !== canon(p.after)) return 'Game.play gives another position than makeMove';
    const post = snap();
    if (!g.undo()) return 'undo refuses the ply';
    if (snap() !== pre) return `undo does not restore ${diffKeys(pre, snap())}`;
    g.play(findLegal(g.legal, p.move) ?? x);
    return snap() === post ? null : `redo does not restore ${diffKeys(post, snap())}`;
  }),
  inv('game.transcript', 'determinism', 'L4', 'full', `On every ${TRANSCRIPT_EVERY}th ply by index: a Game loaded at the position before that plays the move survives the replay code round trip and the text transcript round trip (position, status, history, repetition counts and rules), and each code or text is the same again (not applicable when FEN drops the ply: see EXCLUSIONS; and when the game loaded at the position before has already ended, since a transcript holds no move after the end of its game)`, (api, p, ctx) => {
    if (p.index % TRANSCRIPT_EVERY !== 0) return NOT_APPLICABLE;
    if (api.fromFen(api.toFen(p.before)).ply !== p.before.ply) return NOT_APPLICABLE;
    const g = new api.Game(api.CLASSIC_CHESS, ctx.patch);
    g.load(p.before);
    if (g.status !== 'playing') return NOT_APPLICABLE;
    const x = findLegal(g.legal, p.move);
    if (!x) return 'the move is not in Game.legal';
    g.play(x);
    const state = (h: InstanceType<Api['Game']>) => canon({ pos: h.pos, status: h.status, history: h.history, seen: [...seenOf(h)], rules: h.rules });
    const want = state(g);
    const code = api.encodeReplayCode(g), fromCode = api.replayTranscript(api.decodeReplayCode(code));
    if (state(fromCode) !== want) return `the replay code round trip changes ${diffKeys(want, state(fromCode))}`;
    if (api.encodeReplayCode(fromCode) !== code) return 'the replay code of the replayed game differs';
    const text = api.formatTranscript(g), fromText = api.replayTranscript(api.parseTranscript(text));
    if (state(fromText) !== want) return `the text transcript round trip changes ${diffKeys(want, state(fromText))}`;
    return api.formatTranscript(fromText) === text ? null : 'the text of the replayed game differs';
  }),
  inv('geometry.move-shape', 'state', 'L3', 'fast', 'Every legal ordinary move has the shape of its piece type from the rule text (a knight jumps (1,2), a bishop moves on a diagonal, a rook on a line, a pawn one or two squares forward or one diagonal, a shove and a push go one square); power, drop, swap and castle moves and the lab pieces C V T are not judged (see EXCLUSIONS)', (api, p) => {
    for (const m of p.legalBefore) if (!moveShape(api, p.before, m)) return `${api.toLan(p.before, m)} has no shape of its piece`;
    return null;
  }),
  inv('geometry.file-reflection', 'state', 'L2', 'full', 'Outside classic chess the rules are symmetric under the file reflection a<->h: the reflected position offers the reflected move, and it gives the reflected result (a two-square drop such as Spawn2 names its squares in either order, so only its result counts; skipped under classicChess: see EXCLUSIONS)', (api, p) => {
    if (api.RULES.classicChess) return NOT_APPLICABLE;
    const m = p.move, left = reflectFiles(p.before), wanted = canon(reflectFiles(p.after)), from = m.from ^ 7, to = m.to ^ 7;
    const found = api.legalMoves(left).some(x => x.power === m.power && x.via === m.via && x.captures.length === m.captures.length
      && ((x.from === from && x.to === to) || (!!m.swap && x.from === to && x.to === from) || m.drop2 !== undefined) && canon(api.makeMove(left, x)) === wanted);
    return found ? null : `the reflection of ${api.toLan(p.before, m)} is not legal or gives another result`;
  }),
  inv('symmetry.colour-count', 'state', 'L2', 'full', 'The colour mirror of the position after (ranks reflected, colours swapped, the two sides\' kings, hands, piles and state swapped) offers as many legal moves under the swapped rules (skipped under secondPlayerDoubleFirstTurn: see EXCLUSIONS)', (api, p, ctx) => {
    if (api.RULES.secondPlayerDoubleFirstTurn) return NOT_APPLICABLE;
    const n = flippedRules(api).legalMoves(mirrored(p.after)).length;
    return n === ctx.legalAfter.length ? null : `the colour mirror offers ${n} legal moves, the position ${ctx.legalAfter.length}`;
  }),
];

/** Places where two engine views differ by design. Each one is left out of a check, with its reason. */
export const EXCLUSIONS: Readonly<Record<string, string>> = Object.freeze({
  'key.halfmove-ply-move': 'positionKey leaves out halfmove, ply and move (position-key.ts), as chess does. The formal fuzzer reported this as clock-alias on every transition; it is a design choice. key.fen-fields compares these fields structurally.',
  'key.unlimited-used': 'An unlimited power (uses 0) is not keyed (position-key.ts, Z_USED only when powerUses > 0).',
  'key.last-without-mirror': 'Position.last is keyed only while a Mirror is in a deck (tracksLast).',
  'key.lost-slots': 'Reserve counts of 3 and more share one key slot (position-key.ts lostIndex); the formal fuzzer reported this as stock-alias.',
  'key.from-move-gate': 'The full-move number is not keyed, so two positions on either side of a Rules.fromMove gate share a key; the formal fuzzer reported this as gate-alias.',
  'key.ep-no-capture': 'An en passant square with no legal capture is not keyed (epForKey).',
  'fen.ply': 'FEN has no ply field: fromFen rebuilds it as (fullmove - 1) * 2 + colour (setup.ts). key.fen-fields restores ply before it compares fields; the formal fuzzer reported this as checkpoint-ply. key.fen-legal and key.fen-status use the raw round trip. No rule reads ply: the double first turn reads the full-move number and Position.doubled (FEN token s), so the round trip keeps it. Replays carry ply in Scenario.state.',
  'state.empty-optional-slot': 'marks and last are pairs that may hold an undefined slot by design; the formal fuzzer reported this as empty-optional-slot.',
  'check.pseudo-oracle.capital-rules': 'capitalSanctuary and capitalNoCapture drop captures from move generation, but check detection stays standard (engine.ts genPiece returns in attacks mode first). check.pseudo-oracle does not apply under them; check.attack-oracle still runs.',
  'check.pseudo-oracle.marks': 'Marks bind moves, not attacks: a frozen piece still gives check. The pseudo-move oracle clears marks, haste and free state before it generates.',
  'check.pseudo-oracle.power-moves': 'No power move captures a king (engine.ts Move.power), so the pseudo-move oracle reads ordinary moves only.',
  'turn.double-first-history': 'term.hold reads the rule text: the first of Black\'s two opening moves holds the turn. When that move holds the turn by itself (a Haste, a free mark), it and its follow-up are the two moves, with no third; the check does not judge that design.',
  'board-pair-alias': 'The formal fuzzer compared one fixture against a fixed peer FEN. That check names one fixture, not a law, so it is not ported.',
  'geometry.lab-pieces': 'geometry.move-shape does not judge the lab pieces C, V and T: a design piece moves by its own design rules, which have no fixed shape.',
  'geometry.file-reflection.classic': 'Under classicChess castling and the castle rights are not symmetric under a file reflection (the king starts on e, not d), so geometry.file-reflection does not apply.',
  'symmetry.colour-count.double-first-turn': 'secondPlayerDoubleFirstTurn gives Black, not White, the extra move, so the colour mirror is not a symmetry under it.',
  'game.transcript.fen-ply': 'A Game loaded at a position starts its transcript from the FEN, and FEN has no ply field (fen.ply). Where the FEN gives another ply, game.transcript does not apply.',
  'game.transcript.ended': 'A transcript holds no move after the end of its game (transcript.ts refuses it). Where the Game loaded at the position before has already ended (a composed witness with too little material, for example), game.transcript does not apply.',
  'term.threefold.one-move': 'Threefold repetition needs the game line. term.threefold runs in the walk and in a line replay of the shrinker; a 1-move case gives not applicable, and term.game-status judges one visit.',
});

export interface InvariantTally { checks: number; violations: number; notApplicable: number }

export interface InvariantOutcome { id: string; message: string }

/** Run the registry on one ply. `fast` runs the cheap checks; `full` adds the costly ones. A throw is a violation. */
export function runInvariants(api: Api, ply: Ply, ctx: CheckContext, options: { level: 'fast' | 'full'; tally?: Record<string, InvariantTally> }): InvariantOutcome[] {
  const failed: InvariantOutcome[] = [];
  for (const x of INVARIANTS) {
    if (x.cost === 'full' && options.level !== 'full') continue;
    let r: CheckResult;
    try { r = x.check(api, ply, ctx); } catch (error) { r = `throws: ${error instanceof Error ? error.message : String(error)}`; }
    const t = options.tally ? (options.tally[x.id] ??= { checks: 0, violations: 0, notApplicable: 0 }) : null;
    if (r === NOT_APPLICABLE) { if (t) t.notApplicable++; continue; }
    if (t) t.checks++;
    if (r !== null) { if (t) t.violations++; failed.push({ id: x.id, message: r }); }
  }
  return failed;
}

export const invariantById = (id: string): Invariant | undefined => INVARIANTS.find(x => x.id === id);
