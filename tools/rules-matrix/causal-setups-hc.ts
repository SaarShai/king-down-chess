/**
 * Causal set-ups of the HOOK x CARD family (SPEC 14): deterministic scenario constructors that give a
 * causal witness for each pair of the family the stored witnesses do not cover.
 *
 * Constructors, by mechanism:
 * - `carrier` (co-move): a card that copies or lends an ordinary move (Haste, Rage, RageB, Rally,
 *   Control, Mimic, MirrorB) carries the hook's own move. One demo position per move hook serves the row.
 * - `search`: a seeded generator (`generate`) for every other mechanism (a block, a standing mark, a
 *   piece that a card creates or changes, a restriction hook that rejects a card move). It builds a
 *   board-only start from a seed: both kings, the hook's piece, a few other pieces, the pair's card in
 *   hand, a few rule keys that `setRules` admits. Then a short prefix of legal plies, biased towards
 *   the pair's acts, and one test ply. The seed that found a witness is frozen in `SETUPS`; the
 *   rebuild runs only that seed.
 * - `witness`: a stored witness of the first measurement that the regrade covers (`fromWitness`).
 *
 * A row counts only when `causalVerdict` with the real hook switch covers the pair (the verdict applies
 * the hook's switch limits, `switchUnknown`, itself). Nothing here changes the causal test.
 */
import type { Rules } from '../../src/rules/rules';
import { causalVerdict, fromWitness, MAX_PREFIX, type CausalScenario, type CausalVerdict, type Hit, type HookOffProvider } from './causal';
import { buildScenario } from './causal-probes';
import { cardDetectors } from './detect-cards';
import { HOOK_DETECTORS } from './detect-hooks';
import { HOOKS, pairUniverse } from './factors';
import { pairOfId, readWitnesses } from './witness-store';
import { canon, moveToJson, type Api, type ItemRef, type Move, type MoveJson, type Position } from './types';

export type HcHook = Exclude<(typeof HOOKS)[number], 'nextToKing'>;
export const HC_HOOKS: readonly HcHook[] = HOOKS.filter((h): h is HcHook => h !== 'nextToKing');

/** The 612 pair ids of the family, in `pairUniverse` order. */
export const familyPairs = (api: Pick<Api, 'POWERS_LIST' | 'CARDS_LIST'>): string[] =>
  pairUniverse(api).filter(p => p.kind === 'HxC' && p.items[0].id !== 'nextToKing').map(p => p.id);

// --- Acceptance ---------------------------------------------------------------------------------

export interface Acceptance { ok: boolean; hit?: Hit; reason: string }

/**
 * Is the verdict a witness for the pair? `covered`, with its first counting hit. The hook switch limits
 * (`switchUnknown` of hook-off.ts, 14.3 and 14.8) now act inside `causalVerdict`, on the same paths this
 * builder read (the card, ordinary, attack, sequence for a sequence hit, status when the test ply ends
 * the game): a limited hit does not count there, so this builder no longer repeats that guard.
 */
export function accepted(_api: Api, _sc: CausalScenario, _pair: string, v: CausalVerdict): Acceptance {
  if (!v.covered) return { ok: false, reason: v.unknown ? `unknown: ${v.reasons.find(r => r.startsWith('switch-limit')) ?? 'no decision'}` : 'not covered' };
  return { ok: true, hit: v.hits.find(h => h.counts)!, reason: '' };
}

// --- The carrier template (co-move) ----------------------------------------------------------------

/**
 * One demo position per move hook: White to move, the hook's move `lan` legal and ordinary, kings far
 * apart. `rules` adds the keys the move needs.
 */
export const HOOK_DEMO: Readonly<Partial<Record<HcHook, { fen: string; lan: string; rules?: Partial<Rules> }>>> = {
  promotes: { fen: '7k/1P6/8/8/8/8/8/4K3 w - - 0 1', lan: 'b7-b8=Q' },
  firstDoubleStep: { fen: '7k/8/8/8/8/8/1P6/4K3 w - - 0 1', lan: 'b2-b4' },
  shot: { fen: '7k/7p/8/1p6/8/1A6/8/4K3 w - - 0 1', lan: 'Ab3*b5' }, // the h7 pawn keeps the game open: a lone archer draws
  jumpsFriends: { fen: '7k/8/8/8/8/8/1P6/1L2K3 w - - 0 1', lan: 'Lb1-b3' },
  selfRemove: { fen: '7k/8/8/1n6/8/8/8/1L2K3 w - - 0 1', lan: 'Lb1xb5' },
  swap: { fen: '7k/8/8/8/8/2N5/1M6/4K3 w - - 0 1', lan: 'Mb2<>c3' },
  kingSwap: { fen: '7k/8/8/8/8/8/8/3MK3 w - - 0 1', lan: 'Md1<>e1' },
  chain: { fen: '7k/8/8/1p6/1p6/8/1S6/4K3 w - - 0 1', lan: 'Sb2xb4xb5' },
  shove: { fen: '7k/8/8/8/8/1n6/1O6/4K3 w - - 0 1', lan: 'Ob2>b3-b4' },
  lob: { fen: '7k/8/8/1n6/8/1p6/8/1C2K3 w - - 0 1', lan: 'Cb1*b5' },
  afterCaptureStep: { fen: '7k/8/8/8/8/2n5/8/1V2K3 w - - 0 1', lan: 'Vb1xc3-c4' },
  zoneMode: { fen: '7k/8/8/8/3T4/8/8/4K3 w - - 0 1', lan: 'Td4-d7' },
};

/** The single-letter card suffix of a carrier copy (setup.ts toLan). */
export const CARRIERS = ['Haste', 'Rage', 'RageB', 'Rally', 'Control', 'Mimic', 'MirrorB'] as const;

/**
 * The carrier template: the demo position of `hook`, the card in White's hand (MirrorB with a Haste to
 * copy), and the test ply = the card's copy of the hook move (a lend from a neighbour for Control and
 * Mimic: the hook piece stands beside an own knight that moves). Null when the card offers no such move.
 */
export function carrier(api: Api, hook: HcHook, card: string): CausalScenario | null {
  const demo = HOOK_DEMO[hook];
  if (!demo) return null;
  const hands: Rules['hands'] = [card === 'MirrorB' ? ['MirrorB', 'Haste'] : [card as never], []];
  const rules: Partial<Rules> = { ...(demo.rules ?? {}), hands, kings: [null, null] };
  api.setRules(JSON.parse(JSON.stringify(rules)));
  const pos = api.fromFen(demo.fen);
  const plain = api.legalMoves(pos).find(m => api.toLan(pos, m) === demo.lan);
  if (!plain) throw new Error(`carrier: ${demo.lan} is not legal in ${demo.fen}`);
  const det = cardDetectors(api).find(d => d.item.id === card)!;
  const hookDet = HOOK_DETECTORS[hook];
  for (const m of api.legalMoves(pos)) {
    if (!m.power || m.from !== plain.from || m.to !== plain.to || canon(m.captures) !== canon(plain.captures)) continue;
    const ply = { index: 0, before: pos, move: m, after: api.makeMove(pos, m), legalBefore: [] };
    if (det.direct(api, ply, { mover: 0, rules: api.RULES, patch: {} }) && hookDet.hookMove!(api, pos, m)) {
      return { rules, fen: demo.fen, prefix: [], test: moveToJson(m) };
    }
  }
  return null;
}

// --- The create template (sequence creates-or-changes) ---------------------------------------------

/**
 * One rank-row demo per piece hook for the create template: the hook piece on a1 (`piece`), the
 * other pieces on the a1 rank or off the a-file (`[letter, file, rank]`, White upper case), so the a2
 * and a3 squares stay empty. The hook's move starts on a1.
 */
const CREATE_ROW: Readonly<Partial<Record<HcHook, { piece: string; others: [string, number, number][]; rules?: Partial<Rules> }>>> = {
  shot: { piece: 'A', others: [['n', 2, 0], ['p', 6, 5]] }, // the pawn keeps the game open: a lone archer draws
  jumpsFriends: { piece: 'L', others: [['N', 1, 0]] },
  selfRemove: { piece: 'L', others: [['n', 3, 0]] },
  swap: { piece: 'M', others: [['N', 1, 0]] },
  kingSwap: { piece: 'M', others: [['K', 1, 0]] },
  chain: { piece: 'S', others: [['n', 1, 0], ['n', 2, 0]] },
  shove: { piece: 'O', others: [['n', 1, 0]] },
  lob: { piece: 'C', others: [['n', 1, 0], ['n', 3, 0]] },
  afterCaptureStep: { piece: 'V', others: [['n', 2, 1]] },
};
/** The creators of the template: a pawn's March to the last rank, a Sacrifice of a pawn, a Salvation drop. */
export const CREATORS = ['March', 'Sacrifice', 'Salvation'] as const;

/**
 * The create template: the card makes the hook's piece on a1 (Salvation: a drop on the first rank;
 * Sacrifice: a pawn on a2, the row shifted up one rank; March: a pawn on a6 marches to a8 and promotes,
 * the row mirrored to the eighth rank), Black answers with a king step, and the test ply is the new
 * piece's hook move. Sacrifice and Salvation need a reserve: Black first takes a White piece of the
 * hook's type on h4 with its king (h5); the White king stands on e7 (e2 for March). Null when the card cannot make the piece.
 */
export function create(api: Api, hook: HcHook, card: string): CausalScenario | null {
  const row = CREATE_ROW[hook];
  if (!row) return null;
  const march = card === 'March', sac = card === 'Sacrifice', salv = card === 'Salvation';
  if (!march && !sac && !salv) return null;
  if (march && !api.PROMOTIONS.includes(api.LETTERS.indexOf(row.piece) as never)) return null;
  if (!march && !api.returnable(api.LETTERS.indexOf(row.piece))) return null;
  const board: string[] = Array(64).fill('');
  const at = (f: number, r: number): number => (march ? 7 - r : sac ? r + 1 : r) * 8 + f;
  for (const [l, f, r] of row.others) board[at(f, r)] = l;
  if (!board.some(x => x === 'K')) board[march ? 1 * 8 + 4 : 6 * 8 + 4] = 'K';
  board[march ? 3 * 8 + 7 : 4 * 8 + 7] = 'k';
  if (march) board[5 * 8] = 'P';
  if (sac) board[8] = 'P';
  if (!march) board[3 * 8 + 7] = row.piece;
  const rows: string[] = [];
  for (let r = 7; r >= 0; r--) {
    let s = '', gap = 0;
    for (let f = 0; f < 8; f++) { const ch = board[r * 8 + f]; if (!ch) gap++; else { if (gap) s += gap; gap = 0; s += ch; } }
    if (gap) s += gap;
    rows.push(s);
  }
  const fen = `${rows.join('/')} ${march ? 'w' : 'b'} - - 0 1`;
  const rules: Partial<Rules> = { ...(row.rules ?? {}), hands: [[card as never], []], kings: [null, null], ...(march ? { promotionSet: 'anyNonKing' as const } : {}) };
  api.setRules(JSON.parse(JSON.stringify(rules)));
  let pos = api.fromFen(fen);
  const moves: Move[] = [];
  const play = (m: Move | undefined): boolean => { if (!m) return false; moves.push(m); pos = api.makeMove(pos, m); return true; };
  const t = api.LETTERS.indexOf(row.piece);
  const target = at(0, 0);
  if (!march && !play(api.legalMoves(pos).find(m => m.from === 4 * 8 + 7 && m.captures.includes(3 * 8 + 7)))) return null;
  const made = api.legalMoves(pos).find(m => (march ? m.power === 'march' && m.to === target && m.promo === t
    : sac ? m.power === 'sacrifice' && m.from === target && m.promo === t : m.power === 'salvation' && m.to === target && m.drop === t));
  if (!play(made)) return null;
  if (!play(api.legalMoves(pos).find(m => api.typeOf(pos.board[m.from]) === api.K && !m.captures.length && !m.power))) return null;
  const test = api.legalMoves(pos).find(m => m.from === target && HOOK_DETECTORS[hook].hookMove!(api, pos, m));
  if (!play(test)) return null;
  const json = moves.map(moveToJson);
  return { rules, fen, prefix: json.slice(0, -1), test: json[json.length - 1] };
}

// --- The placed template (sequence: a created piece is the hook move's victim, friend or blocker) --

/** The creators of the placed template: each makes a pawn or a knight on an empty square. */
export const PLACERS = ['Spawn', 'Spawn2', 'SpawnK', 'SpawnK2', 'Salvation', 'Sacrifice', 'March', 'MorphP'] as const;

/**
 * The placed template, a deterministic walk: `idx` picks the square of White's hook piece (idx mod 64)
 * and the side that holds the card (bit 6: 0 Black, 1 White). The card's side creates a piece (a
 * Spawn pawn, a Salvation or Sacrifice knight, a March promotion to a knight, a MorphP knight); then
 * White's hook piece acts on, over or beside it. Kings: White a1, Black h8. A reserve comes from a first
 * capture by a king (Salvation, Sacrifice: a knight of the card's side beside the other king). `k`
 * picks the creation move and `j` the hook move of the test ply. Null when the walk gives no line.
 */
export function placed(api: Api, hook: HcHook, card: string, idx: number, k: number, j: number): CausalScenario | null {
  const hp = HOOK_PIECES[hook].replace('K', '');
  if (!hp) return null;
  const s = idx % 64, white = (idx >> 6 & 1) === 1;
  const board: string[] = Array(64).fill('');
  board[0] = 'K'; board[63] = 'k';
  const reserve = card === 'Salvation' || card === 'Sacrifice';
  // The reserve: the card side's knight beside the other king, taken at ply 0.
  if (reserve) board[white ? 54 : 9] = white ? 'N' : 'n';
  if (card === 'Sacrifice') board[white ? 18 : 42] = white ? 'P' : 'p';
  if (card === 'March') board[white ? 42 : 18] = white ? 'P' : 'p';
  if (card === 'MorphP') board[white ? 19 : 43] = white ? 'P' : 'p';
  if (board[s]) return null;
  board[s] = hp[0];
  const rows: string[] = [];
  for (let r = 7; r >= 0; r--) {
    let t = '', gap = 0;
    for (let f = 0; f < 8; f++) { const ch = board[r * 8 + f]; if (!ch) gap++; else { if (gap) t += gap; gap = 0; t += ch; } }
    if (gap) t += gap;
    rows.push(t);
  }
  const first = reserve ? (white ? 'b' : 'w') : white ? 'w' : 'b';
  const fen = `${rows.join('/')} ${first} - - 0 1`;
  const hands = (white ? [[card], []] : [[], [card]]) as unknown as Rules['hands'];
  const rules: Partial<Rules> = { hands, kings: [null, null], ...(card === 'March' ? { promotionSet: 'anyNonKing' as const } : {}) };
  try { api.setRules(JSON.parse(JSON.stringify(rules))); } catch { return null; }
  let pos: Position;
  try { pos = api.fromFen(fen); } catch { return null; }
  if (api.inCheck(pos, (pos.turn ^ 1) as 0 | 1)) return null;
  const moves: Move[] = [];
  const play = (m: Move | undefined): boolean => { if (!m) return false; moves.push(m); pos = api.makeMove(pos, m); return true; };
  if (reserve && !play(api.legalMoves(pos).find(m => api.typeOf(pos.board[m.from]) === api.K && m.captures.includes(white ? 54 : 9)))) return null;
  const tag = TAG_OF[card];
  const knight = api.LETTERS.indexOf('N');
  const makes = api.legalMoves(pos).filter(m => m.power === tag && (m.promo === undefined || m.promo === knight) && (m.drop === undefined || m.drop === api.P || m.drop === knight));
  if (!play(makes[k])) return null;
  if (white && !play(api.legalMoves(pos).find(m => api.typeOf(pos.board[m.from]) === api.K && !m.captures.length && !m.power))) return null;
  const hookMoves = api.legalMoves(pos).filter(m => m.from === s && HOOK_DETECTORS[hook].hookMove!(api, pos, m));
  if (!play(hookMoves[j])) return null;
  const json = moves.map(moveToJson);
  return { rules, fen, prefix: json.slice(0, -1), test: json[json.length - 1] };
}

// --- The seeded generator ---------------------------------------------------------------------------

/** The piece letters that carry each hook. */
const HOOK_PIECES: Readonly<Record<HcHook, string>> = {
  royal: 'K', promotes: 'P', firstDoubleStep: 'P', shot: 'A', jumpsFriends: 'L', selfRemove: 'L', noKingCapture: 'L',
  immune: 'G', noCapture: 'G', swap: 'M', kingSwap: 'M', chain: 'S', shove: 'O', lob: 'C', afterCaptureStep: 'V', zoneMode: 'T', onePerArmy: 'GS',
};
const POOL = 'PPPNBRQALGMSOCVT';
/** Cards a generator may add beside the pair's card: the copy target of MirrorB, the card Mirror copies. */
const COPY_TARGETS = ['Haste', 'Rage', 'RageB', 'Rally', 'Control', 'Mimic', 'Strike', 'Flight', 'Burn', 'Vault', 'Curse', 'Morph', 'Freeze', 'IceWall', 'Firewall', 'EarthQuake', 'FirewallB', 'SkyLift', 'Spawn', 'MorphP'];

/** Rule keys a generator may vary per hook (values that `setRules` admits). */
const HOOK_RULES: Readonly<Partial<Record<HcHook, Partial<Rules>[]>>> = {
  promotes: [{ promotionSet: 'anyNonKing' }],
  selfRemove: [{ paladinKamikaze: 'always' }],
  noKingCapture: [{ paladinKamikaze: 'never' }],
  jumpsFriends: [{ paladinKamikaze: 'never' }],
  noCapture: [{ guardCaptures: 'pawns' }],
  swap: [{ maesterSwapEnemy: true }, { maesterSwapAny: true }],
  kingSwap: [{ maesterKingSwapAnywhere: true }],
  lob: [{ catapultCapture: 'land' }],
  afterCaptureStep: [{ reaverStep: 'any' }],
};
const CARD_RULES: Readonly<Record<string, Partial<Rules>[]>> = {
  Freeze: [{ markFree: true }, { markTurns: 2 }], IceWall: [{ markFree: true }, { markTurns: 2 }], Firewall: [{ markTurns: 2 }],
  Strike: [{ strikeMode: 'capture' }],
};

export interface GenOptions { maxPrefix?: number }

/** A scenario from seed `seed`: null when the seed gives no valid start. The test ply is candidate `k` of the test position. */
export function generate(api: Api, hook: HcHook, card: string, seed: number, k = 0, opts: GenOptions = {}): CausalScenario | null {
  const rnd = api.mulberry32(seed * 7919 + 17);
  const pick = <X>(xs: readonly X[]): X => xs[Math.floor(rnd() * xs.length)];
  const board: string[] = Array(64).fill('');
  const free = (s: number) => board[s] === '';
  const place = (ch: string, sq: number) => { board[sq] = ch; };
  const near = (a: number, b: number) => Math.max(Math.abs((a & 7) - (b & 7)), Math.abs((a >> 3) - (b >> 3))) <= 1;
  const square = (letter: string, white: boolean, around?: number): number => {
    for (let t = 0; t < 40; t++) {
      let s = around !== undefined && rnd() < 0.7 ? around + pick([-9, -8, -7, -1, 1, 7, 8, 9, -16, 16, -2, 2]) : Math.floor(rnd() * 64);
      if (s < 0 || s > 63 || !free(s)) continue;
      if (around !== undefined && Math.abs((s & 7) - (around & 7)) > 2) continue;
      const r = s >> 3;
      if (letter === 'P' && (r === 0 || r === 7)) continue;
      if (letter === 'P' && hook === 'promotes' && white && rnd() < 0.6) s = (s & 7) + 48;
      if (letter === 'P' && hook === 'promotes' && !white && rnd() < 0.6) s = (s & 7) + 8;
      if (letter === 'P' && hook === 'firstDoubleStep' && rnd() < 0.6) s = (s & 7) + (white ? 8 : 48);
      if (letter === 'T' && hook === 'zoneMode' && rnd() < 0.6) s = pick(api.CAPITAL);
      if (!free(s)) continue;
      return s;
    }
    return -1;
  };
  const wk = Math.floor(rnd() * 64);
  let bk = -1;
  for (let t = 0; t < 40 && bk < 0; t++) { const s = Math.floor(rnd() * 64); if (!near(s, wk)) bk = s; }
  if (bk < 0) return null;
  place('K', wk); place('k', bk);
  const whiteMoves = rnd() < 0.75;
  const mover = whiteMoves ? 'w' : 'b';
  const hp = HOOK_PIECES[hook];
  const centre = (white: boolean) => (white ? wk : bk);
  const put = (letter: string, white: boolean, around?: number) => {
    const s = square(letter, white, around);
    if (s >= 0) place(white ? letter : letter.toLowerCase(), s);
    return s;
  };
  // The hook's piece for the mover, maybe a second one and one for the other side.
  const mine = whiteMoves;
  let anchor = -1;
  for (const l of hp) if (l !== 'K') anchor = put(l, mine, hook === 'kingSwap' ? centre(mine) : undefined);
  if (hp !== 'K' && rnd() < 0.3) put(pick([...hp]), !mine, hook === 'kingSwap' ? centre(!mine) : undefined);
  if (hp !== 'K' && rnd() < 0.2) put(pick([...hp]), mine);
  // Other pieces, clustered around the hook piece half of the time.
  const n = 1 + Math.floor(rnd() * 5);
  for (let i = 0; i < n; i++) {
    const white = rnd() < 0.5;
    put(pick([...POOL]), white, anchor >= 0 && rnd() < 0.5 ? anchor : undefined);
  }
  // Hands and rules.
  const hand: string[] = [card];
  if (card === 'MirrorB') hand.push(pick(COPY_TARGETS));
  const other: string[] = card === 'Mirror' ? [pick(COPY_TARGETS)] : rnd() < 0.25 ? [card === 'MirrorB' ? 'Haste' : card] : [];
  const hands = (whiteMoves ? [hand, other] : [other, hand]) as unknown as Rules['hands'];
  let rules: Partial<Rules> = { hands, kings: [null, null] };
  for (const r of HOOK_RULES[hook] ?? []) if (rnd() < 0.4) rules = { ...rules, ...r };
  for (const r of CARD_RULES[card] ?? []) if (rnd() < 0.3) rules = { ...rules, ...r };
  const rows: string[] = [];
  for (let r = 7; r >= 0; r--) {
    let row = '', gap = 0;
    for (let f = 0; f < 8; f++) { const ch = board[r * 8 + f]; if (!ch) gap++; else { if (gap) row += gap; gap = 0; row += ch; } }
    if (gap) row += gap;
    rows.push(row);
  }
  const fen = `${rows.join('/')} ${mover} - - 0 1`;
  try { api.setRules(JSON.parse(JSON.stringify(rules))); } catch { return null; }
  let pos: Position;
  try { pos = api.fromFen(fen); } catch { return null; }
  if (api.inCheck(pos, (pos.turn ^ 1) as 0 | 1)) return null;
  const cardDet = cardDetectors(api).find(d => d.item.id === card)!;
  const hookDet = HOOK_DETECTORS[hook];
  const acts = (p: Position, m: Move): boolean => {
    const ply = { index: 0, before: p, move: m, after: api.makeMove(p, m), legalBefore: [] };
    return cardDet.direct(api, ply, { mover: p.turn, rules: api.RULES, patch: {} }) || !!hookDet.hookMove?.(api, p, m) || (card === 'Mirror' && !!m.power);
  };
  const maxPrefix = Math.min(opts.maxPrefix ?? 4, MAX_PREFIX);
  const len = Math.floor(rnd() * rnd() * (maxPrefix + 1));
  const prefix: MoveJson[] = [];
  for (let i = 0; i < len; i++) {
    const legal = api.legalMoves(pos);
    if (!legal.length || api.status(pos) !== 'playing') return null;
    const hot = legal.filter(m => acts(pos, m));
    const m = hot.length && rnd() < 0.6 ? pick(hot) : pick(legal);
    prefix.push(moveToJson(m));
    pos = api.makeMove(pos, m);
  }
  const legal = api.legalMoves(pos);
  if (!legal.length) return null;
  const hot = legal.filter(m => acts(pos, m));
  const rest = legal.filter(m => !hot.includes(m));
  const cands = [...hot.slice(0, 6), ...[0, 1].map(() => rest.length ? pick(rest) : undefined).filter((m): m is Move => !!m)];
  if (k >= cands.length) return null;
  return { rules, fen, prefix, test: moveToJson(cands[k]) };
}

/** The number of test candidates `generate` offers for a seed (at most 8). */
export const MAX_CANDIDATES = 8;

/** The cards that set a mark (a Rescue needs an own mark to renew). */
const MARK_CARDS = ['Freeze', 'IceWall', 'Firewall'];

/**
 * The second generator: denser boards, the hook's piece on either side, the card on either side,
 * a draw pile for Growth and GrowthB, a mark card beside Rescue, prefixes up to 5 plies biased
 * towards captures (a reserve for Sacrifice and Salvation) and the pair's acts, up to 10 test
 * candidates. `generate` stays as it is: its frozen seeds must replay.
 */
export function generate2(api: Api, hook: HcHook, card: string, seed: number, k = 0): CausalScenario | null {
  const rnd = api.mulberry32(seed * 104729 + 31);
  const pick = <X>(xs: readonly X[]): X => xs[Math.floor(rnd() * xs.length)];
  const board: string[] = Array(64).fill('');
  const near = (a: number, b: number) => Math.max(Math.abs((a & 7) - (b & 7)), Math.abs((a >> 3) - (b >> 3))) <= 1;
  const square = (letter: string, white: boolean, around?: number): number => {
    for (let t = 0; t < 40; t++) {
      let s = around !== undefined && rnd() < 0.75 ? around + pick([-9, -8, -7, -1, 1, 7, 8, 9, -16, 16, -2, 2, -18, 18, -14, 14]) : Math.floor(rnd() * 64);
      if (s < 0 || s > 63 || board[s]) continue;
      if (around !== undefined && Math.abs((s & 7) - (around & 7)) > 2) continue;
      if (letter === 'P') {
        if (hook === 'promotes' && rnd() < 0.5) s = (s & 7) + (white ? 48 : 8);
        else if (hook === 'firstDoubleStep' && rnd() < 0.6) s = (s & 7) + (white ? 8 : 48);
        if ((s >> 3) === 0 || (s >> 3) === 7 || board[s]) continue;
      }
      if (letter === 'T' && hook === 'zoneMode' && rnd() < 0.6) { s = pick(api.CAPITAL); if (board[s]) continue; }
      return s;
    }
    return -1;
  };
  const wk = Math.floor(rnd() * 64);
  let bk = -1;
  for (let t = 0; t < 40 && bk < 0; t++) { const s = Math.floor(rnd() * 64); if (!near(s, wk)) bk = s; }
  if (bk < 0) return null;
  board[wk] = 'K'; board[bk] = 'k';
  const whiteMoves = rnd() < 0.6;
  const put = (letter: string, white: boolean, around?: number): number => {
    const s = square(letter, white, around);
    if (s >= 0) board[s] = white ? letter : letter.toLowerCase();
    return s;
  };
  const hp = HOOK_PIECES[hook];
  const hookSide = rnd() < 0.65 ? whiteMoves : !whiteMoves;
  let anchor = hookSide ? wk : bk;
  for (const l of hp) if (l !== 'K') anchor = put(l, hookSide, hook === 'kingSwap' ? (hookSide ? wk : bk) : undefined);
  if (hp !== 'K' && rnd() < 0.3) put(pick([...hp]), rnd() < 0.5);
  const n = 2 + Math.floor(rnd() * 7);
  for (let i = 0; i < n; i++) put(pick([...POOL]), rnd() < 0.5, anchor >= 0 && rnd() < 0.6 ? anchor : undefined);
  const hand: string[] = [card];
  if (card === 'MirrorB') hand.push(pick(COPY_TARGETS));
  if (card === 'Rescue') hand.push(pick(MARK_CARDS));
  const cardSide = rnd() < 0.75 ? whiteMoves : !whiteMoves;
  const other: string[] = card === 'Mirror' ? [pick(COPY_TARGETS)] : rnd() < 0.3 ? [pick(COPY_TARGETS)] : [];
  const hands = (cardSide ? [hand, other] : [other, hand]) as unknown as Rules['hands'];
  let rules: Partial<Rules> = { hands, kings: [null, null] };
  if (card === 'Growth' || card === 'GrowthB') {
    const pile = [card, ...[0, 1].map(() => pick(COPY_TARGETS))];
    rules = { ...rules, piles: (cardSide ? [pile, []] : [[], pile]) as unknown as Rules['piles'] };
  }
  if (card === 'Rescue' && rnd() < 0.5) rules = { ...rules, markTurns: 2 };
  for (const r of HOOK_RULES[hook] ?? []) if (rnd() < 0.4) rules = { ...rules, ...r };
  for (const r of CARD_RULES[card] ?? []) if (rnd() < 0.3) rules = { ...rules, ...r };
  const rows: string[] = [];
  for (let r = 7; r >= 0; r--) {
    let row = '', gap = 0;
    for (let f = 0; f < 8; f++) { const ch = board[r * 8 + f]; if (!ch) gap++; else { if (gap) row += gap; gap = 0; row += ch; } }
    if (gap) row += gap;
    rows.push(row);
  }
  const fen = `${rows.join('/')} ${whiteMoves ? 'w' : 'b'} - - 0 1`;
  try { api.setRules(JSON.parse(JSON.stringify(rules))); } catch { return null; }
  let pos: Position;
  try { pos = api.fromFen(fen); } catch { return null; }
  if (api.inCheck(pos, (pos.turn ^ 1) as 0 | 1)) return null;
  const cardDet = cardDetectors(api).find(d => d.item.id === card)!;
  const hookDet = HOOK_DETECTORS[hook];
  const acts = (p: Position, m: Move): boolean => {
    const ply = { index: 0, before: p, move: m, after: api.makeMove(p, m), legalBefore: [] };
    return cardDet.direct(api, ply, { mover: p.turn, rules: api.RULES, patch: {} }) || !!hookDet.hookMove?.(api, p, m);
  };
  const len = Math.floor(rnd() * rnd() * 6);
  const prefix: MoveJson[] = [];
  for (let i = 0; i < len; i++) {
    const legal = api.legalMoves(pos);
    if (!legal.length || api.status(pos) !== 'playing') return null;
    const u = rnd();
    const hot = u < 0.45 ? legal.filter(m => acts(pos, m)) : u < 0.7 ? legal.filter(m => m.captures.length > 0 || (!!m.power && m.power !== TAG_OF[card])) : [];
    const m = hot.length ? pick(hot) : pick(legal);
    prefix.push(moveToJson(m));
    pos = api.makeMove(pos, m);
  }
  const legal = api.legalMoves(pos);
  if (!legal.length) return null;
  const hot = legal.filter(m => acts(pos, m));
  const rest = legal.filter(m => !hot.includes(m));
  const cands = [...hot.slice(0, 7), ...[0, 1, 2].map(() => (rest.length ? pick(rest) : undefined)).filter((m): m is Move => !!m)];
  if (k >= cands.length) return null;
  return { rules, fen, prefix, test: moveToJson(cands[k]) };
}

/** A card's own move tag (Mirror and MirrorB have none). */
const TAG_OF: Readonly<Record<string, string>> = {
  Freeze: 'freeze', IceWall: 'ward', Strike: 'strike', Haste: 'haste', Flight: 'flight', Sacrifice: 'sacrifice', March: 'march', Leap: 'leap',
  Mimic: 'mimic', Vault: 'vault', Curse: 'curse', SkyLift: 'skylift', Salvation: 'salvation', Rage: 'rage', RageB: 'rageb',
  Firewall: 'firewall', FirewallB: 'firewallb', EarthQuake: 'quake', EarthQuakeB: 'quakeb', Burn: 'burn', FireStarter: 'firestarter',
  Control: 'control', Rescue: 'rescue', Growth: 'growth', GrowthB: 'growthb', Rally: 'rally', Morph: 'morph', MorphB: 'morphb',
  Spawn: 'spawn', SpawnK: 'spawnk', Spawn2: 'spawn2', SpawnK2: 'spawnk2', MorphP: 'morphp', MorphS: 'morphs',
};

/** The number of test candidates `generate2` offers for a seed (at most 10). */
export const MAX_CANDIDATES2 = 10;

/** Tags of the hits that a search saw and that did not count (for the unknown list). */
export type SeenTags = Map<string, number>;

/** Search seeds `from` to `to` for a witness of the pair: the first accepted scenario, with its seed and candidate. */
export function search(api: Api, hookOff: HookOffProvider, pair: string, from: number, to: number, opts: GenOptions & { gen?: 1 | 2; seen?: SeenTags } = {}): { seed: number; k: number; sc: CausalScenario; v: CausalVerdict; hit: Hit } | null {
  const [hook, card] = pairOfId(pair).items;
  const gen2 = opts.gen === 2;
  for (let seed = from; seed < to; seed++) {
    for (let k = 0; k < (gen2 ? MAX_CANDIDATES2 : MAX_CANDIDATES); k++) {
      const sc = gen2 ? generate2(api, hook.id as HcHook, card.id, seed, k) : generate(api, hook.id as HcHook, card.id, seed, k, opts);
      if (!sc) break;
      const v = causalVerdict(api, sc, hook, card, { hookOff });
      const a = accepted(api, sc, pair, v);
      if (a.ok) return { seed, k, sc, v, hit: a.hit! };
      if (opts.seen) {
        const tags = new Set(v.hits.flatMap(h => h.counts ? ['switch-limit'] : h.tags.filter(t => t !== 'standing' && t !== 'creates-or-changes')));
        for (const t of tags) opts.seen.set(t, (opts.seen.get(t) ?? 0) + 1);
        if (!v.hits.length) opts.seen.set('no-hit', (opts.seen.get('no-hit') ?? 0) + 1);
      }
    }
  }
  return null;
}

// --- The frozen set-ups and the store ---------------------------------------------------------------

/** One constructor call: a carrier template, a generator seed (with its candidate and options), or a built line. */
export type SetupRef =
  | { pair: string; via: 'witness' }
  | { pair: string; via: 'carrier' }
  | { pair: string; via: 'create' }
  | { pair: string; via: 'placed'; idx: number; k: number; j: number }
  | { pair: string; via: 'search'; seed: number; k: number; maxPrefix?: number }
  | { pair: string; via: 'search2'; seed: number; k: number }
  | { pair: string; via: 'line'; rules: Partial<Rules>; fen: string; lans: string[]; note: string }
  /** A refutation of a claimed-empty pair by the independent refuter review, its scenario as written there. */
  | { pair: string; via: 'refuter'; scenario: CausalScenario };

/**
 * The frozen set-ups: one per covered pair of the family, sorted by pair id. Written by the offline
 * assembly from the template runs and the searches; the test rebuilds the store from them.
 * Repair of the carried byte (2026-12-07): shove x Morph, MorphB and MorphP left (their only counting
 * hit was a created byte the shove carried; no witness, carrier or create line covers them); the five
 * real refutations of the refuter review came in (`via: 'refuter'`).
 */
export const SETUPS: readonly SetupRef[] = [
  // SETUPS-BEGIN
  {pair: "hook:afterCaptureStep|card:Control",via: "witness"},
  {pair: "hook:afterCaptureStep|card:Firewall",via: "witness"},
  {pair: "hook:afterCaptureStep|card:Freeze",via: "search",seed: 214,k: 0},
  {pair: "hook:afterCaptureStep|card:Haste",via: "carrier"},
  {pair: "hook:afterCaptureStep|card:IceWall",via: "search",seed: 282,k: 0},
  {pair: "hook:afterCaptureStep|card:Mirror",via: "search",seed: 2138,k: 0},
  {pair: "hook:afterCaptureStep|card:MirrorB",via: "carrier"},
  {pair: "hook:afterCaptureStep|card:Morph",via: "search",seed: 77,k: 0},
  {pair: "hook:afterCaptureStep|card:MorphB",via: "search",seed: 77,k: 0},
  {pair: "hook:afterCaptureStep|card:Rage",via: "witness"},
  {pair: "hook:afterCaptureStep|card:RageB",via: "witness"},
  {pair: "hook:afterCaptureStep|card:Sacrifice",via: "create"},
  {pair: "hook:afterCaptureStep|card:Salvation",via: "create"},
  {pair: "hook:afterCaptureStep|card:Spawn",via: "search",seed: 181,k: 0},
  {pair: "hook:afterCaptureStep|card:Spawn2",via: "search",seed: 3,k: 0},
  {pair: "hook:afterCaptureStep|card:SpawnK",via: "search",seed: 181,k: 0},
  {pair: "hook:afterCaptureStep|card:SpawnK2",via: "search",seed: 16,k: 0},
  {pair: "hook:chain|card:Control",via: "search",seed: 112,k: 1},
  {pair: "hook:chain|card:Firewall",via: "witness"},
  {pair: "hook:chain|card:Freeze",via: "search",seed: 201,k: 0},
  {pair: "hook:chain|card:Haste",via: "search",seed: 105,k: 5},
  {pair: "hook:chain|card:IceWall",via: "search",seed: 201,k: 0},
  {pair: "hook:chain|card:March",via: "create"},
  {pair: "hook:chain|card:Mirror",via: "line",rules: {hands: [["Mirror"],["Haste"]],kings: [null,null]},fen: "4k3/8/8/8/8/8/8/Snn4K b - - 0 1",lans: ["Ke8-d8!H","--","Sa1xb1xc1!H!Y"],note: "White's Mirror copies Black's Haste and carries the beast's chain capture."},
  {pair: "hook:chain|card:MirrorB",via: "search",seed: 1053,k: 2},
  {pair: "hook:chain|card:Morph",via: "search",seed: 225,k: 0},
  {pair: "hook:chain|card:MorphB",via: "search",seed: 48,k: 0},
  {pair: "hook:chain|card:Rage",via: "witness"},
  {pair: "hook:chain|card:RageB",via: "witness"},
  {pair: "hook:chain|card:Sacrifice",via: "create"},
  {pair: "hook:chain|card:Salvation",via: "create"},
  {pair: "hook:chain|card:Spawn",via: "search",seed: 48,k: 0},
  {pair: "hook:chain|card:Spawn2",via: "search",seed: 0,k: 0},
  {pair: "hook:chain|card:SpawnK",via: "search",seed: 913,k: 0},
  {pair: "hook:chain|card:SpawnK2",via: "search",seed: 101,k: 0},
  {pair: "hook:firstDoubleStep|card:Freeze",via: "witness"},
  {pair: "hook:firstDoubleStep|card:Haste",via: "witness"},
  {pair: "hook:firstDoubleStep|card:Mirror",via: "search",seed: 3207,k: 2},
  {pair: "hook:firstDoubleStep|card:MirrorB",via: "witness"},
  {pair: "hook:firstDoubleStep|card:MorphP",via: "search",seed: 19,k: 0},
  {pair: "hook:firstDoubleStep|card:Rage",via: "witness"},
  {pair: "hook:firstDoubleStep|card:RageB",via: "witness"},
  {pair: "hook:firstDoubleStep|card:Rally",via: "witness"},
  {pair: "hook:firstDoubleStep|card:Sacrifice",via: "search2",seed: 3045,k: 0},
  {pair: "hook:firstDoubleStep|card:Spawn",via: "search",seed: 19,k: 0},
  {pair: "hook:firstDoubleStep|card:Spawn2",via: "search",seed: 19,k: 0},
  {pair: "hook:firstDoubleStep|card:SpawnK",via: "search",seed: 211,k: 0},
  {pair: "hook:firstDoubleStep|card:SpawnK2",via: "search",seed: 108,k: 0},
  {pair: "hook:immune|card:Burn",via: "search",seed: 229,k: 0},
  {pair: "hook:immune|card:Control",via: "search",seed: 3,k: 0},
  {pair: "hook:immune|card:FireStarter",via: "search",seed: 473,k: 0},
  {pair: "hook:immune|card:Haste",via: "search",seed: 42,k: 0},
  {pair: "hook:immune|card:Leap",via: "search",seed: 4911,k: 0},
  {pair: "hook:immune|card:March",via: "line",rules: {hands: [["March"],[]],kings: [null,null],promotionSet: "anyNonKing"},fen: "4r3/7k/1P6/8/8/8/8/K7 w - - 0 1",lans: ["b6-b8=G!M","Kh7-g7"],note: "March promotes to a guard on b8; the rook may take a pawn there, not the guard (rejected only on)."},
  {pair: "hook:immune|card:Mirror",via: "search",seed: 2817,k: 0},
  {pair: "hook:immune|card:MirrorB",via: "search",seed: 753,k: 0},
  {pair: "hook:immune|card:Morph",via: "search",seed: 0,k: 0},
  {pair: "hook:immune|card:MorphB",via: "search",seed: 0,k: 0},
  {pair: "hook:immune|card:Rage",via: "witness"},
  {pair: "hook:immune|card:RageB",via: "witness"},
  {pair: "hook:immune|card:Rally",via: "refuter",scenario: {"rules":{"hands":[["Rally"],[]],"promotionSet":"anyNonKing"},"fen":"1r6/k5P1/8/8/8/8/8/4K3 w - - 0 1","prefix":[{"captures":[],"from":54,"power":"rally","promo":9,"to":62},{"captures":[],"from":62,"pass":true,"to":62}],"test":{"captures":[],"from":48,"to":40}}},
  {pair: "hook:immune|card:Strike",via: "search",seed: 6,k: 0},
  {pair: "hook:immune|card:Vault",via: "witness"},
  {pair: "hook:jumpsFriends|card:Control",via: "witness"},
  {pair: "hook:jumpsFriends|card:Firewall",via: "search",seed: 548,k: 0},
  {pair: "hook:jumpsFriends|card:Freeze",via: "search",seed: 49,k: 0},
  {pair: "hook:jumpsFriends|card:Haste",via: "witness"},
  {pair: "hook:jumpsFriends|card:IceWall",via: "search",seed: 203,k: 0},
  {pair: "hook:jumpsFriends|card:March",via: "create"},
  {pair: "hook:jumpsFriends|card:Mimic",via: "witness"},
  {pair: "hook:jumpsFriends|card:Mirror",via: "search",seed: 1193,k: 0},
  {pair: "hook:jumpsFriends|card:MirrorB",via: "witness"},
  {pair: "hook:jumpsFriends|card:Morph",via: "search",seed: 93,k: 0},
  {pair: "hook:jumpsFriends|card:MorphB",via: "search",seed: 93,k: 0},
  {pair: "hook:jumpsFriends|card:MorphP",via: "search2",seed: 515,k: 0},
  {pair: "hook:jumpsFriends|card:Rage",via: "witness"},
  {pair: "hook:jumpsFriends|card:RageB",via: "witness"},
  {pair: "hook:jumpsFriends|card:Rally",via: "witness"},
  {pair: "hook:jumpsFriends|card:Sacrifice",via: "create"},
  {pair: "hook:jumpsFriends|card:Salvation",via: "create"},
  {pair: "hook:jumpsFriends|card:Spawn",via: "search",seed: 196,k: 0},
  {pair: "hook:jumpsFriends|card:Spawn2",via: "search",seed: 71,k: 0},
  {pair: "hook:jumpsFriends|card:SpawnK",via: "search",seed: 93,k: 0},
  {pair: "hook:jumpsFriends|card:SpawnK2",via: "search",seed: 93,k: 0},
  {pair: "hook:kingSwap|card:Freeze",via: "witness"},
  {pair: "hook:kingSwap|card:Haste",via: "witness"},
  {pair: "hook:kingSwap|card:March",via: "create"},
  {pair: "hook:kingSwap|card:Mirror",via: "search",seed: 1155,k: 2},
  {pair: "hook:kingSwap|card:MirrorB",via: "witness"},
  {pair: "hook:kingSwap|card:Morph",via: "search",seed: 8,k: 0},
  {pair: "hook:kingSwap|card:MorphB",via: "search",seed: 8,k: 0},
  {pair: "hook:kingSwap|card:Rage",via: "witness"},
  {pair: "hook:kingSwap|card:RageB",via: "witness"},
  {pair: "hook:kingSwap|card:Rally",via: "witness"},
  {pair: "hook:kingSwap|card:Sacrifice",via: "create"},
  {pair: "hook:kingSwap|card:Salvation",via: "create"},
  {pair: "hook:lob|card:Control",via: "search",seed: 26,k: 0},
  {pair: "hook:lob|card:Firewall",via: "witness"},
  {pair: "hook:lob|card:Freeze",via: "search",seed: 159,k: 0},
  {pair: "hook:lob|card:Haste",via: "carrier"},
  {pair: "hook:lob|card:IceWall",via: "search",seed: 998,k: 0},
  {pair: "hook:lob|card:Mirror",via: "line",rules: {hands: [["Mirror"],["Haste"]],kings: [null,null]},fen: "4k3/8/8/8/8/8/8/Cn1n3K b - - 0 1",lans: ["Ke8-d8!H","--","Ca1*d1!H!Y"],note: "White's Mirror copies Black's Haste and carries the catapult's lob."},
  {pair: "hook:lob|card:MirrorB",via: "carrier"},
  {pair: "hook:lob|card:Morph",via: "search",seed: 240,k: 0},
  {pair: "hook:lob|card:MorphB",via: "search",seed: 240,k: 0},
  {pair: "hook:lob|card:Rage",via: "witness"},
  {pair: "hook:lob|card:RageB",via: "witness"},
  {pair: "hook:lob|card:Sacrifice",via: "create"},
  {pair: "hook:lob|card:Salvation",via: "create"},
  {pair: "hook:lob|card:Spawn",via: "search",seed: 247,k: 0},
  {pair: "hook:lob|card:Spawn2",via: "search",seed: 1,k: 0},
  {pair: "hook:lob|card:SpawnK",via: "search",seed: 1,k: 0},
  {pair: "hook:lob|card:SpawnK2",via: "search",seed: 249,k: 0},
  {pair: "hook:noCapture|card:Burn",via: "search",seed: 120,k: 0},
  {pair: "hook:noCapture|card:Control",via: "search",seed: 35,k: 0},
  {pair: "hook:noCapture|card:FireStarter",via: "search",seed: 33,k: 0},
  {pair: "hook:noCapture|card:Haste",via: "search",seed: 0,k: 0},
  {pair: "hook:noCapture|card:March",via: "line",rules: {hands: [["March"],[]],kings: [null,null],guardCaptures: "pawns"},fen: "3k4/2g5/1P6/8/8/8/8/K7 w - - 0 1",lans: ["b6-b8=N!M","Kd8-e8"],note: "March promotes to a knight on b8; the guard may take a pawn there, not a knight (rejected only on)."},
  {pair: "hook:noCapture|card:Mirror",via: "search",seed: 225,k: 0},
  {pair: "hook:noCapture|card:MirrorB",via: "search",seed: 16,k: 0},
  {pair: "hook:noCapture|card:Morph",via: "search",seed: 58,k: 0},
  {pair: "hook:noCapture|card:MorphB",via: "search",seed: 58,k: 0},
  {pair: "hook:noCapture|card:MorphP",via: "search",seed: 1747,k: 0},
  {pair: "hook:noCapture|card:Rage",via: "search",seed: 0,k: 0},
  {pair: "hook:noCapture|card:RageB",via: "witness"},
  {pair: "hook:noCapture|card:Rally",via: "refuter",scenario: {"rules":{"hands":[["Rally"],[]],"guardCaptures":"pawns"},"fen":"8/k5Pg/8/8/8/8/8/4K3 w - - 0 1","prefix":[{"captures":[],"from":54,"power":"rally","promo":5,"to":62},{"captures":[],"from":62,"pass":true,"to":62}],"test":{"captures":[],"from":48,"to":40}}},
  {pair: "hook:noCapture|card:Sacrifice",via: "line",rules: {hands: [["Sacrifice"],[]],kings: [null,null],guardCaptures: "pawns"},fen: "8/4K3/8/7k/3g3N/2P5/8/8 b - - 0 1",lans: ["Kh5xh4","!S:c3=N","Kh4-h3"],note: "Sacrifice turns the c3 pawn into a knight; the guard may take a pawn there, not a knight (rejected only on)."},
  {pair: "hook:noCapture|card:Strike",via: "search",seed: 1,k: 0},
  {pair: "hook:noKingCapture|card:Haste",via: "search",seed: 20,k: 0},
  {pair: "hook:noKingCapture|card:Mirror",via: "line",rules: {hands: [["Mirror"],["Haste"]],kings: [null,null],paladinKamikaze: "never"},fen: "4k3/8/8/8/8/8/8/K2L4 b - - 0 1",lans: ["Ke8-d8!H","--","Ka1-b1!H!Y"],note: "Black's Haste puts its king on the paladin's file; with paladin checks on, White's Mirror copy of Haste may take the king (Ld1xd8!H!Y, only off)."},
  {pair: "hook:noKingCapture|card:MirrorB",via: "search",seed: 80,k: 0},
  {pair: "hook:noKingCapture|card:Rage",via: "search",seed: 20,k: 0},
  {pair: "hook:noKingCapture|card:RageB",via: "search",seed: 20,k: 0},
  {pair: "hook:noKingCapture|card:Rally",via: "refuter",scenario: {"rules":{"classicChess":true,"hands":[["Rally"],[]]},"fen":"k3l3/8/8/8/8/8/8/4K2R w K - 0 1","prefix":[],"test":{"captures":[],"castle":{"from":7,"to":5},"from":4,"power":"rally","to":6}}},
  {pair: "hook:onePerArmy|card:Mirror",via: "witness"},
  {pair: "hook:onePerArmy|card:MirrorB",via: "witness"},
  {pair: "hook:onePerArmy|card:Morph",via: "witness"},
  {pair: "hook:onePerArmy|card:MorphB",via: "witness"},
  {pair: "hook:promotes|card:Burn",via: "search",seed: 263,k: 0},
  {pair: "hook:promotes|card:Control",via: "search",seed: 75,k: 0},
  {pair: "hook:promotes|card:Curse",via: "search",seed: 17,k: 0},
  {pair: "hook:promotes|card:EarthQuake",via: "search",seed: 17,k: 0},
  {pair: "hook:promotes|card:EarthQuakeB",via: "search",seed: 17,k: 0},
  {pair: "hook:promotes|card:FireStarter",via: "search",seed: 158,k: 0},
  {pair: "hook:promotes|card:Firewall",via: "witness"},
  {pair: "hook:promotes|card:FirewallB",via: "search",seed: 75,k: 0},
  {pair: "hook:promotes|card:Flight",via: "search",seed: 43,k: 0},
  {pair: "hook:promotes|card:Freeze",via: "witness"},
  {pair: "hook:promotes|card:Haste",via: "witness"},
  {pair: "hook:promotes|card:IceWall",via: "search",seed: 5374,k: 0},
  {pair: "hook:promotes|card:Leap",via: "search",seed: 94,k: 0},
  {pair: "hook:promotes|card:March",via: "witness"},
  {pair: "hook:promotes|card:Mimic",via: "search",seed: 24,k: 0},
  {pair: "hook:promotes|card:Mirror",via: "search",seed: 94,k: 0},
  {pair: "hook:promotes|card:MirrorB",via: "witness"},
  {pair: "hook:promotes|card:Morph",via: "search",seed: 26,k: 0},
  {pair: "hook:promotes|card:MorphB",via: "search",seed: 24,k: 0},
  {pair: "hook:promotes|card:MorphP",via: "search",seed: 24,k: 0},
  {pair: "hook:promotes|card:MorphS",via: "search",seed: 24,k: 0},
  {pair: "hook:promotes|card:Rage",via: "witness"},
  {pair: "hook:promotes|card:RageB",via: "witness"},
  {pair: "hook:promotes|card:Rally",via: "witness"},
  {pair: "hook:promotes|card:Sacrifice",via: "search",seed: 275,k: 0},
  {pair: "hook:promotes|card:Salvation",via: "search",seed: 459,k: 0},
  {pair: "hook:promotes|card:SkyLift",via: "search",seed: 24,k: 0},
  {pair: "hook:promotes|card:Spawn",via: "refuter",scenario: {"rules":{"hands":[[],["Spawn"]],"kings":[{"king":"Mud","power":"March"},null],"marchUses":0},"fen":"7k/8/2P5/8/8/8/8/K7 b - - 0 1","prefix":[{"captures":[],"drop":1,"from":50,"power":"spawn","to":50}],"test":{"captures":[],"from":0,"to":8}}},
  {pair: "hook:promotes|card:Spawn2",via: "refuter",scenario: {"rules":{"hands":[[],["Spawn2"]],"kings":[{"king":"Mud","power":"March"},null],"marchUses":0},"fen":"7k/8/2P5/8/8/8/8/K7 b - - 0 1","prefix":[{"captures":[],"drop":1,"drop2":51,"from":50,"power":"spawn2","to":50}],"test":{"captures":[],"from":0,"to":8}}},
  {pair: "hook:promotes|card:SpawnK",via: "search",seed: 94,k: 0},
  {pair: "hook:promotes|card:SpawnK2",via: "search",seed: 94,k: 0},
  {pair: "hook:promotes|card:Strike",via: "search",seed: 231,k: 0},
  {pair: "hook:promotes|card:Vault",via: "search",seed: 43,k: 0},
  {pair: "hook:royal|card:Burn",via: "search",seed: 745,k: 0},
  {pair: "hook:royal|card:Control",via: "search",seed: 360,k: 0},
  {pair: "hook:royal|card:Curse",via: "witness"},
  {pair: "hook:royal|card:EarthQuake",via: "witness"},
  {pair: "hook:royal|card:EarthQuakeB",via: "witness"},
  {pair: "hook:royal|card:FireStarter",via: "search",seed: 66,k: 0},
  {pair: "hook:royal|card:Firewall",via: "search",seed: 9,k: 0},
  {pair: "hook:royal|card:FirewallB",via: "search",seed: 16,k: 0},
  {pair: "hook:royal|card:Flight",via: "witness"},
  {pair: "hook:royal|card:Freeze",via: "search",seed: 9,k: 0},
  {pair: "hook:royal|card:Growth",via: "search2",seed: 2,k: 0},
  {pair: "hook:royal|card:GrowthB",via: "search2",seed: 2,k: 0},
  {pair: "hook:royal|card:Haste",via: "search",seed: 13,k: 0},
  {pair: "hook:royal|card:IceWall",via: "search",seed: 9,k: 0},
  {pair: "hook:royal|card:Leap",via: "search",seed: 978,k: 0},
  {pair: "hook:royal|card:March",via: "search",seed: 94,k: 0},
  {pair: "hook:royal|card:Mimic",via: "search",seed: 66,k: 0},
  {pair: "hook:royal|card:Mirror",via: "search",seed: 126,k: 0},
  {pair: "hook:royal|card:MirrorB",via: "witness"},
  {pair: "hook:royal|card:Morph",via: "search",seed: 9,k: 0},
  {pair: "hook:royal|card:MorphB",via: "search",seed: 9,k: 0},
  {pair: "hook:royal|card:MorphP",via: "search",seed: 16,k: 0},
  {pair: "hook:royal|card:MorphS",via: "search",seed: 32,k: 0},
  {pair: "hook:royal|card:Rage",via: "search",seed: 13,k: 0},
  {pair: "hook:royal|card:RageB",via: "search",seed: 13,k: 0},
  {pair: "hook:royal|card:Rally",via: "witness"},
  {pair: "hook:royal|card:Rescue",via: "search2",seed: 19,k: 0},
  {pair: "hook:royal|card:Sacrifice",via: "search",seed: 409,k: 0},
  {pair: "hook:royal|card:Salvation",via: "search",seed: 409,k: 0},
  {pair: "hook:royal|card:SkyLift",via: "search",seed: 32,k: 0},
  {pair: "hook:royal|card:Spawn",via: "search",seed: 9,k: 0},
  {pair: "hook:royal|card:Spawn2",via: "search",seed: 9,k: 0},
  {pair: "hook:royal|card:SpawnK",via: "search",seed: 9,k: 0},
  {pair: "hook:royal|card:SpawnK2",via: "search",seed: 9,k: 0},
  {pair: "hook:royal|card:Strike",via: "search",seed: 9,k: 0},
  {pair: "hook:royal|card:Vault",via: "witness"},
  {pair: "hook:selfRemove|card:Control",via: "search",seed: 235,k: 1},
  {pair: "hook:selfRemove|card:Firewall",via: "witness"},
  {pair: "hook:selfRemove|card:Freeze",via: "search",seed: 48,k: 0},
  {pair: "hook:selfRemove|card:Haste",via: "search",seed: 0,k: 0},
  {pair: "hook:selfRemove|card:IceWall",via: "search",seed: 61,k: 0},
  {pair: "hook:selfRemove|card:March",via: "create"},
  {pair: "hook:selfRemove|card:Mirror",via: "search",seed: 954,k: 0},
  {pair: "hook:selfRemove|card:MirrorB",via: "search",seed: 6,k: 0},
  {pair: "hook:selfRemove|card:Morph",via: "search",seed: 58,k: 0},
  {pair: "hook:selfRemove|card:MorphB",via: "search",seed: 58,k: 0},
  {pair: "hook:selfRemove|card:MorphP",via: "search",seed: 1730,k: 0},
  {pair: "hook:selfRemove|card:Rage",via: "witness"},
  {pair: "hook:selfRemove|card:RageB",via: "witness"},
  {pair: "hook:selfRemove|card:Rally",via: "search2",seed: 810,k: 0},
  {pair: "hook:selfRemove|card:Sacrifice",via: "create"},
  {pair: "hook:selfRemove|card:Salvation",via: "create"},
  {pair: "hook:selfRemove|card:Spawn",via: "search",seed: 45,k: 0},
  {pair: "hook:selfRemove|card:Spawn2",via: "search",seed: 3,k: 0},
  {pair: "hook:selfRemove|card:SpawnK",via: "search",seed: 6,k: 0},
  {pair: "hook:selfRemove|card:SpawnK2",via: "search",seed: 6,k: 0},
  {pair: "hook:selfRemove|card:Strike",via: "witness"},
  {pair: "hook:shot|card:Control",via: "witness"},
  {pair: "hook:shot|card:Firewall",via: "witness"},
  {pair: "hook:shot|card:Freeze",via: "search",seed: 395,k: 0},
  {pair: "hook:shot|card:Haste",via: "carrier"},
  {pair: "hook:shot|card:IceWall",via: "search",seed: 73,k: 0},
  {pair: "hook:shot|card:March",via: "create"},
  {pair: "hook:shot|card:Mirror",via: "search",seed: 2704,k: 5},
  {pair: "hook:shot|card:MirrorB",via: "carrier"},
  {pair: "hook:shot|card:Morph",via: "search",seed: 94,k: 0},
  {pair: "hook:shot|card:MorphB",via: "search",seed: 94,k: 0},
  {pair: "hook:shot|card:Rage",via: "carrier"},
  {pair: "hook:shot|card:RageB",via: "witness"},
  {pair: "hook:shot|card:Sacrifice",via: "create"},
  {pair: "hook:shot|card:Salvation",via: "create"},
  {pair: "hook:shot|card:Spawn",via: "search",seed: 36,k: 0},
  {pair: "hook:shot|card:Spawn2",via: "search",seed: 36,k: 0},
  {pair: "hook:shot|card:SpawnK",via: "search",seed: 319,k: 0},
  {pair: "hook:shot|card:SpawnK2",via: "search",seed: 234,k: 0},
  {pair: "hook:shove|card:Freeze",via: "search",seed: 73,k: 0},
  {pair: "hook:shove|card:Haste",via: "witness"},
  {pair: "hook:shove|card:March",via: "placed",idx: 1,k: 0,j: 0},
  {pair: "hook:shove|card:Mirror",via: "search",seed: 2704,k: 5},
  {pair: "hook:shove|card:MirrorB",via: "witness"},
  {pair: "hook:shove|card:Rage",via: "witness"},
  {pair: "hook:shove|card:RageB",via: "witness"},
  {pair: "hook:shove|card:Rally",via: "witness"},
  {pair: "hook:shove|card:Sacrifice",via: "create"},
  {pair: "hook:shove|card:Salvation",via: "create"},
  {pair: "hook:shove|card:Spawn",via: "search",seed: 229,k: 0},
  {pair: "hook:shove|card:Spawn2",via: "search",seed: 0,k: 0},
  {pair: "hook:shove|card:SpawnK",via: "search",seed: 267,k: 0},
  {pair: "hook:shove|card:SpawnK2",via: "search",seed: 94,k: 0},
  {pair: "hook:swap|card:Freeze",via: "witness"},
  {pair: "hook:swap|card:Haste",via: "witness"},
  {pair: "hook:swap|card:March",via: "create"},
  {pair: "hook:swap|card:Mirror",via: "search",seed: 1162,k: 2},
  {pair: "hook:swap|card:MirrorB",via: "witness"},
  {pair: "hook:swap|card:Morph",via: "search",seed: 10,k: 0},
  {pair: "hook:swap|card:MorphB",via: "search",seed: 10,k: 0},
  {pair: "hook:swap|card:MorphP",via: "search",seed: 158,k: 0},
  {pair: "hook:swap|card:Rage",via: "witness"},
  {pair: "hook:swap|card:RageB",via: "witness"},
  {pair: "hook:swap|card:Rally",via: "witness"},
  {pair: "hook:swap|card:Sacrifice",via: "create"},
  {pair: "hook:swap|card:Salvation",via: "create"},
  {pair: "hook:swap|card:Spawn",via: "search",seed: 68,k: 0},
  {pair: "hook:swap|card:Spawn2",via: "search",seed: 68,k: 0},
  {pair: "hook:swap|card:SpawnK",via: "search",seed: 68,k: 0},
  {pair: "hook:swap|card:SpawnK2",via: "search",seed: 68,k: 0},
  {pair: "hook:zoneMode|card:Control",via: "search",seed: 42,k: 0},
  {pair: "hook:zoneMode|card:Firewall",via: "search",seed: 179,k: 0},
  {pair: "hook:zoneMode|card:Freeze",via: "witness"},
  {pair: "hook:zoneMode|card:Haste",via: "witness"},
  {pair: "hook:zoneMode|card:IceWall",via: "search",seed: 156,k: 0},
  {pair: "hook:zoneMode|card:Mimic",via: "search",seed: 42,k: 0},
  {pair: "hook:zoneMode|card:Mirror",via: "search",seed: 3112,k: 1},
  {pair: "hook:zoneMode|card:MirrorB",via: "witness"},
  {pair: "hook:zoneMode|card:Morph",via: "search",seed: 179,k: 0},
  {pair: "hook:zoneMode|card:MorphB",via: "search",seed: 229,k: 0},
  {pair: "hook:zoneMode|card:Rage",via: "witness"},
  {pair: "hook:zoneMode|card:RageB",via: "witness"},
  {pair: "hook:zoneMode|card:Rally",via: "witness"},
  {pair: "hook:zoneMode|card:Sacrifice",via: "line",rules: {hands: [["Sacrifice"],[]],kings: [null,null]},fen: "8/4K3/8/7k/3P3T/8/8/8 b - - 0 1",lans: ["Kh5xh4","!S:d4=T","Kh4-h3","Td4-d8"],note: "Black takes the templar; Sacrifice brings it back on the capital square d4; it moves as a queen."},
  {pair: "hook:zoneMode|card:Salvation",via: "line",rules: {hands: [["Salvation"],[]],kings: [null,null]},fen: "8/4K3/6N1/7k/3T4/8/8/8 b - - 0 1",lans: ["Kh5xg6","N@d1!R","Kg6-h5","Td4-d7"],note: "The knight that Salvation drops on d1 blocks the templar's queen move d4-d1 (legal only with the drop put back)."},
  {pair: "hook:zoneMode|card:Spawn",via: "search",seed: 292,k: 0},
  {pair: "hook:zoneMode|card:Spawn2",via: "search",seed: 108,k: 0},
  {pair: "hook:zoneMode|card:SpawnK",via: "search",seed: 154,k: 0},
  {pair: "hook:zoneMode|card:SpawnK2",via: "search",seed: 154,k: 0},
  // SETUPS-END
];

let WITNESS_BY_PAIR: Map<string, CausalScenario> | undefined;

/** The scenario of a set-up. */
export function construct(api: Api, s: SetupRef): CausalScenario {
  const [hook, card] = pairOfId(s.pair).items.map(i => i.id);
  if (s.via === 'witness') {
    WITNESS_BY_PAIR ??= new Map(readWitnesses().map(w => [w.pair, fromWitness(w.scenario, w.plyIndex)]));
    const sc = WITNESS_BY_PAIR.get(s.pair);
    if (!sc) throw new Error(`witness: no stored witness for ${s.pair}`);
    return sc;
  }
  if (s.via === 'carrier') {
    const sc = carrier(api, hook as HcHook, card);
    if (!sc) throw new Error(`carrier: no copy for ${s.pair}`);
    return sc;
  }
  if (s.via === 'create') {
    const sc = create(api, hook as HcHook, card);
    if (!sc) throw new Error(`create: no line for ${s.pair}`);
    return sc;
  }
  if (s.via === 'placed') {
    const sc = placed(api, hook as HcHook, card, s.idx, s.k, s.j);
    if (!sc) throw new Error(`placed: ${s.idx}/${s.k}/${s.j} gives no line for ${s.pair}`);
    return sc;
  }
  if (s.via === 'search') {
    const sc = generate(api, hook as HcHook, card, s.seed, s.k, s.maxPrefix !== undefined ? { maxPrefix: s.maxPrefix } : {});
    if (!sc) throw new Error(`search: seed ${s.seed} gives no scenario for ${s.pair}`);
    return sc;
  }
  if (s.via === 'search2') {
    const sc = generate2(api, hook as HcHook, card, s.seed, s.k);
    if (!sc) throw new Error(`search2: seed ${s.seed} gives no scenario for ${s.pair}`);
    return sc;
  }
  if (s.via === 'refuter') return JSON.parse(JSON.stringify(s.scenario)) as CausalScenario;
  return buildScenario(api, s.rules, s.fen, s.lans);
}

export interface StoreRow { pair: string; scenario: CausalScenario; class: string; direction: string; tags: string[]; source: string }
export interface Store { family: 'HxC'; rows: StoreRow[] }

/** Rebuild the store: one row per set-up, each re-verified by `causalVerdict` and `accepted`; a failing row throws. */
export function buildStore(api: Api, hookOff: HookOffProvider, setups: readonly SetupRef[] = SETUPS): Store {
  const rows: StoreRow[] = [];
  for (const s of setups) {
    const sc = construct(api, s), items = pairOfId(s.pair).items as [ItemRef, ItemRef];
    const v = causalVerdict(api, sc, items[0], items[1], { hookOff });
    const a = accepted(api, sc, s.pair, v);
    if (!a.ok) throw new Error(`${s.pair} (${s.via}): ${a.reason}`);
    const source = s.via === 'search' ? `search:${s.seed}:${s.k}${s.maxPrefix !== undefined ? `:p${s.maxPrefix}` : ''}` : s.via === 'search2' ? `search2:${s.seed}:${s.k}` : s.via === 'placed' ? `placed:${s.idx}:${s.k}:${s.j}` : s.via;
    rows.push({ pair: s.pair, scenario: JSON.parse(canon(sc)) as CausalScenario, class: a.hit!.class, direction: a.hit!.direction, tags: a.hit!.tags, source });
  }
  rows.sort((a, b) => (a.pair < b.pair ? -1 : a.pair > b.pair ? 1 : 0));
  for (let i = 1; i < rows.length; i++) if (rows[i].pair === rows[i - 1].pair) throw new Error(`two rows for ${rows[i].pair}`);
  return { family: 'HxC', rows };
}

/** The store as file text (stable: canonical keys, one row per line). */
export const storeText = (s: Store): string =>
  `{"family":"HxC","rows":[\n${s.rows.map(r => canon(r)).join(',\n')}\n]}\n`;
