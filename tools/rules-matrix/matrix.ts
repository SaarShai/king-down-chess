/**
 * The executable interaction matrix (SPEC 8: interaction-matrix.json and .md).
 *
 * The matrix runs the item fixtures, the stored pair witnesses and the known findings on one bundle
 * and reads them through the detectors, `active.ts` (`intercept`, `activeKinds`, `pairMeets`) and the
 * status detectors. Stated layers come only from layers.ts (SPEC 12 note 5); this file holds names and
 * short labels, no layer table.
 *
 * - Items: the 18 hooks, 12 powers, 36 cards and the 21 statuses with a real detector (the four that
 *   every move writes are listed apart as bookkeeping, SPEC 9 note 4). Each item gives its stated
 *   layers (layers.ts), its steps, its executed layers (see `observedLayers`), and one digit per layer
 *   with an evidence tag: `executed` (a fixture ply shows it) or `anchored` (stated with a matched
 *   anchor only). An executed layer that layers.ts does not state is a contradiction, with its ply.
 * - Pairs: all 1,296 of the universe, each covered (a stored witness that meets again here, with the
 *   same kinds), excluded (a rule of exclusions.ts) or uncovered (the composer's reason, or why a stored
 *   witness no longer holds).
 * - Status cells: for each hook, power and card and each status, `sets`, `reads`, `blocked`, each
 *   executed with its ply (layers.ts states no item x status cell).
 * - Triples: valid, pairwise-covered, and witnessed directly (all three active on one witness ply).
 *
 * `matrixDigest` hashes the content without the engine identity and the wall times, so a stored
 * digest turns red when the engine, the witnesses or the tool change a cell. The digest guards the matrix
 * content only. Engine behaviour is guarded by the witness replay, the digest check of each covered cell
 * (`coveredCell`) and the invariants, on the stored witness plies only: a rule change that no stored ply
 * reaches passes every stored check. The matrix gives the layer set of each item and each meet; it gives
 * no resolution order between items.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PowerName, Rules } from '../../src/rules/rules';
import { activeKinds, intercept, normalForm, pairMeets, type Intercept } from './active';
import { LEND_TAGS } from './detect-hooks';
import { BOOKKEEPING, STATUS_IDS, statusDetectors, type StatusId } from './detect-status';
import { alwaysOn } from './detect-powers';
import { AMENDED, FROZEN, excludedBy, type ExclusionCause } from './exclusions';
import { HOOKS, cards, itemId, pairUniverse, powers, type Pair } from './factors';
import { FINDINGS } from './findings';
import { HOOK_FIXTURES, fixtureScenario, type Fixture as HookFixture } from './fixtures-hooks';
import { POWER_FIXTURES, POWER_STATE_FIXTURES } from './fixtures-powers';
import { cardFixtures, playFixture } from './fixtures-cards';
import { statusFixtures } from './fixtures-status';
import { ITEM_STEPS, LAYERS, STATUS_STEPS, STEPS, itemLayers, statusLayers, stepLayer, verifyAnchors } from './layers';
import { aftersDigest, detectorOf, legalDigest, runPairwiseParallel, type PairWitness, type UncoveredPair } from './pairwise';
import { expandWitnesses, readStore } from './witness-store';
import {
  canon, digest, findLegal, scenarioStart,
  type ActiveKind, type Api, type Color, type Detector, type EngineIdentity, type Factor, type ItemRef, type LayerId, type Move, type Ply, type Position, type Scenario,
} from './types';

export const MATRIX_SCHEMA = 2;
export const DEFAULT_MATRIX_SEED = 20261206;
const LAYER_IDS: readonly LayerId[] = ['L1', 'L2', 'L3', 'L4'];

/** How a cell or a layer digit is known: by execution on this bundle, or stated in layers.ts with a matched anchor only. */
export type Evidence = 'executed' | 'anchored';

// --- Names (a test checks them against the factor lists) ---

/** Short column labels of the hooks, powers and statuses for the markdown grids. */
export const HOOK_LABELS: Readonly<Record<string, string>> = Object.freeze({
  royal: 'roy', promotes: 'pro', firstDoubleStep: 'fds', shot: 'sho', jumpsFriends: 'jmp', selfRemove: 'sRm', noKingCapture: 'nKC',
  immune: 'imm', noCapture: 'nCa', swap: 'swp', kingSwap: 'kSw', chain: 'chn', shove: 'shv', lob: 'lob', afterCaptureStep: 'aCS',
  zoneMode: 'zon', onePerArmy: 'one', nextToKing: 'nTK',
});
export const POWER_LABELS: Readonly<Record<string, string>> = Object.freeze({
  Freeze: 'Frz', IceWall: 'Ice', Strike: 'Str', Haste: 'Hst', Flight: 'Flt', Sacrifice: 'Sac', March: 'Mar', Leap: 'Lea',
  HolyLight: 'Hol', Mercy: 'Mer', DeathTouch: 'DTo', Darkness: 'Drk',
});
export const STATUS_LABELS: Readonly<Record<string, string>> = Object.freeze({
  usedPowers: 'use', frozen: 'frz', warded: 'wrd', firewalled: 'fwl', markLeft: 'mLf', rescueWindow: 'rsc', freeMark: 'fre',
  hasted: 'hst', raging: 'rag', rageMust: 'rgM', rallying: 'ral', lastCard: 'lst', drawnCard: 'drw', lostReserve: 'res',
  waitingGuard: 'wai', castleRight: 'cas', enPassant: 'eps', spent: 'spt', inCheck: 'chk', markKind: 'mKd', holdsTurn: 'hld',
});

/** The stated layers of an item or a status: layers.ts only. */
export function statedLayers(item: ItemRef): LayerId[] {
  return item.factor === 'status' ? statusLayers(item.id) : itemLayers(itemId(item));
}
const stepIdsOf = (item: ItemRef): readonly string[] => (item.factor === 'status' ? STATUS_STEPS[item.id] : ITEM_STEPS[itemId(item)]) ?? [];

// --- The output shape ------------------------------------------------------------------------------

export interface LayerDigit {
  evidence: Evidence;
  /** executed: one ply that shows it (`<run>#<ply>: what`); anchored: the layers.ts steps that state it. */
  at: string;
}

export interface Contradiction {
  /** An executed layer that layers.ts does not state for the item. */
  layer: LayerId;
  /** The ply that shows it: `<run>#<ply>: what`. */
  at: string;
}

export interface ItemRow {
  key: string;
  factor: Factor;
  id: string;
  name: string;
  /** The stated layers: layers.ts (ITEM_STEPS or STATUS_STEPS) only. */
  stated: LayerId[];
  steps: { id: string; layer: LayerId | null }[];
  /** Layers found by execution on the item's fixtures, each with one example (`<scenario>#<ply>: what`). */
  executed: Partial<Record<LayerId, string>>;
  /** One digit per stated layer, with its evidence. */
  digits: Partial<Record<LayerId, LayerDigit>>;
  contradictions: Contradiction[];
  /** Plies where the item is active and execution places it in no layer: its moves change only through legality. */
  unplaced: string[];
  ruleKeys: string[];
  fixtures: number;
}

export type PairCell =
  | { pair: string; family: Pair['kind']; state: 'covered'; evidence: 'executed'; witness: string; kinds: [ActiveKind, ActiveKind];
    /** The layers that met, from the observed digits of the two effects (`met.layerOf`), sorted (SPEC 3.4). */
    layers: LayerId[];
    /** The union of the stated layers of the two items (layers.ts), as the witness stores it. */
    statedLayers: LayerId[];
    met: { code: string; actor: string | null; layerOf: [LayerId, LayerId]; layerEvidence: [Evidence, Evidence]; reason: string }; labKeys: string[] }
  | { pair: string; family: Pair['kind']; state: 'excluded'; evidence: 'anchored'; rule: string; list: 'frozen' | 'amended';
    /** A frozen rule: its cause; an amended rule: its label (`no interaction` or `no single-ply meet`). */
    label: string; cause: ExclusionCause | 'amended'; reason: string }
  | { pair: string; family: Pair['kind']; state: 'uncovered'; reason: string; stops?: Record<string, number> };

export type StatusKind = 'sets' | 'reads' | 'blocked';
export const STATUS_KINDS: readonly StatusKind[] = ['sets', 'reads', 'blocked'];
/** `at` is the ply. layers.ts states no item x status cell, so every cell is executed (the tag keeps the axis uniform). */
export type StatusCell = Partial<Record<StatusKind, { evidence: Evidence; at: string }>>;

/** `excluded` holds both lists; `amended` counts the cells of an AMENDED rule (valid under the frozen list alone). */
export interface FamilyCounts { raw: number; excluded: number; amended: number; valid: number; covered: number; uncovered: number; productOnly: number }

export interface EvidenceCounts { executed: number; anchored: number }

/** What happened to the stored witnesses on this bundle. */
export interface InputCheck {
  stored: number;
  used: number;
  /** Stored witnesses of a pair that an exclusion rule now removes. */
  nowExcluded: string[];
  /** Stored witnesses that do not hold here: the pair becomes uncovered with this reason. */
  failed: { pair: string; reason: string }[];
}

export interface InteractionMatrix {
  schemaVersion: number;
  engine: EngineIdentity;
  /** Not in the digest: where the witnesses come from and the wall times. */
  run: { witnessSource: string; seconds: Record<string, number> };
  seed: number;
  universe: string;
  layers: { definitions: Readonly<Record<LayerId, string>>; steps: { id: string; layer: LayerId | null; phase: string; what: string; file: string; anchor: string }[] };
  items: ItemRow[];
  bookkeeping: { id: string; steps: string[]; note: string }[];
  input: InputCheck;
  pairs: PairCell[];
  /** item key -> status id -> cell; an absent status is none. */
  statusCells: Record<string, Record<string, StatusCell>>;
  /** Plies (per status, summed over items) whose off switch also changes another field: no reads or blocked cell comes from them. */
  statusOffMixed: Record<string, number>;
  triples: {
    universe: number; valid: number; pairwiseCovered: number;
    direct: { count: number; list: { triple: string; scenario: string }[] };
    note: string;
  };
  findings: { id: string; title: string; lab: boolean; active: string[]; cells: { pair: string; state: PairCell['state'] }[]; error?: string }[];
  /** Every contradiction of every item, flat: the item, the layer and the fixture ply. */
  contradictions: { item: string; layer: LayerId; at: string }[];
  /** Executed pair-code digits outside the item's stated layers: the pair, the item, the layer and the witness ply. */
  pairContradictions: { pair: string; item: string; layer: LayerId; at: string }[];
  /** Active fixture plies that execution places in no layer (the item's moves change only through legality). */
  unplaced: { item: string; at: string }[];
  counts: {
    pairs: Record<Pair['kind'] | 'all', FamilyCounts>;
    statusCells: Record<StatusKind | 'none', number>;
    items: { hooks: number; powers: number; cards: number; statuses: number; bookkeeping: number; contradictions: number; contradictedItems: number; unplaced: number };
    triples: { universe: number; valid: number; pairwiseCovered: number; direct: number };
    /** Executed against anchored, per axis. Pair cells: covered are executed, excluded anchored (uncovered claim nothing). Status cells: one per kind entry. Layer digits: per factor and all; the pair codes: per digit. */
    evidence: {
      pairCells: EvidenceCounts & { none: number };
      pairCodeDigits: EvidenceCounts & { contradicted: number };
      statusCells: EvidenceCounts;
      layerDigits: Record<Factor | 'all', EvidenceCounts & { contradicted: number }>;
    };
  };
  sha256: string;
}

// --- Small helpers -----------------------------------------------------------------------------------

const clone = <X>(x: X): X => JSON.parse(JSON.stringify(x)) as X;

function withPatch<X>(api: Api, patch: Partial<Rules>, fn: () => X): X {
  api.setRules(clone(patch));
  try { return fn(); } finally { api.setRules(); }
}

/** Run `fn` under `rules`, then put `patch` back in force. */
function under<X>(api: Api, rules: Partial<Rules>, patch: Partial<Rules>, fn: () => X): X {
  api.setRules(clone(rules));
  try { return fn(); } finally { api.setRules(clone(patch)); }
}

const STATUS_DETECTORS = new WeakMap<Api, Map<string, Detector>>();
function statusDetectorOf(api: Api, id: string): Detector {
  let m = STATUS_DETECTORS.get(api);
  if (!m) { m = new Map(statusDetectors().map(d => [d.item.id, d])); STATUS_DETECTORS.set(api, m); }
  const d = m.get(id);
  if (!d) throw new Error(`no status detector ${id}`);
  return d;
}
const detector = (api: Api, item: ItemRef): Detector => (item.factor === 'status' ? statusDetectorOf(api, item.id) : detectorOf(api, item));

/** The plies of a scenario on this bundle: each stored move must be legal. Resets the rules after. */
function play(api: Api, s: Scenario): Ply[] {
  return withPatch(api, s.rules, () => {
    let pos = scenarioStart(api, s);
    const out: Ply[] = [];
    for (const [index, m] of s.moves.entries()) {
      const legal = api.legalMoves(pos);
      const move = findLegal(legal, m);
      if (!move) throw new Error(`${s.id}: move ${index} ${canon(m)} is not legal`);
      const after = api.makeMove(pos, move);
      out.push({ index, before: pos, move, after, legalBefore: legal });
      pos = after;
    }
    return out;
  });
}

/** One executed scenario: fixture or witness, with its patch and plies. */
interface Run { id: string; kind: 'fixture' | 'witness'; patch: Partial<Rules>; plies: Ply[]; item?: string; witness?: PairWitness }

/** The piece types that own a hook (registry `PIECES`). */
const hookTypes = (api: Api, hook: string): number[] =>
  api.PIECES.filter(p => (p.hooks as readonly string[]).includes(hook) && p.type !== null).map(p => p.type as number);

/**
 * The restriction hooks: they define no move, they restrict the moves of pieces (detect-hooks.ts,
 * the header note "Restriction hooks ... have no move of their own").
 */
export const RESTRICTION_HOOKS: readonly string[] = ['royal', 'noKingCapture', 'immune', 'noCapture', 'onePerArmy'];

/**
 * Is `m` in `pos` a move of the item itself (live rules in force)? A hook: a hook move made by a piece
 * of the hook's type, or lent by Control or Mimic. A restriction hook has no move of its own: the
 * moves it restricts are its piece's ordinary moves. A card or a power: `direct`.
 */
function ownMove(api: Api, d: Detector, pos: Position, m: Move, after?: Position): boolean {
  if (d.item.factor === 'hook') {
    if (RESTRICTION_HOOKS.includes(d.item.id)) return false;
    if (!d.hookMove?.(api, pos, m)) return false;
    if (m.power && LEND_TAGS.includes(m.power)) return true;
    return !m.drop && pos.board[m.from] !== 0 && hookTypes(api, d.item.id).includes(api.typeOf(pos.board[m.from]));
  }
  const ply: Ply = { index: 0, before: pos, move: m, after: after ?? api.makeMove(pos, m), legalBefore: [] };
  return d.direct(api, ply, { mover: pos.turn, rules: api.RULES, patch: {} });
}

const isAlwaysOn = (api: Api, item: ItemRef): boolean => item.factor === 'power' && alwaysOn(api, item.id as PowerName);
const kingMoves = (api: Api, pos: Position, m: Move): boolean => !m.drop && pos.board[m.from] !== 0 && api.typeOf(pos.board[m.from]) === api.K;

/** The attack map of a board under the live rules: one bit per square and side. */
function attackMap(api: Api, board: Uint8Array): string {
  let s = '';
  for (const by of [0, 1] as Color[]) for (let sq = 0; sq < 64; sq++) s += api.isAttacked(board, sq, by) ? '1' : '0';
  return s;
}

/** Fields that every move writes (the four bookkeeping statuses) and the board. */
const BOOK_FIELDS = new Set(['board', 'turn', 'halfmove', 'ply', 'move']);

/** The non-bookkeeping position fields that differ between two positions. */
function changedFields(a: Position, b: Position): string[] {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].filter(k => !BOOK_FIELDS.has(k) && canon((a as unknown as Record<string, unknown>)[k]) !== canon((b as unknown as Record<string, unknown>)[k])).sort();
}

/** The landing square holds another byte than the mover (promotion, SPENT, a morph) or the mover left (selfRemove). */
function landingChanged(api: Api, p: Ply): boolean {
  if (api.isStill(p.move)) return false;
  if (p.move.selfRemove) return true;
  return p.after.board[p.move.to] !== api.moverOf(p.before.board, p.move, p.before.turn);
}

/**
 * The squares a move acts on: its from square and the other squares it lands on or clears. A Death
 * Touch shot (from 50, to 50, capture 43) and the king's ordinary capture (50 to 43, capture 43) act on
 * the same squares; so do a March double step and the Strike-tagged step it replaces.
 */
const spanOf = (m: Move): string => `${m.from}:${[...new Set([m.to, ...(m.captures ?? [])])].filter(s => s !== m.from).sort((a, b) => a - b).join(',')}`;

/** A position without the fields that the generation filters read: the marks (G7, G8) and the free state (G5). */
const unfiltered = (pos: Position): Position => ({ ...pos, marks: undefined, free: undefined });

/**
 * The stated layer of the generation step of an item: the layer that a changed foreign move takes when
 * no filter removes it. Candidates are the item's steps of phase `generation` at L1 or L3 (a filter
 * step is left out: no filter acted). An always-on power takes L1 when it states one (a geometry
 * rewrite); else L3 when stated; else the first candidate; else the first stated layer.
 */
function generationLayer(api: Api, item: ItemRef): LayerId {
  const candidates = [...new Set(stepIdsOf(item).filter(id => STEPS.find(s => s.id === id)?.phase === 'generation').map(stepLayer)
    .filter((l): l is LayerId => l === 'L1' || l === 'L3'))].sort();
  if (isAlwaysOn(api, item) && candidates.includes('L1')) return 'L1';
  if (candidates.includes('L3')) return 'L3';
  return candidates[0] ?? statedLayers(item)[0] ?? 'L3';
}

/**
 * What the intercept of `d` changes, by layer (OUT/layer-decisions.md section 5, run 8):
 * - L1: removing it changes the attack map (whether or not a legal move changes). Tested first.
 * - An off-only move that is not the item's own but acts on the same squares as an on-only own move
 *   stands in for that own move (`spanOf`): it counts as an own change, not a foreign one.
 * - L2: a changed foreign move that a filter removes. The move is absent from the legal set of one
 *   state, and that state still generates it in `pseudoMoves` (king safety removes it) or generates it
 *   once its marks and free state are cleared (a mark or free filter removes it).
 * - A changed foreign move that no filter removes changed in generation: the item's stated layer of its
 *   generation step (`generationLayer`), tagged `stated` (the evidence is then anchored, not executed).
 * - L3: only its own moves change, and at least one of them in generation.
 * - L4: only the result changes.
 * Own moves that change only through legality: no layer (null).
 */
function interceptLayer(api: Api, p: Ply, d: Detector, i: Intercept, patch: Partial<Rules>): { layer: LayerId; what: string; stated?: true } | null {
  if (i.refused !== undefined) return null;
  const on = attackMap(api, p.before.board);
  const off = under(api, i.rules, patch, () => attackMap(api, i.pos.board));
  if (on !== off) return { layer: 'L1', what: 'removing it changes the attack map' };
  if (!i.active) return null;
  const ownOn = i.onlyOn.filter(m => ownMove(api, d, p.before, m));
  const foreignOn = i.onlyOn.filter(m => !ownMove(api, d, p.before, m));
  const ownSpans = new Set(ownOn.map(spanOf));
  const foreignOff = under(api, i.rules, patch, () => i.onlyOff.filter(m => !ownMove(api, d, i.pos, m))).filter(m => !ownSpans.has(spanOf(m)));
  const pseudoOn = api.pseudoMoves(p.before), pseudoOff = under(api, i.rules, patch, () => api.pseudoMoves(i.pos));
  if (foreignOn.length || foreignOff.length) {
    const rawOn = api.pseudoMoves(unfiltered(p.before)), rawOff = under(api, i.rules, patch, () => api.pseudoMoves(unfiltered(i.pos)));
    const filtered = foreignOff.some(m => findLegal(pseudoOn, m) || findLegal(rawOn, m)) || foreignOn.some(m => findLegal(pseudoOff, m) || findLegal(rawOff, m));
    if (filtered) return { layer: 'L2', what: `removing it changes moves that are not its own, and a filter removes one (+${i.onlyOff.length} -${i.onlyOn.length})` };
    return { layer: generationLayer(api, d.item), what: `removing it changes moves that are not its own in generation: the stated layer of its generation step (+${i.onlyOff.length} -${i.onlyOn.length})`, stated: true };
  }
  if (i.onlyOn.length || i.onlyOff.length) {
    // L3 is generation: an own move that the other state still generates changes only through legality.
    const generated = i.onlyOn.some(m => !findLegal(pseudoOff, m)) || i.onlyOff.some(m => !findLegal(pseudoOn, m));
    return generated ? { layer: 'L3', what: 'removing it changes only its own moves, in generation' } : null;
  }
  if (i.resultDiffers) return { layer: 'L4', what: 'removing it changes only the result of the move' };
  return null;
}

// --- Executed layers of an item ----------------------------------------------------------------------

/**
 * The position fields of each status (scout/statuses.md part 1 "field"). A signature reads only these:
 * an off switch may also touch another field (the drawnCard off masks `used`, which is a use count
 * when the side has no hand), and that is not the status.
 */
export const STATUS_FIELDS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  sideToMove: ['turn'], halfmoveClock: ['halfmove'], plyCount: ['ply'], moveNumber: ['move'], usedPowers: ['used'],
  frozen: ['marks'], warded: ['marks'], firewalled: ['marks'], markLeft: ['marks'], rescueWindow: ['marks'], freeMark: ['free'],
  hasted: ['haste', 'rage'], raging: ['haste', 'rage'], rageMust: ['haste', 'rage'], rallying: ['haste', 'rage'],
  lastCard: ['last'], drawnCard: ['drawn'], lostReserve: ['lost'], waitingGuard: ['waiting'], castleRight: ['castle'], enPassant: ['ep'],
  spent: ['board'], inCheck: [], markKind: [], holdsTurn: [],
});

/**
 * Does the off switch of a status change a field outside the status's own fields in `pos`? Then its
 * intercept test mixes two effects (the drawnCard off also zeroes a king power's use count), and the
 * matrix makes no reads or blocked cell from it; it counts such plies instead.
 */
function offTouchesOther(api: Api, d: Detector, pos: Position, patch: Partial<Rules>): boolean {
  const off = d.off?.(api, patch, pos);
  if (!off) return false;
  const own = STATUS_FIELDS[d.item.id] ?? [];
  const a = pos as unknown as Record<string, unknown>, b = off.pos as unknown as Record<string, unknown>;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].some(k => !own.includes(k) && canon(a[k]) !== canon(b[k]));
}

/**
 * Does the executed move give another result once the status is cleared, beyond the status's own
 * fields? A cleared field stays cleared in the result, so the own fields (the SPENT bits for spent) are
 * left out of the compare.
 */
function resultDiffersBeyond(api: Api, status: string, after: Position, offAfter: Position): boolean {
  const own = STATUS_FIELDS[status] ?? [];
  const strip = (x: Position): string => {
    const out = { ...normalForm(x) } as unknown as Record<string, unknown>;
    for (const k of own) if (k !== 'board') delete out[k];
    if (own.includes('board')) out.board = x.board.map(b => b & ~api.SPENT);
    return canon(out);
  };
  return strip(after) !== strip(offAfter);
}

/** The signature of a status in `pos`: what its `off()` removes from the status's own fields, or null when nothing (or no off). */
function statusSig(api: Api, d: Detector, pos: Position, patch: Partial<Rules>): string | null {
  const off = d.off?.(api, patch, pos);
  if (!off) return null;
  const a = pos as unknown as Record<string, unknown>, b = off.pos as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  const own = STATUS_FIELDS[d.item.id] ?? [];
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (!own.includes(k)) continue;
    if (k === 'board') {
      const sq: number[] = [];
      for (let s = 0; s < 64; s++) if (pos.board[s] !== off.pos.board[s]) sq.push(s, pos.board[s]);
      if (sq.length) out.board = sq;
    } else if (canon(a[k]) !== canon(b[k])) out[k] = a[k] ?? null;
  }
  return Object.keys(out).length ? canon(out) : null;
}

/**
 * Does the item generate the move (L3 is the generation of the item's own move)? An always-on power
 * writes no tag: its king move is its own generation only when the off state does not generate it.
 * A king step that the item only makes legal (the off state generates it, and king safety then drops
 * it) is not a generation. A tagged move, or an item with no off state, counts as generated.
 */
function generatedBy(api: Api, p: Ply, d: Detector, patch: Partial<Rules>): boolean {
  if (!isAlwaysOn(api, d.item)) return true;
  const i = intercept(api, p, d, patch);
  if (!i || i.refused !== undefined) return true;
  return !under(api, i.rules, patch, () => findLegal(api.pseudoMoves(i.pos), p.move) !== undefined);
}

/**
 * The layers an item uses by execution, over the plies of its own fixtures (patch in force). The
 * rules are fixed before the count (OUT/layer-decisions.md); none names an item.
 * - L3: the item's own move writes the board (a still move, a mark or a draw, writes no square), and
 *   the item generates it (`generatedBy`: an always-on power's king move counts only when the off
 *   state does not generate it).
 * - L1 instead of L3: an always-on power's own move by a piece other than the king (a geometry
 *   rewrite of other pieces: always-on March and Leap, the Darkness pawn verbs).
 * - L4: the item's own move changes the landing byte; for a card or a tagged power also when it holds
 *   the turn or writes a non-bookkeeping field. A hook has no off switch, so execution cannot tell its
 *   writes from a carrier's or from what every move writes; only the landing byte, which the move
 *   shape fixes, counts for it. An always-on power spends nothing and holds no turn.
 * - The intercept test of a card or a power: `interceptLayer` (L1 the attack map, L2 moves that are
 *   not its own, L3 only its own moves with one in generation, L4 only the result).
 * - A status: L4 when a ply writes it (what its off switch removes differs before and after); L1 when
 *   clearing it changes the attack map. Clearing a status changes the legal set both through filters
 *   (L2) and through generation (L3), and the two do not separate by execution, so it gives no L2 or L3.
 */
function observedLayers(api: Api, item: ItemRef, runs: readonly Run[], unplaced: string[]): Partial<Record<LayerId, string>> {
  const d = detector(api, item);
  const out: Partial<Record<LayerId, string>> = {};
  const legalityOnly = (at: string, what: string) => { if (!unplaced.includes(`${at}: ${what}`)) unplaced.push(`${at}: ${what}`); };
  const add = (l: LayerId, where: string) => { if (!out[l]) out[l] = where; };
  for (const run of runs) {
    withPatch(api, run.patch, () => {
      for (const p of run.plies) {
        const at = `${run.id}#${p.index}`;
        if (item.factor === 'status') {
          if (d.off) {
            const before = statusSig(api, d, p.before, run.patch);
            if (statusSig(api, d, p.after, run.patch) !== before) add('L4', `${at}: the move writes it`);
            if (before !== null && !offTouchesOther(api, d, p.before, run.patch)) {
              const i = intercept(api, p, d, run.patch);
              const l = i ? interceptLayer(api, p, d, i, run.patch) : null;
              if (l?.layer === 'L1') add('L1', `${at}: ${l.what}`);
            }
          }
          continue;
        }
        if (ownMove(api, d, p.before, p.move, p.after)) {
          if (!api.isStill(p.move)) {
            const l: LayerId = isAlwaysOn(api, item) && !kingMoves(api, p.before, p.move) ? 'L1' : 'L3';
            if (l === 'L1' || generatedBy(api, p, d, run.patch)) add(l, `${at}: its own move${l === 'L1' ? ' by a piece other than the king' : ''} writes the board`);
            else legalityOnly(at, 'its own move is generated with the item off too: it changes only through legality');
          }
          if (landingChanged(api, p)) add('L4', `${at}: its own move changes the landing byte`);
          else if (item.factor === 'card' || (item.factor === 'power' && !isAlwaysOn(api, item))) {
            const fields = changedFields(p.before, p.after);
            if (p.after.turn === p.before.turn) add('L4', `${at}: its own move holds the turn`);
            else if (fields.length) add('L4', `${at}: its own move writes ${fields.join(', ')}`);
          }
        }
        if (item.factor !== 'hook') {
          const i = intercept(api, p, d, run.patch);
          const l = i ? interceptLayer(api, p, d, i, run.patch) : null;
          if (l && !l.stated) add(l.layer, `${at}: ${l.what}`);
          else if (l) legalityOnly(at, l.what);
          else if (i?.active && i.refused === undefined) legalityOnly(at, `removing it changes only its own moves, through legality (+${i.onlyOff.length} -${i.onlyOn.length})`);
        }
      }
    });
  }
  return out;
}

// --- Pair cells ---------------------------------------------------------------------------------------

/**
 * The layer of one item's effect in a meet, with its evidence. Executed: a direct own move L3 (L1 for
 * an always-on power's move by another piece), an intercepted hook move L3 when one of the hook moves
 * that the other item's intercept changes is the hook's own move, an intercept by `interceptLayer`.
 * Anchored: a hook that acts only on moves that are not its own (a restriction hook) has no off
 * switch, so its digit is its first stated L1 or L2 of layers.ts; an intercept that changes a foreign
 * move in generation takes the stated layer of the item's generation step (`interceptLayer`, `stated`);
 * an intercept that `interceptLayer` cannot place (a refused off state, or own moves that change only
 * through legality) takes the item's first stated layer.
 */
function kindLayer(api: Api, p: Ply, d: Detector, kind: ActiveKind, patch: Partial<Rules>, other: Detector): { layer: LayerId; evidence: Evidence } {
  const restriction = (): { layer: LayerId; evidence: Evidence } => ({ layer: statedLayers(d.item).find(l => l === 'L1' || l === 'L2') ?? 'L3', evidence: 'anchored' });
  if (kind === 'intercepted') {
    // The hook moves in exactly one legal set of the other item's intercept: L3 when one is the hook's own move.
    const i = intercept(api, p, other, patch);
    if (!i) return restriction();
    const own = i.onlyOn.some(m => d.hookMove?.(api, p.before, m) && ownMove(api, d, p.before, m))
      || under(api, i.rules, patch, () => i.onlyOff.some(m => d.hookMove?.(api, i.pos, m) && ownMove(api, d, i.pos, m)));
    return own ? { layer: 'L3', evidence: 'executed' } : restriction();
  }
  if (kind === 'direct') {
    if (d.item.factor === 'hook' && !ownMove(api, d, p.before, p.move, p.after)) return restriction();
    if (isAlwaysOn(api, d.item) && !kingMoves(api, p.before, p.move)) return { layer: 'L1', evidence: 'executed' };
    return { layer: 'L3', evidence: 'executed' };
  }
  const i = intercept(api, p, d, patch);
  const l = i ? interceptLayer(api, p, d, i, patch) : null;
  if (l) return { layer: l.layer, evidence: l.stated ? 'anchored' : 'executed' };
  return { layer: statedLayers(d.item)[0] ?? 'L3', evidence: 'anchored' };
}

const digitOf = (l: LayerId): string => l.slice(1);
const ACTOR = /^the intercept test of (\S+) changes a move of (\S+)$/;

/**
 * A covered cell when the stored witness meets again here with its stored kinds and its stored digests
 * (the legal set before the witness ply, every result position); else the reason it does not. So a live
 * rule change on a witness ply fails the matrix build too, not only the replay.
 */
function coveredCell(api: Api, pair: Pair, w: PairWitness, plies: readonly Ply[]): PairCell | { failed: string } {
  return withPatch(api, w.scenario.rules, () => {
    const p = plies[w.plyIndex];
    if (!p) return { failed: `the stored witness has no ply ${w.plyIndex}` };
    if (legalDigest(p.legalBefore) !== w.digests.legalBefore) return { failed: 'the legal set before the witness ply differs from its stored digest' };
    if (aftersDigest(plies.map(x => x.after)) !== w.digests.after) return { failed: 'a result position differs from its stored digest' };
    const [da, db] = pair.items.map(i => detector(api, i));
    const meet = pairMeets(api, p, da, db, { patch: w.scenario.rules });
    if (!meet.met || !meet.witness) return { failed: `the stored witness does not meet on this engine: ${meet.reason}` };
    if (canon(meet.witness) !== canon(w.kinds)) return { failed: `the stored witness meets with other kinds: ${meet.witness.join(', ')} against ${w.kinds.join(', ')}` };
    const ka = kindLayer(api, p, da, meet.witness[0], w.scenario.rules, db), kb = kindLayer(api, p, db, meet.witness[1], w.scenario.rules, da);
    const actor = ACTOR.exec(meet.reason)?.[1] ?? null;
    const op = actor === itemId(pair.items[0]) ? '>' : actor === itemId(pair.items[1]) ? '<' : '+';
    return {
      pair: pair.id, family: pair.kind, state: 'covered', evidence: 'executed', witness: w.scenario.id, kinds: meet.witness,
      layers: [...new Set([ka.layer, kb.layer])].sort(), statedLayers: [...meet.layers],
      met: { code: `${digitOf(ka.layer)}${op}${digitOf(kb.layer)}`, actor, layerOf: [ka.layer, kb.layer], layerEvidence: [ka.evidence, kb.evidence], reason: meet.reason },
      labKeys: [...w.labKeys],
    };
  });
}

// --- Status cells ---------------------------------------------------------------------------------------

/** The statuses of the matrix axis: the 21 with a real detector (SPEC 9 note 4). */
export const AXIS_STATUSES: readonly StatusId[] = STATUS_IDS.filter(s => !BOOKKEEPING.includes(s));

/** The mark statuses that only a mark move sets (scout/statuses.md 1.1 "set by": makeMove with a mark tag). */
const MARK_STATUSES: readonly StatusId[] = ['frozen', 'warded', 'firewalled'];

/**
 * Does the ply set status `s` (patch in force)? A field status: a present value that differs from the
 * one before. A mark status only on a mark move: the mark following its piece and the lapse are not a
 * set (markLeft and rescueWindow do count the lapse). Derived: gives check, holds the turn.
 */
function writesStatus(api: Api, s: StatusId, p: Ply, patch: Partial<Rules>): boolean {
  if (s === 'inCheck') return api.inCheck(p.after, (p.before.turn ^ 1) as Color);
  if (s === 'holdsTurn') return p.after.turn === p.before.turn;
  if (s === 'markKind') return false;
  if (MARK_STATUSES.includes(s) && !api.isMarkTag(p.move.power)) return false;
  const d = statusDetectorOf(api, s);
  const after = statusSig(api, d, p.after, patch);
  return after !== null && after !== statusSig(api, d, p.before, patch);
}

/**
 * The status cells of one item over its runs. `sets`: the item's own move writes the status.
 * `reads`: clearing the status removes a move of the item, or changes the result of the item's
 * executed move. `blocked`: clearing the status gives the item a move it does not have. A derived
 * status has no off switch: only `sets` is measured for it. Each cell is `executed`: layers.ts states
 * no item x status cell, so no cell is anchored.
 */
function statusCellsOf(api: Api, item: ItemRef, runs: readonly Run[], mixed: Record<string, number>): Record<string, StatusCell> {
  const d = detector(api, item);
  const out: Record<string, StatusCell> = {};
  const add = (s: string, k: StatusKind, where: string) => { const c = out[s] ?? (out[s] = {}); if (!c[k]) c[k] = { evidence: 'executed', at: where }; };
  for (const run of runs) {
    withPatch(api, run.patch, () => {
      for (const p of run.plies) {
        const at = `${run.id}#${p.index}`;
        const own = ownMove(api, d, p.before, p.move, p.after);
        for (const s of AXIS_STATUSES) {
          if (own && writesStatus(api, s, p, run.patch)) add(s, 'sets', at);
          const sd = statusDetectorOf(api, s);
          if (!sd.off || statusSig(api, sd, p.before, run.patch) === null) continue;
          if (offTouchesOther(api, sd, p.before, run.patch)) { mixed[s] = (mixed[s] ?? 0) + 1; continue; }
          const i = intercept(api, p, sd, run.patch);
          if (!i || !i.active || i.refused !== undefined) continue;
          if (i.onlyOff.length && i.onlyOff.some(m => ownMove(api, d, i.pos, m))) add(s, 'blocked', at);
          if (i.onlyOn.some(m => ownMove(api, d, p.before, m)) || (own && !!i.offAfter && resultDiffersBeyond(api, s, p.after, i.offAfter))) add(s, 'reads', at);
        }
      }
    });
  }
  return out;
}

// --- Inputs: fixtures and witnesses -------------------------------------------------------------------

function hookStyleRun(api: Api, fx: HookFixture): Run {
  let s: Scenario;
  try { s = fixtureScenario(api, fx); } finally { api.setRules(); }
  return { id: `${itemId(fx.item)}/${fx.id}`, kind: 'fixture', patch: s.rules, plies: play(api, s), item: itemId(fx.item) };
}

/** Every fixture of every item, as runs. */
export function fixtureRuns(api: Api): Run[] {
  const out: Run[] = [];
  for (const fx of HOOK_FIXTURES) out.push(hookStyleRun(api, fx));
  for (const fx of [...POWER_FIXTURES, ...POWER_STATE_FIXTURES.map(x => x.fixture)]) out.push(hookStyleRun(api, fx));
  for (const f of [...cardFixtures(api), ...statusFixtures(api)]) {
    const { scenario } = playFixture(api, f);
    out.push({ id: `${itemId(f.item)}/${f.id}`, kind: 'fixture', patch: f.rules, plies: play(api, scenario), item: itemId(f.item) });
  }
  return out;
}

export interface MatrixInput {
  seed: number;
  witnesses: readonly PairWitness[];
  uncovered: readonly UncoveredPair[];
  /** A path or "fresh pairwise run": not in the digest. */
  source: string;
  /** Wall times already spent (the pairwise run): not in the digest. */
  seconds?: Record<string, number>;
}

/** A matrix input from a coverage report of `cli.ts pairwise` (`result.witnesses`, `result.uncovered`). */
export function coverageInput(file: string): MatrixInput {
  const raw = JSON.parse(readFileSync(file, 'utf8')) as { options?: { seed?: number }; result?: { witnesses?: PairWitness[]; uncovered?: UncoveredPair[] } };
  if (!Array.isArray(raw.result?.witnesses) || !Array.isArray(raw.result?.uncovered)) throw new Error(`${file}: no result.witnesses or result.uncovered`);
  return { seed: raw.options?.seed ?? DEFAULT_MATRIX_SEED, witnesses: raw.result.witnesses, uncovered: raw.result.uncovered, source: file };
}

/**
 * The stored input of the default build: the one load seam. It reads the witness store (witness-store.ts,
 * SPEC 12 note 6). The store keeps no stop record, so an uncovered pair gets the generic reason.
 */
export function storedMatrixInput(): MatrixInput {
  const file = readStore();
  return { seed: file.seed, witnesses: expandWitnesses(file), uncovered: [], source: 'tools/rules-matrix/witnesses.json' };
}

/** The rule keys that enable an item, from the registry: hooks from their pieces, powers from their row, a card from the power of the same id. */
function ruleKeysOf(api: Api, item: ItemRef): string[] {
  if (item.factor === 'hook') return sortStr(api.PIECES.filter(p => (p.hooks as readonly string[]).includes(item.id)).flatMap(p => p.ruleKeys as readonly string[]));
  if (item.factor === 'power') return sortStr(api.POWERS_LIST.find(p => p.id === item.id)?.ruleKeys ?? []);
  if (item.factor === 'card') return sortStr(api.POWERS_LIST.find(p => p.id === item.id)?.ruleKeys ?? []);
  return [];
}
const sortStr = (xs: readonly string[]): string[] => [...new Set(xs)].sort();

const CAUSE_CODE: Readonly<Record<ExclusionCause | 'amended', string>> = Object.freeze({ setup: 'xS', admission: 'xA', 'type-gate': 'xT', dedup: 'xD', amended: 'xM' });

/** Build the matrix from witnesses on this bundle. `checkout` is read for the layer anchors. */
export function buildMatrix(api: Api, identity: EngineIdentity, input: MatrixInput, checkout: string): InteractionMatrix {
  const t0 = performance.now();
  const missing = verifyAnchors(f => readFileSync(join(checkout, f), 'utf8'));
  if (missing.length) throw new Error(`layer anchors do not match once: ${missing.map(m => `${m.step.id} (${m.count})`).join(', ')}`);

  const hookItems: ItemRef[] = HOOKS.map(id => ({ factor: 'hook', id }));
  const powerItems: ItemRef[] = powers(api).map(id => ({ factor: 'power', id }));
  const cardItems: ItemRef[] = cards(api).map(id => ({ factor: 'card', id }));
  const statusItems: ItemRef[] = AXIS_STATUSES.map(id => ({ factor: 'status', id }));

  // Runs: fixtures, then the stored witnesses in universe order. A witness of a pair that an exclusion
  // rule now removes, or one whose moves no longer play, does not become a run.
  const fixtures = fixtureRuns(api);
  const universe = pairUniverse(api);
  const byId = new Map(universe.map(p => [p.id, p]));
  const order = new Map(universe.map((p, i) => [p.id, i]));
  const witnesses = [...input.witnesses].sort((a, b) => (order.get(a.pair) ?? 0) - (order.get(b.pair) ?? 0));
  const inputCheck: InputCheck = { stored: witnesses.length, used: 0, nowExcluded: [], failed: [] };
  const failedBy = new Map<string, string>();
  const witnessRuns: Run[] = [];
  for (const w of witnesses) {
    const pair = byId.get(w.pair);
    if (!pair) { inputCheck.failed.push({ pair: w.pair, reason: 'not a pair of the universe' }); continue; }
    if (excludedBy(pair, 'amended')) { inputCheck.nowExcluded.push(w.pair); continue; }
    if (failedBy.has(w.pair) || witnessRuns.some(r => r.witness!.pair === w.pair)) { inputCheck.failed.push({ pair: w.pair, reason: 'a second stored witness of the pair' }); continue; }
    try {
      witnessRuns.push({ id: w.scenario.id, kind: 'witness', patch: w.scenario.rules, plies: play(api, w.scenario), witness: w });
    } catch (e) {
      failedBy.set(w.pair, `the stored witness does not play: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  const tRuns = performance.now();

  // Items: stated layers from layers.ts, executed layers from the fixtures, one digit per layer.
  const items: ItemRow[] = [];
  for (const item of [...hookItems, ...powerItems, ...cardItems, ...statusItems]) {
    const key = itemId(item);
    const own = fixtures.filter(r => r.item === key);
    const steps = stepIdsOf(item).map(id => ({ id, layer: stepLayer(id) }));
    const stated = statedLayers(item);
    const unplaced: string[] = [];
    const executed = observedLayers(api, item, own, unplaced);
    const digits: Partial<Record<LayerId, LayerDigit>> = {};
    for (const l of stated) {
      digits[l] = executed[l] ? { evidence: 'executed', at: executed[l]! }
        : { evidence: 'anchored', at: `layers.ts ${steps.filter(s => s.layer === l).map(s => s.id).join(', ')}` };
    }
    const name = item.factor === 'power' ? api.POWERS_LIST.find(p => p.id === item.id)!.name
      : item.factor === 'card' ? api.CARDS_LIST.find(c => c.id === item.id)!.name : item.id;
    items.push({
      key, factor: item.factor, id: item.id, name, stated, steps, executed, digits,
      contradictions: LAYER_IDS.filter(l => executed[l] && !stated.includes(l)).map(l => ({ layer: l, at: executed[l]! })), unplaced,
      ruleKeys: ruleKeysOf(api, item), fixtures: own.length,
    });
  }
  const tItems = performance.now();

  // Pairs: excluded (frozen, then amended), covered (the stored witness meets again with its kinds), else uncovered.
  const byPair = new Map(witnessRuns.map(r => [r.witness!.pair, r]));
  const uncoveredBy = new Map(input.uncovered.map(u => [u.pair, u]));
  const coveredRuns: Run[] = [];
  const pairs: PairCell[] = universe.map((pair): PairCell => {
    const rule = excludedBy(pair, 'amended');
    if (rule) {
      const frozen = 'cause' in rule;
      return {
        pair: pair.id, family: pair.kind, state: 'excluded', evidence: 'anchored', rule: rule.id, list: frozen ? 'frozen' : 'amended',
        label: frozen ? rule.cause : rule.label, cause: frozen ? rule.cause : 'amended', reason: frozen ? rule.reason : rule.argument,
      };
    }
    const run = byPair.get(pair.id);
    if (run) {
      const cell = coveredCell(api, pair, run.witness!, run.plies);
      if (!('failed' in cell)) { coveredRuns.push(run); return cell; }
      failedBy.set(pair.id, cell.failed);
    }
    const failed = failedBy.get(pair.id);
    if (failed) {
      inputCheck.failed.push({ pair: pair.id, reason: failed });
      return { pair: pair.id, family: pair.kind, state: 'uncovered', reason: failed };
    }
    const u = uncoveredBy.get(pair.id);
    if (!u) return { pair: pair.id, family: pair.kind, state: 'uncovered', reason: 'no witness and no stop record in the witness source' };
    return { pair: pair.id, family: pair.kind, state: 'uncovered', reason: u.reason, ...(u.stops ? { stops: { ...u.stops } } : {}) };
  });
  inputCheck.used = coveredRuns.length;
  inputCheck.failed.sort((a, b) => (order.get(a.pair) ?? 0) - (order.get(b.pair) ?? 0));
  const tPairs = performance.now();

  // Status cells: each hook, power and card over its fixtures and the witnesses that hold it.
  const statusCells: Record<string, Record<string, StatusCell>> = {};
  const statusOffMixed: Record<string, number> = {};
  for (const item of [...hookItems, ...powerItems, ...cardItems]) {
    const key = itemId(item);
    const runs = [...fixtures.filter(r => r.item === key), ...coveredRuns.filter(r => r.witness!.items.some(i => itemId(i) === key))];
    const cells = statusCellsOf(api, item, runs, statusOffMixed);
    const sorted: Record<string, StatusCell> = {};
    for (const s of AXIS_STATUSES) if (cells[s]) sorted[s] = cells[s];
    statusCells[key] = sorted;
  }
  const tStatus = performance.now();

  // Triples.
  const state = new Map(pairs.map(c => [c.pair, c.state]));
  let valid = 0, pairwiseCovered = 0;
  for (const h of hookItems) for (const c of cardItems) for (const p of powerItems) {
    const ids = [`${itemId(h)}|${itemId(c)}`, `${itemId(h)}|${itemId(p)}`, `${itemId(c)}|${itemId(p)}`].map(id => state.get(id));
    if (ids.every(s => s !== 'excluded')) valid++;
    if (ids.every(s => s === 'covered')) pairwiseCovered++;
  }
  const directTriples = new Map<string, string>();
  for (const run of coveredRuns) {
    const w = run.witness!;
    const third = w.family === 'HxC' ? powerItems : w.family === 'HxP' ? cardItems : hookItems;
    withPatch(api, run.patch, () => {
      const p = run.plies[w.plyIndex];
      const [da, db] = w.items.map(i => detector(api, i));
      const ctx = { mover: p.before.turn, rules: api.RULES, patch: run.patch };
      for (const t of third) {
        const dt = detector(api, t);
        const active = activeKinds(api, p, dt, { ...ctx, other: da }).length > 0 || (t.factor === 'hook' && activeKinds(api, p, dt, { ...ctx, other: db }).length > 0);
        if (!active) continue;
        const all = [...w.items, t];
        const key = [all.find(i => i.factor === 'hook')!, all.find(i => i.factor === 'card')!, all.find(i => i.factor === 'power')!].map(itemId).join('|');
        if (!directTriples.has(key)) directTriples.set(key, w.scenario.id);
      }
    });
  }
  const tTriples = performance.now();

  // Known findings: the items active on the shrunk ply, and their pair cells.
  const allItems = [...hookItems, ...powerItems, ...cardItems];
  const findings = FINDINGS.map(f => {
    const base = { id: f.id, title: f.title, lab: f.scope.lab };
    try {
      const active = withPatch(api, f.shrunk.rules, () => {
        const before = scenarioStart(api, f.shrunk);
        const legal = api.legalMoves(before);
        const move = findLegal(legal, f.shrunk.move);
        if (!move) throw new Error('the shrunk move is not legal on this engine');
        const p: Ply = { index: 0, before, move, after: api.makeMove(before, move), legalBefore: legal };
        const ctx = { mover: before.turn, rules: api.RULES, patch: f.shrunk.rules };
        const on = allItems.filter(i => i.factor !== 'hook' && activeKinds(api, p, detector(api, i), ctx).length > 0);
        const hooks = hookItems.filter(h => activeKinds(api, p, detector(api, h), ctx).length > 0
          || on.some(o => activeKinds(api, p, detector(api, h), { ...ctx, other: detector(api, o) }).includes('intercepted')));
        return [...hooks, ...on].map(itemId);
      });
      const cells = pairs.filter(c => { const [a, b] = c.pair.split('|'); return active.includes(a) && active.includes(b); }).map(c => ({ pair: c.pair, state: c.state }));
      return { ...base, active, cells };
    } catch (e) {
      return { ...base, active: [], cells: [], error: e instanceof Error ? e.message : String(e) };
    }
  });
  const tFindings = performance.now();

  // Counts.
  const fam = (k: Pair['kind'] | 'all'): FamilyCounts => {
    const cs = pairs.filter(c => k === 'all' || c.family === k);
    const cov = cs.filter((c): c is Extract<PairCell, { state: 'covered' }> => c.state === 'covered');
    return {
      raw: cs.length, excluded: cs.filter(c => c.state === 'excluded').length, amended: cs.filter(c => c.state === 'excluded' && c.list === 'amended').length,
      valid: cs.filter(c => c.state !== 'excluded').length,
      covered: cov.length, uncovered: cs.filter(c => c.state === 'uncovered').length,
      productOnly: cov.filter(c => !c.labKeys.length).length,
    };
  };
  const statusCounts: Record<StatusKind | 'none', number> = { sets: 0, reads: 0, blocked: 0, none: 0 };
  for (const item of allItems) for (const s of AXIS_STATUSES) {
    const c = statusCells[itemId(item)][s];
    if (!c) statusCounts.none++;
    else for (const k of STATUS_KINDS) if (c[k]) statusCounts[k]++;
  }
  // Evidence, per axis.
  const pairEv = { executed: 0, anchored: 0, none: 0 }, codeEv = { executed: 0, anchored: 0, contradicted: 0 }, statusEv: EvidenceCounts = { executed: 0, anchored: 0 };
  for (const c of pairs) {
    if (c.state === 'uncovered') { pairEv.none++; continue; }
    pairEv[c.evidence]++;
    if (c.state === 'covered') for (const e of c.met.layerEvidence) codeEv[e]++;
  }
  for (const row of Object.values(statusCells)) for (const cell of Object.values(row)) for (const k of STATUS_KINDS) if (cell[k]) statusEv[cell[k]!.evidence]++;
  const digitEv = (f: Factor | 'all') => {
    const out = { executed: 0, anchored: 0, contradicted: 0 };
    for (const i of items) {
      if (f !== 'all' && i.factor !== f) continue;
      for (const d of Object.values(i.digits)) out[d!.evidence]++;
      out.contradicted += i.contradictions.length;
    }
    return out;
  };
  const contradictions = items.flatMap(i => i.contradictions.map(c => ({ item: i.key, layer: c.layer, at: c.at })));
  const unplaced = items.flatMap(i => i.unplaced.map(at => ({ item: i.key, at })));
  const pairContradictions: InteractionMatrix['pairContradictions'] = [];
  for (const c of pairs) {
    if (c.state !== 'covered') continue;
    const ply = coveredRuns.find(r => r.witness!.pair === c.pair)!.witness!.plyIndex;
    c.pair.split('|').forEach((key, k) => {
      const layer = c.met.layerOf[k];
      if (c.met.layerEvidence[k] === 'executed' && !itemLayers(key).includes(layer)) pairContradictions.push({ pair: c.pair, item: key, layer, at: `${c.witness}#${ply}` });
    });
  }
  codeEv.contradicted = pairContradictions.length;

  const directList = [...directTriples.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([triple, scenario]) => ({ triple, scenario }));
  const triplesUniverse = hookItems.length * cardItems.length * powerItems.length;

  const m: InteractionMatrix = {
    schemaVersion: MATRIX_SCHEMA,
    engine: identity,
    run: {
      witnessSource: input.source,
      seconds: {
        ...(input.seconds ?? {}), runs: secs(tRuns - t0), items: secs(tItems - tRuns), pairs: secs(tPairs - tItems), statusCells: secs(tStatus - tPairs),
        triples: secs(tTriples - tStatus), findings: secs(tFindings - tTriples), build: secs(performance.now() - t0),
      },
    },
    seed: input.seed,
    universe: 'Pairwise (2-wise) over hooks, cards and powers: 648 + 216 + 432 = 1,296 pairs. The 7,776 triples are not the universe.',
    layers: { definitions: LAYERS, steps: STEPS.map(s => ({ id: s.id, layer: s.layer, phase: s.phase, what: s.what, file: s.file, anchor: s.anchor })) },
    items,
    bookkeeping: BOOKKEEPING.map(id => ({ id, steps: [...STATUS_STEPS[id]], note: 'every move writes it (SPEC 9 note 4): not on the status axis' })),
    input: inputCheck,
    pairs,
    statusCells,
    statusOffMixed: Object.fromEntries(Object.entries(statusOffMixed).sort()),
    triples: {
      universe: triplesUniverse, valid, pairwiseCovered,
      direct: { count: directList.length, list: directList },
      note: 'valid: all three pairs are valid; pairwise-covered: all three pairs are covered; direct: on one witness ply of a pair, the item of the third factor is active too (direct, intercept, or a hook intercepted by one of the pair items).',
    },
    findings,
    contradictions,
    pairContradictions,
    unplaced,
    counts: {
      pairs: { HxC: fam('HxC'), HxP: fam('HxP'), CxP: fam('CxP'), all: fam('all') },
      statusCells: statusCounts,
      items: { hooks: hookItems.length, powers: powerItems.length, cards: cardItems.length, statuses: statusItems.length, bookkeeping: BOOKKEEPING.length, contradictions: contradictions.length, contradictedItems: items.filter(i => i.contradictions.length).length, unplaced: unplaced.length },
      triples: { universe: triplesUniverse, valid, pairwiseCovered, direct: directList.length },
      evidence: {
        pairCells: pairEv, pairCodeDigits: codeEv, statusCells: statusEv,
        layerDigits: { hook: digitEv('hook'), power: digitEv('power'), card: digitEv('card'), status: digitEv('status'), all: digitEv('all') },
      },
    },
    sha256: '',
  };
  m.sha256 = matrixDigest(m);
  return m;
}

const secs = (ms: number): number => Number((ms / 1000).toFixed(2));

/**
 * sha256 of the canonical content without the engine identity, the run record (wall times, source) and
 * the digest itself. An uncovered cell counts by its pair and state only: its reason and stop record
 * come from the witness source (a fresh search has them, the store does not), so the stored build and
 * a fresh build of the same witnesses give one digest.
 */
export function matrixDigest(m: InteractionMatrix): string {
  const { engine: _e, run: _r, sha256: _s, ...content } = m;
  const pairs = content.pairs.map(c => (c.state === 'uncovered' ? { pair: c.pair, family: c.family, state: c.state } : c));
  return digest({ ...content, pairs });
}

/** A fresh matrix: the pairwise run (worker threads), then `buildMatrix`. It returns the witnesses too, for a replay. */
export async function emitMatrix(api: Api, identity: EngineIdentity, options: { seed?: number; checkout: string }): Promise<{ matrix: InteractionMatrix; witnesses: PairWitness[] }> {
  const seed = options.seed ?? DEFAULT_MATRIX_SEED;
  const t0 = performance.now();
  const r = await runPairwiseParallel(api, { seed, checkout: options.checkout });
  const pairwise = secs(performance.now() - t0);
  const matrix = buildMatrix(api, identity, { seed, witnesses: r.witnesses, uncovered: r.uncovered, source: `fresh pairwise run, seed ${seed}`, seconds: { pairwise } }, options.checkout);
  return { matrix, witnesses: r.witnesses };
}

// --- The layer verdict -----------------------------------------------------------------------------------

/**
 * An accepted layer exception: an item contradiction (`kind: 'item'`, an executed layer of the item's
 * fixtures that layers.ts does not state) or an executed pair-code digit outside the stated layers
 * (`kind: 'code'`, keyed by its pair). Each entry gives its reason and its section in OUT/layer-decisions.md.
 * A code entry is keyed by pair: a new witness store that moves the digit to another pair makes it open.
 */
export interface LayerException { kind: 'item' | 'code'; item: string; layer: LayerId; pair?: string; reason: string; see: string }

const SAFETY_REACH = 'King safety (a filter) removes a move of the other side in the on state, because of the item\'s own standing reach (L1). The attack map before the move does not change, so the observation rule reads the removal as L2.';
const SAFETY_DIRECT = 'The king move is Holy Light\'s own move, and the off state still generates it: king safety removes it there. The direct rule maps an always-on power\'s king move to L3 with no generation test, so the digit is L3 where Holy Light acts on king safety (its stated L2).';
const code = (pair: string, item: string, layer: LayerId, reason: string): LayerException => ({ kind: 'code', pair, item, layer, reason, see: 'OUT/layer-decisions.md section 6' });

/** The findings the layer verdict accepts: each with its reason. A finding that is not here fails the verdict. */
export const ACCEPTED_LAYER_EXCEPTIONS: readonly LayerException[] = [
  ...['hook:afterCaptureStep', 'card:Sacrifice', 'card:SkyLift', 'card:FireStarter', 'card:Morph', 'card:MorphB', 'card:MorphS']
    .map(a => code(`${a}|power:DeathTouch`, 'power:DeathTouch', 'L2', SAFETY_REACH)),
  code('card:Salvation|power:Leap', 'power:Leap', 'L2', SAFETY_REACH),
  ...['hook:noCapture', 'card:Haste', 'card:Rage', 'card:MirrorB', 'card:Rally']
    .map(a => code(`${a}|power:HolyLight`, 'power:HolyLight', 'L3', SAFETY_DIRECT)),
];

export interface LayerFinding { kind: 'item' | 'code'; item: string; layer: LayerId; pair?: string; at: string }

/**
 * The one verdict of `matrix`, `matrix --check` (with the digest) and the `all` bar: every item
 * contradiction and every executed code digit outside the stated layers is on the accepted list, or the
 * verdict is FAIL. `stale` lists the accepted entries that no longer occur.
 */
export function layerVerdict(m: Pick<InteractionMatrix, 'contradictions' | 'pairContradictions'>, accepted: readonly LayerException[] = ACCEPTED_LAYER_EXCEPTIONS): { pass: boolean; accepted: LayerFinding[]; open: LayerFinding[]; stale: LayerException[] } {
  const all: LayerFinding[] = [
    ...m.contradictions.map(c => ({ kind: 'item' as const, item: c.item, layer: c.layer, at: c.at })),
    ...m.pairContradictions.map(c => ({ kind: 'code' as const, item: c.item, layer: c.layer, pair: c.pair, at: c.at })),
  ];
  const matches = (e: LayerException, f: LayerFinding) => e.kind === f.kind && e.item === f.item && e.layer === f.layer && (e.kind === 'item' || e.pair === f.pair);
  const ok = all.filter(f => accepted.some(e => matches(e, f)));
  const open = all.filter(f => !accepted.some(e => matches(e, f)));
  return { pass: open.length === 0, accepted: ok, open, stale: accepted.filter(e => !all.some(f => matches(e, f))) };
}

/** One summary line of the layer verdict for the CLI and the `all` bar. */
export function layerVerdictText(v: ReturnType<typeof layerVerdict>): string {
  return `layer exceptions: open ${v.open.length}${v.open.length ? ` (${v.open.map(f => `${f.pair ? `${f.pair} ` : ''}${f.item} ${f.layer}`).join('; ')})` : ''}, accepted ${v.accepted.length}${v.stale.length ? `, accepted entries that no longer occur ${v.stale.length}` : ''}`;
}

/** The stored digest record: the schema, the counts and the sha256. */
export interface MatrixDigestFile { schemaVersion: number; seed: number; sha256: string; counts: InteractionMatrix['counts'] }
export const digestRecord = (m: InteractionMatrix): MatrixDigestFile => ({ schemaVersion: m.schemaVersion, seed: m.seed, sha256: m.sha256, counts: m.counts });

// --- The markdown view ----------------------------------------------------------------------------------

const pct = (n: number, d: number): string => (d ? `${(100 * n / d).toFixed(1)}%` : '-');
const FLIP: Readonly<Record<string, string>> = { '>': '<', '<': '>', '+': '+' };

/** A code digit: an anchored digit carries a `'` mark. */
const markDigit = (l: LayerId, e: Evidence): string => `${digitOf(l)}${e === 'anchored' ? "'" : ''}`;

/** The text of a pair cell seen from `row`: covered "a?b" with the row item's layer first, an exclusion code, or blank. */
function cellText(c: PairCell | undefined, rowFirst: boolean): string {
  if (!c) return '?';
  if (c.state === 'excluded') return CAUSE_CODE[c.cause];
  if (c.state === 'uncovered') return '';
  const [la, lb] = c.met.layerOf, [ea, eb] = c.met.layerEvidence, op = c.met.code[1];
  return (rowFirst ? `${markDigit(la, ea)}${op}${markDigit(lb, eb)}` : `${markDigit(lb, eb)}${FLIP[op]}${markDigit(la, ea)}`);
}

/** A line wrapped at about `width` characters; it keeps its indent, and continuation lines get two more spaces. */
function wrap(line: string, width = 110): string[] {
  const indent = /^ */.exec(line)![0], next = `${indent}  `;
  const out: string[] = [];
  let cur = indent;
  for (const word of line.slice(indent.length).split(' ')) {
    if (cur.trim() && cur.length + 1 + word.length > width) { out.push(cur); cur = next + word; } else cur = cur.trim() ? `${cur} ${word}` : cur + word;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

function table(head: string[], rows: string[][]): string[] {
  return [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map(r => `| ${r.join(' | ')} |`)];
}

/** One grid: `rows` x `cols`, cells from the pair map, with the row item's layer first. */
function grid(title: string, rows: ItemRef[], cols: ItemRef[], label: (i: ItemRef) => string, cells: Map<string, PairCell>): string[] {
  const head = ['', ...cols.map(label)];
  const body = rows.map(r => [r.id, ...cols.map(c => {
    const direct = cells.get(`${itemId(r)}|${itemId(c)}`);
    return direct ? cellText(direct, true) : cellText(cells.get(`${itemId(c)}|${itemId(r)}`), false);
  })]);
  return [`### ${title}`, '', ...table(head, body), ''];
}

export function matrixMarkdown(m: InteractionMatrix): string {
  const cells = new Map(m.pairs.map(c => [c.pair, c]));
  const of = (f: Factor): ItemRef[] => m.items.filter(i => i.factor === f).map(i => ({ factor: f, id: i.id }));
  const hooks = of('hook'), powersR = of('power'), cardsR = of('card');
  const hl = (i: ItemRef) => HOOK_LABELS[i.id] ?? i.id, pl = (i: ItemRef) => POWER_LABELS[i.id] ?? i.id;
  const half = Math.ceil(hooks.length / 2);
  const c = m.counts.pairs, ev = m.counts.evidence;
  const famRow = (k: Pair['kind'] | 'all') => [k === 'all' ? 'total' : k, `${c[k].raw}`, `${c[k].excluded}`, `${c[k].amended}`, `${c[k].valid}`, `${c[k].covered} (${pct(c[k].covered, c[k].valid)})`, `${c[k].uncovered}`, `${c[k].productOnly}`];
  const covered = m.pairs.filter((x): x is Extract<PairCell, { state: 'covered' }> => x.state === 'covered');
  const codes = new Map<string, number>();
  for (const x of covered) { const k = cellText(x, true); codes.set(k, (codes.get(k) ?? 0) + 1); }
  const byRule = new Map<string, { list: string; label: string; ids: string[] }>();
  for (const x of m.pairs) if (x.state === 'excluded') {
    const r = byRule.get(x.rule) ?? { list: x.list, label: x.label, ids: [] };
    r.ids.push(x.pair);
    byRule.set(x.rule, r);
  }
  const statusCols = AXIS_STATUSES.map(s => STATUS_LABELS[s] ?? s);
  const short: Readonly<Record<StatusKind, string>> = { sets: 'S', reads: 'R', blocked: 'B' };
  const statusRow = (key: string, label: string) => [label, ...AXIS_STATUSES.map(s => {
    const x = m.statusCells[key]?.[s];
    return x ? STATUS_KINDS.filter(k => x[k]).map(k => short[k]).join('') : '';
  })];
  const digitText = (i: ItemRow): string => LAYER_IDS.flatMap(l => {
    const d = i.digits[l];
    if (d) return [d.evidence === 'executed' ? l : `(${l})`];
    return i.contradictions.some(x => x.layer === l) ? [`!${l}`] : [];
  }).join(' ') || '-';
  const layerList = (l: LayerId, f: Factor) => m.items.filter(i => i.factor === f && i.stated.includes(l)).map(i => (i.digits[l]?.evidence === 'executed' ? i.id : `(${i.id})`)).join(', ') || '-';
  const verdict = layerVerdict(m);
  const l4Digits = covered.reduce((n, x) => n + x.met.layerOf.filter(l => l === 'L4').length, 0);
  const l4Stated = covered.filter(x => x.statedLayers.includes('L4')).length;
  const mirrorHead = m.items.filter(i => i.steps.some(st => st.id === 'MIRROR.isAttacked'));
  const noGate = [
    "K.step2 (its anchor is the Mercy line; the Darkness gate on the next line is not part of it)",
    "the MirrorB branch of genPowerMoves (no step anchors it; card:MirrorB states G6, M12 and the copied cards' steps)",
    `MIRROR.isAttacked (the function head; ${mirrorHead.length} items list it: ${mirrorHead.map(i => i.key).join(', ')})`,
  ].join('; ');
  const dRow = (k: Factor | 'all') => [k === 'all' ? 'all' : k === 'status' ? 'statuses' : `${k}s`, `${ev.layerDigits[k].executed}`, `${ev.layerDigits[k].anchored}`, `${ev.layerDigits[k].contradicted}`];

  return [
    '# Interaction matrix',
    '',
    `Engine ${m.engine.commit.slice(0, 9)}${m.engine.dirty ? ' (dirty)' : ''}, source digest ${m.engine.sourceDigest.slice(0, 12)}. Seed ${m.seed}. Content sha256 ${m.sha256.slice(0, 16)}.`,
    ...wrap(`Witnesses: ${m.run.witnessSource}. Wall time (s): ${Object.entries(m.run.seconds).map(([k, v]) => `${k} ${v}`).join(', ')}.`),
    '',
    m.universe,
    'The stated layers come from layers.ts only. A covered cell comes from a stored witness that meets again on this engine with its stored kinds and its stored digests (the legal set before the witness ply and every result position).',
    'The matrix gives the layer set of each item and the layers of each meet. It gives no resolution order and no precedence between items.',
    ...wrap(`What guards what: \`matrix --check\` compares the matrix content with its stored digest, so it guards the content of this file. Engine behaviour is guarded by the witness replay (the legal set, result and kinds digests), by the digest check of each covered cell, and by the invariants, on the stored witness plies only. A layer anchor checks that one text occurs once in the engine; it checks no gate. Anchors that carry no gate: ${noGate}.`),
    '',
    '## Counts',
    '',
    ...table(['Family', 'Raw', 'Excluded', 'Of them amended', 'Valid', 'Covered', 'Uncovered', 'Product only'], (['HxC', 'HxP', 'CxP', 'all'] as const).map(famRow)),
    '',
    ...wrap(`Stored witnesses: ${m.input.stored}; covered here ${m.input.used}; now excluded ${m.input.nowExcluded.length}; no longer hold ${m.input.failed.length}.`),
    `Status cells (${m.counts.items.hooks + m.counts.items.powers + m.counts.items.cards} items x ${AXIS_STATUSES.length} statuses): sets ${m.counts.statusCells.sets}, reads ${m.counts.statusCells.reads}, blocked ${m.counts.statusCells.blocked}, none ${m.counts.statusCells.none}.`,
    `Triples: ${m.counts.triples.universe}; valid ${m.counts.triples.valid}; pairwise-covered ${m.counts.triples.pairwiseCovered}; witnessed directly on one ply ${m.counts.triples.direct}.`,
    `Layer contradictions (an executed layer that layers.ts does not state): ${m.counts.items.contradictions} in ${m.counts.items.contradictedItems} items; pair-code digits outside the stated layers ${m.pairContradictions.length}; active plies with no executed layer ${m.counts.items.unplaced}.`,
    '',
    '## Evidence',
    '',
    '`executed`: a witness replay or an intercept test on this engine bundle shows it. `anchored`: stated in layers.ts, with its engine anchor matched once, and nothing more.',
    '',
    ...table(['Axis', 'Executed', 'Anchored', 'Other'], [
      ['pair cells', `${ev.pairCells.executed} (covered)`, `${ev.pairCells.anchored} (excluded by a rule)`, `${ev.pairCells.none} uncovered: no claim`],
      ['pair code digits', `${ev.pairCodeDigits.executed}`, `${ev.pairCodeDigits.anchored}`, `${ev.pairCodeDigits.contradicted} executed outside the stated layers`],
      ['status cell entries', `${ev.statusCells.executed}`, `${ev.statusCells.anchored}`, 'layers.ts states no item x status cell'],
    ]),
    '',
    ...table(['Layer digits', 'Executed', 'Anchored', 'Contradicted'], (['hook', 'power', 'card', 'status', 'all'] as const).map(dRow)),
    '',
    '## Legend',
    '',
    ...wrap('- A covered cell shows the layer of each effect that met, the row item first: `2>3` the row item (L2) acts on a move of the column item (L3); `3<2` the column item acts on the row item; `3+3` both co-act: they act on the same move or the same piece. The operator names an actor; it shows no precedence.'),
    ...wrap("- A digit with a `'` is anchored: the restriction hook's stated L1 or L2 (it has no off switch), the stated layer of the generation step of an intercept that changes another item's move in generation, or the stated layer of an intercept that cannot be placed. A digit without it is executed."),
    ...wrap('- The executed layer of an effect: a direct own move 3 (1 for an always-on power acting through a piece other than the king); a hook move that the other item changes (intercepted) 3; an intercept 1 when removing the item changes the attack map, 2 when it changes a move that is not its own and a filter (king safety, a mark or the free state) removes that move, 3 when it changes only its own moves (an off-only move on the same squares as an on-only own move counts as its own), 4 when it changes only the result.'),
    ...wrap(`- The digit 4 occurs only for an intercept that changes only the result: ${l4Digits} of ${2 * covered.length} code digits. The L4 effects of a meet show in the stated layers of the cell (\`statedLayers\` holds L4 in ${l4Stated} covered cells); \`layers\` holds the observed layers of the two digits.`),
    `- Exclusion codes: ${Object.entries(CAUSE_CODE).map(([k, v]) => `\`${v}\` ${k}`).join(', ')}. A blank cell is a valid pair with no witness.`,
    ...wrap(`- Hooks: ${hooks.map(h => `${hl(h)} ${h.id}`).join(', ')}.`),
    ...wrap(`- Powers: ${powersR.map(p => `${pl(p)} ${p.id}`).join(', ')}.`),
    ...wrap(`- Codes in use (covered cells, pair order): ${[...codes.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `\`${k}\` ${n}`).join(', ')}.`),
    '',
    '## Steps of one ply in code order (not layer order)',
    '',
    ...table(['Step', 'Layer', 'Phase', 'What'], m.layers.steps.map(s => [s.id, s.layer ?? '-', s.phase, s.what])),
    '',
    ...LAYER_IDS.map(l => `- ${l} ${m.layers.definitions[l]}.`),
    '',
    '## Items by layer',
    '',
    'Stated: layers.ts. A name in brackets is anchored only: no fixture ply shows that layer.',
    '',
    ...LAYER_IDS.flatMap(l => [`- ${l} (stated)`, ...(['hook', 'power', 'card', 'status'] as const).flatMap(f => wrap(`  - ${f === 'status' ? 'statuses' : `${f}s`}: ${layerList(l, f)}.`))]),
    '',
    'Digits: `L3` executed, `(L3)` anchored, `!L2` a contradiction (executed, not stated).',
    '',
    ...table(['Item', 'Digits', 'Steps', 'Fixtures'], m.items.map(i => [
      i.key, digitText(i), i.steps.map(s => `${s.id}:${s.layer ? s.layer.slice(1) : '-'}`).join(' ') || '-', `${i.fixtures}`,
    ])),
    '',
    `Bookkeeping statuses (not on the axis): ${m.bookkeeping.map(b => `${b.id} (${b.steps.join(', ')})`).join(', ')}.`,
    '',
    `## Layer contradictions (${m.contradictions.length})`,
    '',
    ...(m.contradictions.length ? m.contradictions.flatMap(x => wrap(`- ${x.item} ${x.layer}: ${x.at}.`)) : ['None.']),
    '',
    `## Layer verdict: ${verdict.pass ? 'PASS' : 'FAIL'} (open ${verdict.open.length}, accepted ${verdict.accepted.length})`,
    '',
    ...wrap('One rule for `matrix`, `matrix --check` and the `all` bar: every item contradiction and every executed code digit outside the stated layers is on the accepted list of matrix.ts (`ACCEPTED_LAYER_EXCEPTIONS`, each with its reason and its section of OUT/layer-decisions.md), or the verdict is FAIL.'),
    ...(verdict.open.length ? verdict.open.flatMap(f => wrap(`- open: ${f.pair ? `${f.pair}: ` : ''}${f.item} ${f.layer} at ${f.at}.`)) : ['- open: none.']),
    ...ACCEPTED_LAYER_EXCEPTIONS.filter(e => verdict.accepted.some(f => f.kind === e.kind && f.item === e.item && f.layer === e.layer && (e.kind === 'item' || f.pair === e.pair)))
      .flatMap(e => wrap(`- accepted: ${e.pair ? `${e.pair}: ` : ''}${e.item} ${e.layer}. ${e.reason} (${e.see}).`)),
    ...(verdict.stale.length ? verdict.stale.flatMap(e => wrap(`- accepted entry that no longer occurs: ${e.pair ? `${e.pair}: ` : ''}${e.item} ${e.layer}.`)) : []),
    '',
    `## Pair-code digits outside the stated layers (${m.pairContradictions.length})`,
    '',
    ...(m.pairContradictions.length ? m.pairContradictions.flatMap(x => wrap(`- ${x.pair}: ${x.item} ${x.layer} at ${x.at}.`)) : ['None.']),
    '',
    `## Active plies with no executed layer (${m.unplaced.length})`,
    '',
    'The item is active and execution places it in no layer: its own moves change only through legality (the off state still generates them), or its intercept changes another item\'s move in generation, which takes a stated layer (anchored).',
    '',
    ...(m.unplaced.length ? m.unplaced.flatMap(x => wrap(`- ${x.item}: ${x.at}.`)) : ['None.']),
    '',
    '## Pair grids',
    '',
    ...grid(`H x C, part 1 (cards x hooks ${hooks[0].id} to ${hooks[half - 1].id})`, cardsR, hooks.slice(0, half), hl, cells),
    ...grid(`H x C, part 2 (cards x hooks ${hooks[half].id} to ${hooks[hooks.length - 1].id})`, cardsR, hooks.slice(half), hl, cells),
    ...grid('H x P (hooks x powers)', hooks, powersR, pl, cells),
    ...grid('C x P (cards x powers)', cardsR, powersR, pl, cells),
    '## Status grid',
    '',
    ...wrap("- S: the item's own move sets the status: a new or changed present value (a carrier move that holds a hook move counts as the hook's or the always-on power's move). frozen, warded and firewalled count only a mark move; markLeft and rescueWindow count the lapse too. A status is present when its off switch changes its own field (STATUS_FIELDS)."),
    '- R: clearing the status removes a move of the item, or changes the result of its executed move beyond the status itself.',
    '- B: clearing the status gives the item a move it does not have (the status blocks it).',
    "- Blank: none. Rows: h hook, p power, c card. inCheck, markKind and holdsTurn are derived (no off switch): only S is measured for them.",
    ...wrap(`- No R or B cell comes from a ply where the off switch also changes another field: ${Object.entries(m.statusOffMixed).map(([k, n]) => `${k} ${n}`).join(', ') || 'none'} (item-ply tests).`),
    ...wrap(`- Columns: ${AXIS_STATUSES.map(s => `${STATUS_LABELS[s]} ${s}`).join(', ')}.`),
    '',
    ...table(['Item', ...statusCols], [...hooks, ...powersR, ...cardsR].map(i => statusRow(itemId(i), i.factor === 'hook' ? `h ${i.id}` : i.factor === 'power' ? `p ${i.id}` : `c ${i.id}`))),
    '',
    '## Triples',
    '',
    ...wrap(m.triples.note),
    '',
    `Universe ${m.triples.universe}, valid ${m.triples.valid}, pairwise-covered ${m.triples.pairwiseCovered}, witnessed directly ${m.triples.direct.count}.`,
    '',
    ...(m.triples.direct.list.length ? m.triples.direct.list.slice(0, 40).map(t => `- ${t.triple} (${t.scenario})`) : ['None.']),
    ...(m.triples.direct.list.length > 40 ? [`- ... ${m.triples.direct.list.length - 40} more in the JSON file.`] : []),
    '',
    '## Known findings and their cells',
    '',
    ...m.findings.flatMap(f => [
      ...wrap(`- ${f.id} (${f.lab ? 'lab' : 'product'}): ${f.title}.`),
      ...wrap(f.error ? `  Not run: ${f.error}.` : `  Active on the shrunk ply: ${f.active.join(', ') || 'none'}. Cells: ${f.cells.map(x => `${x.pair} ${x.state}`).join('; ') || 'none'}.`),
    ]),
    '',
    '## Excluded pairs by rule',
    '',
    ...[...byRule.entries()].map(([rule, r]) => `- ${rule} (${r.list}, ${r.label}): ${r.ids.length} pairs.`),
    '',
    `## Stored witnesses that no longer hold (${m.input.failed.length}) or are now excluded (${m.input.nowExcluded.length})`,
    '',
    ...m.input.failed.flatMap(x => wrap(`- ${x.pair}: ${x.reason}.`)),
    ...(m.input.nowExcluded.length ? wrap(`- Now excluded: ${m.input.nowExcluded.join(', ')}.`) : []),
    ...(m.input.failed.length || m.input.nowExcluded.length ? [] : ['None.']),
    '',
    `## Uncovered valid pairs (${c.all.uncovered})`,
    '',
    ...m.pairs.flatMap(x => (x.state === 'uncovered' ? wrap(`- ${x.pair}: ${x.reason}`) : [])),
    '',
  ].join('\n');
}

/** The ids of the exclusion rules, frozen then amended (for the cell value test). */
export const EXCLUSION_IDS: readonly string[] = [...FROZEN.map(r => r.id), ...AMENDED.map(r => r.id)];
export { CAUSE_CODE };
