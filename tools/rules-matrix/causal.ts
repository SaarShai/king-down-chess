/**
 * The causal test core of the coverage pilot (runs/tools/rules-matrix-and-fuzzer/causal/DRAFT-definition.md).
 *
 * The first measurement stays as it is: this module only imports `intercept`, `normalForm`,
 * `sameResult` and `touched` (active.ts), the card and power off switches (`removeCard` and
 * `powerOff` behind the detectors' `off`), and the detectors. It changes none of them.
 *
 * A verdict asks one question per pair: does one item cause the other's act? Three classes answer yes.
 * - `co-move` (5.1): both items act in the executed test move, each at move level (`actsAtMoveLevel`).
 * - `intercept` (5.2): with X off at the test position, a move of Y's own act changes: it is legal only
 *   with X on, only with X off, it stays legal but Y no longer acts in it, or its result differs in a
 *   square or field that the move itself writes. A changed move in which X acts is an unplayed co-move
 *   and does not count.
 * - `sequence` (5.3): X acts at one prefix ply; with X off from the scenario start, no legal substitute
 *   at that ply lets Y's test move be legal as Y's act. A substitute that breaks a later prefix ply
 *   rejects the witness.
 *
 * A hook's off switch is injected (`HookOffProvider`). `realHookOff()` gives the real one from hook-off.ts:
 * a mutated engine bundle, or a clean bundle with a rule key that is merged last. A world's rules are set
 * right before each evaluation in it, and the home patch is restored in a `finally` (one `RULES` per bundle).
 */
import type { PowerName, Rules } from '../../src/rules/rules';
import { intercept, normalForm, sameResult, touched, type Intercept } from './active';
import { cardDetectors, fullRules, playedCard } from './detect-cards';
import { HOOK_DETECTORS, SETUP_ONLY_HOOKS, withRules } from './detect-hooks';
import { POWER_DETECTORS, POWER_TAG, alwaysOn } from './detect-powers';
import { HOOKS, itemId } from './factors';
import { hookOffWorld } from './hook-off';
import {
  canon, findLegal, scenarioStart,
  type Api, type Color, type Detector, type ItemRef, type Move, type MoveJson, type Ply, type Position, type Scenario, type ScenarioState,
} from './types';

// --- Types ------------------------------------------------------------------------------------------

/** One causal scenario (draft section 2): a rule patch, a start, 0 to 6 prefix plies and the test ply. */
export interface CausalScenario {
  rules: Partial<Rules>;
  fen: string;
  state?: ScenarioState;
  prefix: MoveJson[];
  test: MoveJson;
}

export type CausalClass = 'co-move' | 'intercept' | 'sequence';
export type SequenceTag = 'creates-or-changes' | 'relocates';

export interface CausalVerdict {
  /** A class holds, the start is not seeded, the scenario is valid, and no `relocates` or unknown result decides it. */
  covered: boolean;
  class: CausalClass | null;
  /** `both` for a co-move; `X -> Y` (item ids) for an intercept or a sequence; null when no class holds. */
  direction: string | null;
  subTag?: SequenceTag;
  seeded: boolean;
  /** The test could not decide: no hook switch, a refused rule patch, or a truncated substitute fan-out. Never covered. */
  unknown: boolean;
  reasons: string[];
}

/** A hook's off world: a bundle (the same one or a mutated one) and rule keys laid over the patch. */
export interface HookOffWorld { api: Api; rules?: Partial<Rules> }
/** The injected hook switch (hook-off.ts gives the real one): null when the hook has no switch. */
export type HookOffProvider = (hook: string) => HookOffWorld | null;

export interface CausalOptions {
  hookOff?: HookOffProvider;
  /** The most legal substitutes the sequence test tries at X's ply (default 256); more is `unknown`. */
  maxSubstitutes?: number;
  /**
   * The substitute set when X's act keeps the turn (a free mark, Haste, GrowthB). `literal`: every legal
   * move. `omit`: the ply left out, plus the legal moves that also keep the turn; a substitute that
   * passes the turn is skipped, not a break. Default `omit`: under `literal` every substitute passes
   * the turn, so the test move is illegal by side to move alone and any turn-keeping act looks
   * necessary (a tempo, not a cause).
   */
  holdReading?: 'literal' | 'omit';
  /** Run the sequence class (default true). The single-ply test sets false. */
  sequence?: boolean;
}

/** The longest prefix that the draft admits. */
export const MAX_PREFIX = 6;
/** The default bound of the substitute fan-out. */
export const MAX_SUBSTITUTES = 256;

/**
 * The restriction hooks (draft section 4). They act only by rejecting a candidate move that is the
 * other item's own act, so they never act in an executed move: no co-move, and never Y of an
 * intercept or a sequence. As X they act through the hook off world.
 */
export const RESTRICTION_HOOKS: readonly string[] = ['royal', 'noKingCapture', 'immune', 'noCapture', 'onePerArmy'];

/** The causal scenario of a stored witness: the moves up to the witness ply; that ply is the test. */
export function fromWitness(s: Pick<Scenario, 'rules' | 'fen' | 'state' | 'moves'>, plyIndex: number): CausalScenario {
  return { rules: s.rules, fen: s.fen, ...(s.state ? { state: s.state } : {}), prefix: s.moves.slice(0, plyIndex), test: s.moves[plyIndex] };
}

// --- Seeded start (draft section 2) ---------------------------------------------------------------

export interface SeededStart {
  /** A field of the draft list is set: then the witness is reported `seeded` and is not covered. */
  seeded: boolean;
  /** The draft fields that are set: mark, drawn, free, haste, last, used, spent-piece. */
  fields: string[];
  /** Play-made fields that the draft does not name, reported apart: lost, ep, waiting, castle, ply. */
  extra: string[];
}

/**
 * Does the start hold state that only play creates? FEN field 7 carries `m` (a mark), `d` (drawn
 * cards), `f` (a free move), `h` (a haste token, `r`/`t`/`o` for Rage, RageB, Rally), `y` (the
 * last-card token of Mirror) and `u` (spent uses: power uses or played card bits); the board letters
 * `H` and `U` carry the SPENT bit of a piece. `l` (the reserve), `g` (waiting guards), the en passant
 * square, castling rights and a `state.ply` that differs from the FEN are listed in `extra`.
 */
export function seededStart(api: Api, start: Position | string, state?: ScenarioState): SeededStart {
  const pos = typeof start === 'string' ? api.fromFen(start) : start;
  const fields: string[] = [], extra: string[] = [];
  if (pos.marks && (pos.marks[0] || pos.marks[1])) fields.push('mark');
  if (pos.drawn && (pos.drawn[0] || pos.drawn[1])) fields.push('drawn');
  if (pos.free) fields.push('free');
  if (pos.haste !== undefined || pos.rage !== undefined) fields.push('haste');
  if (pos.last && (pos.last[0] || pos.last[1])) fields.push('last');
  if (pos.used && (pos.used[0] || pos.used[1])) fields.push('used');
  if (pos.board.some(p => p !== 0 && (p & api.SPENT) !== 0)) fields.push('spent-piece');
  if (pos.lost && pos.lost.some(n => n > 0)) extra.push('lost');
  if (pos.ep !== undefined) extra.push('ep');
  if (pos.waiting && (pos.waiting[0] || pos.waiting[1])) extra.push('waiting');
  if (pos.castle) extra.push('castle');
  if (state?.ply !== undefined && state.ply !== pos.ply) extra.push('ply');
  return { seeded: fields.length > 0, fields, extra };
}

// --- Detectors and worlds -------------------------------------------------------------------------

const CARD_DETECTORS = new WeakMap<Api, Map<string, Detector>>();

/** The detector of an item (stable per bundle, so the intercept cache of active.ts holds). */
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

/**
 * A synchronous provider from an async loader (hook-off.ts `hookOffWorld`): every hook's world is
 * loaded once, before the first verdict.
 */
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

interface World { api: Api; rules: Partial<Rules> }

/** Run `fn` in world `w`; always restore `home` afterwards. A refused patch returns its message. */
function inWorld<X>(w: World, home: World, fn: () => X): { value?: X; refused?: string } {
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

// --- Acts at move level (draft section 4) ---------------------------------------------------------

/** An always-on power acts in the move: without the power the move is not legal, or its result differs after the normal form. */
function alwaysOnAct(api: Api, ply: Ply, power: PowerName): boolean {
  const kings = api.RULES.kings;
  const sides = ([0, 1] as Color[]).filter(c => kings[c]?.power === power);
  if (!sides.length) return false;
  const off = [sides.includes(0) ? null : kings[0], sides.includes(1) ? null : kings[1]] as Rules['kings'];
  return withRules(api, { kings: off }, () => {
    const twin = findLegal(api.legalMoves(ply.before), ply.move);
    return !twin || !sameResult(api.makeMove(ply.before, twin), ply.after);
  });
}

/**
 * The item acts in the executed move of `ply` itself (draft section 4). The rules of the world that
 * holds the move must be in force. Per factor, "the move object carries the item's behaviour" means:
 * - card: the move carries the card's tag (`TAG_POWER[move.power]` is the card, no `via`), or `via`
 *   names the card for Mirror and MirrorB, and the mover holds an unplayed copy as the engine counts
 *   it (the card detector's `direct`, which reads the move only);
 * - tagged power (Freeze, IceWall, Strike, Haste, Flight, Sacrifice, and March or Leap with uses): the
 *   move carries the power's tag, no `via`, the mover's side has no hand and its king holds the power;
 * - always-on power (HolyLight, Mercy, DeathTouch, Darkness, March or Leap at 0 uses): with the power
 *   removed from the kings, the same move object is not legal, or its result differs after the normal
 *   form of the first measurement;
 * - hook: the hook's move-level test `hookMove(before, move)`: the move's shape and its mover type
 *   (or a carrier or lend of that type) give the hook's behaviour, such as an archer capture without
 *   moving. A restriction hook and the set-up-only hook never act in a move (`RESTRICTION_HOOKS`);
 * - status: never (statuses are not in the pair universe).
 * A matching piece type or square is not enough: each test reads the move object's own fields.
 */
export function actsAtMoveLevel(api: Api, ply: Ply, d: Detector): boolean {
  const { factor, id } = d.item;
  if (factor === 'hook') {
    if (RESTRICTION_HOOKS.includes(id) || (SETUP_ONLY_HOOKS as readonly string[]).includes(id)) return false;
    return !!d.hookMove?.(api, ply.before, ply.move);
  }
  const ctx = { mover: ply.before.turn, rules: api.RULES, patch: {} };
  if (factor === 'card') return d.direct(api, ply, ctx);
  if (factor === 'power') {
    const p = id as PowerName;
    if (POWER_TAG[p] && !alwaysOn(api, p)) return d.direct(api, ply, ctx);
    return alwaysOnAct(api, ply, p);
  }
  return false;
}

/** The move plays a card that is no item of the pair, and the mover's side holds a hand under `rules`. */
function thirdCard(api: Api, rules: Partial<Rules>, pos: Position, m: Move, pairCards: ReadonlySet<string>): boolean {
  const c = playedCard(api, m);
  return c !== '' && !pairCards.has(c) && fullRules(api, rules).hands[pos.turn].length > 0;
}

/** Y's own act: Y acts at move level, and the move plays no card outside the pair. */
function ownAct(api: Api, rules: Partial<Rules>, ply: Ply, y: Detector, pairCards: ReadonlySet<string>): boolean {
  return !thirdCard(api, rules, ply.before, ply.move, pairCards) && actsAtMoveLevel(api, ply, y);
}

const cardsOf = (items: readonly ItemRef[]): Set<string> => new Set(items.filter(i => i.factor === 'card').map(i => i.id));

// --- co-move (5.1) ----------------------------------------------------------------------------------

export interface ClassResult { hit: boolean; reasons: string[]; unknown?: string }

/** Both items act at move level in the executed move of `ply` (the patch is in force). */
export function coMove(api: Api, ply: Ply, a: Detector, b: Detector, patch: Partial<Rules>): ClassResult {
  const cards = cardsOf([a.item, b.item]);
  if (thirdCard(api, patch, ply.before, ply.move, cards)) return { hit: false, reasons: ['co-move: the move plays a third card'] };
  const xa = actsAtMoveLevel(api, ply, a), xb = actsAtMoveLevel(api, ply, b);
  if (xa && xb) return { hit: true, reasons: ['co-move: both items act in the executed move'] };
  return { hit: false, reasons: [`co-move: ${xa ? '' : itemId(a.item) + ' does not act in the move'}${!xa && !xb ? '; ' : ''}${xb ? '' : itemId(b.item) + ' does not act in the move'}`] };
}

// --- intercept (5.2) --------------------------------------------------------------------------------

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
 * the world with X on or in the world with X off). Else the difference is position-level.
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

/** The shape of a move without the fields a hook adds: mover, landing, victims, tag and `via`. */
const shapeKey = (m: Move): string => canon({ from: m.from, to: m.to, captures: m.captures, power: m.power, via: m.via, drop: m.drop });

/** The intercept sets of X at `ply`: the first measurement's for a card or power, the injected world's for a hook. */
interface OffSets extends Pick<Intercept, 'onlyOn' | 'onlyOff' | 'stillLegal' | 'resultDiffers'> {
  world: World;
  pos: Position;
  /** The twin of the executed move with X off, and its raw result. */
  twin?: Move;
  offAfterRaw?: Position;
  onAfterNF?: Position;
}

function offSets(api: Api, ply: Ply, x: Detector, patch: Partial<Rules>, hookOff: HookOffProvider | undefined): { sets?: OffSets; unknown?: string; none?: string } {
  if (x.item.factor === 'hook') {
    const home: World = { api, rules: patch };
    const w = hookOff?.(x.item.id) ?? null;
    if (!w) return { unknown: `no hook switch for ${x.item.id}` };
    const world: World = { api: w.api, rules: { ...patch, ...(w.rules ?? {}) } };
    const r = inWorld(world, home, () => {
      const legalOff = w.api.legalMoves(ply.before);
      const twin = findLegal(legalOff, ply.move);
      return { legalOff, twin, offAfterRaw: twin ? w.api.makeMove(ply.before, twin) : undefined };
    });
    if (r.refused !== undefined) return { unknown: `the hook off rules are refused: ${r.refused}` };
    const { legalOff, twin, offAfterRaw } = r.value!;
    const onAfterNF = normalForm(ply.after);
    return {
      sets: {
        world, pos: ply.before, onlyOn: minus(ply.legalBefore, legalOff), onlyOff: minus(legalOff, ply.legalBefore),
        stillLegal: !!twin, twin, offAfterRaw, onAfterNF, resultDiffers: !!offAfterRaw && !sameResult(offAfterRaw, ply.after),
      },
    };
  }
  const i = intercept(api, ply, x, patch);
  if (!i) return { none: `${itemId(x.item)} has nothing to switch off at this position` };
  if (i.refused !== undefined) return { unknown: `the off rules are refused: ${i.refused}` };
  // The twin is the executed move object itself (canonical equality); `offAfter` is already in normal form.
  const world: World = { api, rules: i.rules };
  return { sets: { world, pos: i.pos, onlyOn: i.onlyOn, onlyOff: i.onlyOff, stillLegal: i.stillLegal, resultDiffers: i.resultDiffers, twin: i.stillLegal ? ply.move : undefined, offAfterRaw: i.offAfter, onAfterNF: i.onAfter } };
}

/**
 * The intercept class, direction X -> Y, at the test ply (the patch is in force). Y's act is the
 * executed move or an unplayed move of either legal set. It counts when:
 * 1. the executed move is Y's own act and X does not act in it, and with X off it is not legal, or it
 *    is legal and Y no longer acts in it, or its result differs inside the move's own act;
 * 2. a move legal only with X on is Y's own act and X does not act in it (X enables Y's act);
 * 3. a move legal only with X off is Y's own act there (X blocks Y's act; for a restriction hook X
 *    this is the rejection of draft section 4).
 * A move in which X acts is an unplayed co-move (`own-tag`). When removing a card empties the mover's
 * hand, the king power moves that appear are availability, not X's act, and do not count.
 */
export function interceptCausal(api: Api, ply: Ply, x: Detector, y: Detector, patch: Partial<Rules>, hookOff?: HookOffProvider): ClassResult {
  const dir = `${itemId(x.item)} -> ${itemId(y.item)}`;
  if (y.item.factor === 'hook' && RESTRICTION_HOOKS.includes(y.item.id)) return { hit: false, reasons: [`intercept ${dir}: a restriction hook acts only as X`] };
  const o = offSets(api, ply, x, patch, hookOff);
  if (o.unknown) return { hit: false, unknown: o.unknown, reasons: [`intercept ${dir}: unknown: ${o.unknown}`] };
  if (!o.sets) return { hit: false, reasons: [`intercept ${dir}: ${o.none}`] };
  const s = o.sets, home: World = { api, rules: patch }, cards = cardsOf([x.item, y.item]);
  const reasons: string[] = [];
  const hit = (why: string): ClassResult => ({ hit: true, reasons: [...reasons, `intercept ${dir}: ${why}`] });

  // 1. The executed move.
  if (ownAct(api, patch, ply, y, cards)) {
    if (actsAtMoveLevel(api, ply, x)) reasons.push(`intercept ${dir}: own-tag: X acts in the executed move`);
    else if (!s.stillLegal) return hit('the executed move of Y is not legal with X off');
    else {
      const lost = inWorld(s.world, home, () => !ownAct(s.world.api, s.world.rules, virtualPly(s.world.api, s.pos, s.twin!), y, cards));
      if (lost.value) return hit('with X off the executed move is legal but Y no longer acts in it');
      if (s.resultDiffers && s.offAfterRaw && s.onAfterNF) {
        const d = differsInAct(ply.move, ply.before, ply.after, s.pos, s.offAfterRaw, s.onAfterNF);
        if (d.inAct) return hit('the result of the executed move of Y differs inside its act');
        reasons.push(`intercept ${dir}: the result differs outside Y's act (${d.outside.join(', ')})`);
      }
    }
  }
  // 2. Unplayed moves legal only with X on. The X acts among them are kept by their shape: an
  // off-world move of the same shape is that act with X's part stripped (a pawn on the last rank
  // with no promotion, a paladin capture with no self-removal), so it is an own-tag move too.
  let ownTag = 0;
  const xShapes = new Set<string>();
  const xActOn = (m: Move): boolean => m === ply.move ? actsAtMoveLevel(api, ply, x) : actsAtMoveLevel(api, virtualPly(api, ply.before, m), x);
  if (xActOn(ply.move)) xShapes.add(shapeKey(ply.move));
  for (const m of s.onlyOn) if (canon(m) !== canon(ply.move) && xActOn(m)) xShapes.add(shapeKey(m));
  for (const m of s.onlyOn) {
    if (canon(m) === canon(ply.move)) continue;
    const v = virtualPly(api, ply.before, m);
    if (!ownAct(api, patch, v, y, cards)) continue;
    if (xShapes.has(shapeKey(m))) { ownTag++; continue; }
    return hit(`an unplayed move of Y is legal only with X on (${api.toLan(ply.before, m)})`);
  }
  // 3. Unplayed moves legal only with X off.
  const emptied = x.item.factor === 'card' && fullRules(api, patch).hands[ply.before.turn].length > 0 && fullRules(api, s.world.rules).hands[ply.before.turn].length === 0;
  let availability = 0;
  const r = inWorld(s.world, home, () => {
    const w = s.world.api;
    for (const m of s.onlyOff) {
      if (emptied && y.item.factor === 'power') { availability++; continue; }
      const v = virtualPly(w, s.pos, m);
      if (!ownAct(w, s.world.rules, v, y, cards)) continue;
      if (xShapes.has(shapeKey(m)) || actsAtMoveLevel(w, v, x)) { ownTag++; continue; }
      return m;
    }
    return undefined;
  });
  if (r.value) return hit(`an unplayed move of Y is legal only with X off (${api.toLan(s.pos, r.value)})`);
  if (ownTag) reasons.push(`intercept ${dir}: own-tag: ${ownTag} changed move(s) of Y carry X's act`);
  if (availability) reasons.push(`intercept ${dir}: availability: ${availability} king power move(s) appear only because the hand is empty`);
  if (!reasons.length) reasons.push(`intercept ${dir}: no move of Y's act changes`);
  return { hit: false, reasons };
}

// --- sequence (5.3) ---------------------------------------------------------------------------------

export interface SequenceResult extends ClassResult { subTag?: SequenceTag; substitutes?: number }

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

/** The bytes that occur more often on `after` than on `before`: a piece that X's act created or changed. */
function newBytes(before: Uint8Array, after: Uint8Array): number[] {
  const n = new Map<number, number>();
  for (const p of before) if (p) n.set(p, (n.get(p) ?? 0) + 1);
  const out: number[] = [];
  for (const p of after) if (p) { const left = n.get(p) ?? 0; if (left > 0) n.set(p, left - 1); else out.push(p); }
  return out;
}

const TOKENS: readonly (keyof Position)[] = ['marks', 'free', 'haste', 'rage', 'drawn', 'last'];

/**
 * The sub-tag of a sequence: `creates-or-changes` when X's act puts a new piece byte on the board (a
 * new piece, a type change, a SPENT bit) or writes a token (mark, free move, haste, drawn card,
 * last card); else `relocates` (X only moved a piece, with or without a capture).
 */
function sequenceTag(xPly: Ply): { tag: SequenceTag; why: string } {
  const bytes = newBytes(xPly.before.board, xPly.after.board);
  if (bytes.length) return { tag: 'creates-or-changes', why: `X's act creates or changes ${bytes.length} piece byte(s)` };
  const b = normalForm(xPly.before), a = normalForm(xPly.after);
  const tokens = TOKENS.filter(k => canon(b[k]) !== canon(a[k]));
  if (tokens.length) return { tag: 'creates-or-changes', why: `X's act writes ${tokens.join(', ')}` };
  return { tag: 'relocates', why: `X's act only moves a piece${xPly.move.captures.length ? ' (with a capture)' : ''}` };
}

/** The off world of X at the scenario start: the first measurement's switch, or the injected hook world. */
function startOff(api: Api, x: Detector, patch: Partial<Rules>, start: Position, hookOff?: HookOffProvider): { world?: World; pos?: Position; unknown?: string; none?: string } {
  if (x.item.factor === 'hook') {
    const w = hookOff?.(x.item.id) ?? null;
    if (!w) return { unknown: `no hook switch for ${x.item.id}` };
    return { world: { api: w.api, rules: { ...patch, ...(w.rules ?? {}) } }, pos: start };
  }
  const off = x.off?.(api, patch, start) ?? null;
  if (!off) return { none: `${itemId(x.item)} has nothing to switch off at the start` };
  return { world: { api, rules: off.rules }, pos: off.pos };
}

/**
 * The sequence class, direction X -> Y. `plies` is the real line (prefix plies, then the test ply).
 * X acts at exactly one prefix ply i; Y's own act is the test move. With X off from the start, the
 * plies before i are replayed, then every legal substitute at ply i is played and the later prefix
 * plies are replayed. A substitute that breaks a later ply rejects the witness (`broken-prefix`); a
 * substitute after which the test move is Y's act rejects it (`not-necessary`). More substitutes than
 * the bound is `unknown`, never covered.
 */
export function sequenceCausal(api: Api, start: Position, plies: readonly Ply[], x: Detector, y: Detector, patch: Partial<Rules>, opts: CausalOptions = {}): SequenceResult {
  const dir = `${itemId(x.item)} -> ${itemId(y.item)}`;
  const no = (why: string, unknown?: string): SequenceResult => ({ hit: false, reasons: [`sequence ${dir}: ${unknown ? 'unknown: ' : ''}${why}`], ...(unknown ? { unknown } : {}) });
  if (plies.length < 2) return no('no prefix');
  if (y.item.factor === 'hook' && RESTRICTION_HOOKS.includes(y.item.id)) return no('a restriction hook acts only as X');
  if (x.item.factor === 'hook' && RESTRICTION_HOOKS.includes(x.item.id)) return no('a restriction hook acts by rejection, not at a prefix ply');
  const cards = cardsOf([x.item, y.item]);
  const test = plies[plies.length - 1], prefix = plies.slice(0, -1);
  if (!ownAct(api, patch, test, y, cards)) return no('Y does not act at move level in the test move');
  const acts = prefix.filter(p => actsAtMoveLevel(api, p, x)).map(p => p.index);
  if (!acts.length) return no('X does not act at a prefix ply');
  if (acts.length > 1) return no(`X acts at ${acts.length} prefix plies (${acts.join(', ')})`);
  const i = acts[0], xPly = prefix[i];
  const off = startOff(api, x, patch, start, opts.hookOff);
  if (off.unknown) return no(off.unknown, off.unknown);
  if (!off.world) return no(off.none!);
  const world = off.world, home: World = { api, rules: patch }, w = world.api;
  const bound = opts.maxSubstitutes ?? MAX_SUBSTITUTES;
  const keepsTurn = xPly.after.turn === xPly.before.turn;
  const omit = (opts.holdReading ?? 'omit') === 'omit' && keepsTurn;
  const r = inWorld(world, home, (): SequenceResult => {
    let pos = off.pos!;
    for (let k = 0; k < i; k++) {
      const m = findLegal(w.legalMoves(pos), prefix[k].move);
      if (!m) return no(`broken-prefix: ply ${k} before X's act is not legal with X off`);
      pos = w.makeMove(pos, m);
    }
    const legal = w.legalMoves(pos);
    const subs: (Move | null)[] = omit ? [null, ...legal.filter(m => w.makeMove(pos, m).turn === pos.turn)] : legal;
    if (subs.length > bound) return no(`truncated: ${subs.length} substitutes over the bound ${bound}`, 'truncated');
    if (!subs.length) return no('no legal substitute at X\'s ply');
    for (const s of subs) {
      let p = s ? w.makeMove(pos, s) : pos;
      for (let k = i + 1; k < prefix.length; k++) {
        const m = findLegal(w.legalMoves(p), prefix[k].move);
        if (!m) return no(`broken-prefix: substitute ${s ? w.toLan(pos, s) : '(omitted)'} makes ply ${k} illegal`);
        p = w.makeMove(p, m);
      }
      const twin = findLegal(w.legalMoves(p), test.move);
      if (twin && ownAct(w, world.rules, virtualPly(w, p, twin), y, cards)) return no(`not-necessary: after substitute ${s ? w.toLan(pos, s) : '(omitted)'} the test move is Y's act`);
    }
    const t = sequenceTag(xPly);
    return { hit: true, subTag: t.tag, substitutes: subs.length, reasons: [`sequence ${dir}: X acts at ply ${i}; none of ${subs.length} substitutes lets Y act; ${t.why}`] };
  });
  if (r.refused !== undefined) return no(`the off rules are refused: ${r.refused}`, 'refused');
  return r.value!;
}

// --- The verdict ------------------------------------------------------------------------------------

/**
 * The causal verdict of a pair on one scenario. The classes run in order (co-move, intercept in both
 * directions, sequence in both directions); the first that holds is the class. `covered` needs a
 * valid scenario (patch admitted, every ply legal, at most 6 prefix plies), an unseeded start, and no
 * `relocates` sub-tag (reported apart for the lead's ruling).
 */
export function causalVerdict(api: Api, sc: CausalScenario, a: ItemRef, b: ItemRef, opts: CausalOptions = {}): CausalVerdict {
  const reasons: string[] = [];
  const out = (v: Partial<CausalVerdict> & { seeded: boolean }): CausalVerdict =>
    ({ covered: false, class: null, direction: null, unknown: false, reasons, ...v });
  try { api.setRules(clone(sc.rules)); } catch (e) {
    reasons.push(`unknown: the rule patch is refused: ${e instanceof Error ? e.message : String(e)}`);
    return out({ seeded: false, unknown: true });
  }
  const start = scenarioStart(api, sc);
  const seed = seededStart(api, sc.fen, sc.state);
  if (seed.seeded) reasons.push(`seeded: ${seed.fields.join(', ')}`);
  if (seed.extra.length) reasons.push(`start-extra: ${seed.extra.join(', ')}`);
  const tooLong = sc.prefix.length > MAX_PREFIX;
  if (tooLong) reasons.push(`invalid: prefix of ${sc.prefix.length} plies (at most ${MAX_PREFIX})`);
  const line = replay(api, start, [...sc.prefix, sc.test]);
  if (line.broken !== undefined) { reasons.push(`invalid: ply ${line.broken} is not legal`); return out({ seeded: seed.seeded }); }
  const test = line.plies[line.plies.length - 1];
  const da = detectorOf(api, a), db = detectorOf(api, b);
  const valid = !seed.seeded && !tooLong;
  let unknown = false;

  const cm = coMove(api, test, da, db, sc.rules);
  reasons.push(...cm.reasons);
  if (cm.hit) return out({ seeded: seed.seeded, covered: valid, class: 'co-move', direction: 'both' });

  for (const [x, y] of [[da, db], [db, da]] as const) {
    const r = interceptCausal(api, test, x, y, sc.rules, opts.hookOff);
    reasons.push(...r.reasons);
    if (r.unknown) unknown = true;
    if (r.hit) return out({ seeded: seed.seeded, covered: valid, class: 'intercept', direction: `${itemId(x.item)} -> ${itemId(y.item)}` });
  }
  if (opts.sequence !== false && sc.prefix.length) {
    // Both directions run; a creates-or-changes hit wins over a relocates hit.
    const hits: { r: SequenceResult; direction: string }[] = [];
    for (const [x, y] of [[da, db], [db, da]] as const) {
      const r = sequenceCausal(api, start, line.plies, x, y, sc.rules, opts);
      reasons.push(...r.reasons);
      if (r.unknown) unknown = true;
      if (r.hit) hits.push({ r, direction: `${itemId(x.item)} -> ${itemId(y.item)}` });
    }
    const best = hits.find(h => h.r.subTag === 'creates-or-changes') ?? hits[0];
    if (best) {
      if (best.r.subTag === 'relocates') reasons.push('relocates: reported apart, not covered until the lead rules');
      return out({ seeded: seed.seeded, covered: valid && best.r.subTag !== 'relocates', class: 'sequence', subTag: best.r.subTag, direction: best.direction, unknown: false });
    }
  }
  return out({ seeded: seed.seeded, unknown });
}

/** The single-ply test of the pilot (co-move and intercept only). */
export const singlePlyVerdict = (api: Api, sc: CausalScenario, a: ItemRef, b: ItemRef, opts: Omit<CausalOptions, 'sequence'> = {}): CausalVerdict =>
  causalVerdict(api, sc, a, b, { ...opts, sequence: false });

