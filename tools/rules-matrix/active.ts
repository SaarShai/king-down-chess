/**
 * The one implementation of SPEC 3.3 (active) and 3.4 (covered pair), with change note 1.
 *
 * `activeKinds` gives the kinds of one item on one executed ply:
 * - `direct`: the item's own detector is true on (before, move, after).
 * - `intercept`: `detector.off()` removes the item, the legal set at `before` is made again under the
 *   off rules, and it differs from the legal set as it is; or the executed move is still legal and the
 *   result does not commute with the removal (SPEC 12 note 1): the normal form of
 *   `off(makeMove(before, m))` differs from the normal form of `makeMove(off(before), m)`. The off of
 *   the result applies the removal that `off` chose at `before` (`OffState.same`), under the patch.
 *   The normal form (SPEC 9 note 1): a reserve of all zeros equals no reserve, `last` is left out, a
 *   mark with `left: 0` is left out. The legal sets are compared as they are: no `Move` field holds a
 *   hand index (the engine spends the first unplayed copy of the tag's card), so no projection applies.
 * - `intercepted` (a hook only): a hook move is in exactly one of the two legal sets of the
 *   intercept test of the other item of the pair.
 *
 * `pairMeets` applies the meet clause of 3.4: both items are active, and the two effects meet on the
 * same move, on the same piece, or the intercept test of one item changes a move of the other.
 * A meet also carries its clause tag (SPEC 13 note 2): the strongest clause that holds, in the order
 * `same-move`, `intercept-changes`, `same-piece`, `position-level`, `third-card`. The tag reads the
 * same data with two strict readings; it never changes `met`.
 *
 * Every function reads data only. The caller has `setRules(patch)` in force; an intercept test sets
 * the off rules, then restores the patch in a `finally`. A detector reads the live rules, so each
 * legal set's hook moves are judged while that set's rules are in force.
 */
import type { PowerName, Rules } from '../../src/rules/rules';
import { fullRules, playedCard } from './detect-cards';
import { POWER_TAG, alwaysOn } from './detect-powers';
import { ITEM_STEPS, itemLayers } from './layers';
import { canon, findLegal, type ActiveKind, type Api, type Detector, type LayerId, type MeetClause, type Move, type Ply, type Position, type SideContext } from './types';

// --- The normal form (change note 1) ------------------------------------------------------------

/** The position with the bookkeeping of change note 1 left out: an all-zero reserve, `last`, and left-0 marks. */
export function normalForm(pos: Position): Position {
  const out: Position = { ...pos };
  delete out.last;
  if (out.lost && out.lost.every(n => n === 0)) delete out.lost;
  if (out.marks) {
    const marks = out.marks.map(k => (k && k.left === 0 ? undefined : k)) as [NonNullable<Position['marks']>[0], NonNullable<Position['marks']>[1]];
    if (marks[0] || marks[1]) out.marks = marks; else delete out.marks;
  }
  return out;
}

/** Two result positions are the same after the normal form. */
export const sameResult = (a: Position, b: Position): boolean => canon(normalForm(a)) === canon(normalForm(b));

// --- The intercept test (3.3) -------------------------------------------------------------------

export interface Intercept {
  /** The off state: rules and position. */
  rules: Partial<Rules>;
  pos: Position;
  /** Set when `setRules` refuses the off rules: then the test cannot run and the item is not active by it. */
  refused?: string;
  /** The moves legal only with the item on, and only with it off (canonical objects). */
  onlyOn: Move[];
  onlyOff: Move[];
  /** The executed move is legal with the item off. */
  stillLegal: boolean;
  /** The executed move is legal with the item off and its result does not commute with the removal (SPEC 12 note 1). */
  resultDiffers: boolean;
  /** The normal form of `makeMove(off(before), m)` (when the move is still legal). */
  offAfter?: Position;
  /** The normal form of `off(makeMove(before, m))`: the other side of the commutation. */
  onAfter?: Position;
  /** legal sets differ, or the result differs. */
  active: boolean;
}

const clone = <X>(x: X): X => JSON.parse(JSON.stringify(x)) as X;

/** Run `fn` under `rules`, then restore `patch`. A refusal returns the message. */
function under<X>(api: Api, rules: Partial<Rules>, patch: Partial<Rules>, fn: () => X): { value?: X; refused?: string } {
  try {
    try { api.setRules(clone(rules)); } catch (e) { return { refused: e instanceof Error ? e.message : String(e) }; }
    return { value: fn() };
  } finally {
    api.setRules(clone(patch));
  }
}

/** Multiset difference of two move lists by canonical object: the moves of `a` that `b` lacks. */
function minus(a: readonly Move[], b: readonly Move[]): Move[] {
  const n = new Map<string, number>();
  for (const m of b) { const k = canon(m); n.set(k, (n.get(k) ?? 0) + 1); }
  const out: Move[] = [];
  for (const m of a) { const k = canon(m), left = n.get(k) ?? 0; if (left > 0) n.set(k, left - 1); else out.push(m); }
  return out;
}

const CACHE = new WeakMap<Ply, Map<Detector, Intercept | null>>();

/**
 * The intercept test of `d` on `ply` under `patch` (in force), or null when the item has no off switch
 * or nothing to remove. Cached per ply and detector.
 */
export function intercept(api: Api, ply: Ply, d: Detector, patch: Partial<Rules>): Intercept | null {
  let byPly = CACHE.get(ply);
  if (!byPly) CACHE.set(ply, byPly = new Map());
  if (byPly.has(d)) return byPly.get(d)!;
  const off = d.off ? d.off(api, patch, ply.before) : null;
  let out: Intercept | null = null;
  if (off) {
    const r = under(api, off.rules, patch, () => {
      const legalOff = api.legalMoves(off.pos);
      const twin = findLegal(legalOff, ply.move);
      const offAfter = twin ? api.makeMove(off.pos, twin) : undefined;
      return { legalOff, twin, offAfter };
    });
    if (r.refused !== undefined) out = { rules: off.rules, pos: off.pos, refused: r.refused, onlyOn: [], onlyOff: [], stillLegal: false, resultDiffers: false, active: false };
    else {
      const { legalOff, twin, offAfter } = r.value!;
      const onlyOn = minus(ply.legalBefore, legalOff), onlyOff = minus(legalOff, ply.legalBefore);
      // The other side of the commutation: the same removal applied to the result, with the patch in force.
      const onAfter = offAfter ? (off.same ? off.same(ply.after) : d.off!(api, patch, ply.after)?.pos ?? ply.after) : undefined;
      const resultDiffers = !!offAfter && !sameResult(offAfter, onAfter!);
      out = {
        rules: off.rules, pos: off.pos, onlyOn, onlyOff, stillLegal: !!twin, resultDiffers,
        ...(offAfter ? { offAfter: normalForm(offAfter), onAfter: normalForm(onAfter!) } : {}),
        active: onlyOn.length > 0 || onlyOff.length > 0 || resultDiffers,
      };
    }
  }
  byPly.set(d, out);
  return out;
}

// --- Moves of an item -------------------------------------------------------------------------------

/**
 * Which changed moves a reading keeps: `keep(m, rules)` with the rules of the legal set that holds `m`
 * (the patch for `onlyOn` and the executed move, the off rules for `onlyOff`). The plain reading keeps all.
 */
type Keep = (m: Move, rules: Partial<Rules>) => boolean;
const ALL: Keep = () => true;

/** The hook moves among the changed moves of an intercept: `onlyOn` judged under the patch, `onlyOff` under the off rules. */
function hookMovesIn(api: Api, ply: Ply, hook: Detector, i: Intercept, patch: Partial<Rules>, keep: Keep = ALL): Move[] {
  if (!hook.hookMove) return [];
  const on = i.onlyOn.filter(x => keep(x, patch) && hook.hookMove!(api, ply.before, x));
  const offs = i.onlyOff.filter(x => keep(x, i.rules));
  const off = offs.length ? under(api, i.rules, patch, () => offs.filter(x => hook.hookMove!(api, i.pos, x))).value ?? [] : [];
  return [...on, ...off];
}

/** The squares a move acts on in its position: the mover (or the drop square), victims, the shoved, pushed, swapped and castled pieces. */
export function touched(m: Move): number[] {
  const out = new Set<number>([m.drop ? m.to : m.from, ...m.captures]);
  if (m.swap) out.add(m.to);
  if (m.shove) out.add(m.shove.from);
  if (m.castle) out.add(m.castle.from);
  for (const p of m.pushes ?? []) out.add(p.from);
  return [...out];
}

// --- activeKinds (3.3) ------------------------------------------------------------------------------

export interface ActiveContext extends SideContext {
  /** The other item of the pair: a hook reads its intercept test for `intercepted`. */
  other?: Detector;
}

/** The kinds of `d` on `ply`: `direct`, `intercept`, and for a hook `intercepted` relative to `ctx.other`. */
export function activeKinds(api: Api, ply: Ply, d: Detector, ctx: ActiveContext): ActiveKind[] {
  const out: ActiveKind[] = [];
  if (d.direct(api, ply, ctx)) out.push('direct');
  const own = intercept(api, ply, d, ctx.patch);
  if (own?.active) out.push('intercept');
  if (d.item.factor === 'hook' && ctx.other) {
    const theirs = intercept(api, ply, ctx.other, ctx.patch);
    if (theirs?.active && hookMovesIn(api, ply, d, theirs, ctx.patch).length) out.push('intercepted');
  }
  return out;
}

// --- pairMeets (3.4) --------------------------------------------------------------------------------

export interface Meet {
  met: boolean;
  /** The meet clause tag (SPEC 13 note 2); absent when the pair does not meet. */
  clause?: MeetClause;
  /** Every active kind of each item on the ply. */
  kinds: [ActiveKind[], ActiveKind[]];
  /** The kind of each item that the meet uses (the witness kinds); absent when the pair does not meet. */
  witness?: [ActiveKind, ActiveKind];
  /** The layers of the two effects (layers.ts ITEM_STEPS), sorted; empty when the pair does not meet. */
  layers: LayerId[];
  reason: string;
}

const isTaggedPower = (api: Api, d: Detector): boolean => d.item.factor === 'power' && !!POWER_TAG[d.item.id as PowerName] && !alwaysOn(api, d.item.id as PowerName);

/** The moves that the intercept test of `x` changes: the moves of one legal set only, and the executed move when its result differs. */
const changedMoves = (i: Intercept, ply: Ply, patch: Partial<Rules>, keep: Keep = ALL): { on: Move[]; off: Move[] } =>
  ({ on: [...i.onlyOn, ...(i.resultDiffers ? [ply.move] : [])].filter(m => keep(m, patch)), off: i.onlyOff.filter(m => keep(m, i.rules)) });

/**
 * Is one of the changed moves "a move of" `y`: for a hook, a hook move; for a card, a move that
 * plays it (its tag, or `via` for a Mirror); for a tagged power, a move with its tag and no `via`;
 * for an always-on power, a move that only the power makes legal (in `y`'s own `onlyOn`).
 */
function changesMoveOf(api: Api, ply: Ply, x: Intercept, y: Detector, patch: Partial<Rules>, keep: Keep = ALL): boolean {
  const { on, off } = changedMoves(x, ply, patch, keep);
  if (y.item.factor === 'hook') {
    if (!y.hookMove) return false;
    if (on.some(m => y.hookMove!(api, ply.before, m))) return true;
    return off.length > 0 && !!under(api, x.rules, patch, () => off.some(m => y.hookMove!(api, x.pos, m))).value;
  }
  const all = [...on, ...off];
  if (y.item.factor === 'card') return all.some(m => playedCard(api, m) === y.item.id);
  if (y.item.factor === 'power') {
    if (isTaggedPower(api, y)) return all.some(m => !m.via && m.power === POWER_TAG[y.item.id as PowerName]);
    const own = intercept(api, ply, y, patch);
    if (!own) return false;
    const only = new Set(own.onlyOn.map(m => canon(m)));
    return all.some(m => only.has(canon(m)));
  }
  return false;
}

/**
 * The pieces (by square) that an active kind of an item acts on. `direct`: the squares the executed
 * move acts on. `intercept`: the squares each changed move acts on, and for a changed result the
 * squares whose byte differs between the two sides of the commutation, else the pieces that the differing fields name (the reserve names the
 * victims, a mark its square, a follow-up its piece), else the mover. `intercepted`: the squares the
 * hook moves of the other item's intercept act on.
 */
function piecesOf(api: Api, ply: Ply, d: Detector, kind: ActiveKind, other: Detector | undefined, patch: Partial<Rules>, keep: Keep = ALL): Set<number> {
  const out = new Set<number>();
  if (kind === 'direct') { for (const s of touched(ply.move)) out.add(s); return out; }
  if (kind === 'intercepted') {
    const theirs = other ? intercept(api, ply, other, patch) : null;
    if (theirs) for (const m of hookMovesIn(api, ply, d, theirs, patch, keep)) for (const s of touched(m)) out.add(s);
    return out;
  }
  const i = intercept(api, ply, d, patch);
  if (!i) return out;
  for (const m of [...i.onlyOn.filter(x => keep(x, patch)), ...i.onlyOff.filter(x => keep(x, i.rules))]) for (const s of touched(m)) out.add(s);
  if (i.resultDiffers && i.offAfter && i.onAfter) {
    const a = i.onAfter, b = i.offAfter;
    let board = false;
    for (let s = 0; s < 64; s++) if (a.board[s] !== b.board[s]) { out.add(s); board = true; }
    if (!board) {
      let named = false;
      if (canon(a.lost) !== canon(b.lost)) { for (const s of ply.move.captures) out.add(s); if (ply.move.selfRemove) out.add(ply.move.from); named = true; }
      for (const c of [0, 1]) if (canon(a.marks?.[c]) !== canon(b.marks?.[c])) { for (const k of [a.marks?.[c], b.marks?.[c]]) if (k) out.add(k.sq); named = true; }
      if (a.haste !== b.haste) { for (const s of [a.haste, b.haste]) if (s !== undefined) out.add(s); named = true; }
      if (!named) for (const s of touched(ply.move)) out.add(s);
    }
  }
  return out;
}

const KIND_ORDER: readonly ActiveKind[] = ['direct', 'intercept', 'intercepted'];
const first = (kinds: readonly ActiveKind[], prefer: readonly ActiveKind[] = KIND_ORDER): ActiveKind => prefer.find(k => kinds.includes(k)) ?? kinds[0];
const name = (d: Detector): string => `${d.item.factor}:${d.item.id}`;

/** The layers of the two items (layers.ts ITEM_STEPS); a status has none. */
function layersOf(a: Detector, b: Detector): LayerId[] {
  const out = new Set<LayerId>();
  for (const d of [a, b]) if (ITEM_STEPS[name(d)]) for (const l of itemLayers(name(d))) out.add(l);
  return [...out].sort();
}

/**
 * The meet clause of SPEC 3.4 for items `a` and `b` on `ply`. `ctx.patch` is the rule patch in force
 * (default: a copy of the live rules).
 */
export function pairMeets(api: Api, ply: Ply, a: Detector, b: Detector, ctx: Partial<SideContext> = {}): Meet {
  const patch = ctx.patch ?? clone(api.RULES);
  const base: SideContext = { mover: ply.before.turn, rules: api.RULES, patch };
  const ka = activeKinds(api, ply, a, { ...base, other: b }), kb = activeKinds(api, ply, b, { ...base, other: a });
  const kinds: [ActiveKind[], ActiveKind[]] = [ka, kb];
  const no = (reason: string): Meet => ({ met: false, kinds, layers: [], reason });
  if (!ka.length) return no(`${name(a)} is not active`);
  if (!kb.length) return no(`${name(b)} is not active`);
  const yes = (wa: ActiveKind, wb: ActiveKind, reason: string): Meet => ({ met: true, clause: meetClause(api, ply, a, b, kinds, patch), kinds, witness: [wa, wb], layers: layersOf(a, b), reason });

  if (ka.includes('direct') && kb.includes('direct')) return yes('direct', 'direct', 'the same move: both items act in the executed move');

  for (const [x, y, kx, ky, flip] of [[a, b, ka, kb, false], [b, a, kb, ka, true]] as const) {
    if (!kx.includes('intercept')) continue;
    const i = intercept(api, ply, x, patch)!;
    if (!changesMoveOf(api, ply, i, y, patch)) continue;
    const wy = first(ky, ['intercepted', 'direct', 'intercept']);
    const reason = `the intercept test of ${name(x)} changes a move of ${name(y)}`;
    return flip ? yes(wy, 'intercept', reason) : yes('intercept', wy, reason);
  }

  for (const wa of ka) for (const wb of kb) {
    const pa = piecesOf(api, ply, a, wa, b, patch), pb = piecesOf(api, ply, b, wb, a, patch);
    const shared = [...pa].filter(s => pb.has(s));
    if (shared.length) return yes(wa, wb, `the same piece: ${shared.map(s => api.sqName(s)).join(', ')} (${wa} and ${wb})`);
  }
  return no('both items are active, and their effects do not meet');
}

// --- The meet clause tag (SPEC 13 note 2) -------------------------------------------------------------

/**
 * One reading of the meet clause. `moveLevel`: a hook's `direct` kind counts only when its own
 * move-level test (`hookMove`) holds on the executed move; a card's, a tagged power's and an always-on
 * power's `direct` are move-level by construction (the tag, or the differential of the move).
 * `own`: a move that plays a card outside the pair (a helper move, a drawn card, the Growth draw gate)
 * is no route: it leaves the changed moves, and an executed move of such a card gives no `direct`.
 */
interface Reading { moveLevel: boolean; own: boolean }

/** A move of a card outside the pair: the mover's side holds a hand under `rules`, and the move plays a card that is no item of the pair. */
function thirdCard(api: Api, turn: number, pair: readonly Detector[]): Keep {
  const cards = new Set(pair.filter(d => d.item.factor === 'card').map(d => d.item.id));
  return (m, rules) => {
    const c = playedCard(api, m);
    return c === '' || cards.has(c) || !fullRules(api, rules).hands[turn].length;
  };
}

/** The strongest of `same-move`, `intercept-changes` and `same-piece` that holds under `reading`, or null. */
function clauseUnder(api: Api, ply: Ply, a: Detector, b: Detector, kinds: [ActiveKind[], ActiveKind[]], patch: Partial<Rules>, reading: Reading): MeetClause | null {
  const keep = reading.own ? thirdCard(api, ply.before.turn, [a, b]) : ALL;
  const directOk = (d: Detector): boolean =>
    (!reading.moveLevel || d.item.factor !== 'hook' || !!d.hookMove?.(api, ply.before, ply.move)) && keep(ply.move, patch);
  const [ka, kb] = kinds.map((k, n) => k.filter(x => x !== 'direct' || directOk(n ? b : a)));
  if (ka.includes('direct') && kb.includes('direct')) return 'same-move';
  for (const [x, y, kx] of [[a, b, kinds[0]], [b, a, kinds[1]]] as const) {
    if (!kx.includes('intercept')) continue;
    if (changesMoveOf(api, ply, intercept(api, ply, x, patch)!, y, patch, keep)) return 'intercept-changes';
  }
  for (const wa of ka) for (const wb of kb) {
    const pa = piecesOf(api, ply, a, wa, b, patch, keep), pb = piecesOf(api, ply, b, wb, a, patch, keep);
    if ([...pa].some(s => pb.has(s))) return 'same-piece';
  }
  return null;
}

/**
 * The clause tag of a meet (SPEC 13 note 2): the strongest clause under the strict reading (move level,
 * own routes only); else `position-level` when the meet needs a hook's position-level `direct`; else
 * `third-card` when it needs a card outside the pair. `kinds` are the active kinds of `pairMeets`.
 */
export function meetClause(api: Api, ply: Ply, a: Detector, b: Detector, kinds: [ActiveKind[], ActiveKind[]], patch: Partial<Rules>): MeetClause {
  const strict = clauseUnder(api, ply, a, b, kinds, patch, { moveLevel: true, own: true });
  if (strict) return strict;
  if (clauseUnder(api, ply, a, b, kinds, patch, { moveLevel: false, own: true })) return 'position-level';
  if (clauseUnder(api, ply, a, b, kinds, patch, { moveLevel: false, own: false })) return 'third-card';
  throw new Error(`meetClause: ${name(a)} x ${name(b)} does not meet under the plain reading`);
}

/** The rank of a clause: 0 is the strongest. */
export const CLAUSE_ORDER: readonly MeetClause[] = ['same-move', 'intercept-changes', 'same-piece', 'position-level', 'third-card'];
export const clauseRank = (c: MeetClause | undefined): number => (c ? CLAUSE_ORDER.indexOf(c) : CLAUSE_ORDER.length);
