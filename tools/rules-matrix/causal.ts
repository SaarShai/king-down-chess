/**
 * The causal test core of the second measurement (SPEC section 14, draft 2).
 *
 * The first measurement stays as it is: this module imports `normalForm`, `sameResult` and `touched`
 * (active.ts), the detectors and their off switches, the standing effects of detect-cards.ts and the
 * hook switch of hook-off.ts. It changes none of them.
 *
 * A verdict asks one question per pair: does one item cause the other's act? Three classes answer yes.
 * - `co-move` (14.5): both items act in the executed test move, each at move level (`actsAtMoveLevel`).
 *   Control: in each item's off world the move loses that item's act; a mismatch is a detector or
 *   switch defect and gives `unknown`.
 * - `intercept` (14.5): with X off at the test position, Y's act changes (`compare`).
 * - `sequence` (14.5): X acts at exactly one prefix ply and writes state S; at the test position with
 *   S put back to its value before X's ply, Y's act changes as in `intercept`.
 *
 * Every change is a hit. A hit that fails a limit of 14.5 keeps its class and its tags and does not
 * count (`BLOCKING`). The verdict is covered when one hit counts, the start is not seeded and the
 * scenario is valid.
 *
 * A hook's off switch is injected (`HookOffProvider`); `realHookOff()` gives the real one from
 * hook-off.ts. A world's rules are set right before each evaluation in it, and the home patch is
 * restored in a `finally` (one `RULES` per bundle).
 */
import type { PowerName, Rules } from '../../src/rules/rules';
import { normalForm, sameResult, touched } from './active';
import { cardDetectors, fullRules, playedCard, standingEffects, type StandingEffect } from './detect-cards';
import { HOOK_DETECTORS, SETUP_ONLY_HOOKS, withRules } from './detect-hooks';
import { POWER_DETECTORS, POWER_TAG, alwaysOn } from './detect-powers';
import { HOOKS, itemId } from './factors';
import { hookOffWorld, switchUnknown } from './hook-off';
import {
  canon, findLegal, scenarioStart,
  type Api, type Color, type Detector, type ItemRef, type Move, type MoveJson, type Ply, type Position, type Scenario, type ScenarioState,
} from './types';

// --- Types ------------------------------------------------------------------------------------------

/** One causal scenario (14.2): a rule patch, a start, 0 to 6 prefix plies and the test ply. */
export interface CausalScenario {
  rules: Partial<Rules>;
  fen: string;
  state?: ScenarioState;
  prefix: MoveJson[];
  test: MoveJson;
}

export type CausalClass = 'co-move' | 'intercept' | 'sequence';
export type SequenceTag = 'creates-or-changes' | 'relocates';

/**
 * The limit tags of 14.5 and 14.3. A hit with one of them does not count:
 * - `own-tag`: X itself acts in the changed move (an unplayed co-move);
 * - `twin`: the other world has a legal move with the same from, to, captures and board flags;
 * - `via-royal`: the move is pseudo-legal in both worlds and only its legality differs (king safety);
 *   it blocks only when no item of the pair is `hook:royal`;
 * - `third-card`: the standing effect that X's switch clears also carries a third item's act;
 * - `position-level`: the result differs only outside the squares and fields the move writes;
 * - `tempo`: the change comes only from a move-right token (free move, Haste follow-up) put back or removed;
 * - `availability`: removing a card empties the hand, so king power moves appear (14.4: availability is no act);
 * - `king-swap`: X is `swap` and the change lies only in a king swap (14.3: swap off also removes king swaps);
 * - `relocates`: a sequence whose S only moves or removes existing pieces;
 * - `control-defect`: a co-move whose off world keeps an item's act (reported as `unknown`);
 * - `switch-limit`: a hook of the pair has a switch limit (hook-off.ts `switchUnknown`) on a path the hit
 *   touches; the hit does not count and, with no other counting hit, the verdict is `unknown` (14.8).
 * Informative tags that never block: `standing` (X acted at a prefix ply), `creates-or-changes`, and
 * `via-royal` on a pair that holds royal.
 */
export const BLOCKING: ReadonlySet<string> = new Set([
  'own-tag', 'twin', 'via-royal', 'third-card', 'position-level', 'tempo', 'availability', 'king-swap', 'relocates', 'control-defect', 'switch-limit',
]);

/** One change that a class found. `counts` is false when a limit tag blocks it. */
export interface Hit {
  class: CausalClass;
  /** `both` for a co-move; `X -> Y` (item ids) for an intercept or a sequence. */
  direction: string;
  /** The deciding test: co-move, executed-illegal, act-lost, result-differs, only-on, only-off, rejected-on, rejected-off. */
  path: string;
  /** The deciding move (LAN in the world that holds it). */
  lan: string;
  tags: string[];
  counts: boolean;
  subTag?: SequenceTag;
  /** Sequence only: the prefix ply where X acts. */
  xPly?: number;
  /** Disclosure facts (never a tag, never a limit): the causal command's sub-counts read them. */
  facts?: HitFacts;
}

/**
 * Facts about a hit's deciding move, for disclosure only (they change no bucket):
 * - `diff`: for `result-differs`, what differs between the two results after the normal form
 *   (`sq<n>` for a board square, else the field name);
 * - `takesKing`: the deciding move captures a king in the position of the world that holds it;
 * - `inHome`: the deciding move is legal in the real line's world (else it exists only in the other world);
 * - `hitsCreated`: sequence only: the deciding move captures, swaps with, shoves or pushes a piece of S
 *   (a created square that still holds X's byte at the test position).
 */
export interface HitFacts { diff?: string[]; takesKing: boolean; inHome: boolean; hitsCreated?: boolean }

export interface CausalVerdict {
  /** A hit counts, the start is not seeded and the scenario is valid. */
  covered: boolean;
  /** The class of the first counting hit, else of the first hit (a blocked hit keeps its class). */
  class: CausalClass | null;
  direction: string | null;
  /** The tags of the counting hit; with no counting hit, the union of the tags of every hit. */
  tags: string[];
  subTag?: SequenceTag;
  seeded: boolean;
  /** No hit counts and the test could not decide: no hook switch, a refused rule patch, or a co-move control defect. */
  unknown: boolean;
  reasons: string[];
  hits: Hit[];
  /** Co-move control mismatches (detector or switch defects), each one named. */
  defects: string[];
}

/** A hook's off world: a bundle (the same one or a mutated one) and rule keys laid over the patch. */
export interface HookOffWorld { api: Api; rules?: Partial<Rules> }
/** The injected hook switch (hook-off.ts gives the real one): null when the hook has no switch. */
export type HookOffProvider = (hook: string) => HookOffWorld | null;

export interface CausalOptions {
  hookOff?: HookOffProvider;
  /** Run the sequence class (default true). The single-ply test sets false. */
  sequence?: boolean;
}

/** The longest prefix that 14.2 admits. */
export const MAX_PREFIX = 6;

/**
 * The restriction hooks (14.4). They never act in an executed move. They act when they reject a
 * pseudo-legal move: as X through the hook off world, as Y through the change of their rejection set.
 */
export const RESTRICTION_HOOKS: readonly string[] = ['royal', 'noKingCapture', 'immune', 'noCapture', 'onePerArmy'];

/** The causal scenario of a stored witness: the moves up to the witness ply; that ply is the test. */
export function fromWitness(s: Pick<Scenario, 'rules' | 'fen' | 'state' | 'moves'>, plyIndex: number): CausalScenario {
  return { rules: s.rules, fen: s.fen, ...(s.state ? { state: s.state } : {}), prefix: s.moves.slice(0, plyIndex), test: s.moves[plyIndex] };
}

// --- Seeded start (14.2) ----------------------------------------------------------------------------

export interface SeededStart {
  /** A field of the 14.2 list is set: then the witness is reported `seeded` and is not covered. */
  seeded: boolean;
  /** The 14.2 fields that are set: mark, drawn, free, haste, last, ep, used, spent-piece, lost. */
  fields: string[];
  /** Other start fields, reported apart: waiting, castle, ply. */
  extra: string[];
}

/**
 * Does the start hold state that only play creates (14.2)? FEN field 7 carries `m` (a mark), `d` (drawn
 * cards), `f` (a free move), `h` (a haste or rage token), `y` (the last-card token), `u` (spent uses)
 * and `l` (the reserve); the board letters `H` and `U` carry the SPENT bit of a piece; FEN field 4 is
 * the en passant square. `g` (waiting guards), castling rights and a `state.ply` that differs from
 * the FEN are listed in `extra`.
 */
export function seededStart(api: Api, start: Position | string, state?: ScenarioState): SeededStart {
  const pos = typeof start === 'string' ? api.fromFen(start) : start;
  const fields: string[] = [], extra: string[] = [];
  if (pos.marks && (pos.marks[0] || pos.marks[1])) fields.push('mark');
  if (pos.drawn && (pos.drawn[0] || pos.drawn[1])) fields.push('drawn');
  if (pos.free) fields.push('free');
  if (pos.haste !== undefined || pos.rage !== undefined) fields.push('haste');
  if (pos.last && (pos.last[0] || pos.last[1])) fields.push('last');
  if (pos.ep !== undefined) fields.push('ep');
  if (pos.used && (pos.used[0] || pos.used[1])) fields.push('used');
  if (pos.board.some(p => p !== 0 && (p & api.SPENT) !== 0)) fields.push('spent-piece');
  if (pos.lost && pos.lost.some(n => n > 0)) fields.push('lost');
  if (pos.waiting && (pos.waiting[0] || pos.waiting[1])) extra.push('waiting');
  if (pos.castle) extra.push('castle');
  if (state?.ply !== undefined && state.ply !== pos.ply) extra.push('ply');
  return { seeded: fields.length > 0, fields, extra };
}

// --- Detectors and worlds -------------------------------------------------------------------------

const CARD_DETECTORS = new WeakMap<Api, Map<string, Detector>>();

/** The detector of an item (stable per bundle). */
export function detectorOf(api: Api, item: ItemRef): Detector {
  if (item.factor === 'hook') return HOOK_DETECTORS[item.id as keyof typeof HOOK_DETECTORS];
  if (item.factor === 'power') return POWER_DETECTORS[item.id as PowerName];
  if (item.factor === 'card') {
    let byId = CARD_DETECTORS.get(api);
    if (!byId) CARD_DETECTORS.set(api, byId = new Map(cardDetectors(api).map(d => [d.item.id, d])));
    const d = byId.get(item.id);
    if (d) return d;
  }
  throw new Error(`causal: no detector for ${itemId(item)}`);
}

/** A synchronous provider from an async loader: every hook's world is loaded once, before the first verdict. */
export async function preloadedHookOff(load: (hook: string) => Promise<HookOffWorld | null>, hooks: readonly string[]): Promise<HookOffProvider> {
  const worlds = new Map<string, HookOffWorld | null>(await Promise.all(hooks.map(async h => [h, await load(h)] as const)));
  return hook => worlds.get(hook) ?? null;
}

/** The real hook switch of hook-off.ts, every world loaded once (about 1.5 s cold). */
export function realHookOff(): Promise<HookOffProvider> {
  return preloadedHookOff(h => hookOffWorld(h as (typeof HOOKS)[number]), HOOKS);
}

/** Memoise a provider per hook: a mutated bundle is built once, never per verdict. */
export function memoHookOff(provider: HookOffProvider): HookOffProvider {
  const memo = new Map<string, HookOffWorld | null>();
  return hook => { if (!memo.has(hook)) memo.set(hook, provider(hook)); return memo.get(hook)!; };
}

const clone = <X>(x: X): X => JSON.parse(JSON.stringify(x)) as X;

/** A world at a position: a bundle, the rules to set and the position. */
export interface WorldAt { api: Api; rules: Partial<Rules>; pos: Position }

/** Run `fn` with the rules of `w` in force; always restore `home` afterwards. A refused patch returns its message. */
function inWorld<X>(w: Pick<WorldAt, 'api' | 'rules'>, home: Pick<WorldAt, 'api' | 'rules'>, fn: () => X): { value?: X; refused?: string } {
  try {
    try { w.api.setRules(clone(w.rules)); } catch (e) { return { refused: e instanceof Error ? e.message : String(e) }; }
    return { value: fn() };
  } finally {
    home.api.setRules(clone(home.rules));
  }
}

/** A ply that was not played: the after position from `makeMove` of the world in force. */
const virtualPly = (api: Api, before: Position, move: Move, legalBefore: Move[] = []): Ply =>
  ({ index: -1, before, move, after: api.makeMove(before, move), legalBefore });

/** Multiset difference by canonical object: the moves of `a` that `b` lacks. */
function minus(a: readonly Move[], b: readonly Move[]): Move[] {
  const n = new Map<string, number>();
  for (const m of b) { const k = canon(m); n.set(k, (n.get(k) ?? 0) + 1); }
  const out: Move[] = [];
  for (const m of a) { const k = canon(m), left = n.get(k) ?? 0; if (left > 0) n.set(k, left - 1); else out.push(m); }
  return out;
}

const keySet = (ms: readonly Move[]): Set<string> => new Set(ms.map(m => canon(m)));

// --- Acts at move level (14.4) -------------------------------------------------------------------

/**
 * How an item acts in a move (14.4, 14.5 limit 3): `act` (the move carries the item's behaviour),
 * `via-royal` (the item changes only the legality of a move that is pseudo-legal in both worlds, so the
 * change passes through the king-safety filter), or false (no act).
 */
export type ActKind = false | 'act' | 'via-royal';

/**
 * An always-on power acts in the move: without the power the move is not pseudo-legal, or its result
 * differs after the normal form. When the move stays pseudo-legal with the same result and only its
 * legality differs, the power reaches the move through king safety only: `via-royal`.
 */
function alwaysOnAct(api: Api, ply: Ply, power: PowerName): ActKind {
  const kings = api.RULES.kings;
  const sides = ([0, 1] as Color[]).filter(c => kings[c]?.power === power);
  if (!sides.length) return false;
  const off = [sides.includes(0) ? null : kings[0], sides.includes(1) ? null : kings[1]] as Rules['kings'];
  return withRules(api, { kings: off }, (): ActKind => {
    const twin = findLegal(api.legalMoves(ply.before), ply.move);
    if (twin) return sameResult(api.makeMove(ply.before, twin), ply.after) ? false : 'act';
    const pseudo = findLegal(api.pseudoMoves(ply.before), ply.move);
    return pseudo && sameResult(api.makeMove(ply.before, pseudo), ply.after) ? 'via-royal' : 'act';
  });
}

/**
 * The item acts in the executed move of `ply` itself (14.4). The rules of the world that holds the
 * move must be in force. Per factor:
 * - card: the move carries the card's tag (no `via`), or `via` names Mirror or MirrorB, and the mover
 *   holds an unplayed copy as the engine counts it (the card detector's `direct`);
 * - tagged power: the move carries the power's tag, no `via`, the mover's side has no hand and its king
 *   holds the power;
 * - always-on power: with the power removed from the kings, the same move is not legal, or its result
 *   differs after the normal form;
 * - hook: the hook's move-level test `hookMove(before, move)`. A restriction hook and the set-up-only
 *   hook never act in a move.
 */
export function actsAtMoveLevel(api: Api, ply: Ply, d: Detector): boolean {
  return actKind(api, ply, d) !== false;
}

/**
 * `actsAtMoveLevel` with the kind of the act. Only an always-on power can act `via-royal`: every other
 * item acts through a tag or a hook move, which the king-safety filter does not make.
 */
export function actKind(api: Api, ply: Ply, d: Detector): ActKind {
  const { factor, id } = d.item;
  if (factor === 'hook') {
    if (RESTRICTION_HOOKS.includes(id) || (SETUP_ONLY_HOOKS as readonly string[]).includes(id)) return false;
    return d.hookMove?.(api, ply.before, ply.move) ? 'act' : false;
  }
  const ctx = { mover: ply.before.turn, rules: api.RULES, patch: {} };
  if (factor === 'card') return d.direct(api, ply, ctx) ? 'act' : false;
  if (factor === 'power') {
    const p = id as PowerName;
    if (POWER_TAG[p] && !alwaysOn(api, p)) return d.direct(api, ply, ctx) ? 'act' : false;
    return alwaysOnAct(api, ply, p);
  }
  return false;
}

/** The move plays a card that is no item of the pair, and the mover's side holds a hand under `rules`. */
function thirdCardMove(api: Api, rules: Partial<Rules>, pos: Position, m: Move, pairCards: ReadonlySet<string>): boolean {
  const c = playedCard(api, m);
  return c !== '' && !pairCards.has(c) && fullRules(api, rules).hands[pos.turn].length > 0;
}

/** Y's own act: Y acts at move level, and the move plays no card outside the pair (14.4). */
function ownAct(api: Api, rules: Partial<Rules>, ply: Ply, y: Detector, pairCards: ReadonlySet<string>): ActKind {
  return thirdCardMove(api, rules, ply.before, ply.move, pairCards) ? false : actKind(api, ply, y);
}

/** The via-royal tag of an act that passes only through king safety (14.5 limit 3). */
const viaTag = (k: ActKind): string[] => (k === 'via-royal' ? ['via-royal'] : []);

/** What the limits need to know about the pair. */
export interface PairCtx { cards: Set<string>; royal: boolean }
export const pairCtx = (items: readonly ItemRef[]): PairCtx => ({
  cards: new Set(items.filter(i => i.factor === 'card').map(i => i.id)),
  royal: items.some(i => i.factor === 'hook' && i.id === 'royal'),
});

const isRestriction = (d: Detector): boolean => d.item.factor === 'hook' && RESTRICTION_HOOKS.includes(d.item.id);

// --- co-move (14.5) ---------------------------------------------------------------------------------

export interface ClassResult { hit: boolean; reasons: string[]; unknown?: string; tags?: string[] }

/**
 * Both items act at move level in the executed move of `ply` (the patch is in force). An item that acts
 * only through king safety (`via-royal`) gives the hit the tag `via-royal` (14.5 limit 3 holds for every class).
 */
export function coMove(api: Api, ply: Ply, a: Detector, b: Detector, patch: Partial<Rules>): ClassResult {
  const cards = pairCtx([a.item, b.item]).cards;
  if (thirdCardMove(api, patch, ply.before, ply.move, cards)) return { hit: false, reasons: ['co-move: the move plays a third card'] };
  const ka = actKind(api, ply, a), kb = actKind(api, ply, b), xa = ka !== false, xb = kb !== false;
  if (xa && xb) {
    const tags = [...new Set([...viaTag(ka), ...viaTag(kb)])];
    return { hit: true, tags, reasons: [`co-move: both items act in the executed move${tags.length ? ` (${[ka === 'via-royal' ? itemId(a.item) : '', kb === 'via-royal' ? itemId(b.item) : ''].filter(Boolean).join(', ')} only through king safety: via-royal)` : ''}`] };
  }
  return { hit: false, reasons: [`co-move: ${xa ? '' : itemId(a.item) + ' does not act in the move'}${!xa && !xb ? '; ' : ''}${xb ? '' : itemId(b.item) + ' does not act in the move'}`] };
}

/** The off world of an item at `pos`: the injected hook world, or the first measurement's switch. */
function offWorldAt(api: Api, d: Detector, patch: Partial<Rules>, pos: Position, hookOff?: HookOffProvider): { world?: WorldAt & { same?: (p: Position) => Position }; unknown?: string; none?: string } {
  if (d.item.factor === 'hook') {
    const w = hookOff?.(d.item.id) ?? null;
    if (!w) return { unknown: `no hook switch for ${d.item.id}` };
    return { world: { api: w.api, rules: { ...patch, ...(w.rules ?? {}) }, pos } };
  }
  const off = d.off?.(api, patch, pos) ?? null;
  if (!off) return { none: `${itemId(d.item)} has nothing to switch off at this position` };
  return { world: { api, rules: off.rules, pos: off.pos, same: off.same ?? (p => d.off!(api, patch, p)?.pos ?? p) } };
}

/**
 * Co-move control (14.5): in each item's off world the executed move must lose that item's act: it is
 * not legal there, or it is legal and the item does not act in it (judged with the off world's rules).
 * Each mismatch is returned as a defect.
 */
export function coMoveControl(api: Api, ply: Ply, items: readonly Detector[], patch: Partial<Rules>, hookOff?: HookOffProvider): string[] {
  const defects: string[] = [], home = { api, rules: patch };
  for (const d of items) {
    const o = offWorldAt(api, d, patch, ply.before, hookOff);
    if (!o.world) { defects.push(`co-move control: ${itemId(d.item)} has no off world here (${o.unknown ?? o.none})`); continue; }
    const w = o.world;
    const r = inWorld(w, home, () => {
      const twin = findLegal(w.api.legalMoves(w.pos), ply.move);
      return !twin ? false : actsAtMoveLevel(w.api, virtualPly(w.api, w.pos, twin), d);
    });
    if (r.refused !== undefined) defects.push(`co-move control: the off rules of ${itemId(d.item)} are refused: ${r.refused}`);
    else if (r.value) defects.push(`co-move control: with ${itemId(d.item)} off the move ${api.toLan(ply.before, ply.move)} is legal and ${itemId(d.item)} still acts in it`);
  }
  return defects;
}

// --- The comparison core (intercept and sequence) ---------------------------------------------------

/** The position fields that a result comparison reads (board apart; ply, move and halfmove are bookkeeping). */
const FIELDS: readonly (keyof Position)[] = ['turn', 'used', 'marks', 'free', 'haste', 'rage', 'last', 'drawn', 'lost', 'waiting', 'castle', 'ep'];

/** The squares a move writes: what `touched` reads, plus every landing square. */
export function footprint(m: Move): Set<number> {
  const out = new Set<number>([...touched(m), m.to]);
  if (m.shove) out.add(m.shove.to);
  if (m.castle) out.add(m.castle.to);
  for (const p of m.pushes ?? []) out.add(p.to);
  return out;
}

/**
 * Does the result difference lie in the move's own act? Yes when a differing board square is in the
 * move's footprint, or a differing field is one the move writes (it changes from before to after in
 * either world). Else the difference is position-level.
 */
export function differsInAct(m: Move, before: Position, after: Position, offBefore: Position, offAfter: Position, onAfterNF: Position): { inAct: boolean; outside: string[] } {
  const a = onAfterNF, b = normalForm(offAfter), fp = footprint(m), outside: string[] = [];
  let inAct = false;
  for (let s = 0; s < 64; s++) if (a.board[s] !== b.board[s]) { if (fp.has(s)) inAct = true; else outside.push(`sq${s}`); }
  const nb = normalForm(before), na = normalForm(after), ob = normalForm(offBefore);
  for (const k of FIELDS) {
    if (canon(a[k]) === canon(b[k])) continue;
    const writes = canon(nb[k]) !== canon(na[k]) || canon(ob[k]) !== canon(b[k]);
    if (writes) inAct = true; else outside.push(String(k));
  }
  return { inAct, outside };
}

/** The board shape of a move: from, to, captures and the board flags (14.5 limit 2, `twin`). */
export const boardShape = (m: Move): string => canon({
  from: m.from, to: m.to, captures: [...m.captures].sort((a, b) => a - b), swap: !!m.swap, selfRemove: !!m.selfRemove,
  shove: m.shove ?? null, castle: m.castle ?? null, pushes: m.pushes ?? null, drop: m.drop ?? null, drop2: m.drop2 ?? null, promo: m.promo ?? null, pass: !!m.pass,
});

/** The tag shape of a move (the pilot's own-tag key): an off-world move of the same shape is X's act with X's part stripped. */
const tagShape = (m: Move): string => canon({ from: m.from, to: m.to, captures: m.captures, power: m.power, via: m.via, drop: m.drop });

/** A maester swap with the mover's own king (14.3: `swap` off also removes it). */
const isKingSwap = (api: Api, pos: Position, m: Move): boolean =>
  !!m.swap && pos.board[m.to] !== 0 && api.typeOf(pos.board[m.to]) === api.K && api.colorOf(pos.board[m.to]) === pos.turn;

/** A comparison candidate before it becomes a hit (`move` and `inHome` feed the disclosure facts). */
interface Cand { path: string; lan: string; tags: string[]; move?: Move; inHome?: boolean; diff?: string[] }

/** The disclosure facts of a candidate (`HitFacts` without `hitsCreated`). */
function candFacts(api: Api, k: Cand, home: Position, alt: Position): HitFacts | undefined {
  if (!k.move) return undefined;
  const board = (k.inHome ? home : alt).board;
  const takesKing = k.move.captures.some(s => board[s] !== 0 && api.typeOf(board[s]) === api.K);
  return { ...(k.diff ? { diff: k.diff } : {}), takesKing, inHome: !!k.inHome };
}

/** What differs between two results after the normal form: `sq<n>` per board square, else the field name. */
function resultDiff(a: Position, b: Position): string[] {
  const A = normalForm(a), B = normalForm(b), out: string[] = [];
  for (let s = 0; s < 64; s++) if (A.board[s] !== B.board[s]) out.push(`sq${s}`);
  for (const k of FIELDS) if (canon(A[k]) !== canon(B[k])) out.push(String(k));
  return out;
}

/** The alternative world of a comparison: X off (intercept) or S put back (sequence). */
interface AltWorld extends WorldAt {
  /** The same change applied to the result of the executed move (the commutation of the first measurement). */
  same?: (p: Position) => Position;
}

interface CompareCtx {
  x: Detector;
  y: Detector;
  pair: PairCtx;
  hookOff?: HookOffProvider;
  /** X is the `swap` hook: a change in a king swap is tagged `king-swap`. */
  xIsSwap: boolean;
}

/**
 * Every change of Y's act between the real world at the test ply and `alt` (14.5 intercept). The real
 * patch must be in force. Candidates:
 * 1. the executed move is Y's own act and X does not act in it, and in `alt` it is not legal, or it is
 *    legal and Y no longer acts in it, or its result differs (inside the act; outside is `position-level`);
 * 2. an unplayed move legal only in the real world is Y's own act there;
 * 3. an unplayed move legal only in `alt` is Y's own act there;
 * 4. Y a restriction hook: a move that is pseudo-legal in both worlds (legal with Y off in both) is
 *    rejected by Y in one world only.
 * A move in which X acts is `own-tag`. The legality limits `twin`, `via-royal` and `king-swap` are tagged per move.
 */
function compare(api: Api, patch: Partial<Rules>, ply: Ply, alt: AltWorld, c: CompareCtx): { cands: Cand[]; unknown?: string; refused?: string } {
  const home: WorldAt = { api, rules: patch, pos: ply.before };
  const { x, y, pair } = c;
  const before = ply.before;
  const r = inWorld(alt, home, () => {
    const legal = alt.api.legalMoves(alt.pos), pseudo = alt.api.pseudoMoves(alt.pos);
    const twin = findLegal(legal, ply.move);
    return { legal, pseudo, twin, afterRaw: twin ? alt.api.makeMove(alt.pos, twin) : undefined };
  });
  if (r.refused !== undefined) return { cands: [], refused: r.refused };
  const A = r.value!;
  const legalHome = ply.legalBefore, pseudoAlt = keySet(A.pseudo);
  const pseudoHomeMoves = api.pseudoMoves(before);
  const shapesHome = new Set(legalHome.map(boardShape)), shapesAlt = new Set(A.legal.map(boardShape));
  // The twin limit compares on the pseudo-legal moves too (14.5 limit 2): a twin whose other-world copy is
  // illegal only by king safety is still a twin (tagged twin and via-royal). The copy must be another move
  // object (another tag). When the move itself is pseudo-legal in both worlds, limit 3 already tags it
  // via-royal and decides it (it counts for a royal pair); then the hidden copy adds nothing.
  const shapeKeys = (ms: readonly Move[]): Map<string, Set<string>> => {
    const out = new Map<string, Set<string>>();
    for (const m of ms) { const s = boardShape(m); if (!out.has(s)) out.set(s, new Set()); out.get(s)!.add(canon(m)); }
    return out;
  };
  const pseudoShapesHome = shapeKeys(pseudoHomeMoves), pseudoShapesAlt = shapeKeys(A.pseudo);
  const hiddenTwin = (m: Move, other: Map<string, Set<string>>): boolean => {
    const keys = other.get(boardShape(m)), k = canon(m);
    return !!keys && [...keys].some(x => x !== k);
  };
  const onlyOn = minus(legalHome, A.legal), onlyOff = minus(A.legal, legalHome);
  const cands: Cand[] = [];
  const lanHome = (m: Move): string => api.toLan(before, m);
  const pseudoHome = keySet(pseudoHomeMoves);
  const lanAlt = (m: Move): string => inWorld(alt, home, () => alt.api.toLan(alt.pos, m)).value ?? '?';

  /** The legality limits of a move that is legal in one world only (`inHome`: legal in the real world). */
  const legalityTags = (m: Move, inHome: boolean): string[] => {
    const t: string[] = [];
    const k = canon(m), bothPseudo = pseudoHome.has(k) && pseudoAlt.has(k);
    if ((inHome ? shapesAlt : shapesHome).has(boardShape(m))) t.push('twin');
    else if (!bothPseudo && hiddenTwin(m, inHome ? pseudoShapesAlt : pseudoShapesHome)) t.push('twin', 'via-royal');
    if (bothPseudo) t.push('via-royal');
    if (c.xIsSwap && isKingSwap(api, inHome ? before : alt.pos, m)) t.push('king-swap');
    return t;
  };

  // X's act among the changed moves, kept by its tag shape (an off-world move of the same shape is X's act stripped).
  const xActHome = (m: Move): boolean => canon(m) === canon(ply.move) ? actsAtMoveLevel(api, ply, x) : actsAtMoveLevel(api, virtualPly(api, before, m), x);
  const xShapes = new Set<string>();
  if (xActHome(ply.move)) xShapes.add(tagShape(ply.move));
  for (const m of onlyOn) if (canon(m) !== canon(ply.move) && xActHome(m)) xShapes.add(tagShape(m));

  // 1. The executed move.
  const yHomeKind = isRestriction(y) ? false : ownAct(api, patch, ply, y, pair.cards);
  if (yHomeKind) {
    const lan = lanHome(ply.move), yVia = viaTag(yHomeKind);
    if (xActHome(ply.move)) cands.push({ path: 'executed', lan, tags: ['own-tag', ...(c.xIsSwap && isKingSwap(api, before, ply.move) ? ['king-swap'] : []), ...yVia], move: ply.move, inHome: true });
    else if (!A.twin) cands.push({ path: 'executed-illegal', lan, tags: [...legalityTags(ply.move, true), ...yVia], move: ply.move, inHome: true });
    else {
      const lost = inWorld(alt, home, () => !ownAct(alt.api, alt.rules, virtualPly(alt.api, alt.pos, A.twin!), y, pair.cards)).value;
      if (lost) cands.push({ path: 'act-lost', lan, tags: [...(c.xIsSwap && isKingSwap(api, before, ply.move) ? ['king-swap'] : []), ...yVia], move: ply.move, inHome: true });
      else if (A.afterRaw) {
        const onAfterNF = normalForm(alt.same ? alt.same(ply.after) : ply.after);
        if (!sameResult(A.afterRaw, onAfterNF)) {
          const d = differsInAct(ply.move, before, ply.after, alt.pos, A.afterRaw, onAfterNF);
          cands.push({ path: 'result-differs', lan, tags: [...(d.inAct ? [] : ['position-level']), ...yVia], move: ply.move, inHome: true, diff: resultDiff(onAfterNF, A.afterRaw) });
        }
      }
    }
  }
  // 2. Unplayed moves legal only in the real world.
  if (!isRestriction(y)) for (const m of onlyOn) {
    if (canon(m) === canon(ply.move)) continue;
    const yk = ownAct(api, patch, virtualPly(api, before, m), y, pair.cards);
    if (!yk) continue;
    cands.push({ path: 'only-on', lan: lanHome(m), tags: [...new Set([...(xShapes.has(tagShape(m)) ? ['own-tag'] : []), ...legalityTags(m, true), ...viaTag(yk)])], move: m, inHome: true });
  }
  // 3. Unplayed moves legal only in the alternative world.
  if (!isRestriction(y) && onlyOff.length) {
    const emptied = x.item.factor === 'card' && fullRules(api, patch).hands[before.turn].length > 0 && fullRules(api, alt.rules).hands[before.turn].length === 0;
    const found = inWorld(alt, home, () => {
      const out: { m: Move; own: boolean; yk: ActKind }[] = [];
      for (const m of onlyOff) {
        const v = virtualPly(alt.api, alt.pos, m);
        const yk = ownAct(alt.api, alt.rules, v, y, pair.cards);
        if (!yk) continue;
        out.push({ m, own: xShapes.has(tagShape(m)) || actsAtMoveLevel(alt.api, v, x), yk });
      }
      return out;
    }).value ?? [];
    for (const { m, own, yk } of found) {
      const tags = [...new Set([...(own ? ['own-tag'] : []), ...legalityTags(m, false), ...viaTag(yk)])];
      if (emptied && y.item.factor === 'power') tags.push('availability');
      cands.push({ path: 'only-off', lan: lanAlt(m), tags, move: m, inHome: false });
    }
  }
  // 4. Y a restriction hook: its rejection of a pseudo-legal move changes.
  if (isRestriction(y)) {
    const yw = c.hookOff?.(y.item.id) ?? null;
    if (!yw) return { cands, unknown: `no hook switch for ${y.item.id}` };
    const yHome: WorldAt = { api: yw.api, rules: { ...patch, ...(yw.rules ?? {}) }, pos: before };
    const yAlt: WorldAt = { api: yw.api, rules: { ...alt.rules, ...(yw.rules ?? {}) }, pos: alt.pos };
    const lh = inWorld(yHome, home, () => yw.api.legalMoves(before));
    const la = inWorld(yAlt, home, () => yw.api.legalMoves(alt.pos));
    if (lh.refused !== undefined || la.refused !== undefined) return { cands, refused: lh.refused ?? la.refused };
    const yLegalHome = keySet(lh.value!), yLegalAlt = keySet(la.value!);
    const legalHomeK = keySet(legalHome), legalAltK = keySet(A.legal);
    const rejHome = minus(lh.value!, legalHome), rejAlt = minus(la.value!, A.legal);
    const tagsOf = (m: Move): string[] => {
      if (thirdCardMove(api, patch, before, m, pair.cards)) return ['third-card-move'];
      if (xActHome(m)) return ['own-tag'];
      const k = canon(m), t: string[] = [];
      // A rejection of royal is the king-safety filter itself: tagged, and it counts because the pair holds royal.
      if (pseudoHome.has(k) && pseudoAlt.has(k)) t.push('via-royal');
      return t;
    };
    for (const m of rejHome) {
      const k = canon(m);
      if (yLegalAlt.has(k) && legalAltK.has(k)) { const t = tagsOf(m); if (!t.includes('third-card-move')) cands.push({ path: 'rejected-on', lan: lanHome(m), tags: t, move: m, inHome: false }); }
    }
    for (const m of rejAlt) {
      const k = canon(m);
      if (yLegalHome.has(k) && legalHomeK.has(k)) { const t = tagsOf(m); if (!t.includes('third-card-move')) cands.push({ path: 'rejected-off', lan: lanHome(m), tags: t, move: m, inHome: true }); }
    }
  }
  return { cands };
}

/** Is a candidate blocked for this pair? `via-royal` blocks only a pair without royal. */
function blocked(tags: readonly string[], pair: PairCtx): boolean {
  return tags.some(t => BLOCKING.has(t) && !(t === 'via-royal' && pair.royal));
}

// --- intercept (14.5) -------------------------------------------------------------------------------

/** The move-right tokens (14.5 limit 6): never part of a standing effect or of S. */
const TEMPO_FIELDS = ['free', 'haste', 'rage', 'turn'] as const;

/** `p` with the move-right tokens of `ref`. */
function keepTempo(p: Position, ref: Position): Position {
  const out = { ...p } as Record<string, unknown>;
  for (const k of TEMPO_FIELDS) { if (ref[k] === undefined) delete out[k]; else out[k] = ref[k]; }
  return out as unknown as Position;
}

const tempoDiffers = (a: Position, b: Position): boolean => TEMPO_FIELDS.some(k => canon(a[k]) !== canon(b[k]));

/** The base card of the standing effects that the switch clears: `before` holds them, `off` does not. */
function clearedEffects(api: Api, patch: Partial<Rules>, before: Position, off: Position): StandingEffect[] {
  const r = fullRules(api, patch);
  const key = (e: StandingEffect): string => `${e.kind}:${e.side}`;
  const left = new Set(standingEffects(r, off).map(key));
  return standingEffects(r, before).filter(e => !left.has(key(e)) && e.kind !== 'hold' && e.kind !== 'free');
}

export interface InterceptResult { hits: Hit[]; reasons: string[]; unknown?: string }

/**
 * The intercept class, direction X -> Y, at the test ply (the patch is in force). The off world of a
 * card or power keeps the move-right tokens (`keepTempo`); a change found only in the raw off world is
 * tagged `tempo`. When X acted at a prefix ply, every hit carries `standing`; when the standing effect
 * that the switch clears has a base card outside the pair (a mark that Freeze set and Rescue renewed, a
 * Freeze copied by MirrorB), every hit carries `third-card`.
 */
export function interceptCausal(api: Api, plies: readonly Ply[], x: Detector, y: Detector, patch: Partial<Rules>, pair: PairCtx, hookOff?: HookOffProvider): InterceptResult {
  const ply = plies[plies.length - 1];
  const dir = `${itemId(x.item)} -> ${itemId(y.item)}`;
  if (isRestriction(x) && isRestriction(y)) return { hits: [], reasons: [`intercept ${dir}: two restriction hooks`] };
  const o = offWorldAt(api, x, patch, ply.before, hookOff);
  if (o.unknown) return { hits: [], unknown: o.unknown, reasons: [`intercept ${dir}: unknown: ${o.unknown}`] };
  if (!o.world) return { hits: [], reasons: [`intercept ${dir}: ${o.none}`] };
  const raw = o.world;
  const ctx: CompareCtx = { x, y, pair, hookOff, xIsSwap: x.item.factor === 'hook' && x.item.id === 'swap' };
  const reasons: string[] = [];
  let unknown: string | undefined;
  const run = (alt: AltWorld): Cand[] => {
    const r = compare(api, patch, ply, alt, ctx);
    if (r.refused !== undefined) unknown = `the off rules are refused: ${r.refused}`;
    if (r.unknown) unknown = r.unknown;
    return r.cands;
  };
  let cands: Cand[];
  if (x.item.factor !== 'hook' && tempoDiffers(raw.pos, ply.before)) {
    const sameRaw = raw.same;
    const kept: AltWorld = { ...raw, pos: keepTempo(raw.pos, ply.before), same: p => keepTempo(sameRaw ? sameRaw(p) : p, p) };
    cands = run(kept);
    const seen = new Set(cands.map(k => `${k.path}|${k.lan}`));
    for (const k of run(raw)) if (!seen.has(`${k.path}|${k.lan}`)) cands.push({ ...k, tags: [...k.tags, 'tempo'] });
  } else cands = run(raw);

  // standing and third-card.
  const prefix = plies.slice(0, -1);
  const acted = prefix.filter(p => actsAtMoveLevel(api, p, x)).map(p => p.index);
  const extra: string[] = [];
  if (acted.length) {
    extra.push('standing');
    if (x.item.factor === 'card') {
      const third = clearedEffects(api, patch, ply.before, raw.pos).filter(e => !pair.cards.has(e.card) && !(e.kind === 'draw' && (x.item.id === 'Growth' || x.item.id === 'GrowthB')));
      if (third.length) {
        extra.push('third-card');
        reasons.push(`intercept ${dir}: third-card: the cleared ${third.map(e => `${e.kind} of side ${e.side}`).join(', ')} carries ${[...new Set(third.map(e => e.card))].join(', ')}`);
      }
    }
    reasons.push(`intercept ${dir}: standing: X acted at prefix ply ${acted.join(', ')}`);
  }
  const hits: Hit[] = cands.map(k => {
    const tags = [...new Set([...k.tags, ...extra])];
    const facts = candFacts(api, k, ply.before, raw.pos);
    return { class: 'intercept', direction: dir, path: k.path, lan: k.lan, tags, counts: !blocked(tags, pair), ...(facts ? { facts } : {}) };
  });
  for (const h of hits) reasons.push(`intercept ${dir}: ${h.path} ${h.lan}${h.tags.length ? ` [${h.tags.join(', ')}]` : ''}${h.counts ? '' : ' (blocked)'}`);
  if (unknown) reasons.push(`intercept ${dir}: unknown: ${unknown}`);
  if (!hits.length && !unknown) reasons.push(`intercept ${dir}: no move of Y's act changes`);
  return { hits, reasons, ...(unknown ? { unknown } : {}) };
}

// --- sequence (14.5) --------------------------------------------------------------------------------

/** The real line of a scenario, or the index of the first ply that is not legal. Rules must be in force. */
function replay(api: Api, start: Position, moves: readonly MoveJson[]): { plies: Ply[]; broken?: number } {
  let pos = start;
  const plies: Ply[] = [];
  for (let k = 0; k < moves.length; k++) {
    const legalBefore = api.legalMoves(pos);
    const move = findLegal(legalBefore, moves[k]);
    if (!move) return { plies, broken: k };
    const after = api.makeMove(pos, move);
    plies.push({ index: k, before: pos, move, after, legalBefore });
    pos = after;
  }
  return { plies };
}

/** The tags that set or renew a mark (engine.ts `isMarkTag`; a Mirror copy carries the copied tag). */
const MARK_TAGS: ReadonlySet<string> = new Set(['freeze', 'ward', 'firewall', 'rescue']);
const isMarkTag = (t: string | undefined): boolean => t !== undefined && MARK_TAGS.has(t);

/** The non-board fields that a created S may hold: a mark, drawn cards, the last-card token, the en passant square. */
const S_FIELDS = ['marks', 'drawn', 'last', 'ep'] as const;
type SField = (typeof S_FIELDS)[number];

/** One component of S: a board square or one slot of a field. */
export type SPart = { kind: 'sq'; sq: number; back: number } | { kind: 'field'; field: SField; slot: number | null; back: unknown };

const slotOf = (p: Position, f: SField, slot: number | null): unknown => {
  const v = p[f] as unknown;
  return slot === null ? v : (v as readonly unknown[] | undefined)?.[slot];
};

function withSlot(p: Position, f: SField, slot: number | null, value: unknown): Position {
  const out = { ...p } as Record<string, unknown>;
  if (slot === null) { if (value === undefined) delete out[f]; else out[f] = value; return out as unknown as Position; }
  const cur = (p[f] as readonly unknown[] | undefined) ?? [undefined, undefined];
  const next = [cur[0], cur[1]];
  next[slot] = value;
  if (f === 'marks' && !next[0] && !next[1]) delete out[f];
  else out[f] = f === 'drawn' ? next.map(n => (n as number | undefined) ?? 0) : next;
  return out as unknown as Position;
}

/**
 * S of X's ply, split into its created part and its relocated part.
 * - Created: a square whose new byte is no byte that left a changed square (a new piece, a type change,
 *   a SPENT bit), and a changed slot of a mark, drawn cards, the last-card token or the en passant
 *   square. Put back: the mover's old byte at its new square when the mover changed (a promotion stays
 *   a pawn on the last rank), the old byte of an own piece changed in place (Morph, Sacrifice), else empty.
 *   A mark slot counts only when the act carries a mark tag (it sets or renews the mark), and only the
 *   mover's own slot; a mark that follows a moved piece or counts down is not written by the act, also
 *   when the act carries another tag (a Flight of a warded piece, any card while a two-turn mark runs).
 * - Relocated: every other changed square (moved or removed pieces). Put back: its old byte.
 * `used` (the spend bits of the act itself), the reserve and the move-right tokens are never part of S.
 */
export function sequenceState(api: Api, xPly: Ply): { created: SPart[]; relocated: SPart[] } {
  const b = xPly.before.board, a = xPly.after.board, m = xPly.move;
  const changed: number[] = [];
  for (let s = 0; s < 64; s++) if (a[s] !== b[s]) changed.push(s);
  const left = new Map<number, number>();
  for (const s of changed) if (b[s]) left.set(b[s], (left.get(b[s]) ?? 0) + 1);
  const created: SPart[] = [], relocated: SPart[] = [];
  const newSq = new Set<number>();
  for (const s of changed) {
    if (!a[s]) continue;
    const n = left.get(a[s]) ?? 0;
    if (n > 0) left.set(a[s], n - 1); else newSq.add(s);
  }
  for (const s of changed) {
    if (newSq.has(s)) {
      const back = s === m.to && m.from !== m.to && b[m.from] && api.colorOf(b[m.from]) === api.colorOf(a[s]) ? b[m.from]
        : b[s] && api.colorOf(b[s]) === api.colorOf(a[s]) ? b[s] : 0;
      created.push({ kind: 'sq', sq: s, back });
    } else relocated.push({ kind: 'sq', sq: s, back: b[s] });
  }
  for (const f of S_FIELDS) {
    // A mark that follows its moved piece or counts down is no mark the act writes. Only a mark tag
    // (freeze, ward, firewall, rescue) sets or renews a mark, and only in the mover's own slot
    // (engine.ts makeMove: `marks[c]`); the opponent's slot only counts down in the same ply.
    const slots: (number | null)[] = f === 'ep' ? [null] : f === 'marks' ? (isMarkTag(m.power) ? [xPly.before.turn] : []) : [0, 1];
    for (const slot of slots) {
      const was = slotOf(xPly.before, f, slot), now = slotOf(xPly.after, f, slot);
      if (canon(was) !== canon(now) && now !== undefined && now !== 0) created.push({ kind: 'field', field: f, slot, back: was });
    }
  }
  return { created, relocated };
}

/**
 * Does a later prefix ply rewrite this part of S? A board square: any change. A drawn, last or en
 * passant slot: any change. A mark slot: a mark tag of that slot's side (a mark set or renewed there);
 * a mark that follows its piece or counts down is not rewritten, also when the move carries another tag.
 */
function rewritten(part: SPart, later: readonly Ply[]): number | undefined {
  for (const p of later) {
    if (part.kind === 'sq') { if (p.before.board[part.sq] !== p.after.board[part.sq]) return p.index; continue; }
    if (part.field === 'marks') { if (isMarkTag(p.move.power) && p.before.turn === part.slot) return p.index; continue; }
    const was = slotOf(p.before, part.field, part.slot), now = slotOf(p.after, part.field, part.slot);
    if (canon(was) !== canon(now)) return p.index;
  }
  return undefined;
}

/**
 * The test move that a result comes from, for the commutation of a sequence (`putBack` with `via`): a
 * created piece of S that this move carries to another square is put back where it lands.
 */
interface PutBackVia { api: Api; before: Position; move: Move }

/**
 * `pos` with the parts of S put back, where `pos` still holds X's value (`ref` is the after position of X's ply).
 * With `via`, `pos` is the result of `via.move` from `via.before`: a created square that held X's byte
 * before the move is followed through the move (engine.ts `followSq`, as `makeMove` follows a mark), and
 * the byte is put back where the piece lands when it lands with X's byte unchanged. A piece the move takes
 * is not put back. Without this, a created piece that the test move carries keeps X's byte in one world only,
 * and the carried byte alone made the results differ (the carried-byte defect of the refuter review).
 */
function putBack(pos: Position, parts: readonly SPart[], ref: Position, via?: PutBackVia): Position {
  let out: Position = { ...pos, board: Uint8Array.from(pos.board) };
  for (const p of parts) {
    if (p.kind === 'sq' && via) {
      if (via.before.board[p.sq] !== ref.board[p.sq]) continue;
      const land = via.api.followSq(via.move, p.sq);
      if (land >= 0 && pos.board[land] === ref.board[p.sq]) out.board[land] = p.back;
      continue;
    }
    if (p.kind === 'sq') { if (out.board[p.sq] === ref.board[p.sq]) out.board[p.sq] = p.back; continue; }
    // A mark of S that has ended (counted down to nothing) is no longer there to put back.
    if (p.field === 'marks') { if (slotOf(out, p.field, p.slot) !== undefined) out = withSlot(out, p.field, p.slot, p.back); continue; }
    if (canon(slotOf(out, p.field, p.slot)) === canon(slotOf(ref, p.field, p.slot))) out = withSlot(out, p.field, p.slot, p.back);
  }
  return out;
}

export interface SequenceResult { hits: Hit[]; reasons: string[] }

/**
 * The sequence class, direction X -> Y. `plies` is the real line (prefix plies, then the test ply).
 * X acts at exactly one prefix ply i and writes S; no later prefix ply rewrites S; at the test position
 * with S put back to its value before ply i, Y's act changes as in `compare` (the same limits).
 * Sub-tag `creates-or-changes` when S has a created part (only that part is put back); else
 * `relocates` (the relocated part is put back), which never counts. `third-card` when X's ply copies
 * a card outside the pair, or an earlier prefix ply played a third card that wrote the same part.
 */
export function sequenceCausal(api: Api, plies: readonly Ply[], x: Detector, y: Detector, patch: Partial<Rules>, pair: PairCtx, hookOff?: HookOffProvider): SequenceResult {
  const dir = `${itemId(x.item)} -> ${itemId(y.item)}`;
  const no = (why: string): SequenceResult => ({ hits: [], reasons: [`sequence ${dir}: ${why}`] });
  if (plies.length < 2) return no('no prefix');
  if (isRestriction(x)) return no('a restriction hook acts by rejection, never at a prefix ply');
  const test = plies[plies.length - 1], prefix = plies.slice(0, -1);
  const acts = prefix.filter(p => actsAtMoveLevel(api, p, x)).map(p => p.index);
  if (!acts.length) return no('X does not act at a prefix ply');
  if (acts.length > 1) return no(`X acts at ${acts.length} prefix plies (${acts.join(', ')})`);
  const i = acts[0], xPly = prefix[i];
  const s = sequenceState(api, xPly);
  const subTag: SequenceTag = s.created.length ? 'creates-or-changes' : 'relocates';
  const parts = s.created.length ? s.created : s.relocated;
  if (!parts.length) return no(`X's act at ply ${i} writes no state`);
  const later = prefix.slice(i + 1);
  const rw = parts.map(p => rewritten(p, later)).find(k => k !== undefined);
  if (rw !== undefined) return no(`S of ply ${i} is rewritten at ply ${rw}`);
  // The result side follows a created piece that the test move carries (the commutation of 14.5); the
  // test position itself needs no following, because no later prefix ply touches a square of S (`rewritten`).
  const alt: AltWorld = { api, rules: patch, pos: putBack(test.before, parts, xPly.after), same: p => putBack(p, parts, xPly.after, { api, before: test.before, move: test.move }) };
  if (canon(alt.pos) === canon(test.before)) return no(`putting S back changes nothing at the test position`);
  const r = compare(api, patch, test, alt, { x, y, pair, hookOff, xIsSwap: x.item.factor === 'hook' && x.item.id === 'swap' });
  // third-card: X's ply copies a card outside the pair, or an earlier third-card ply wrote the same part.
  const copied = xPly.move.via && xPly.move.power ? api.TAG_POWER[xPly.move.power] : '';
  const copiesThird = !!copied && !pair.cards.has(copied);
  const earlierThird = prefix.slice(0, i).some(p => thirdCardMove(api, patch, p.before, p.move, pair.cards) && parts.some(q => rewritten(q, [p]) !== undefined));
  // 14.5 limit 3 for every class: X's act at ply i that passes only through king safety is via-royal.
  const xVia = viaTag(actKind(api, xPly, x));
  const extra = [subTag, ...(copiesThird || earlierThird ? ['third-card'] : []), ...xVia];
  // Disclosure: the created squares that still hold X's byte at the test position.
  const createdSq = s.created.length ? s.created.filter((q): q is Extract<SPart, { kind: 'sq' }> => q.kind === 'sq' && test.before.board[q.sq] === xPly.after.board[q.sq]).map(q => q.sq) : [];
  const hitsCreated = (m: Move): boolean => createdSq.some(sq => m.captures.includes(sq) || (!!m.swap && m.to === sq && m.from !== sq) || m.shove?.from === sq || !!m.pushes?.some(q => q.from === sq));
  const hits: Hit[] = r.cands.map(k => {
    const tags = [...new Set([...k.tags, ...extra])];
    const f = candFacts(api, k, test.before, alt.pos);
    const facts = f && k.move ? { ...f, hitsCreated: hitsCreated(k.move) } : f;
    return { class: 'sequence', direction: dir, path: k.path, lan: k.lan, tags, counts: !blocked(tags, pair), subTag, xPly: i, ...(facts ? { facts } : {}) };
  });
  const reasons = hits.map(h => `sequence ${dir}: X acts at ply ${i} (${subTag}); ${h.path} ${h.lan} [${h.tags.join(', ')}]${h.counts ? '' : ' (blocked)'}`);
  if (r.refused !== undefined) reasons.push(`sequence ${dir}: unknown: the rules are refused: ${r.refused}`);
  if (r.unknown) reasons.push(`sequence ${dir}: unknown: ${r.unknown}`);
  if (!hits.length) reasons.push(`sequence ${dir}: X acts at ply ${i} (${subTag}); with S put back no move of Y's act changes`);
  return { hits, reasons };
}

// --- Switch limits (14.3, 14.8) --------------------------------------------------------------------

/**
 * The paths of hook-off.ts `SwitchLimit` that a hit of a pair touches: the other item's own path (a
 * card or power name), the ordinary move, the attack set, `sequence` for a sequence hit, and `status`
 * when the test ply ends the game. `search` and `setup` are never touched (the verdict reads neither).
 * This is the union of the path sets the family builders used (HxC: card, ordinary, attack, sequence,
 * status; HxP: power, ordinary, sequence).
 */
export function limitPaths(other: ItemRef, hit: Pick<Hit, 'class'>, ended: boolean): string[] {
  return [...(other.factor === 'hook' ? [] : [other.id]), 'ordinary', 'attack', ...(hit.class === 'sequence' ? ['sequence'] : []), ...(ended ? ['status'] : [])];
}

/**
 * Mark every counting hit that a hook's switch limit reaches (`switchUnknown` of hook-off.ts under the
 * full rules of the patch): it gets the tag `switch-limit` and stops counting. Returns one reason per
 * limited hit. The patch must be in force; `test` is the real test ply.
 */
function applySwitchLimits(api: Api, patch: Partial<Rules>, test: Ply, items: readonly [ItemRef, ItemRef], hits: Hit[]): string[] {
  const hooks = items.map((it, k) => ({ it, other: items[1 - k] })).filter(h => h.it.factor === 'hook');
  if (!hooks.length || !hits.some(h => h.counts)) return [];
  const rules = fullRules(api, patch);
  const ended = api.status(test.after) !== 'playing';
  const reasons: string[] = [];
  for (const h of hits) {
    if (!h.counts) continue;
    let why: string | null = null;
    for (const { it, other } of hooks) {
      for (const path of limitPaths(other, h, ended)) { why = switchUnknown(it.id, path, rules); if (why) break; }
      if (why) break;
    }
    if (!why) continue;
    h.counts = false;
    h.tags = [...h.tags, 'switch-limit'];
    reasons.push(`switch-limit: ${h.class} ${h.direction} ${h.lan}: ${why}`);
  }
  return reasons;
}

// --- The verdict ------------------------------------------------------------------------------------

/**
 * The causal verdict of a pair on one scenario. Every class runs: co-move (with its control), intercept
 * in both directions, sequence in both directions. The class is that of the first counting hit in this
 * order, else that of the first hit. `covered` needs a counting hit, a valid scenario (patch admitted,
 * every ply legal, at most 6 prefix plies) and an unseeded start.
 */
export function causalVerdict(api: Api, sc: CausalScenario, a: ItemRef, b: ItemRef, opts: CausalOptions = {}): CausalVerdict {
  const reasons: string[] = [], hits: Hit[] = [], defects: string[] = [];
  let unknown = false;
  const finish = (seeded: boolean, valid: boolean): CausalVerdict => {
    const win = hits.find(h => h.counts);
    const first = win ?? hits[0];
    const tags = win ? win.tags : [...new Set(hits.flatMap(h => h.tags))];
    return {
      covered: !!win && valid && !seeded, class: first?.class ?? null, direction: first?.direction ?? null, tags,
      ...(first?.subTag ? { subTag: first.subTag } : {}), seeded, unknown: !win && unknown, reasons, hits, defects,
    };
  };
  try { api.setRules(clone(sc.rules)); } catch (e) {
    reasons.push(`unknown: the rule patch is refused: ${e instanceof Error ? e.message : String(e)}`);
    unknown = true;
    return finish(false, false);
  }
  const start = scenarioStart(api, sc);
  const seed = seededStart(api, sc.fen, sc.state);
  if (seed.seeded) reasons.push(`seeded: ${seed.fields.join(', ')}`);
  if (seed.extra.length) reasons.push(`start-extra: ${seed.extra.join(', ')}`);
  const tooLong = sc.prefix.length > MAX_PREFIX;
  if (tooLong) reasons.push(`invalid: prefix of ${sc.prefix.length} plies (at most ${MAX_PREFIX})`);
  const line = replay(api, start, [...sc.prefix, sc.test]);
  if (line.broken !== undefined) { reasons.push(`invalid: ply ${line.broken} is not legal`); return finish(seed.seeded, false); }
  const test = line.plies[line.plies.length - 1];
  const da = detectorOf(api, a), db = detectorOf(api, b);
  const pair = pairCtx([a, b]);
  const valid = !tooLong;

  const cm = coMove(api, test, da, db, sc.rules);
  reasons.push(...cm.reasons);
  if (cm.hit) {
    const d = coMoveControl(api, test, [da, db], sc.rules, opts.hookOff);
    defects.push(...d);
    reasons.push(...d);
    if (d.length) unknown = true;
    const tags = [...(cm.tags ?? []), ...(d.length ? ['control-defect'] : [])];
    hits.push({ class: 'co-move', direction: 'both', path: 'co-move', lan: api.toLan(test.before, test.move), tags, counts: !blocked(tags, pair) });
  }
  for (const [x, y] of [[da, db], [db, da]] as const) {
    const r = interceptCausal(api, line.plies, x, y, sc.rules, pair, opts.hookOff);
    reasons.push(...r.reasons);
    hits.push(...r.hits);
    if (r.unknown) unknown = true;
  }
  if (opts.sequence !== false && sc.prefix.length) {
    for (const [x, y] of [[da, db], [db, da]] as const) {
      const r = sequenceCausal(api, line.plies, x, y, sc.rules, pair, opts.hookOff);
      reasons.push(...r.reasons);
      hits.push(...r.hits);
    }
  }
  // 14.3 and 14.8: where a hook's switch cannot speak for a path the hit touches, the hit does not count.
  const limited = applySwitchLimits(api, sc.rules, test, [a, b], hits);
  reasons.push(...limited);
  if (limited.length) unknown = true;
  // Order: co-move, intercept, sequence (hits were pushed in that order); counting hits first.
  return finish(seed.seeded, valid);
}

/** The single-ply test (co-move and intercept only). */
export const singlePlyVerdict = (api: Api, sc: CausalScenario, a: ItemRef, b: ItemRef, opts: Omit<CausalOptions, 'sequence'> = {}): CausalVerdict =>
  causalVerdict(api, sc, a, b, { ...opts, sequence: false });
