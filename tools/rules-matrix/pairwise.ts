/**
 * The coverage-guided pair composer (SPEC 3.4, 9, 10) and the matrix replay oracle (decision 9b).
 *
 * For each pair of the frozen valid set (`validPairs(universe, 'frozen')`, exclusions.ts), `runPairwise` builds scenarios that are
 * meant to make both items active with meeting effects, runs them, and keeps the witness that
 * `pairMeets` (active.ts) confirms with the strongest meet clause (SPEC 13 note 2): the first setup
 * that meets runs to the end of its budget unless a `same-move` meet ends it. Construction is deliberate:
 * - The pieces come from the blocks and shapes of the fixtures: the card shape (fixtures-cards.ts),
 *   the hook block (fixtures-hooks.ts) and the power block (fixtures-powers.ts). A hook piece also
 *   takes the card's mover or target square when its type fits the card's role.
 * - The rules are the product patch of the mode (`gameConfig('play').rules`, decision 2): `cards`
 *   for H x C, `powers` for H x P, `both` for C x P. A spendable power sits with the handless side
 *   (setRules refuses the mix); an always-on power sits on either side.
 * - A short bounded search (breadth first over one ply, then depth first to 4 plies) orders tagged moves first, then moves
 *   that touch the placed pieces, and stops at the first ply where the pair meets.
 * - A lab key joins only for a pair that no product scenario fires (second pass), and the witness
 *   lists it. A lab piece (catapult, reaver, templar) on the board counts as the lab key `labPieces`.
 *
 * Reachability (exclusions.md section 2): no FEN seeds a mark, `last`, `used` or `drawn`. A reserve
 * is seeded only for a side that draws on it (a Sacrifice power or card, or Salvation). Rescue gets a
 * Freeze beside it to set the own mark it needs. No scenario holds a second card that claims the
 * same standing effect as the card of the pair (change note 5).
 *
 * Every executed ply runs the invariant registry: the fast level on each ply, the full level on the
 * witness ply. A violation that `isKnown` maps to a lab-scope finding in a scenario with lab keys is
 * KNOWN; every other violation is FAIL. A line with a violation never gives a witness.
 *
 * No spent-use fallback (SPEC 12 note 3): the pair test of active.ts compares by commutation, so a
 * meet is a clean witness or no witness.
 *
 * Two valid sets (SPEC 12 note 4): the search runs every frozen-valid pair, and the result counts
 * coverage against the frozen and the amended valid sets. A witness for a pair of an amended rule
 * refutes that rule: the run lists it and fails.
 */
import { availableParallelism } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import type { PieceHook } from '../../src/rules/registry';
import type { CardName, PowerName, Rules } from '../../src/rules/rules';
import { clauseRank, pairMeets, CLAUSE_ORDER, type Meet } from './active';
import { cardDetectors, playedCard } from './detect-cards';
import { HOOK_DETECTORS } from './detect-hooks';
import { POWER_DETECTORS, POWER_TAG, alwaysOn } from './detect-powers';
import { SPENDABLE_ONLY, SWEEP_RETURNED, excludedBy, exclusionTable, validPairs as validOf, type ExclusionList } from './exclusions';
import { pairUniverse, type Pair } from './factors';
import { FINDINGS, isKnown } from './findings';
import { hookBlock, type Block, type Region } from './fixtures-hooks';
import { builtCases, powerBlock, type Reading } from './fixtures-powers';
import { forColor, placeShape, resolveStep, shapeOf, type CardShape } from './fixtures-cards';
import { invariantById, runInvariants, type InvariantTally } from './invariants';
import {
  canon, digest, findLegal, jsonToMove, moveToJson, scenarioStart,
  type ActiveKind, type Api, type Color, type Detector, type ItemRef, type MeetClause, type Move, type MoveJson, type Ply, type Position, type Scenario, type Violation, type Witness,
} from './types';

// --- Public types -----------------------------------------------------------------------------------

/** A covered pair's witness, with the pair family. */
export interface PairWitness extends Witness {
  family: Pair['kind'];
  /** The scenario the composer built: its tier, colours and region. */
  setup: string;
}

export interface UncoveredPair {
  pair: string;
  family: Pair['kind'];
  /** What the composer tried and where it stopped. */
  reason: string;
  setups: number;
  plies: number;
  /** The meet reasons of `pairMeets` on the plies it ran, by count (the top ones). */
  stops: Record<string, number>;
}

export interface FamilyCoverage { raw: number; excluded: number; valid: number; covered: number; productOnly: number }

export interface RecordedViolation extends Violation { pair: string; finding?: string }

export interface PairwiseResult {
  seed: number;
  seconds: number;
  /** Where the time goes, in seconds. */
  time: Record<string, number>;
  /** Coverage against the frozen valid set (the bar of SPEC 3.5). */
  counts: Record<Pair['kind'] | 'all', FamilyCoverage>;
  coverage: number;
  productCoverage: number;
  /** Coverage against the amended valid set (frozen and amended rules, SPEC 12 note 4). */
  amended: { counts: Record<Pair['kind'] | 'all', FamilyCoverage>; coverage: number; productCoverage: number };
  /** Witnesses for a pair of an amended rule: each one refutes its rule. */
  refuted: { pair: string; rule: string }[];
  byKinds: Record<string, number>;
  byClass: Record<'direct+direct' | 'with intercept' | 'with intercepted', number>;
  /**
   * The frozen-valid witnesses with no lab rule key, and how many of them deal a card outside the
   * released deal (registry RELEASED_DEAL), in any hand or pile; `asItem`: the card is an item of the pair.
   */
  deal: { noLabKey: number; outsideDeal: number; asItem: number; releasedOnly: number };
  /** Witnesses by meet clause (SPEC 13 note 2), per family and in total. */
  byClause: Record<Pair['kind'] | 'all', Record<MeetClause, number>>;
  witnesses: PairWitness[];
  uncovered: UncoveredPair[];
  /** Exact counts by invariant of the violations that match no known finding. */
  fail: Record<string, number>;
  known: Record<string, number>;
  knownByInvariant: Record<string, number>;
  /** Samples: every FAIL violation (up to 5 per invariant) and one per known finding. */
  violations: RecordedViolation[];
  tally: Record<string, InvariantTally>;
  plies: number;
  setups: number;
  /** The cost of each pair (CPU seconds of its thread), in universe order. */
  pairTimes: PairTime[];
}

export interface PairwiseOptions {
  seed: number;
  /** Only these pair ids (for tests); default: every valid pair. */
  only?: readonly string[];
  /** Plies of the product pass of a pair over all its scenarios (default `PRODUCT_BUDGET`); the lab pass adds `LAB_BUDGET`. */
  budget?: number;
  /** Called after each pair: its id, whether it is covered, its plies and its milliseconds. */
  onPair?: (pair: string, covered: boolean, plies: number, ms: number) => void;
}

// --- Detectors ----------------------------------------------------------------------------------------

const DETECTORS = new WeakMap<Api, Map<string, Detector>>();

/** The detector of an item for this bundle (one card detector object per bundle: the intercept cache keys on it). */
export function detectorOf(api: Api, item: ItemRef): Detector {
  let byId = DETECTORS.get(api);
  if (!byId) {
    byId = new Map();
    for (const d of cardDetectors(api)) byId.set(`card:${d.item.id}`, d);
    for (const [id, d] of Object.entries(HOOK_DETECTORS)) byId.set(`hook:${id}`, d);
    for (const [id, d] of Object.entries(POWER_DETECTORS)) byId.set(`power:${id}`, d);
    DETECTORS.set(api, byId);
  }
  const d = byId.get(`${item.factor}:${item.id}`);
  if (!d) throw new Error(`no detector for ${item.factor}:${item.id}`);
  return d;
}

// --- Small helpers --------------------------------------------------------------------------------------

const clone = <X>(x: X): X => JSON.parse(JSON.stringify(x)) as X;
const LAB_PIECE = /[CVTcvt]/;
const caseFor = (letter: string, c: Color): string => (c === 0 ? letter.toUpperCase() : letter.toLowerCase());

function shuffled<X>(rng: () => number, list: readonly X[]): X[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

/** The piece types that own `hook` (registry `PIECES`), as letters. */
function hookLetters(api: Api, hook: string): string[] {
  return api.PIECES.filter(p => (p.hooks as readonly string[]).includes(hook) && p.type !== null).map(p => api.LETTERS[p.type as number]);
}


/** Witnesses by meet clause, per family and in total; a witness with no tag does not count. */
export function clauseSplit(witnesses: readonly Pick<PairWitness, 'family' | 'clause'>[]): Record<Pair['kind'] | 'all', Record<MeetClause, number>> {
  const out = {} as Record<Pair['kind'] | 'all', Record<MeetClause, number>>;
  for (const k of ['HxC', 'HxP', 'CxP', 'all'] as const) out[k] = Object.fromEntries(CLAUSE_ORDER.map(c => [c, 0])) as Record<MeetClause, number>;
  for (const w of witnesses) if (w.clause) { out[w.family][w.clause]++; out.all[w.clause]++; }
  return out;
}

/** The class of a witness by its kinds. */
export function kindClass(kinds: readonly ActiveKind[]): 'direct+direct' | 'with intercept' | 'with intercepted' {
  if (kinds.includes('intercepted')) return 'with intercepted';
  if (kinds.includes('intercept')) return 'with intercept';
  return 'direct+direct';
}

// --- The board builder ------------------------------------------------------------------------------------

interface Piece { sq: number; letter: string; removable?: true }

/** One board under construction: pieces by square (letters cased), squares that must stay empty, field 7 parts. */
class Board {
  pieces = new Map<number, Piece>();
  clear = new Set<number>();
  reserve = '';
  focus = new Set<number>();

  copy(): Board {
    const b = new Board();
    b.pieces = new Map(this.pieces); b.clear = new Set(this.clear); b.reserve = this.reserve; b.focus = new Set(this.focus);
    return b;
  }

  king(c: Color): number | undefined {
    const k = caseFor('K', c);
    for (const [s, p] of this.pieces) if (p.letter === k) return s;
    return undefined;
  }

  /** Add pieces and clear squares; false (and no change) when a square is taken. */
  add(pieces: readonly Piece[], clear: readonly number[] = []): boolean {
    const isKing = (p: Piece) => p.letter === 'K' || p.letter === 'k';
    // A placed king replaces the removable default king of its colour, and only that one.
    const replaced = new Set<number>();
    for (const p of pieces.filter(isKing)) {
      const k = this.king(p.letter === 'K' ? 0 : 1);
      if (k === undefined) continue;
      if (!this.pieces.get(k)!.removable) return false;
      replaced.add(k);
    }
    const taken = (s: number) => this.pieces.has(s) && !replaced.has(s);
    if (pieces.some(p => taken(p.sq) || this.clear.has(p.sq))) return false;
    if (clear.some(taken)) return false;
    for (const k of replaced) this.pieces.delete(k);
    for (const p of pieces) { this.pieces.set(p.sq, { sq: p.sq, letter: p.letter }); this.focus.add(p.sq); }
    for (const s of clear) { this.clear.add(s); this.focus.add(s); }
    return true;
  }

  /** Place a missing king of colour `c` on the first free square that is not next to the other king. */
  fillKing(api: Api, c: Color): boolean {
    if (this.king(c) !== undefined) return true;
    const other = this.king((c ^ 1) as Color);
    const home = [4, 0, 7, 3, 5, 2, 6, 1, 12, 8, 15, 11, 13];
    const order = [...home, ...Array.from({ length: 64 }, (_, i) => i).filter(i => !home.includes(i))].map(s => forColor(s, c));
    for (const s of order) {
      if (this.pieces.has(s) || this.clear.has(s)) continue;
      if (other !== undefined && Math.max(Math.abs(api.file(s) - api.file(other)), Math.abs(api.rank(s) - api.rank(other))) < 2) continue;
      this.pieces.set(s, { sq: s, letter: caseFor('K', c) });
      return true;
    }
    return false;
  }

  fen(turn: Color): string {
    const rows: string[] = [];
    for (let r = 7; r >= 0; r--) {
      let row = '', empty = 0;
      for (let f = 0; f < 8; f++) { const p = this.pieces.get(r * 8 + f); if (!p) empty++; else { row += (empty || '') + p.letter; empty = 0; } }
      rows.push(row + (empty || ''));
    }
    return `${rows.join('/')} ${turn === 0 ? 'w' : 'b'} - - 0 1${this.reserve ? ` l${this.reserve}` : ''}`;
  }
}

const blockPieces = (b: Block): Piece[] => b.pieces.map(p => ({ sq: p.sq, letter: p.letter }));

// --- Setups -------------------------------------------------------------------------------------------------

/** One scenario start: rules, FEN, and the squares of the placed items. */
interface Setup {
  id: string; patch: Partial<Rules>; labKeys: string[]; fen: string; focus: Set<number>;
  /** Moves played before the search starts (a built case's scripted line); the witness line keeps them. */
  prefix?: MoveJson[];
}

/** A hand variant of a card item: the card, plus the support card its shape needs. */
interface HandVariant { label: string; own: CardName[]; enemy: CardName[] }

/**
 * The hands of a card item. Rescue needs an own mark, and no FEN may seed one (exclusions.md section
 * 2): a Freeze (on an enemy piece) or an Ice Wall (on an own piece) sets it in play. MirrorB copies an
 * own card (Haste, or Morph for a beast or guard), Mirror the card the opponent played (Freeze or
 * Morph). The support card is never a second Mirror, MirrorB or Rescue (change note 5).
 */
function handVariants(shape: CardShape): HandVariant[] {
  if (shape.card === 'Rescue') return [{ label: '+Freeze', own: ['Freeze', 'Rescue'], enemy: [] }, { label: '+IceWall', own: ['IceWall', 'Rescue'], enemy: [] }];
  if (shape.card === 'MirrorB') return [{ label: '+Haste', own: ['MirrorB', 'Haste'], enemy: [] }, { label: '+Morph', own: ['MirrorB', 'Morph'], enemy: [] }];
  if (shape.card === 'Mirror') return [{ label: '/Freeze', own: ['Mirror'], enemy: ['Freeze'] }, { label: '/Morph', own: ['Mirror'], enemy: ['Morph'] }];
  return [{ label: '', own: [...shape.hands.own], enemy: [...shape.hands.enemy] }];
}

/** The card element on a board: the shape's pieces for colour `c`, default kings removable, its reserve. */
function cardBoard(api: Api, shape: CardShape, c: Color, types: { mover?: string; target?: string } = {}): Board {
  const b = new Board();
  const ownKing = Object.values(shape.own).includes('K'), enemyKing = Object.values(shape.enemy).includes('K');
  for (const p of placeShape(shape, c, types)) {
    const letter = caseFor(p.letter, p.color);
    const isDefault = p.letter === 'K' && ((p.color === c && !ownKing) || (p.color !== c && !enemyKing));
    b.pieces.set(p.sq, { sq: p.sq, letter, ...(isDefault ? { removable: true as const } : {}) });
    if (!isDefault) b.focus.add(p.sq);
  }
  if (shape.state?.lostOwn) b.reserve += [...shape.state.lostOwn].map(l => caseFor(l, c)).join('');
  void api;
  return b;
}

const REGIONS: readonly Region[] = Array.from({ length: 48 }, (_, i) => ({ file: i % 8, rank: Math.floor(i / 8) }));

interface SetupContext { api: Api; rng: () => number; regions: number }

/**
 * Add a block to `b`: one board per fitting region, at most `n`. The regions nearest the pieces on
 * the board come first (so the two items touch), then a seeded random one.
 *
 * With `overlap`, a placement must put the block's acting piece (the mover, a victim, a shoved or a
 * swapped piece) on exactly one placed piece of the board that is not a king, and that piece gives
 * way: the item of the board then acts through the piece of the block (the same piece).
 */
function withBlock(ctx: SetupContext, b: Board, make: (r: Region) => Block | null, n: number, overlap = false): { board: Board; block: Block; region: Region }[] {
  const fits: { board: Board; block: Block; region: Region; d: number; k: number }[] = [];
  const focus = [...b.focus];
  for (const [k, region] of shuffled(ctx.rng, REGIONS).entries()) {
    const block = make(region);
    if (!block) continue;
    const next = b.copy();
    if (overlap) {
      const m = block.move;
      const acting = new Set([m.from, ...m.captures, ...(m.swap ? [m.to] : []), ...(m.shove ? [m.shove.from] : [])]);
      const hits = block.pieces.filter(p => next.pieces.has(p.sq));
      if (hits.length !== 1 || !acting.has(hits[0].sq) || !next.focus.has(hits[0].sq) || /k/i.test(next.pieces.get(hits[0].sq)!.letter)) continue;
      next.pieces.delete(hits[0].sq);
    }
    if (!next.add(blockPieces(block), block.clear)) continue;
    if (block.field7) for (const t of block.field7) if (t.startsWith('l')) next.reserve += t.slice(1);
    let d = focus.length ? Infinity : 0;
    for (const s of block.squares) for (const f of focus) d = Math.min(d, Math.max(Math.abs(ctx.api.file(s) - ctx.api.file(f)), Math.abs(ctx.api.rank(s) - ctx.api.rank(f))));
    fits.push({ board: next, block, region, d, k });
  }
  const near = [...fits].sort((x, y) => x.d - y.d || x.k - y.k).slice(0, Math.max(1, n - 1));
  const rest = fits.filter(f => !near.includes(f));
  const out = [...near, ...rest.slice(0, n - near.length)];
  return out.map(({ board, block, region }) => ({ board, block, region }));
}

/** The finished start: both kings, side to move, and a legal start (the side not to move is not in check). */
function finish(ctx: SetupContext, b: Board, turn: Color, patch: Partial<Rules>, labKeys: string[], id: string): Setup | null {
  const { api } = ctx;
  if (!b.fillKing(api, 0) || !b.fillKing(api, 1)) return null;
  const k0 = b.king(0)!, k1 = b.king(1)!;
  if (Math.max(Math.abs(api.file(k0) - api.file(k1)), Math.abs(api.rank(k0) - api.rank(k1))) < 2) return null;
  for (const p of b.pieces.values()) if (/p/i.test(p.letter) && (p.sq < 8 || p.sq >= 56)) return null;
  const fen = b.fen(turn);
  try { api.setRules(clone(patch)); } catch { return null; }
  try {
    const pos = api.fromFen(fen);
    if (api.inCheck(pos, (turn ^ 1) as Color)) return null;
  } catch { return null; } finally { api.setRules(); }
  const keys = new Set(labKeys);
  if ([...b.pieces.values()].some(p => LAB_PIECE.test(p.letter))) keys.add('labPieces');
  return { id, patch, labKeys: [...keys].sort(), fen, focus: b.focus };
}

/** The lab keys of a patch over the product patch. */
const labOf = (lab: Partial<Rules> | undefined): string[] => Object.keys(lab ?? {});

/** The product patch of a mode with these kings and hands, plus lab keys. */
function patchOf(api: Api, mode: 'pieces' | 'powers' | 'cards' | 'both', kings: Rules['kings'], hands: Rules['hands'], lab: Partial<Rules> = {}, piles?: Rules['piles']): Partial<Rules> {
  const base = api.gameConfig('play').rules(mode, kings, hands);
  return clone({ ...base, ...(piles ? { piles } : {}), ...lab });
}

const pairFor2 = <X>(c: Color, own: X, enemy: X): [X, X] => (c === 0 ? [own, enemy] : [enemy, own]);

/** The lab variants of each pass: product first; then the lab readings and keys. */
type Pass = 'product' | 'lab';

/**
 * Bind tier: boards where the power king of side `o` (and, when that is not enough, one pawn of `o`)
 * stands so that a move of the other item (`target`) is legal for side `c` only with the power off:
 * a check, a pin or a shelter that only the power gives. Then the intercept test of the power changes
 * that move. With `needOn`, a target move stays legal with the power on (a card must stay active by
 * its own intercept test). At most `n` boards; none when the board holds a fixed king of `o`.
 */
function bindBoards(ctx: SetupContext, b: Board, c: Color, on: Partial<Rules>, off: Partial<Rules>, target: (pos: Position, m: Move) => boolean, n: number, needOn = false): { board: Board; label: string }[] {
  const { api } = ctx;
  const o = (c ^ 1) as Color, base = b.copy();
  const kc0 = base.king(c), ownMovable = kc0 === undefined || !!base.pieces.get(kc0)!.removable;
  if (!base.fillKing(api, c)) return [];
  const ko = base.king(o);
  if (ko !== undefined) { if (!base.pieces.get(ko)!.removable) return []; base.pieces.delete(ko); }
  const kc = base.king(c)!, out: { board: Board; label: string }[] = [];
  const far = (s: number, from: number) => Math.max(Math.abs(api.file(s) - api.file(from)), Math.abs(api.rank(s) - api.rank(from))) >= 2;
  const free = (bd: Board, s: number) => !bd.pieces.has(s) && !bd.clear.has(s);
  const squares = shuffled(ctx.rng, Array.from({ length: 64 }, (_, i) => i));
  const tries: { king: number; pawn?: number; own?: number }[] = [];
  // Pins first: the own king and the power king on one line through a placed own piece.
  if (ownMovable) {
    const away = base.copy(); away.pieces.delete(kc);
    for (const f of [...base.focus]) {
      const p = base.pieces.get(f);
      if (!p || p.letter !== caseFor(p.letter, c) || /k/i.test(p.letter)) continue;
      for (const [df, dr] of [[0, 1], [1, 0], [1, 1], [1, -1]]) for (const sgn of [1, -1]) {
        const at = (k: number) => { const x = api.file(f) + sgn * k * df, y = api.rank(f) + sgn * k * dr; return x >= 0 && x < 8 && y >= 0 && y < 8 ? api.sq(x, y) : -1; };
        const own = at(-1), king = at(1);
        if (own < 0 || king < 0 || !free(away, own) || !free(away, king) || !far(own, king)) continue;
        tries.push({ king, own });
      }
    }
  }
  tries.push(...squares.filter(s => free(base, s) && far(s, kc)).map(king => ({ king })));
  for (const pawn of squares.filter(s => free(base, s) && s >= 8 && s < 56).slice(0, 24)) {
    const king = squares.find(s => s !== pawn && free(base, s) && far(s, kc) && far(s, pawn));
    if (king !== undefined) tries.push({ king, pawn });
  }
  try {
    for (const t of tries) {
      if (out.length >= n) break;
      const next = base.copy();
      if (t.own !== undefined) { next.pieces.delete(kc); next.pieces.set(t.own, { sq: t.own, letter: caseFor('K', c) }); }
      next.pieces.set(t.king, { sq: t.king, letter: caseFor('K', o) });
      if (t.pawn !== undefined) next.pieces.set(t.pawn, { sq: t.pawn, letter: caseFor('P', o) });
      const fen = next.fen(c);
      try {
        api.setRules(clone(on));
        const pos = api.fromFen(fen);
        if (api.inCheck(pos, o)) continue;
        const on0 = api.legalMoves(pos);
        if (needOn && !on0.some(m => target(pos, m))) continue;
        const legalOn = new Set(on0.map(m => canon(m)));
        api.setRules(clone(off));
        if (!api.legalMoves(pos).some(m => !legalOn.has(canon(m)) && target(pos, m))) continue;
      } catch { continue; }
      next.focus.add(t.king);
      if (t.pawn !== undefined) next.focus.add(t.pawn);
      out.push({ board: next, label: `k${t.king}${t.pawn !== undefined ? `p${t.pawn}` : ''}${t.own !== undefined ? `K${t.own}` : ''}` });
    }
  } finally { api.setRules(); }
  return out;
}

/**
 * The setups of a pair, in the order the composer tries them (before the round robin of
 * `interleaved`). The seed permutes colours, regions and type choices.
 */
function* setupsOf(ctx: SetupContext, pair: Pair, pass: Pass): Generator<Setup> {
  const { api, rng } = ctx;
  const hook = pair.items.find(i => i.factor === 'hook')?.id as PieceHook | undefined;
  const card = pair.items.find(i => i.factor === 'card')?.id as CardName | undefined;
  const power = pair.items.find(i => i.factor === 'power')?.id as PowerName | undefined;
  const colours = shuffled(rng, [0, 1] as Color[]);
  const readings: Reading[] = pass === 'product' ? ['product'] : ['lab', 'product'];
  const extraLab: Partial<Rules>[] = pass === 'product' ? [{}] : labExtras(hook, card, power);
  const name = (c: Color) => (c ? 'b' : 'w');

  for (const lab of extraLab) for (const c of colours) {
    const o = (c ^ 1) as Color;
    if (pair.kind === 'HxC') {
      const shape = shapeOf(card!)!;
      for (const h of handVariants(shape)) {
        const hands = pairFor2(c, h.own, h.enemy) as Rules['hands'];
        const piles = shape.piles ? pairFor2(c, [...shape.piles.own], [] as CardName[]) as Rules['piles'] : undefined;
        const patch = patchOf(api, 'cards', [null, null], hands, { ...shape.lab, ...lab }, piles);
        const labKeys = [...labOf(shape.lab), ...labOf(lab), ...(piles ? ['piles'] : [])];
        const first = shape.first === 'enemy' ? o : c;
        for (const types of typeChoices(api, shape, hook!, rng)) {
          for (const hc of shuffled(rng, [c, o] as Color[])) {
            const base = cardBoard(api, shape, c, types.types);
            if (!types.label) for (const { board, region } of withBlock(ctx, base, r => hookBlock(hook!, hc, r), ctx.regions, true)) {
              for (const turn of [first, (first ^ 1) as Color]) {
                const s = finish(ctx, board, turn, patch, labKeys, `HxC card ${name(c)}${h.label} anchor hook ${name(hc)}@${region.file}${region.rank} turn ${name(turn)}`);
                if (s) yield s;
              }
            }
            for (const { board, region } of withBlock(ctx, base, r => hookBlock(hook!, hc, r), ctx.regions)) {
              for (const turn of [first, (first ^ 1) as Color]) {
                const s = finish(ctx, board, turn, patch, labKeys, `HxC card ${name(c)}${h.label}${types.label} hook ${name(hc)}@${region.file}${region.rank} turn ${name(turn)}`);
                if (s) yield s;
              }
            }
            if (types.label) for (const turn of [first, (first ^ 1) as Color]) {
              const s = finish(ctx, base.copy(), turn, patch, labKeys, `HxC card ${name(c)}${h.label}${types.label} alone turn ${name(turn)}`);
              if (s) yield s;
            }
          }
        }
      }
    } else if (pair.kind === 'HxP') {
      for (const reading of readings) {
        const patchFor = (block: Block) => patchOf(api, 'powers', pairFor2(c, block.king!, null) as Rules['kings'], [[], []], { ...block.lab, ...lab });
        for (const hc of shuffled(rng, [c, o] as Color[])) {
          for (const p of withBlock(ctx, new Board(), r => powerBlock(power!, c, r, reading), ctx.regions)) {
            for (const { board, region } of withBlock(ctx, p.board, r => hookBlock(hook!, hc, r), ctx.regions)) {
              for (const turn of [c, o]) {
                const s = finish(ctx, board, turn, patchFor(p.block), [...labOf(p.block.lab), ...labOf(lab)], `HxP power ${name(c)}@${p.region.file}${p.region.rank} ${reading} hook ${name(hc)}@${region.file}${region.rank} turn ${name(turn)}`);
                if (s) yield s;
              }
            }
          }
        }
        // Bind tier: the opponent's always-on power binds a hook move of the hook side.
        const probe = powerBlock(power!, o, { file: 3, rank: 3 }, reading) ?? powerBlock(power!, o, { file: 0, rank: 0 }, reading);
        if (probe && alwaysOn(api, power!, { ...api.POWERS_BALANCED, ...(probe.lab ?? {}) })) {
          const on = patchOf(api, 'powers', pairFor2(o, probe.king!, null) as Rules['kings'], [[], []], { ...probe.lab, ...lab });
          const off = patchOf(api, 'powers', [null, null], [[], []], { ...probe.lab, ...lab });
          const hd = detectorOf(api, { factor: 'hook', id: hook! });
          for (const { board, region } of withBlock(ctx, new Board(), r => hookBlock(hook!, c, r), ctx.regions)) {
            for (const k of bindBoards(ctx, board, c, on, off, (pos, m) => !!hd.hookMove?.(api, pos, m), 2)) {
              const s = finish(ctx, k.board, c, on, [...labOf(probe.lab), ...labOf(lab)], `HxP bind power ${name(o)}@${k.label} ${reading} hook ${name(c)}@${region.file}${region.rank} turn ${name(c)}`);
              if (s) yield s;
            }
          }
        }
      }
    } else {
      const shape = shapeOf(card!)!;
      for (const h of handVariants(shape)) {
        const hands = pairFor2(c, h.own, h.enemy) as Rules['hands'];
        const piles = shape.piles ? pairFor2(c, [...shape.piles.own], [] as CardName[]) as Rules['piles'] : undefined;
        const first = shape.first === 'enemy' ? o : c;
        for (const reading of readings) {
          const probe = powerBlock(power!, c, { file: 3, rank: 3 }, reading) ?? powerBlock(power!, c, { file: 0, rank: 0 }, reading);
          if (!probe) continue;
          const always = alwaysOn(api, power!, { ...api.POWERS_BALANCED, ...(probe.lab ?? {}) }) && !SPENDABLE_ONLY.includes(power!);
          // A spendable power sits with the handless side; an always-on power may sit on either side.
          const sides = (always ? shuffled(rng, [c, o] as Color[]) : [o]).filter(pc => !(pc === o && h.enemy.length && !always));
          for (const pc of sides) {
            for (const overlap of [true, false]) for (const p of withBlock(ctx, cardBoard(api, shape, c), r => powerBlock(power!, pc, r, reading), ctx.regions, overlap)) {
              const kings = pairFor2(pc, p.block.king!, null) as Rules['kings'];
              const patch = patchOf(api, 'both', kings, hands, { ...shape.lab, ...p.block.lab, ...lab }, piles);
              const labKeys = [...labOf(shape.lab), ...labOf(p.block.lab), ...labOf(lab), ...(piles ? ['piles'] : [])];
              for (const turn of [first, (first ^ 1) as Color]) {
                const s = finish(ctx, p.board, turn, patch, labKeys, `CxP card ${name(c)}${h.label} power ${name(pc)}${overlap ? ' anchor' : ''}@${p.region.file}${p.region.rank} ${reading} turn ${name(turn)}`);
                if (s) yield s;
              }
            }
          }
          // Bind tier: the opponent's always-on power binds a move of the card.
          if (always) {
            const on = patchOf(api, 'both', pairFor2(o, probe.king!, null) as Rules['kings'], hands, { ...shape.lab, ...probe.lab, ...lab }, piles);
            const off = patchOf(api, 'both', [null, null], hands, { ...shape.lab, ...probe.lab, ...lab }, piles);
            const labKeys = [...labOf(shape.lab), ...labOf(probe.lab), ...labOf(lab), ...(piles ? ['piles'] : [])];
            for (const k of bindBoards(ctx, cardBoard(api, shape, c), c, on, off, (_pos, m) => playedCard(api, m) === card, 3, true)) {
              const s = finish(ctx, k.board, c, on, labKeys, `CxP bind card ${name(c)}${h.label} power ${name(o)}@${k.label} ${reading} turn ${name(c)}`);
              if (s) yield s;
            }
          }
        }
      }
    }
  }
}

/** The type choices of a card shape for a hook: the shape as it is, and the hook's piece on the mover or target square. */
function typeChoices(api: Api, shape: CardShape, hook: string, rng: () => number): { label: string; types: { mover?: string; target?: string } }[] {
  const out: { label: string; types: { mover?: string; target?: string } }[] = [{ label: '', types: {} }];
  for (const letter of hookLetters(api, hook)) {
    if (letter === 'K') continue;
    for (const role of ['mover', 'target'] as const) {
      const spec = shape[role], sq = role === 'mover' ? shape.moverSq : shape.targetSq;
      if (!spec || !sq || !spec.types.includes(letter) || shape.misses?.[role]?.includes(letter)) continue;
      if (letter === 'P' && (sq[1] === '1' || sq[1] === '8')) continue;
      out.push({ label: ` ${role}=${letter}`, types: { [role]: letter } });
    }
  }
  return [out[0], ...shuffled(rng, out.slice(1))];
}

/** The lab keys of the second pass for a pair (decision 2: only when the product patch cannot fire it). */
function labExtras(hook: string | undefined, card: string | undefined, power: string | undefined): Partial<Rules>[] {
  const out: Partial<Rules>[] = [];
  // SPEC 9 note 6: Strike x selfRemove fires under strikeMode: 'capture'.
  if (hook === 'selfRemove' && (card === 'Strike' || power === 'Strike')) out.push({ strikeMode: 'capture', strikeCaptures: true });
  // The lab readings of March (counted) and Leap (always on) come with their power block.
  if (power === 'March' || power === 'Leap') out.push({});
  // A pawn hook meets Strike only when a pawn may strike (strikePawns is off in the product patch).
  if ((hook === 'promotes' || hook === 'firstDoubleStep') && (card === 'Strike' || power === 'Strike')) out.push({ strikePawns: true });
  return out;
}

/**
 * The first `MAX_SETUPS` setups in round-robin order over their variants (colours, turn, type
 * choice): the first region of every variant, then the second of each, and so on. So a small budget
 * still tries every colour and turn. A variant is the setup id without its regions.
 */
function interleaved(gen: Iterable<Setup>): Setup[] {
  const byVariant = new Map<string, Setup[]>();
  let n = 0;
  for (const s of gen) {
    const v = s.id.replace(/@[\w]+/g, '');
    if (!byVariant.has(v)) byVariant.set(v, []);
    byVariant.get(v)!.push(s);
    if (++n >= GENERATED) break;
  }
  // The targeted tiers first: a bind or an anchor, then two blocks side by side, then a shape alone.
  const tier = (v: string) => (/ bind | anchor/.test(v) ? 0 : / alone /.test(v) ? 2 : 1);
  const variants = [...byVariant.entries()].map(([v, list], i) => ({ list, t: tier(v), i })).sort((a, b) => a.t - b.t || a.i - b.i);
  const out: Setup[] = [];
  for (let i = 0; out.length < MAX_SETUPS; i++) {
    let any = false;
    for (const { list } of variants) if (i < list.length) { any = true; out.push(list[i]); if (out.length >= MAX_SETUPS) break; }
    if (!any) break;
  }
  return out;
}

/**
 * Scatter tier: a built setup with one to four more product pieces per side on random empty squares
 * and a random side to move. Rules, hands, reserve and the placed items stay as built; only plain
 * pieces join (no mark, no `last`, no lab piece). Null when the start is not legal.
 */
function scatter(ctx: SetupContext, s: Setup, k: number): Setup | null {
  const { api, rng } = ctx;
  const [placement, , ...rest] = s.fen.split(' ');
  const board: string[] = [];
  for (const row of placement.split('/')) for (const ch of row) { if (/\d/.test(ch)) for (let i = 0; i < Number(ch); i++) board.push(''); else board.push(ch); }
  if (board.length !== 64) return null;
  // board[i] is rank 8 first: square = (7 - floor(i / 8)) * 8 + i % 8.
  const free = board.flatMap((x, i) => (x ? [] : [i]));
  const letters = `PP${api.POOL}`;
  for (const side of [0, 1] as Color[]) for (let n = 1 + Math.floor(rng() * 4); n > 0 && free.length; n--) {
    const letter = letters[Math.floor(rng() * letters.length)];
    const options = letter === 'P' ? free.filter(i => i >= 8 && i < 56) : free;
    if (!options.length) continue;
    const i = options[Math.floor(rng() * options.length)];
    free.splice(free.indexOf(i), 1);
    board[i] = caseFor(letter, side);
  }
  const rows: string[] = [];
  for (let r = 0; r < 8; r++) {
    let row = '', empty = 0;
    for (let f = 0; f < 8; f++) { const x = board[r * 8 + f]; if (!x) empty++; else { row += (empty || '') + x; empty = 0; } }
    rows.push(row + (empty || ''));
  }
  const turn: Color = rng() < 0.5 ? 0 : 1;
  const fen = [rows.join('/'), turn === 0 ? 'w' : 'b', ...rest].join(' ');
  try { api.setRules(clone(s.patch)); } catch { return null; }
  try {
    const pos = api.fromFen(fen);
    if (api.inCheck(pos, (turn ^ 1) as Color)) return null;
  } catch { return null; } finally { api.setRules(); }
  return { id: `${s.id} scatter ${k}`, patch: s.patch, labKeys: s.labKeys, fen, focus: s.focus };
}

/** The one legal move whose fields include every field of `m` (a scripted move object may leave out empty fields); throws when none or several match. */
function partOf(legal: readonly Move[], m: MoveJson): Move {
  const want = Object.entries(m).map(([k, v]) => [k, canon(v)] as const);
  const hits = legal.filter(x => want.every(([k, v]) => canon((x as unknown as Record<string, unknown>)[k]) === v));
  if (hits.length !== 1) throw new Error(`${canon(m)}: ${hits.length} legal moves match`);
  return hits[0];
}

/**
 * The deliberate setups of a pair (fixtures-powers.ts BUILT, FOUND, RESIDUAL), as setups: the product patch of the case's mode
 * with its kings, hands and piles, plus its lab keys. A case that `finish` refuses (an illegal start)
 * gives no setup. Every piece of the board is a focus square.
 */
export function builtSetups(api: Api, pair: Pair): Setup[] {
  const out: Setup[] = [];
  for (const [k, c] of builtCases(pair.id).entries()) {
    const patch = patchOf(api, c.mode, c.kings ?? [null, null], c.hands ?? [[], []], c.lab ?? {}, c.piles);
    const labKeys = [...labOf(c.lab), ...(c.piles ? ['piles'] : [])];
    const board = new Board();
    const [placement, turn] = c.fen.split(' ');
    let sq = 56;
    for (const ch of placement) {
      if (ch === '/') sq -= 16;
      else if (/\d/.test(ch)) sq += Number(ch);
      else { board.pieces.set(sq, { sq, letter: ch }); board.focus.add(sq); sq++; }
    }
    const extra = c.fen.split(' ').slice(6).find(t => t.startsWith('l'));
    if (extra) board.reserve = extra.slice(1);
    const s = finish({ api, rng: () => 0, regions: 0 }, board, turn === 'b' ? 1 : 0, patch, labKeys, `built ${k} ${c.note}`);
    if (!s) continue;
    if (c.pre?.length || c.preMoves?.length) {
      // The scripted line (move objects, else LAN), resolved once under the case's patch; a case whose line does not resolve gives no setup.
      try {
        api.setRules(clone(patch));
        let pos = scenarioStart(api, { fen: s.fen, state: { ply: api.fromFen(s.fen).ply } });
        const prefix: MoveJson[] = [];
        for (const step of c.preMoves ?? c.pre!.map(lan => ({ lan }))) {
          const legal = api.legalMoves(pos);
          const m = 'lan' in step ? resolveStep(api, pos, legal, step) : partOf(legal, step);
          prefix.push(moveToJson(m));
          pos = api.makeMove(pos, m);
        }
        s.prefix = prefix;
      } catch { continue; } finally { api.setRules(); }
    }
    out.push(s);
  }
  return out;
}

/** The setups the composer builds for a pair, in order (for a probe or a report). */
export function pairSetups(api: Api, pair: Pair, seed: number, pass: Pass = 'product', max = MAX_SETUPS): { id: string; fen: string; labKeys: string[] }[] {
  const out: { id: string; fen: string; labKeys: string[] }[] = [];
  for (const s of interleaved(setupsOf({ api, rng: pairRng(api, seed, pair.id, pass), regions: 3 }, pair, pass)).slice(0, max)) out.push({ id: s.id, fen: s.fen, labKeys: s.labKeys });
  return out;
}

// --- Running a line --------------------------------------------------------------------------------------

interface RunContext {
  api: Api;
  pair: Pair;
  setup: Setup;
  tally: Record<string, InvariantTally>;
  record: (v: Violation, known: string | null) => void;
}

/** Classify a violation: the id of a lab-scope known finding in a scenario with lab keys, else null (FAIL). */
export function classify(v: Violation, labKeys: readonly string[]): string | null {
  if (!labKeys.length) return null;
  const id = isKnown(v);
  return id && FINDINGS.find(f => f.id === id)?.scope.lab ? id : null;
}

/** Run the invariants on one ply; record each violation; true when the ply is clean (or every violation is KNOWN). */
function checkPly(rc: RunContext, ply: Ply, legalAfter: Move[], heldBefore: number, line: MoveJson[], level: 'fast' | 'full'): { clean: boolean; failed: number } {
  const { api, setup } = rc;
  const failed = runInvariants(api, ply, { patch: setup.patch, legalAfter, heldBefore }, { level, tally: rc.tally });
  for (const f of failed) {
    const v: Violation = {
      invariant: f.id, layer: invariantById(f.id)?.layer ?? 'L4', message: f.message,
      scenario: { id: `${rc.pair.id} ${setup.id}`, rules: setup.patch, fen: setup.fen, state: { ply: api.fromFen(setup.fen).ply }, moves: [...line] },
      plyIndex: line.length - 1,
      oneMove: { fen: api.toFen(ply.before), state: { ply: ply.before.ply }, move: moveToJson(ply.move), lan: api.toLan(ply.before, ply.move) },
    };
    rc.record(v, classify(v, setup.labKeys));
  }
  return { clean: failed.length === 0, failed: failed.length };
}

interface Node { pos: Position; legal: Move[]; line: MoveJson[]; afters: Position[]; held: number }

interface Found { witness: PairWitness }

/** The shape of one search: how many moves of a node run at each depth, and how many of them a node expands. */
export interface SearchShape { run: readonly number[]; expand: readonly number[]; order: 'bfs' | 'dfs' }

/** The wide pass: the first moves of every setup. */
const FIRST: SearchShape = { run: [64], expand: [0], order: 'bfs' };
/** The deep pass: four plies, depth first along the best-ranked moves (item moves first). */
const DEEP: SearchShape = { run: [40, 16, 10, 8], expand: [5, 3, 2, 0], order: 'dfs' };

/** Is `m` a move of the item: a hook move, a move that plays the card, or a move with the power's tag? */
function itemMove(api: Api, pos: Position, m: Move, item: ItemRef, d: Detector): boolean {
  if (item.factor === 'hook') return !!d.hookMove?.(api, pos, m);
  if (item.factor === 'card') return playedCard(api, m) === item.id;
  return !!m.power && !m.via && m.power === POWER_TAG[item.id as PowerName];
}

/**
 * The move order of a node: the hook moves first (they are few, and a hook is active almost only on
 * its own move), then a round robin of the other item's moves, the other tagged moves and the moves
 * that touch the placed pieces, then the rest. Within a group the legal order stays.
 */
function ordered(api: Api, pos: Position, legal: readonly Move[], focus: Set<number>, items: readonly [ItemRef, Detector][]): Move[] {
  const groups: Move[][] = [[], [], [], [], []];
  for (const m of legal) {
    const g = items.some(([item, d]) => item.factor === 'hook' && itemMove(api, pos, m, item, d)) ? 0
      : items.some(([item, d]) => item.factor !== 'hook' && itemMove(api, pos, m, item, d)) ? 1
        : m.power || m.via ? 2
          : focus.has(m.from) || focus.has(m.to) || m.captures.some(x => focus.has(x)) ? 3 : 4;
    groups[g].push(m);
  }
  const out = [...groups[0]];
  for (let i = 0; i < Math.max(groups[1].length, groups[2].length, groups[3].length); i++) for (const g of [1, 3, 2]) if (i < groups[g].length) out.push(groups[g][i]);
  return [...out, ...groups[4]];
}

/**
 * Search one setup (breadth or depth first, by `shape.order`). Every executed ply runs the fast invariants; a ply where the
 * pair meets runs the full level too. Returns the witness, the plies run and the meet reasons.
 */
function searchSetup(rc: RunContext, shape: SearchShape, budget: number, stops: Map<string, number>): { found?: Found; plies: number } {
  const { api, pair, setup } = rc;
  const dx = detectorOf(api, pair.items[0]), dy = detectorOf(api, pair.items[1]);
  const items: [ItemRef, Detector][] = [[pair.items[0], dx], [pair.items[1], dy]];
  const hookIdx = pair.items.findIndex(i => i.factor === 'hook');
  const stop = (k: string) => stops.set(k, (stops.get(k) ?? 0) + 1);
  try { api.setRules(clone(setup.patch)); } catch (e) { stop(`refused: ${e instanceof Error ? e.message : String(e)}`); return { plies: 0 }; }
  let plies = 0, done: Found | undefined, best: Found | undefined;
  /** Run the moves of one node at `depth`; return its children to expand. Sets `done` on a clean witness. */
  const visit = (node: Node, depth: number): Node[] => {
    const children: Node[] = [];
    if (api.status(node.pos, () => node.legal) !== 'playing') return children;
    const moves = ordered(api, node.pos, node.legal, setup.focus, items).slice(0, shape.run[depth]);
    // A hook is active on a non-hook move only by `intercepted`, which reads the position, not the
    // move: once one non-hook move shows the hook inactive, the other non-hook moves of this node
    // run only when the search expands them.
    let hookDead = false;
    for (const [rank, move] of moves.entries()) {
      if (plies >= budget || done) break;
      const expands = rank < shape.expand[depth] && depth + 1 < shape.run.length;
      const isHookMove = hookIdx >= 0 && itemMove(api, node.pos, move, items[hookIdx][0], items[hookIdx][1]);
      if (hookDead && !isHookMove && !expands) continue;
      plies++;
      const after = api.makeMove(node.pos, move);
      const legalAfter = api.legalMoves(after);
      const line = [...node.line, moveToJson(move)];
      const ply: Ply = { index: line.length - 1, before: node.pos, move, after, legalBefore: node.legal };
      if (!checkPly(rc, ply, legalAfter, node.held, line, 'fast').clean) { stop('invariant violation on the line'); continue; }
      const held = after.turn === node.pos.turn ? node.held + 1 : 0;
      const meet: Meet = pairMeets(api, ply, dx, dy, { patch: setup.patch });
      if (hookIdx >= 0 && !isHookMove && !meet.kinds[hookIdx].length) hookDead = true;
      if (meet.met) {
        // The strongest clause wins (SPEC 13 note 2): a weaker meet is kept, and the search of this
        // setup goes on within its budget; a same-move meet ends it.
        if (clauseRank(meet.clause) < clauseRank(best?.witness.clause)) {
          if (checkPly(rc, ply, legalAfter, node.held, line, 'full').clean) {
            best = { witness: makeWitness(api, pair, setup, line, [...node.afters, after], node.legal, meet) };
            if (meet.clause === 'same-move') { done = best; break; }
          } else stop('invariant violation on the witness ply');
        } else stop(`a meet no stronger than ${best!.witness.clause}`);
      } else stop(meet.reason.replace(/: .*$/, ''));
      if (expands) children.push({ pos: after, legal: legalAfter, line, afters: [...node.afters, after], held });
    }
    return children;
  };
  const dfs = (node: Node, depth: number): void => {
    for (const child of visit(node, depth)) { if (done || plies >= budget) return; dfs(child, depth + 1); }
  };
  try {
    const start = scenarioStart(api, { fen: setup.fen, state: { ply: api.fromFen(setup.fen).ply } });
    let root: Node | null = { pos: start, legal: api.legalMoves(start), line: [], afters: [], held: 0 };
    // A scripted prefix: each move must be legal, and each ply passes the fast invariants.
    for (const m of setup.prefix ?? []) {
      const move = findLegal(root.legal, m);
      if (!move) { stop('the scripted prefix is not legal'); root = null; break; }
      const after = api.makeMove(root.pos, move), legalAfter = api.legalMoves(after), line = [...root.line, moveToJson(move)];
      plies++;
      if (!checkPly(rc, { index: line.length - 1, before: root.pos, move, after, legalBefore: root.legal }, legalAfter, root.held, line, 'fast').clean) { stop('invariant violation on the prefix'); root = null; break; }
      root = { pos: after, legal: legalAfter, line, afters: [...root.afters, after], held: after.turn === root.pos.turn ? root.held + 1 : 0 };
    }
    if (!root) return { found: best, plies };
    if (shape.order === 'dfs') dfs(root, 0);
    else {
      let frontier = [root];
      for (let depth = 0; depth < shape.run.length && frontier.length && plies < budget && !done; depth++) {
        const next: Node[] = [];
        for (const node of frontier) { if (plies >= budget || done) break; next.push(...visit(node, depth)); }
        frontier = next;
      }
    }
  } finally { api.setRules(); }
  return { found: best, plies };
}

// --- Witnesses and digests -------------------------------------------------------------------------------

export const legalDigest = (legal: readonly Move[]): string => digest(legal.map(m => canon(m)).sort());
export const aftersDigest = (afters: readonly Position[]): string => digest(afters.map(p => canon(p)));
export const kindsDigest = (meet: Pick<Meet, 'kinds' | 'witness'>): string => digest({ kinds: meet.kinds, witness: meet.witness ?? null });

function makeWitness(api: Api, pair: Pair, setup: Setup, line: MoveJson[], afters: Position[], legalBefore: Move[], meet: Meet): PairWitness {
  const scenario: Scenario = { id: pair.id, rules: clone(setup.patch), fen: setup.fen, state: { ply: api.fromFen(setup.fen).ply }, moves: line };
  const lan: string[] = [];
  let pos = scenarioStart(api, scenario);
  for (const m of line) { const move = jsonToMove(m); lan.push(api.toLan(pos, move)); pos = api.makeMove(pos, move); }
  return {
    pair: pair.id, family: pair.kind, items: pair.items, scenario, plyIndex: line.length - 1, lan,
    kinds: meet.witness!, layers: meet.layers, labKeys: setup.labKeys,
    digests: { legalBefore: legalDigest(legalBefore), after: aftersDigest(afters), kinds: kindsDigest(meet) },
    clause: meet.clause!,
    setup: setup.id,
  };
}

// --- The run -------------------------------------------------------------------------------------------------

const SAMPLES_PER_INVARIANT = 5;
/** Plies of the product pass of a pair over all its scenarios. */
export const PRODUCT_BUDGET = 4000;
/** Plies of the lab pass of a pair. */
const LAB_BUDGET = 1200;

/** The rng of one pair and pass: the seed and the pair id, so a pair's search does not depend on the pairs before it. */
function pairRng(api: Api, seed: number, id: string, pass: Pass): () => number {
  let h = (seed ^ (pass === 'lab' ? 0x9e3779b9 : 0)) >>> 0;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193) >>> 0;
  return api.mulberry32(h);
}
/** Setups per pass, and the plies of one setup. */
const MAX_SETUPS = 96;
/** Setups generated per pass before the round robin picks `MAX_SETUPS` of them. */
const GENERATED = 160;
const PER_SETUP = 120;
const DEEP_SETUPS = 24;
/** Plies and starts of the scatter tier of a pair. */
const SCATTER_BUDGET = 1000;
const SCATTER_TRIES = 400;
/** Plies of the constructor tier of a pair, and of one built setup. */
const BUILT_BUDGET = 1200;
const BUILT_PER_SETUP = 160;

/** The raw output of a run over some pairs: what a worker sends back. */
export interface PairsPart {
  witnesses: PairWitness[];
  uncovered: UncoveredPair[];
  fail: Record<string, number>;
  known: Record<string, number>;
  knownByInvariant: Record<string, number>;
  violations: RecordedViolation[];
  tally: Record<string, InvariantTally>;
  time: Record<string, number>;
  plies: number;
  setups: number;
  /** The CPU seconds, plies and setups of each pair, and the tier that found its witness. */
  pairTimes: PairTime[];
}

/** The tiers of a pair's search, in order: the deliberate constructors, the product blocks, the random scatter, the lab pass. */
export type Tier = 'built' | 'product' | 'scatter' | 'lab';

/** The cost of one pair. */
export interface PairTime { pair: string; cpu: number; plies: number; setups: number; tier: Tier | null }

/** The pairs of a run, in universe order: the frozen valid set (or the `only` pairs of it). */
function runSet(api: Api, only?: readonly string[]): Pair[] {
  return validOf(pairUniverse(api), 'frozen').filter(p => !only || only.includes(p.id));
}

/** The CPU seconds of this thread (worker threads count their own work only). */
const cpuNow = (): number => {
  const u = (process as unknown as { threadCpuUsage?: () => { user: number; system: number } }).threadCpuUsage?.() ?? process.cpuUsage();
  return (u.user + u.system) / 1e6;
};

/** Search the given pairs on one bundle. Each pair has its own rng, so the result of a pair does not depend on the others. */
export function runPairs(api: Api, pairs: readonly Pair[], options: PairwiseOptions): PairsPart {
  const tally: Record<string, InvariantTally> = {};
  const fail: Record<string, number> = {}, known: Record<string, number> = {}, knownByInvariant: Record<string, number> = {};
  const violations: RecordedViolation[] = [];
  const witnesses: PairWitness[] = [];
  const uncovered: UncoveredPair[] = [];
  const pairTimes: PairTime[] = [];
  const time: Record<string, number> = { built: 0, product: 0, scatter: 0, lab: 0 };
  let plies = 0, setups = 0;
  const budget = options.budget ?? PRODUCT_BUDGET;

  for (const pair of pairs) {
    const tPair = performance.now(), cPair = cpuNow();
    const stops = new Map<string, number>();
    let found: Found | undefined, pairPlies = 0, pairSetups = 0, tier: Tier | null = null;
    const record = (v: Violation, id: string | null) => {
      if (id) {
        if (!known[id]) violations.push({ ...v, pair: pair.id, finding: id });
        known[id] = (known[id] ?? 0) + 1;
        knownByInvariant[v.invariant] = (knownByInvariant[v.invariant] ?? 0) + 1;
      } else {
        fail[v.invariant] = (fail[v.invariant] ?? 0) + 1;
        if (fail[v.invariant] <= SAMPLES_PER_INVARIANT) violations.push({ ...v, pair: pair.id });
      }
    };
    /** Run setups with one search shape until a witness or the cap of the tier. */
    const run = (t: Tier, list: Iterable<Setup | null>, shape: SearchShape, perSetup: number, cap: number): void => {
      for (const setup of list) {
        if (found || pairPlies >= cap) return;
        if (!setup) continue;
        pairSetups++;
        const r = searchSetup({ api, pair, setup, tally, record }, shape, Math.min(perSetup, cap - pairPlies), stops);
        pairPlies += r.plies;
        if (r.found) { found = r.found; tier = t; }
      }
    };
    const timed = (t: Tier, fn: () => void): void => { const c0 = cpuNow(); fn(); time[t] += cpuNow() - c0; };
    // Tier 1: the deliberate constructors of the pair (fixtures-powers.ts `BUILT`) with no lab key. A lab piece
    // alone counts here: a pair whose hook lives only on a lab piece has no product scenario at all.
    const built = builtSetups(api, pair);
    const productLike = (s: Setup) => s.labKeys.every(k => k === 'labPieces');
    timed('built', () => run('built', built.filter(productLike), DEEP, BUILT_PER_SETUP, BUILT_BUDGET));
    for (const pass of ['product', 'lab'] as Pass[]) {
      if (found) break;
      const ctx: SetupContext = { api, rng: pairRng(api, options.seed, pair.id, pass), regions: 3 };
      const cap = pairPlies + (pass === 'product' ? budget : LAB_BUDGET);
      let list: Setup[] = [];
      timed(pass, () => {
        list = interleaved(setupsOf(ctx, pair, pass));
        run(pass, list, FIRST, 48, cap);
        run(pass, list.slice(0, DEEP_SETUPS), DEEP, PER_SETUP, cap);
      });
      if (pass !== 'product' || found) continue;
      // The built cases with a lab key: only after the product blocks find nothing, and before any random tier.
      timed('lab', () => run('lab', built.filter(s => !productLike(s)), DEEP, BUILT_PER_SETUP, pairPlies + BUILT_BUDGET));
      // The scatter tier of the product pass (random): more plain pieces around the built setups, one ply each.
      if (list.length && !found) {
        timed('scatter', () => {
          const scatterCap = pairPlies + SCATTER_BUDGET;
          const gen = function* (): Generator<Setup | null> { for (let k = 0; k < SCATTER_TRIES; k++) yield scatter(ctx, list[k % list.length], k); };
          run('scatter', gen(), FIRST, 48, scatterCap);
        });
      }
    }
    plies += pairPlies; setups += pairSetups;
    const ms = performance.now() - tPair;
    pairTimes.push({ pair: pair.id, cpu: Number((cpuNow() - cPair).toFixed(3)), plies: pairPlies, setups: pairSetups, tier });
    options.onPair?.(pair.id, !!found, pairPlies, ms);
    if (found) witnesses.push((found as Found).witness);
    else {
      const top = [...stops.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
      uncovered.push({
        pair: pair.id, family: pair.kind, setups: pairSetups, plies: pairPlies, stops: Object.fromEntries(top),
        reason: pairSetups === 0
          ? 'no setup fits: the blocks and shapes give no legal start under an admitted patch'
          : `${pairSetups} setups (built, product, scatter, lab), ${pairPlies} plies to depth ${DEEP.run.length}: ${top.map(([k, n]) => `${k} (${n})`).join('; ') || 'no ply'}`,
      });
    }
  }
  return { witnesses, uncovered, fail, known, knownByInvariant, violations, tally, time, plies, setups, pairTimes };
}

const addInto = (to: Record<string, number>, from: Record<string, number>): void => { for (const [k, n] of Object.entries(from)) to[k] = (to[k] ?? 0) + n; };

/** One part from several, in universe order. The FAIL samples keep the cut of `SAMPLES_PER_INVARIANT` per invariant. */
function mergeParts(api: Api, parts: readonly PairsPart[]): PairsPart {
  const order = new Map(pairUniverse(api).map((p, i) => [p.id, i]));
  const byPair = <X extends { pair: string }>(xs: X[]): X[] => xs.sort((a, b) => (order.get(a.pair) ?? 0) - (order.get(b.pair) ?? 0));
  const out: PairsPart = { witnesses: [], uncovered: [], fail: {}, known: {}, knownByInvariant: {}, violations: [], tally: {}, time: {}, plies: 0, setups: 0, pairTimes: [] };
  for (const p of parts) {
    out.witnesses.push(...p.witnesses); out.uncovered.push(...p.uncovered); out.violations.push(...p.violations);
    addInto(out.fail, p.fail); addInto(out.known, p.known); addInto(out.knownByInvariant, p.knownByInvariant); addInto(out.time, p.time);
    for (const [id, t] of Object.entries(p.tally)) {
      const x = out.tally[id] ?? (out.tally[id] = { checks: 0, violations: 0, notApplicable: 0 });
      x.checks += t.checks; x.violations += t.violations; x.notApplicable += t.notApplicable;
    }
    out.plies += p.plies; out.setups += p.setups; out.pairTimes.push(...p.pairTimes);
  }
  byPair(out.witnesses); byPair(out.uncovered); byPair(out.violations); byPair(out.pairTimes);
  const seenFail: Record<string, number> = {}, seenKnown = new Set<string>();
  out.violations = out.violations.filter(v => {
    if (v.finding) { if (seenKnown.has(v.finding)) return false; seenKnown.add(v.finding); return true; }
    seenFail[v.invariant] = (seenFail[v.invariant] ?? 0) + 1;
    return seenFail[v.invariant] <= SAMPLES_PER_INVARIANT;
  });
  return out;
}

/** The result of a run from its merged part. */
function summarize(api: Api, options: PairwiseOptions, part: PairsPart, seconds: number, time: Record<string, number>): PairwiseResult {
  const universe = pairUniverse(api);
  const counts = coverageCounts(universe, part.witnesses, 'frozen', options.only);
  const amendedCounts = coverageCounts(universe, part.witnesses, 'amended', options.only);
  const byId = new Map(universe.map(p => [p.id, p]));
  const refuted = part.witnesses.flatMap(w => { const rule = excludedBy(byId.get(w.pair)!, 'amended'); return rule ? [{ pair: w.pair, rule: rule.id }] : []; });
  const byKinds: Record<string, number> = {};
  const byClass = { 'direct+direct': 0, 'with intercept': 0, 'with intercepted': 0 };
  const byClause = clauseSplit(part.witnesses);
  const released = new Set<string>(api.RELEASED_DEAL as readonly string[]);
  const frozenValid = new Set(validOf(universe, 'frozen').filter(p => !options.only || options.only.includes(p.id)).map(p => p.id));
  const noLab = part.witnesses.filter(w => frozenValid.has(w.pair) && !w.labKeys.length);
  const dealtOf = (w: PairWitness): string[] => [...(w.scenario.rules.hands ?? [[], []]), ...(w.scenario.rules.piles ?? [[], []])].flat();
  const outside = noLab.filter(w => dealtOf(w).some(c => !released.has(c)));
  const deal = { noLabKey: noLab.length, outsideDeal: outside.length, asItem: outside.filter(w => w.items.some(i => i.factor === 'card' && !released.has(i.id))).length, releasedOnly: noLab.length - outside.length };
  for (const w of part.witnesses) {
    const k = `${w.items[0].factor}:${w.kinds[0]}+${w.items[1].factor}:${w.kinds[1]}`;
    byKinds[k] = (byKinds[k] ?? 0) + 1;
    byClass[kindClass(w.kinds)]++;
  }
  return {
    seed: options.seed, seconds, time, counts,
    coverage: counts.all.valid ? counts.all.covered / counts.all.valid : 0,
    productCoverage: counts.all.valid ? counts.all.productOnly / counts.all.valid : 0,
    amended: {
      counts: amendedCounts,
      coverage: amendedCounts.all.valid ? amendedCounts.all.covered / amendedCounts.all.valid : 0,
      productCoverage: amendedCounts.all.valid ? amendedCounts.all.productOnly / amendedCounts.all.valid : 0,
    },
    refuted,
    byKinds, byClass, byClause, deal, witnesses: part.witnesses, uncovered: part.uncovered, fail: part.fail, known: part.known,
    knownByInvariant: part.knownByInvariant, violations: part.violations, tally: part.tally, plies: part.plies, setups: part.setups, pairTimes: part.pairTimes,
  };
}

/** The whole pairwise run on one bundle, one thread. Deterministic for one seed. */
export function runPairwise(api: Api, options: PairwiseOptions): PairwiseResult {
  const t0 = performance.now();
  const part = runPairs(api, runSet(api, options.only), options);
  const seconds = (performance.now() - t0) / 1000;
  return summarize(api, options, part, seconds, { ...part.time, threads: 1, cpu: Number(part.pairTimes.reduce((a, p) => a + p.cpu, 0).toFixed(3)) });
}

// --- Worker threads ----------------------------------------------------------------------------------------

/** A worker's job: every pair id, and a shared counter from which the workers take the next pair. */
interface WorkerJob { pairwiseWorker: true; checkout: string; seed: number; budget?: number; pairs: string[]; next: SharedArrayBuffer }
type WorkerReply = { ok: true; part: PairsPart; load: number; search: number } | { ok: false; error: string };

/** The tsx loader of the worktree that holds this tool: a worker thread loads this TypeScript module through it. */
const TSX_LOADER = pathToFileURL(resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'node_modules/tsx/dist/loader.mjs')).href;

export interface ParallelOptions extends PairwiseOptions {
  /** The engine checkout each worker loads (one clean bundle per worker). */
  checkout: string;
  /** Worker threads (default: the CPU count minus 2, from 1 to 14). */
  workers?: number;
}

/**
 * The pairwise run over worker threads. Each worker loads its own clean bundle of `checkout` and
 * takes the next valid pair from a shared counter until none is left, so a slow pair does not hold up
 * a fixed share. The per-pair rng makes the result the same as one thread for one seed. `time` holds the
 * bundle load and the search seconds of the slowest worker, and the sums over all workers.
 */
export async function runPairwiseParallel(api: Api, options: ParallelOptions): Promise<PairwiseResult> {
  const t0 = performance.now();
  const pairs = runSet(api, options.only);
  const n = Math.max(1, Math.min(options.workers ?? Math.min(14, Math.max(1, availableParallelism() - 2)), pairs.length));
  const next = new SharedArrayBuffer(4);
  const ids = pairs.map(p => p.id);
  const replies = await Promise.all(Array.from({ length: n }, () => new Promise<WorkerReply>(done => {
    const job: WorkerJob = { pairwiseWorker: true, checkout: options.checkout, seed: options.seed, ...(options.budget ? { budget: options.budget } : {}), pairs: ids, next };
    const worker = new Worker(new URL(import.meta.url), { workerData: job, execArgv: ['--import', TSX_LOADER] });
    let settled = false;
    const settle = (r: WorkerReply) => { if (!settled) { settled = true; done(r); } };
    worker.once('message', (r: WorkerReply) => { settle(r); void worker.terminate(); });
    worker.once('error', e => settle({ ok: false, error: e instanceof Error ? e.message : String(e) }));
    worker.once('exit', code => settle({ ok: false, error: `a worker exits with code ${code} before it replies` }));
  })));
  const failed = replies.find((r): r is { ok: false; error: string } => !r.ok);
  if (failed) throw new Error(`pairwise worker: ${failed.error}`);
  const ok = replies as Extract<WorkerReply, { ok: true }>[];
  const part = mergeParts(api, ok.map(r => r.part));
  const seconds = (performance.now() - t0) / 1000;
  const r3 = (x: number) => Number(x.toFixed(3));
  const time = {
    threads: n, wall: r3(seconds),
    loadMax: r3(Math.max(...ok.map(r => r.load))), searchMax: r3(Math.max(...ok.map(r => r.search))), searchMin: r3(Math.min(...ok.map(r => r.search))),
    loadSum: r3(ok.reduce((a, r) => a + r.load, 0)),
    built: r3(part.time.built ?? 0), product: r3(part.time.product ?? 0), scatter: r3(part.time.scatter ?? 0), lab: r3(part.time.lab ?? 0),
    cpu: r3(part.pairTimes.reduce((a, p) => a + p.cpu, 0)),
  };
  return summarize(api, options, part, seconds, time);
}

/** The body of one worker thread. */
async function workerMain(job: WorkerJob): Promise<void> {
  try {
    const t0 = performance.now();
    const { loadEngine } = await import('./bundle');
    const { api } = await loadEngine(job.checkout);
    const load = (performance.now() - t0) / 1000;
    const byId = new Map(pairUniverse(api).map(p => [p.id, p]));
    const counter = new Int32Array(job.next);
    const opts: PairwiseOptions = { seed: job.seed, ...(job.budget ? { budget: job.budget } : {}) };
    const t1 = performance.now();
    const parts: PairsPart[] = [];
    for (let i = Atomics.add(counter, 0, 1); i < job.pairs.length; i = Atomics.add(counter, 0, 1)) {
      const pair = byId.get(job.pairs[i]);
      if (!pair) throw new Error(`the pair ${job.pairs[i]} is not in the universe of this bundle`);
      parts.push(runPairs(api, [pair], opts));
    }
    const part = mergeParts(api, parts);
    parentPort?.postMessage({ ok: true, part, load, search: (performance.now() - t1) / 1000 } satisfies WorkerReply);
  } catch (e) {
    parentPort?.postMessage({ ok: false, error: e instanceof Error ? `${e.message}` : String(e) } satisfies WorkerReply);
  }
}

if (!isMainThread && (workerData as Partial<WorkerJob> | null)?.pairwiseWorker === true) void workerMain(workerData as WorkerJob);

/** Raw, excluded, valid and covered counts per family and in total, against the valid set of `list`. A witness of a pair outside that set does not count. */
export function coverageCounts(universe: readonly Pair[], witnesses: readonly PairWitness[], list: ExclusionList, only?: readonly string[]): Record<Pair['kind'] | 'all', FamilyCoverage> {
  const table = exclusionTable(universe, list).counts;
  const valid = new Set(validOf(universe, list).filter(p => !only || only.includes(p.id)).map(p => p.id));
  const out = {} as Record<Pair['kind'] | 'all', FamilyCoverage>;
  for (const k of ['HxC', 'HxP', 'CxP', 'all'] as const) {
    const ws = witnesses.filter(w => (k === 'all' || w.family === k) && valid.has(w.pair));
    const v = only ? universe.filter(p => (k === 'all' || p.kind === k) && valid.has(p.id)).length : table[k].valid;
    out[k] = { ...table[k], valid: v, covered: ws.length, productOnly: ws.filter(w => !w.labKeys.length).length };
  }
  return out;
}

// --- The replay oracle (decision 9b) -------------------------------------------------------------------------

export interface ReplayMismatch { pair: string; what: string }

export interface ReplayResult {
  witnesses: number;
  mismatches: ReplayMismatch[];
  /** Every invariant violation of the replay, with its known finding when it has one. */
  violations: RecordedViolation[];
  tally: Record<string, InvariantTally>;
}

/** The mode of a pair family: the product patch a witness of the family starts from (SPEC 10 decision 2). */
const MODE_OF: Readonly<Record<Pair['kind'], 'cards' | 'powers' | 'both'>> = { HxC: 'cards', HxP: 'powers', CxP: 'both' };

/**
 * The lab keys of a witness, recomputed from its data as the composer makes them: the keys where the
 * patch differs from the product patch of its mode (with its own kings and hands), `piles` when the
 * patch holds piles, and `labPieces` when the start holds a lab piece (catapult, reaver, templar).
 */
export function labKeysOf(api: Api, family: Pair['kind'], rules: Partial<Rules>, fen: string): string[] {
  const product = api.gameConfig('play').rules(MODE_OF[family], rules.kings ?? [null, null], rules.hands ?? [[], []]) as Partial<Rules>;
  const keys = new Set<string>();
  for (const k of new Set([...Object.keys(rules), ...Object.keys(product)])) {
    if (k === 'piles') continue;
    if (canon((rules as Record<string, unknown>)[k] ?? null) !== canon((product as Record<string, unknown>)[k] ?? null)) keys.add(k);
  }
  if (rules.piles) keys.add('piles');
  if (LAB_PIECE.test(fen.split(' ')[0])) keys.add('labPieces');
  return [...keys].sort();
}

export interface ReplayOptions {
  /** The witness count of the store header: a different count of witnesses is a mismatch. */
  count?: number;
}

/**
 * Replay stored witnesses on any engine. For each witness: `setRules` of its patch, each stored move
 * must be legal (canonical object), the fast invariants run on every ply and the full level on the
 * witness ply, and the digests of the legal set before the witness ply, of every result position and
 * of the kinds (recomputed with `pairMeets` on this engine) must match, and so must the clause tag
 * when the witness holds one. The lab keys are recomputed from the patch and the FEN (`labKeysOf`)
 * and must equal the stored ones. A witness for a pair of a frozen or an amended rule, a second
 * witness of one pair, and a witness count other than `options.count` are mismatches. The LAN text is
 * not checked (SPEC 10 decision 8: the move object is the authority). Never throws: an engine error is
 * a mismatch of that witness.
 */
export function replayWitnesses(api: Api, witnesses: readonly Witness[], options: ReplayOptions = {}): ReplayResult {
  const mismatches: ReplayMismatch[] = [];
  const violations: RecordedViolation[] = [];
  const tally: Record<string, InvariantTally> = {};
  const universe = new Map(pairUniverse(api).map(p => [p.id, p]));
  if (options.count !== undefined && options.count !== witnesses.length) mismatches.push({ pair: '(store)', what: `the store header counts ${options.count} witnesses; the store holds ${witnesses.length}` });
  const seen = new Set<string>();
  for (const w of witnesses) {
    const miss = (what: string) => mismatches.push({ pair: w.pair, what });
    if (seen.has(w.pair)) miss('a second witness of the pair');
    seen.add(w.pair);
    const pair = universe.get(w.pair);
    if (!pair) { miss('the pair is not in the universe'); continue; }
    const rule = excludedBy(pair, 'amended');
    if (rule) { miss(`a witness for an excluded pair (${rule.id})`); continue; }
    try {
      const lab = labKeysOf(api, pair.kind, w.scenario.rules, w.scenario.fen);
      if (canon(lab) !== canon([...w.labKeys].sort())) miss(`the lab keys differ: ${canon(lab)} from the patch, stored ${canon(w.labKeys)}`);
    } catch (e) { miss(`the lab keys cannot be recomputed: ${e instanceof Error ? e.message : String(e)}`); }
    try {
      try { api.setRules(clone(w.scenario.rules)); } catch (e) { miss(`setRules refuses the patch: ${e instanceof Error ? e.message : String(e)}`); continue; }
      const setup: Setup = { id: 'replay', patch: w.scenario.rules, labKeys: w.labKeys, fen: w.scenario.fen, focus: new Set() };
      const rc: RunContext = {
        api, pair, setup, tally,
        record: (v, id) => violations.push({ ...v, pair: w.pair, ...(id ? { finding: id } : {}) }),
      };
      let pos = scenarioStart(api, w.scenario), held = 0;
      const afters: Position[] = [], line: MoveJson[] = [];
      let ok = true;
      for (const [i, m] of w.scenario.moves.entries()) {
        const legal = api.legalMoves(pos);
        const move = findLegal(legal, m);
        if (!move) { miss(`move ${i} (${w.lan[i] ?? canon(m)}) is not legal`); ok = false; break; }
        const after = api.makeMove(pos, move), legalAfter = api.legalMoves(after);
        line.push(moveToJson(move));
        const ply: Ply = { index: i, before: pos, move, after, legalBefore: legal };
        checkPly(rc, ply, legalAfter, held, line, i === w.plyIndex ? 'full' : 'fast');
        if (i === w.plyIndex) {
          if (legalDigest(legal) !== w.digests.legalBefore) miss('the legal set before the witness ply differs');
          const meet = pairMeets(api, ply, detectorOf(api, w.items[0]), detectorOf(api, w.items[1]), { patch: w.scenario.rules });
          if (!meet.met || kindsDigest(meet) !== w.digests.kinds || canon(meet.witness ?? null) !== canon(w.kinds)) miss(`the kinds differ: ${canon(meet.witness ?? null)} (met ${meet.met}), stored ${canon(w.kinds)}`);
          else if (w.clause !== undefined && meet.clause !== w.clause) miss(`the clause differs: ${meet.clause}, stored ${w.clause}`);
        }
        afters.push(after);
        held = after.turn === pos.turn ? held + 1 : 0;
        pos = after;
      }
      if (ok && aftersDigest(afters) !== w.digests.after) miss('a result position differs');
    } catch (e) {
      miss(`the engine throws: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      try { api.setRules(); } catch { /* the default rules always load */ }
    }
  }
  return { witnesses: witnesses.length, mismatches, violations, tally };
}

// --- The text report ---------------------------------------------------------------------------------------------

const pct = (n: number, d: number): string => (d ? `${(100 * n / d).toFixed(1)}%` : '-');

/** The short markdown of a run: counts, kinds, time and the uncovered list. */
/** The valid count of the first coverage run (SPEC 12, before the leak repair; SPEC 13 note 3 states it beside the current one). */
export const FIRST_RUN_VALID = 1033;

/** The witnesses of pairs that the first run already held: every witness but those of the pairs that the SPEC 13 note 3 sweep gave back. */
export function firstRunHeld(witnesses: readonly Pick<PairWitness, 'pair'>[]): { returned: Set<string>; held: number } {
  const returned = new Set(Object.values(SWEEP_RETURNED).flat());
  return { returned, held: witnesses.filter(w => !returned.has(w.pair)).length };
}

export function coverageMarkdown(r: PairwiseResult, engine: { commit: string; dirty: boolean; sourceDigest: string }, verdict: string): string {
  const table = (counts: PairwiseResult['counts']): string[] => (['HxC', 'HxP', 'CxP', 'all'] as const).map(k => {
    const c = counts[k];
    return `| ${k === 'all' ? 'total' : k} | ${c.raw} | ${c.excluded} | ${c.valid} | ${c.covered} (${pct(c.covered, c.valid)}) | ${c.productOnly} (${pct(c.productOnly, c.valid)}) |`;
  });
  const failN = Object.values(r.fail).reduce((a, b) => a + b, 0), knownN = Object.values(r.known).reduce((a, b) => a + b, 0);
  const all = r.counts.all;
  const { returned, held: firstHeld } = firstRunHeld(r.witnesses);
  const weak = (c: MeetClause): string[] => r.witnesses.filter(w => w.clause === c).map(w => w.pair);
  const clauseRows = (['HxC', 'HxP', 'CxP', 'all'] as const).map(k => {
    const row = r.byClause[k], n = Object.values(row).reduce((a, b) => a + b, 0);
    return `| ${k === 'all' ? 'total' : k} | ${CLAUSE_ORDER.map(c => `${row[c]} (${pct(row[c], n)})`).join(' | ')} | ${n} |`;
  });
  return [
    '# Pairwise coverage',
    '',
    `Verdict: ${verdict}. Seed ${r.seed}. Engine ${engine.commit.slice(0, 9)}${engine.dirty ? ' (dirty)' : ''}, digest ${engine.sourceDigest.slice(0, 12)}.`,
    `Wall time ${r.seconds.toFixed(1)} s for ${r.plies} plies in ${r.setups} scenarios. Bar: covered / valid >= 95% in under 60 s.`,
    '',
    'The universe is pairwise (2-wise) over hooks, cards and powers: 1,296 pairs. The 7,776 triples are not the universe.',
    '',
    '### Against the frozen valid set (the bar)',
    '',
    '| Family | Raw | Excluded | Valid | Covered | No lab rule key |',
    '|---|---|---|---|---|---|',
    ...table(r.counts),
    '',
    `First-run denominator: the first coverage run measured against 1,033 valid pairs (968 covered). SPEC 12 note 4 then moved 11 Sacrifice capture pairs into \`admission.sacrifice\` (exclusions.ts \`SACRIFICE_CAPTURE\`), and SPEC 13 note 3 gave back the pairs that the frozen-membership sweep meets. Against the first-run denominator, counting only the pairs it held (not the ${returned.size} given back): ${firstHeld} / 1,033 = ${pct(firstHeld, 1033)}; the ${returned.size} given back add ${all.covered - firstHeld} covered.`,
    '',
    `"No lab rule key" means a witness patch with no rule key over the product patch of its mode (SPEC 10 decision 2); it does not mean "reachable in the shipped game". Of the ${r.deal.noLabKey} frozen-valid witnesses with no lab rule key, ${r.deal.outsideDeal} deal a card outside the released deal (registry RELEASED_DEAL) in a hand or a pile (${r.deal.asItem} of them as the pair item), and ${r.deal.releasedOnly} use released cards only.`,
    '',
    '### Against the amended valid set (frozen and amended rules)',
    '',
    '| Family | Raw | Excluded | Valid | Covered | No lab rule key |',
    '|---|---|---|---|---|---|',
    ...table(r.amended.counts),
    '',
    `Witnesses for a pair of an amended rule (each refutes its rule): ${r.refuted.length ? r.refuted.map(x => `${x.pair} (${x.rule})`).join(', ') : 'none'}.`,
    '',
    'Every witness meets with the spent-use state of its own ply (SPEC 12 note 3); no witness carries a flag.',
    `Time (s): ${Object.entries(r.time).map(([k, v]) => `${k} ${typeof v === 'number' ? Number(v.toFixed(2)) : v}`).join(', ')}. Built, product, scatter, lab and cpu are CPU seconds summed over the threads; wall is the elapsed time.`,
    '',
    '## Witnesses by meet clause (SPEC 13 note 2)',
    '',
    'Each witness carries the strongest clause that holds on its ply, in this order: `same-move` (both items act in the executed move, a hook by its move-level test), `intercept-changes` (the intercept test of one item changes a move of the other, or the result of its executed move), `same-piece` (only the same-piece clause holds), `position-level` (the meet needs a restriction hook that is active by a position-level test only), `third-card` (the meet needs a move of a card outside the pair: a helper move, a drawn card or the Growth draw gate). The composer keeps the strongest witness it finds within the budget of the setup that first meets. The tag is data: it makes no pair covered or uncovered. SPEC 3.4 counts every clause.',
    '',
    `| Family | ${CLAUSE_ORDER.join(' | ')} | witnesses |`,
    `|---|${CLAUSE_ORDER.map(() => '---|').join('')}---|`,
    ...clauseRows,
    '',
    ...(['same-piece', 'position-level', 'third-card'] as const).flatMap(c => { const ps = weak(c); return [`Pairs whose strongest witness is \`${c}\` (${ps.length}): ${ps.length ? ps.join(', ') : 'none'}.`, '']; }),
    '## Witnesses by tier',
    '',
    ...(['built', 'product', 'scatter', 'lab'] as const).map(t => `- ${t}: ${r.pairTimes.filter(p => p.tier === t).length}`),
    `- of these, from a built case: ${r.witnesses.filter(w => w.setup.startsWith('built ')).length} (deliberate constructions ${r.witnesses.filter(w => w.setup.startsWith('built ') && !w.setup.includes('a found start')).length}, pinned search finds ${r.witnesses.filter(w => w.setup.includes('a found start')).length}). A lab built case counts in the lab tier.`,
    '',
    '## CPU per pair (top 40)',
    '',
    '| Pair | CPU s | Plies | Setups | Tier |',
    '|---|---|---|---|---|',
    ...[...r.pairTimes].sort((a, b) => b.cpu - a.cpu || (a.pair < b.pair ? -1 : 1)).slice(0, 40)
      .map(t => `| ${t.pair} | ${t.cpu.toFixed(3)} | ${t.plies} | ${t.setups} | ${t.tier ?? 'uncovered'} |`),
    '',
    `Invariant violations: FAIL ${failN}, KNOWN ${knownN}.`,
    '',
    '## Witnesses by kind',
    '',
    ...Object.entries(r.byClass).map(([k, n]) => `- ${k}: ${n} (${pct(n, r.witnesses.length)})`),
    '',
    ...Object.entries(r.byKinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => `- ${k}: ${n}`),
    '',
    `## Uncovered valid pairs (${r.uncovered.length})`,
    '',
    'Each line gives the search effort and the stop reasons of `pairMeets` on the plies it ran, by count.',
    '',
    ...(r.uncovered.length ? r.uncovered.map(u => `- ${u.pair}: ${u.setups} setups, ${u.plies} plies. Stops: ${Object.entries(u.stops).map(([k, n]) => `${k} (${n})`).join('; ') || 'none'}.`) : ['None.']),
    '',
  ].join('\n');
}
