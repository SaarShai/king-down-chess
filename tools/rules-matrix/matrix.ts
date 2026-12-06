/**
 * The executable interaction matrix (SPEC 8: interaction-matrix.json and .md).
 *
 * Every cell comes from the engine by execution. The matrix runs the item fixtures, the pairwise
 * witnesses and the known findings on one bundle and reads them through the detectors, `active.ts`
 * (`intercept`, `activeKinds`, `pairMeets`) and the status detectors. Only names, short labels and
 * the layer statements of the scout maps are typed here; each layer statement names its source, and
 * each step id resolves to an anchored step of layers.ts.
 *
 * - Items: the 18 hooks, 12 powers, 36 cards and the 21 statuses with a real detector (the four that
 *   every move writes are listed apart as bookkeeping, SPEC 9 note 4). Each item gives its stated
 *   layers (the scout map), its steps (layers.ts), and its executed layers (see `observedLayers`).
 * - Pairs: all 1,296 of the universe, each covered (a witness that meets again here), excluded (a
 *   rule of exclusions.ts) or uncovered (the composer's reason).
 * - Status cells: for each hook, power and card and each status, what the item's moves do to the
 *   status over its fixtures and witnesses: `sets`, `reads`, `blocked`.
 * - Triples: valid, pairwise-covered, and witnessed directly (all three active on one witness ply).
 *
 * `matrixDigest` hashes the content without the engine identity and the wall times, so a stored
 * digest turns red when the engine or the tool changes a cell.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PowerName, Rules } from '../../src/rules/rules';
import { activeKinds, intercept, normalForm, pairMeets, type Intercept } from './active';
import { LEND_TAGS } from './detect-hooks';
import { BOOKKEEPING, STATUS_IDS, statusDetectors, type StatusId } from './detect-status';
import { alwaysOn } from './detect-powers';
import { EXCLUSIONS, excluded, type ExclusionCause } from './exclusions';
import { HOOKS, cards, itemId, pairUniverse, powers, type Pair } from './factors';
import { FINDINGS } from './findings';
import { HOOK_FIXTURES, fixtureScenario, type Fixture as HookFixture } from './fixtures-hooks';
import { POWER_FIXTURES, POWER_STATE_FIXTURES } from './fixtures-powers';
import { cardFixtures, playFixture } from './fixtures-cards';
import { statusFixtures } from './fixtures-status';
import { ITEM_STEPS, LAYERS, STEPS, verifyAnchors } from './layers';
import { detectorOf, runPairwiseParallel, type PairWitness, type UncoveredPair } from './pairwise';
import {
  canon, digest, findLegal, scenarioStart,
  type ActiveKind, type Api, type Color, type Detector, type EngineIdentity, type Factor, type ItemRef, type LayerId, type Move, type Ply, type Position, type Scenario,
} from './types';

export const MATRIX_SCHEMA = 1;
export const DEFAULT_MATRIX_SEED = 20261206;
const LAYER_IDS: readonly LayerId[] = ['L1', 'L2', 'L3', 'L4'];

// --- Names and the stated layers (typed; a test checks them against the factor lists and the anchors) ---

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

interface Stated { layers: LayerId[]; source: string }
const st = (source: string, ...layers: LayerId[]): Stated => ({ layers, source });
const AS_CARD = (n: string) => st(`scout/cards-a.md ${n}`, 'L2', 'L3', 'L4');
const AS_CARD_B = (n: string) => st(`scout/cards-b.md 1 ${n}`, 'L2', 'L3', 'L4');

/**
 * The layers each hook, power and card uses, as the scout maps state them ("3. Layers" of each
 * section). A power with two readings (March, Leap) states the union of both. Mirror and MirrorB
 * state "the copied card's layers" plus L4: the union over the cards they copy.
 */
export const SCOUT_LAYERS: Readonly<Record<string, Stated>> = Object.freeze({
  'hook:royal': st('scout/hooks.md 1', 'L2', 'L3', 'L4'),
  'hook:promotes': st('scout/hooks.md 2', 'L3', 'L4'),
  'hook:firstDoubleStep': st('scout/hooks.md 3', 'L3', 'L4'),
  'hook:shot': st('scout/hooks.md 4', 'L1', 'L3'),
  'hook:jumpsFriends': st('scout/hooks.md 5', 'L1', 'L3'),
  'hook:selfRemove': st('scout/hooks.md 6', 'L3', 'L4'),
  'hook:noKingCapture': st('scout/hooks.md 7', 'L1', 'L2'),
  'hook:immune': st('scout/hooks.md 8', 'L2', 'L3'),
  'hook:noCapture': st('scout/hooks.md 9', 'L1', 'L2'),
  'hook:swap': st('scout/hooks.md 10', 'L3'),
  'hook:kingSwap': st('scout/hooks.md 11', 'L3'),
  'hook:chain': st('scout/hooks.md 12', 'L2', 'L3'),
  'hook:shove': st('scout/hooks.md 13', 'L2', 'L3'),
  'hook:lob': st('scout/hooks.md 14', 'L1', 'L3'),
  'hook:afterCaptureStep': st('scout/hooks.md 15', 'L3'),
  'hook:zoneMode': st('scout/hooks.md 16', 'L1', 'L3'),
  'hook:onePerArmy': st('scout/hooks.md 17 (the draw is set-up)', 'L2'),
  'hook:nextToKing': st('scout/hooks.md 18 (set-up only)'),
  'power:Freeze': st('scout/powers.md 1', 'L2', 'L3', 'L4'),
  'power:IceWall': st('scout/powers.md 2', 'L2', 'L3', 'L4'),
  'power:Strike': st('scout/powers.md 3', 'L3', 'L4'),
  'power:Haste': st('scout/powers.md 4', 'L2', 'L3', 'L4'),
  'power:Flight': st('scout/powers.md 5', 'L3', 'L4'),
  'power:Sacrifice': st('scout/powers.md 6', 'L3', 'L4'),
  'power:March': st('scout/powers.md 7 (always-on L1; counted L3, L4)', 'L1', 'L3', 'L4'),
  'power:Leap': st('scout/powers.md 8 (counted L3, L4; always-on L1)', 'L1', 'L3', 'L4'),
  'power:HolyLight': st('scout/powers.md 9', 'L1', 'L2', 'L3'),
  'power:Mercy': st('scout/powers.md 10', 'L1', 'L2', 'L3'),
  'power:DeathTouch': st('scout/powers.md 11', 'L1', 'L3'),
  'power:Darkness': st('scout/powers.md 12', 'L1', 'L2', 'L3'),
  'card:Freeze': AS_CARD('1'), 'card:IceWall': AS_CARD('2'), 'card:Strike': AS_CARD('3'), 'card:Haste': AS_CARD('4'),
  'card:Flight': AS_CARD('5'), 'card:Sacrifice': st('scout/cards-a.md 6', 'L3', 'L4'), 'card:March': st('scout/cards-a.md 7', 'L3', 'L4'),
  'card:Leap': AS_CARD('8'), 'card:Mimic': AS_CARD('9'), 'card:Vault': AS_CARD('10'), 'card:Curse': AS_CARD('11'), 'card:SkyLift': AS_CARD('12'),
  'card:Salvation': st('scout/cards-a.md 13', 'L3', 'L4'), 'card:Rage': AS_CARD('14 (as Haste)'), 'card:RageB': AS_CARD('15'),
  'card:Mirror': AS_CARD('16 (the copied card\'s layers, plus L4)'), 'card:MirrorB': AS_CARD('17 (the copied card\'s layers)'), 'card:Firewall': AS_CARD('18'),
  'card:FirewallB': AS_CARD_B('FirewallB'), 'card:EarthQuake': AS_CARD_B('EarthQuake'), 'card:EarthQuakeB': AS_CARD_B('EarthQuakeB (as EarthQuake)'),
  'card:Burn': AS_CARD_B('Burn'), 'card:FireStarter': AS_CARD_B('FireStarter (as Burn)'), 'card:Control': AS_CARD_B('Control'),
  'card:Rescue': AS_CARD_B('Rescue'), 'card:Growth': st('scout/cards-b.md 1 Growth (L3 none on the board)', 'L2', 'L4'),
  'card:GrowthB': st('scout/cards-b.md 1 GrowthB', 'L2', 'L4'), 'card:Rally': AS_CARD_B('Rally'), 'card:Morph': AS_CARD_B('Morph'),
  'card:MorphB': AS_CARD_B('MorphB (as Morph)'), 'card:Spawn': AS_CARD_B('Spawn'), 'card:SpawnK': AS_CARD_B('SpawnK (as Spawn)'),
  'card:Spawn2': AS_CARD_B('Spawn2 (as Spawn)'), 'card:SpawnK2': AS_CARD_B('SpawnK2 (as Spawn)'), 'card:MorphP': AS_CARD_B('MorphP'),
  'card:MorphS': AS_CARD_B('MorphS'),
});

/**
 * The steps of layers.ts that set and read each status (scout/statuses.md part 1 "set by" and
 * "read by", with the step ids of part 2). A status states the layers of its steps.
 */
export const STATUS_STEPS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  usedPowers: ['G6', 'M12'], frozen: ['G7', 'G8', 'M13', 'M14', 'M16'], warded: ['G7', 'M13', 'M14', 'M16'],
  firewalled: ['G7', 'M13', 'M14', 'M16'], markLeft: ['G7', 'M14', 'M16'], rescueWindow: ['G6', 'M14', 'M15'],
  freeMark: ['G5', 'M16', 'M17'], hasted: ['G1', 'M19'], raging: ['G1', 'M19'], rageMust: ['G1', 'M19'], rallying: ['G1', 'M19'],
  lastCard: ['G6.mirror', 'M21'], drawnCard: ['G6', 'M20'], lostReserve: ['G6', 'M2', 'M22'], waitingGuard: ['G4', 'M23'],
  castleRight: ['G3', 'M24'], enPassant: ['G3', 'M25'], spent: ['G2.capture', 'MIRROR.isAttacked', 'M7'],
  inCheck: ['LEGAL', 'MIRROR.inCheck', 'S.no-move'], markKind: ['G7'], holdsTurn: ['M11'],
  sideToMove: ['M11'], halfmoveClock: ['M10', 'S.fifty'], plyCount: ['M11'], moveNumber: ['M11'],
});

const layerOfStep = (id: string): LayerId => {
  const s = STEPS.find(x => x.id === id);
  if (!s) throw new Error(`no step ${id} in layers.ts`);
  return s.layer;
};
const sortLayers = (xs: Iterable<LayerId>): LayerId[] => [...new Set(xs)].sort();

// --- The output shape ------------------------------------------------------------------------------

export interface ItemRow {
  key: string;
  factor: Factor;
  id: string;
  name: string;
  stated: Stated;
  steps: { id: string; layer: LayerId }[];
  stepLayers: LayerId[];
  /** Layers found by execution on the item's fixtures, each with one example (`<scenario>#<ply>: what`). */
  executed: Partial<Record<LayerId, string>>;
  /** Executed layers that the stated layers do not hold: a contradiction. */
  contradictions: LayerId[];
  ruleKeys: string[];
  fixtures: number;
}

export type PairCell =
  | { pair: string; family: Pair['kind']; state: 'covered'; witness: string; kinds: [ActiveKind, ActiveKind]; layers: LayerId[];
    met: { code: string; actor: string | null; layerOf: [LayerId, LayerId]; reason: string }; labKeys: string[]; flags: string[] }
  | { pair: string; family: Pair['kind']; state: 'excluded'; rule: string; cause: ExclusionCause; reason: string }
  | { pair: string; family: Pair['kind']; state: 'uncovered'; reason: string };

export type StatusKind = 'sets' | 'reads' | 'blocked';
export const STATUS_KINDS: readonly StatusKind[] = ['sets', 'reads', 'blocked'];
export type StatusCell = Partial<Record<StatusKind, string>>;

export interface FamilyCounts { raw: number; excluded: number; valid: number; covered: number; uncovered: number; productOnly: number; flagged: number }

export interface InteractionMatrix {
  schemaVersion: number;
  engine: EngineIdentity;
  /** Not in the digest: where the witnesses come from and the wall times. */
  run: { witnessSource: string; seconds: Record<string, number> };
  seed: number;
  universe: string;
  layers: { definitions: Readonly<Record<LayerId, string>>; steps: { id: string; layer: LayerId; phase: string; what: string; file: string; anchor: string }[] };
  items: ItemRow[];
  bookkeeping: { id: string; steps: string[]; note: string }[];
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
  counts: {
    pairs: Record<Pair['kind'] | 'all', FamilyCounts>;
    statusCells: Record<StatusKind | 'none', number>;
    items: { hooks: number; powers: number; cards: number; statuses: number; bookkeeping: number; contradictions: number };
    triples: { universe: number; valid: number; pairwiseCovered: number; direct: number };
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
 * Is `m` in `pos` a move of the item itself (live rules in force)? A hook: a hook move made by a piece
 * of the hook's type, or lent by Control or Mimic. A restriction hook (royal aside, every restriction
 * acts on another piece's move) has no move of its own (detect-hooks.ts). A card or a power: `direct`.
 */
function ownMove(api: Api, d: Detector, pos: Position, m: Move, after?: Position): boolean {
  if (d.item.factor === 'hook') {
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
 * What the intercept of `d` changes, by layer: L1 the attack map (whether or not a legal move
 * changes), L2 a move that is not its own, L3 only its own moves, L4 only the result.
 */
function interceptLayer(api: Api, p: Ply, d: Detector, i: Intercept, patch: Partial<Rules>): { layer: LayerId; what: string } | null {
  if (i.refused !== undefined) return null;
  const on = attackMap(api, p.before.board);
  const off = under(api, i.rules, patch, () => attackMap(api, i.pos.board));
  if (on !== off) return { layer: 'L1', what: 'removing it changes the attack map' };
  if (!i.active) return null;
  const foreignOn = i.onlyOn.some(m => !ownMove(api, d, p.before, m));
  const foreignOff = i.onlyOff.length > 0 && under(api, i.rules, patch, () => i.onlyOff.some(m => !ownMove(api, d, i.pos, m)));
  if (foreignOn || foreignOff) return { layer: 'L2', what: `removing it changes moves that are not its own (+${i.onlyOff.length} -${i.onlyOn.length})` };
  if (i.onlyOn.length || i.onlyOff.length) return { layer: 'L3', what: 'removing it removes only its own moves' };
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
 * The layers an item uses by execution, over the plies of its own fixtures (patch in force):
 * - L3: the item's own move writes the board (a still move, a mark or a draw, writes no square).
 * - L1 instead of L3: an always-on power's own move by a piece other than the king (a geometry
 *   rewrite: always-on March and Leap, the Darkness pawn verbs).
 * - L4: the item's own move changes the landing byte; for a card or a tagged power also when it holds
 *   the turn or writes a non-bookkeeping field. A hook and an always-on power keep no state of their
 *   own: a carrier card (Haste, Rage, Control) writes the other fields of such a move.
 * - The intercept test of a card, power or status: `interceptLayer` (L1 attack map, L2 foreign moves,
 *   L4 result only). An intercept that removes only the item's own moves adds nothing: the own-move
 *   test above already reads that move. A status gives only L1 this way: clearing it changes the legal
 *   set both through filters (L2) and through generation (L3), and the two do not separate by execution.
 * - A status: L4 when a ply writes it (what its off switch removes differs before and after).
 */
function observedLayers(api: Api, item: ItemRef, runs: readonly Run[]): Partial<Record<LayerId, string>> {
  const d = detector(api, item);
  const out: Partial<Record<LayerId, string>> = {};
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
            add(l, `${at}: its own move${l === 'L1' ? ' by a piece other than the king' : ''} writes the board`);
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
          if (l && l.layer !== 'L3') add(l.layer, `${at}: ${l.what}`);
        }
      }
    });
  }
  return out;
}

// --- Pair cells ---------------------------------------------------------------------------------------

/** The layer of one item's effect in a meet: direct own move L3 (L1 for an always-on power's other piece, a restriction hook's own layer), intercepted L3, intercept by `interceptLayer`. */
function kindLayer(api: Api, p: Ply, d: Detector, kind: ActiveKind, patch: Partial<Rules>): LayerId {
  if (kind === 'intercepted') return 'L3';
  if (kind === 'direct') {
    if (d.item.factor === 'hook' && !ownMove(api, d, p.before, p.move, p.after)) {
      return SCOUT_LAYERS[itemId(d.item)].layers.find(l => l === 'L1' || l === 'L2') ?? 'L3';
    }
    if (isAlwaysOn(api, d.item) && !kingMoves(api, p.before, p.move)) return 'L1';
    return 'L3';
  }
  const i = intercept(api, p, d, patch);
  return (i && interceptLayer(api, p, d, i, patch)?.layer) || 'L3';
}

const digitOf = (l: LayerId): string => l.slice(1);
const ACTOR = /^the intercept test of (\S+) changes a move of (\S+)$/;

function coveredCell(api: Api, pair: Pair, w: PairWitness, plies: readonly Ply[]): PairCell {
  return withPatch(api, w.scenario.rules, () => {
    const p = plies[w.plyIndex];
    if (!p) throw new Error(`${pair.id}: no ply ${w.plyIndex}`);
    const [da, db] = pair.items.map(i => detector(api, i));
    const meet = pairMeets(api, p, da, db, { patch: w.scenario.rules });
    if (!meet.met || !meet.witness) throw new Error(`${pair.id}: the witness does not meet on this engine (${meet.reason})`);
    if (canon(meet.witness) !== canon(w.kinds)) throw new Error(`${pair.id}: the kinds ${canon(meet.witness)} differ from the witness ${canon(w.kinds)}`);
    const la = kindLayer(api, p, da, meet.witness[0], w.scenario.rules), lb = kindLayer(api, p, db, meet.witness[1], w.scenario.rules);
    const actor = ACTOR.exec(meet.reason)?.[1] ?? null;
    const op = actor === itemId(pair.items[0]) ? '>' : actor === itemId(pair.items[1]) ? '<' : '+';
    return {
      pair: pair.id, family: pair.kind, state: 'covered', witness: w.scenario.id, kinds: meet.witness, layers: meet.layers,
      met: { code: `${digitOf(la)}${op}${digitOf(lb)}`, actor, layerOf: [la, lb], reason: meet.reason },
      labKeys: [...w.labKeys], flags: [...w.flags],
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
 * status has no off switch: only `sets` is measured for it.
 */
function statusCellsOf(api: Api, item: ItemRef, runs: readonly Run[], mixed: Record<string, number>): Record<string, StatusCell> {
  const d = detector(api, item);
  const out: Record<string, StatusCell> = {};
  const add = (s: string, k: StatusKind, where: string) => { const c = out[s] ?? (out[s] = {}); if (!c[k]) c[k] = where; };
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

/** The rule keys that enable an item, from the registry: hooks from their pieces, powers from their row, a card from the power of the same id. */
function ruleKeysOf(api: Api, item: ItemRef): string[] {
  if (item.factor === 'hook') return sortStr(api.PIECES.filter(p => (p.hooks as readonly string[]).includes(item.id)).flatMap(p => p.ruleKeys as readonly string[]));
  if (item.factor === 'power') return sortStr(api.POWERS_LIST.find(p => p.id === item.id)?.ruleKeys ?? []);
  if (item.factor === 'card') return sortStr(api.POWERS_LIST.find(p => p.id === item.id)?.ruleKeys ?? []);
  return [];
}
const sortStr = (xs: readonly string[]): string[] => [...new Set(xs)].sort();

const CAUSE_CODE: Readonly<Record<ExclusionCause, string>> = Object.freeze({ setup: 'xS', admission: 'xA', 'type-gate': 'xT', dedup: 'xD' });

/** Build the matrix from witnesses on this bundle. `checkout` is read for the layer anchors. */
export function buildMatrix(api: Api, identity: EngineIdentity, input: MatrixInput, checkout: string): InteractionMatrix {
  const t0 = performance.now();
  const missing = verifyAnchors(f => readFileSync(join(checkout, f), 'utf8'));
  if (missing.length) throw new Error(`layer anchors do not match once: ${missing.map(m => `${m.step.id} (${m.count})`).join(', ')}`);

  const hookItems: ItemRef[] = HOOKS.map(id => ({ factor: 'hook', id }));
  const powerItems: ItemRef[] = powers(api).map(id => ({ factor: 'power', id }));
  const cardItems: ItemRef[] = cards(api).map(id => ({ factor: 'card', id }));
  const statusItems: ItemRef[] = AXIS_STATUSES.map(id => ({ factor: 'status', id }));

  // Runs: fixtures, then witnesses in universe order.
  const fixtures = fixtureRuns(api);
  const universe = pairUniverse(api);
  const order = new Map(universe.map((p, i) => [p.id, i]));
  const witnesses = [...input.witnesses].sort((a, b) => (order.get(a.pair) ?? 0) - (order.get(b.pair) ?? 0));
  const witnessRuns: Run[] = witnesses.map(w => ({ id: w.scenario.id, kind: 'witness', patch: w.scenario.rules, plies: play(api, w.scenario), witness: w }));
  const tRuns = performance.now();

  // Items.
  const items: ItemRow[] = [];
  for (const item of [...hookItems, ...powerItems, ...cardItems, ...statusItems]) {
    const key = itemId(item);
    const own = fixtures.filter(r => r.item === key);
    const stepIds = item.factor === 'status' ? STATUS_STEPS[item.id] : ITEM_STEPS[key];
    if (!stepIds) throw new Error(`no steps for ${key}`);
    const steps = stepIds.map(id => ({ id, layer: layerOfStep(id) }));
    const stated = item.factor === 'status'
      ? { layers: sortLayers(steps.map(s => s.layer)), source: 'scout/statuses.md part 1 (set by, read by) and part 2 (the step layers)' }
      : SCOUT_LAYERS[key];
    if (!stated) throw new Error(`no stated layers for ${key}`);
    const executed = observedLayers(api, item, own);
    const name = item.factor === 'power' ? api.POWERS_LIST.find(p => p.id === item.id)!.name
      : item.factor === 'card' ? api.CARDS_LIST.find(c => c.id === item.id)!.name : item.id;
    items.push({
      key, factor: item.factor, id: item.id, name, stated: { layers: [...stated.layers], source: stated.source }, steps,
      stepLayers: sortLayers(steps.map(s => s.layer)), executed,
      contradictions: LAYER_IDS.filter(l => executed[l] && !stated.layers.includes(l)),
      ruleKeys: ruleKeysOf(api, item), fixtures: own.length,
    });
  }
  const tItems = performance.now();

  // Pairs.
  const byPair = new Map(witnessRuns.map(r => [r.witness!.pair, r]));
  const uncoveredBy = new Map(input.uncovered.map(u => [u.pair, u]));
  const pairs: PairCell[] = universe.map(pair => {
    const rule = excluded(pair);
    if (rule) {
      if (byPair.has(pair.id)) throw new Error(`${pair.id}: a witness for an excluded pair (${rule.id})`);
      return { pair: pair.id, family: pair.kind, state: 'excluded', rule: rule.id, cause: rule.cause, reason: rule.reason };
    }
    const run = byPair.get(pair.id);
    if (run) return coveredCell(api, pair, run.witness!, run.plies);
    const u = uncoveredBy.get(pair.id);
    if (!u) throw new Error(`${pair.id}: a valid pair with neither a witness nor an uncovered record`);
    return { pair: pair.id, family: pair.kind, state: 'uncovered', reason: u.reason };
  });
  const tPairs = performance.now();

  // Status cells: each hook, power and card over its fixtures and the witnesses that hold it.
  const statusCells: Record<string, Record<string, StatusCell>> = {};
  const statusOffMixed: Record<string, number> = {};
  for (const item of [...hookItems, ...powerItems, ...cardItems]) {
    const key = itemId(item);
    const runs = [...fixtures.filter(r => r.item === key), ...witnessRuns.filter(r => r.witness!.items.some(i => itemId(i) === key))];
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
  for (const run of witnessRuns) {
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
      raw: cs.length, excluded: cs.filter(c => c.state === 'excluded').length, valid: cs.filter(c => c.state !== 'excluded').length,
      covered: cov.length, uncovered: cs.filter(c => c.state === 'uncovered').length,
      productOnly: cov.filter(c => !c.labKeys.length).length, flagged: cov.filter(c => c.flags.length).length,
    };
  };
  const statusCounts: Record<StatusKind | 'none', number> = { sets: 0, reads: 0, blocked: 0, none: 0 };
  for (const item of allItems) for (const s of AXIS_STATUSES) {
    const c = statusCells[itemId(item)][s];
    if (!c) statusCounts.none++;
    else for (const k of STATUS_KINDS) if (c[k]) statusCounts[k]++;
  }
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
    pairs,
    statusCells,
    statusOffMixed: Object.fromEntries(Object.entries(statusOffMixed).sort()),
    triples: {
      universe: triplesUniverse, valid, pairwiseCovered,
      direct: { count: directList.length, list: directList },
      note: 'valid: all three pairs are valid; pairwise-covered: all three pairs are covered; direct: on one witness ply of a pair, the item of the third factor is active too (direct, intercept, or a hook intercepted by one of the pair items).',
    },
    findings,
    counts: {
      pairs: { HxC: fam('HxC'), HxP: fam('HxP'), CxP: fam('CxP'), all: fam('all') },
      statusCells: statusCounts,
      items: { hooks: hookItems.length, powers: powerItems.length, cards: cardItems.length, statuses: statusItems.length, bookkeeping: BOOKKEEPING.length, contradictions: items.filter(i => i.contradictions.length).length },
      triples: { universe: triplesUniverse, valid, pairwiseCovered, direct: directList.length },
    },
    sha256: '',
  };
  m.sha256 = matrixDigest(m);
  return m;
}

const secs = (ms: number): number => Number((ms / 1000).toFixed(2));

/** sha256 of the canonical content without the engine identity, the run record (wall times, source) and the digest itself. */
export function matrixDigest(m: InteractionMatrix): string {
  const { engine: _e, run: _r, sha256: _s, ...content } = m;
  return digest(content);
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

/** The stored digest record: the schema, the counts and the sha256. */
export interface MatrixDigestFile { schemaVersion: number; seed: number; sha256: string; counts: InteractionMatrix['counts'] }
export const digestRecord = (m: InteractionMatrix): MatrixDigestFile => ({ schemaVersion: m.schemaVersion, seed: m.seed, sha256: m.sha256, counts: m.counts });

// --- The markdown view ----------------------------------------------------------------------------------

const pct = (n: number, d: number): string => (d ? `${(100 * n / d).toFixed(1)}%` : '-');
const FLIP: Readonly<Record<string, string>> = { '>': '<', '<': '>', '+': '+' };

/** The text of a pair cell seen from `row`: covered "a?b" with the row item's layer first, an exclusion code, or blank. */
function cellText(c: PairCell | undefined, rowFirst: boolean): string {
  if (!c) return '?';
  if (c.state === 'excluded') return CAUSE_CODE[c.cause];
  if (c.state === 'uncovered') return '';
  const [a, op, b] = c.met.code.split('');
  return (rowFirst ? `${a}${op}${b}` : `${b}${FLIP[op]}${a}`) + (c.flags.length ? '*' : '');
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
  const c = m.counts.pairs;
  const famRow = (k: Pair['kind'] | 'all') => [k === 'all' ? 'total' : k, `${c[k].raw}`, `${c[k].excluded}`, `${c[k].valid}`, `${c[k].covered} (${pct(c[k].covered, c[k].valid)})`, `${c[k].uncovered}`, `${c[k].productOnly}`, `${c[k].flagged}`];
  const covered = m.pairs.filter((x): x is Extract<PairCell, { state: 'covered' }> => x.state === 'covered');
  const codes = new Map<string, number>();
  for (const x of covered) codes.set(x.met.code, (codes.get(x.met.code) ?? 0) + 1);
  const byRule = new Map<string, string[]>();
  for (const x of m.pairs) if (x.state === 'excluded') byRule.set(x.rule, [...(byRule.get(x.rule) ?? []), x.pair]);
  const statusCols = AXIS_STATUSES.map(s => STATUS_LABELS[s] ?? s);
  const short: Readonly<Record<StatusKind, string>> = { sets: 'S', reads: 'R', blocked: 'B' };
  const statusRow = (key: string, label: string) => [label, ...AXIS_STATUSES.map(s => {
    const x = m.statusCells[key]?.[s];
    return x ? STATUS_KINDS.filter(k => x[k]).map(k => short[k]).join('') : '';
  })];
  const layerList = (l: LayerId, f: Factor) => m.items.filter(i => i.factor === f && i.stated.layers.includes(l)).map(i => i.id).join(', ') || '-';

  return [
    '# Interaction matrix',
    '',
    `Engine ${m.engine.commit.slice(0, 9)}${m.engine.dirty ? ' (dirty)' : ''}, source digest ${m.engine.sourceDigest.slice(0, 12)}. Seed ${m.seed}. Content sha256 ${m.sha256.slice(0, 16)}.`,
    `Witnesses: ${m.run.witnessSource}. Wall time (s): ${Object.entries(m.run.seconds).map(([k, v]) => `${k} ${v}`).join(', ')}.`,
    '',
    m.universe,
    'Every cell comes from the engine by execution: the fixtures, the pairwise witnesses (each replays and meets again here), active.ts and the detectors.',
    '',
    '## Counts',
    '',
    ...table(['Family', 'Raw', 'Excluded', 'Valid', 'Covered', 'Uncovered', 'Product only', 'Flagged spent-use'], (['HxC', 'HxP', 'CxP', 'all'] as const).map(famRow)),
    '',
    `Status cells (${m.counts.items.hooks + m.counts.items.powers + m.counts.items.cards} items x ${AXIS_STATUSES.length} statuses): sets ${m.counts.statusCells.sets}, reads ${m.counts.statusCells.reads}, blocked ${m.counts.statusCells.blocked}, none ${m.counts.statusCells.none}.`,
    `Triples: ${m.counts.triples.universe}; valid ${m.counts.triples.valid}; pairwise-covered ${m.counts.triples.pairwiseCovered}; witnessed directly on one ply ${m.counts.triples.direct}.`,
    `Items whose executed layers contradict the scout map: ${m.counts.items.contradictions}.`,
    '',
    '## Legend',
    '',
    '- A covered cell shows the layer of each effect that met, the row item first: `2>3` the row item (L2) acts on a move of the column item (L3);',
    '  `3<2` the column item acts on the row item; `3+3` both act on the same move or the same piece.',
    '- The layer of an effect: a direct own move 3 (1 for an always-on power acting through a piece other than the king; a restriction hook its own L1 or L2);',
    '  a hook move that the other item changes (intercepted) 3; an intercept 1 when removing the item changes the attack map, 2 when it changes moves',
    '  that are not its own, 3 when it changes only its own moves, 4 when it changes only the result.',
    '- `*`: the witness carries the spent-use flag of the composer.',
    `- Exclusion codes: ${Object.entries(CAUSE_CODE).map(([k, v]) => `\`${v}\` ${k}`).join(', ')}. A blank cell is a valid pair with no witness.`,
    ...wrap(`- Hooks: ${hooks.map(h => `${hl(h)} ${h.id}`).join(', ')}.`),
    ...wrap(`- Powers: ${powersR.map(p => `${pl(p)} ${p.id}`).join(', ')}.`),
    ...wrap(`- Codes in use (covered cells, pair order): ${[...codes.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `\`${k}\` ${n}`).join(', ')}.`),
    '',
    '## Resolution order of one ply',
    '',
    ...table(['Step', 'Layer', 'Phase', 'What'], m.layers.steps.map(s => [s.id, s.layer, s.phase, s.what])),
    '',
    ...LAYER_IDS.map(l => `- ${l} ${m.layers.definitions[l]}.`),
    '',
    '## Items by layer',
    '',
    'Stated: the scout map. Executed: what the fixtures show (own move, landing byte, fields, intercept).',
    'A contradiction is an executed layer that the map does not state.',
    '',
    ...LAYER_IDS.flatMap(l => [`- ${l} (stated)`, ...(['hook', 'power', 'card', 'status'] as const).flatMap(f => wrap(`  - ${f === 'status' ? 'statuses' : `${f}s`}: ${layerList(l, f)}.`))]),
    '',
    ...table(['Item', 'Stated', 'Steps', 'Executed', 'Fixtures', 'Agrees'], m.items.map(i => [
      i.key, i.stated.layers.join(' ') || '-', i.steps.map(s => `${s.id}:${s.layer.slice(1)}`).join(' ') || '-',
      LAYER_IDS.filter(l => i.executed[l]).join(' ') || '-', `${i.fixtures}`, i.contradictions.length ? `no: ${i.contradictions.join(' ')}` : 'yes',
    ])),
    '',
    `Bookkeeping statuses (not on the axis): ${m.bookkeeping.map(b => `${b.id} (${b.steps.join(', ')})`).join(', ')}.`,
    '',
    '## Pair grids',
    '',
    ...grid(`H x C, part 1 (cards x hooks ${hooks[0].id} to ${hooks[half - 1].id})`, cardsR, hooks.slice(0, half), hl, cells),
    ...grid(`H x C, part 2 (cards x hooks ${hooks[half].id} to ${hooks[hooks.length - 1].id})`, cardsR, hooks.slice(half), hl, cells),
    ...grid('H x P (hooks x powers)', hooks, powersR, pl, cells),
    ...grid('C x P (cards x powers)', cardsR, powersR, pl, cells),
    '## Status grid',
    '',
    '- S: the item\'s own move sets the status: a new or changed present value (a carrier move that holds a hook move counts',
    '  as the hook\'s or the always-on power\'s move). frozen, warded and firewalled count only a mark move; markLeft and',
    '  rescueWindow count the lapse too. A status is present when its off switch changes its own field (STATUS_FIELDS).',
    '- R: clearing the status removes a move of the item, or changes the result of its executed move beyond the status itself.',
    '- B: clearing the status gives the item a move it does not have (the status blocks it).',
    '- Blank: none on the item\'s fixtures and witnesses. Rows: h hook, p power, c card.',
    '- inCheck, markKind and holdsTurn are derived (no off switch): only S is measured for them.',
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
    ...[...byRule.entries()].map(([rule, ids]) => `- ${rule}: ${ids.length} pairs.`),
    '',
    `## Uncovered valid pairs (${c.all.uncovered})`,
    '',
    ...m.pairs.filter(x => x.state === 'uncovered').map(x => `- ${x.pair}`),
    '',
  ].join('\n');
}

/** The ids of the exclusion rules (for the cell value test). */
export const EXCLUSION_IDS: readonly string[] = EXCLUSIONS.map(r => r.id);
export { CAUSE_CODE };
