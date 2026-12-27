/**
 * Status-carrier witnesses (SPEC 12 note 7): for each status of the matrix axis and each hook, power
 * and card, one executed ply where the status and the item are both active and meet, with the digests
 * of what the clean engine does there. A replay on another engine must give the same digests.
 *
 * Active and meet use the pair test of active.ts with the status detector as one item (`pairMeets`).
 * One more meet counts for a status: `block`, the item's intercept test changes the status's own
 * fields in the result (the item sets or blocks the status: a Darkness side gives no en passant).
 *
 * The carrier of a status is the piece or square that holds it: a mark's piece, the follow-up piece, the
 * en passant pawn and square, the castling king and rook, a spent piece. The carrier level of a
 * witness is 2 when the executed move is the item's own move and acts on the carrier, 1 when the
 * executed move or another move of the item (status on or cleared) acts on it, else 0. The composer
 * keeps the first witness of each cell and the first witness of the best carrier level it finds.
 *
 * The composer works in two directions, reading the fixtures and never editing them:
 * - A: the plies of the item's own fixtures and of the stored pair witnesses with the status put into
 *   the position (`putStatus`, and the status placed on each piece the item's move acts on).
 * - B: the plies of the status fixtures with the item added to either side's rules (a king power or a
 *   card in a hand), where `setRules` admits it.
 * Each witness is one move from a FEN; the FEN keeps every status field (scout/statuses.md 1.5), and
 * the state keeps the ply that FEN drops.
 */
import { matrixCards } from './factors';
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Mark } from '../../src/rules/engine';
import type { CardName, KingChoice, PowerName, Rules } from '../../src/rules/rules';
import { intercept, normalForm, pairMeets, touched } from './active';
import { loadEngine } from './bundle';
import { playedCard } from './detect-cards';
import { POWER_TAG, alwaysOn, kingChoice } from './detect-powers';
import { statusDetectors, type StatusId } from './detect-status';
import { cardFixtures, playFixture, resolveStep, type Fixture as StatusFixture } from './fixtures-cards';
import { HOOK_FIXTURES, fixtureScenario } from './fixtures-hooks';
import { POWER_FIXTURES, POWER_STATE_FIXTURES } from './fixtures-powers';
import { putStatus, statusFixtures } from './fixtures-status';
import { runInvariants } from './invariants';
import { AXIS_STATUSES, STATUS_FIELDS } from './matrix';
import { aftersDigest, classify, detectorOf, legalDigest, type PairWitness, type RecordedViolation } from './pairwise';
import {
  canon, digest, findLegal, moveToJson, scenarioStart,
  type ActiveKind, type Api, type Color, type Detector, type ItemRef, type Move, type MoveJson, type Ply, type Position, type Scenario, type Violation,
} from './types';

// --- Types and digests ---------------------------------------------------------------------------------

export interface StatusDigests {
  /** The sorted canonical legal list before the witness ply. */
  legalBefore: string;
  /** The canonical result positions of the line. */
  after: string;
  /** The kinds of the status and the item and the meet. */
  kinds: string;
  /** The sorted canonical legal list after the witness ply (a fault that widens the set after a set ply shows here). */
  legalAfter: string;
}

export interface StatusWitness {
  /** `status:<id>|<factor>:<id>`. */
  cell: string;
  status: StatusId;
  item: ItemRef;
  scenario: Scenario;
  plyIndex: number;
  /** Lab keys over the product patch of the base (the keys the composer added). */
  labKeys: string[];
  /**
   * The carrier level: 2 when the executed move is the item's move and acts on the status's carrier;
   * 1 when the executed move or another move of the item (status on or cleared) acts on it; 0 else.
   */
  carrier: 0 | 1 | 2;
  /** `meet`: pairMeets holds; `block`: the item's intercept changes the status's own fields in the result. */
  via: 'meet' | 'block';
  /** Composer direction and base, for the report. */
  from: string;
  digests: StatusDigests;
}

/** The digests of a legal list and of the result positions of a line: the formulas of a pair witness (pairwise.ts). */
export { aftersDigest, legalDigest };

export const cellId = (s: string, item: ItemRef): string => `status:${s}|${item.factor}:${item.id}`;

const clone = <X>(x: X): X => JSON.parse(JSON.stringify(x)) as X;

// --- Detectors -----------------------------------------------------------------------------------------

const STATUS_DET = new WeakMap<Api, Map<string, Detector>>();
export function statusDetector(api: Api, id: string): Detector {
  let m = STATUS_DET.get(api);
  if (!m) { m = new Map(statusDetectors().map(d => [d.item.id, d])); STATUS_DET.set(api, m); }
  const d = m.get(id);
  if (!d) throw new Error(`no status detector ${id}`);
  return d;
}

/** The status's own fields of a position, as text (the SPENT bits for `spent`). */
function fieldsOf(api: Api, status: string, pos: Position): string {
  const own = STATUS_FIELDS[status] ?? [];
  const n = normalForm(pos) as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of own) out[k] = k === 'board' ? pos.board.map(x => x & api.SPENT) : n[k];
  return canon(out);
}

export interface CellKinds { status: ActiveKind[]; item: ActiveKind[]; block: boolean; met: boolean; via: 'meet' | 'block' | null; reason: string }

/** The kinds of the status and the item on a ply (the patch in force), and whether they meet. */
export function cellKinds(api: Api, ply: Ply, status: string, item: ItemRef, patch: Partial<Rules>): CellKinds {
  const sd = statusDetector(api, status), id = detectorOf(api, item);
  const meet = pairMeets(api, ply, sd, id, { patch });
  let block = false;
  if ((STATUS_FIELDS[status] ?? []).length && meet.kinds[1].length) {
    const i = intercept(api, ply, id, patch);
    if (i?.offAfter && i.onAfter) block = fieldsOf(api, status, i.onAfter) !== fieldsOf(api, status, i.offAfter);
  }
  const via = meet.met ? 'meet' : block ? 'block' : null;
  return { status: meet.kinds[0], item: meet.kinds[1], block, met: via !== null, via, reason: meet.reason };
}

const kindsDigest = (k: CellKinds): string => digest({ status: k.status, item: k.item, block: k.block, via: k.via });

// --- Carriers ------------------------------------------------------------------------------------------

const MARKS: readonly string[] = ['frozen', 'warded', 'firewalled', 'markLeft', 'rescueWindow', 'markKind'];
const HOLDS: readonly string[] = ['hasted', 'raging', 'rageMust', 'rallying', 'holdsTurn'];

/** The squares that hold the status in `pos`. */
export function carrierOf(api: Api, status: string, pos: Position): number[] {
  if (MARKS.includes(status)) return (pos.marks ?? []).flatMap(k => (k ? [k.sq] : []));
  if (HOLDS.includes(status)) return pos.haste !== undefined ? [pos.haste] : [];
  if (status === 'enPassant') return pos.ep !== undefined ? [pos.ep, pos.ep + 8, pos.ep - 8].filter(s => s >= 0 && s < 64) : [];
  if (status === 'castleRight') {
    const out: number[] = [];
    for (let i = 0; i < api.CASTLES.length; i++) if ((pos.castle ?? 0) >> i & 1) out.push(api.CASTLES[i].king, api.CASTLES[i].rook);
    return out;
  }
  if (status === 'spent') return [...pos.board.keys()].filter(s => pos.board[s] & api.SPENT);
  if (status === 'inCheck') return [api.findKing(pos.board, pos.turn)].filter(s => s >= 0);
  return [];
}

/** The position with the status's own fields cleared (the carrier test reads the moves there). */
function cleared(api: Api, status: string, pos: Position): Position {
  const out = { ...pos } as unknown as Record<string, unknown>;
  for (const k of STATUS_FIELDS[status] ?? []) if (k !== 'board' && k !== 'turn' && k !== 'ply' && k !== 'halfmove') delete out[k];
  const p = out as unknown as Position;
  return status === 'spent' ? { ...p, board: pos.board.map(x => x & ~api.SPENT) } : p;
}

/** Is `m` a move of the item in `pos`: a hook move, a move that plays the card, a move with the power's tag (an always-on power: every move)? */
function itemMove(api: Api, pos: Position, m: Move, item: ItemRef, d: Detector): boolean {
  if (item.factor === 'hook') return !!d.hookMove?.(api, pos, m);
  if (item.factor === 'card') return playedCard(api, m) === item.id;
  const tag = POWER_TAG[item.id as PowerName];
  return tag && !alwaysOn(api, item.id as PowerName) ? m.power === tag && !m.via : true;
}

/** The move, or a move of the item with the status on or cleared, acts on a carrier square. */
function carrierHit(api: Api, status: string, ply: Ply, item: ItemRef, patch: Partial<Rules>): boolean {
  const car = new Set(carrierOf(api, status, ply.before));
  // A status that the item blocks or sets: its carrier in the result with the item off.
  const i = intercept(api, ply, detectorOf(api, item), patch);
  if (i?.offAfter) for (const s of carrierOf(api, status, i.offAfter)) car.add(s);
  if (!car.size) return false;
  if (touched(ply.move).some(s => car.has(s))) return true;
  const d = detectorOf(api, item);
  const hits = (pos: Position, legal: readonly Move[]) => legal.some(m => itemMove(api, pos, m, item, d) && touched(m).some(s => car.has(s)));
  if (hits(ply.before, ply.legalBefore)) return true;
  const c = cleared(api, status, ply.before);
  try { return hits(c, api.legalMoves(c)); } catch { return false; }
}

// --- Variants ------------------------------------------------------------------------------------------

interface Variant { rules: Partial<Rules>; labKeys: string[]; pos: Position; label: string }

const withMark = (pos: Position, by: Color, k: Mark): Position => {
  const marks: [Mark | undefined, Mark | undefined] = [pos.marks?.[0], pos.marks?.[1]];
  marks[by] = k;
  return { ...pos, marks };
};

/** A Frost king for side `by` when it has no hand, so it may mark (a lab key); null when the side has a hand. */
function markRules(rules: Partial<Rules>, by: Color, power: 'Freeze' | 'IceWall'): Partial<Rules> | null {
  if ((rules.hands?.[by] ?? []).length) return rules;
  if (rules.kings?.[by]?.power === power) return rules;
  const kings: [KingChoice | null, KingChoice | null] = [rules.kings?.[0] ?? null, rules.kings?.[1] ?? null];
  kings[by] = kingChoice(power);
  return { ...rules, kings };
}

/** The variants of one position for one status: as it is, the put functions, and the status on each touched piece. */
function variants(api: Api, base: { rules: Partial<Rules>; labKeys: string[] }, pos: Position, status: StatusId, touch: readonly number[]): Variant[] {
  const out: Variant[] = [];
  const add = (rules: Partial<Rules>, keys: string[], p: Position | null, label: string) => { if (p) out.push({ rules, labKeys: [...new Set([...base.labKeys, ...keys])].sort(), pos: p, label }); };
  add(base.rules, [], pos, 'as is');
  const extra: Partial<Rules> = status === 'enPassant' || status === 'castleRight' ? { classicChess: true }
    : status === 'waitingGuard' ? { guardReserve: 'rank1' } : status === 'markLeft' ? { markTurns: 2 } : {};
  const rules = { ...base.rules, ...extra }, keys = Object.keys(extra);
  try { api.setRules(clone(rules)); } catch { return out; }
  try {
    for (const by of [0, 1] as Color[]) add(rules, keys, putStatus(api, api.RULES, pos, status, by), `put ${by}`);
    const own = pos.turn, piecesAt = touch.filter(s => pos.board[s]);
    if (['frozen', 'warded', 'firewalled', 'markLeft'].includes(status)) {
      // Each mark kind of the status, for one turn and (lab key markTurns) for two: a mark of the other
      // side lapses when the mover's turn ends, so only a longer mark shows what the move does to it.
      const kinds: ['Freeze' | 'IceWall', boolean, boolean][] = status === 'frozen' ? [['Freeze', false, false], ['Freeze', false, true]]
        : status === 'warded' ? [['IceWall', false, false], ['IceWall', false, true]]
        : status === 'firewalled' ? [['IceWall', true, false], ['IceWall', true, true]]
        : [['Freeze', false, true], ['IceWall', false, true]];
      for (const [kind, all, two] of kinds) for (const by of [0, 1] as Color[]) for (const s of piecesAt) {
        const x = pos.board[s], side = api.colorOf(x), king = api.typeOf(x) === api.K;
        if (all ? !(king && side === by) : king || (kind === 'Freeze' ? side === by : side !== by)) continue;
        const r0 = two ? { ...rules, markTurns: 2 as const } : rules;
        const r = markRules(r0, by, kind);
        if (!r) continue;
        const card = (r.hands?.[by] ?? []).length > 0;
        if (all && !card) continue;
        const k: Mark = { sq: s, ...(card && kind === 'IceWall' ? { ward: true } : {}), ...(all ? { all: true } : {}), ...(two ? { left: 2 } : {}) };
        const added = [...keys, ...(r === r0 ? [] : ['labKing']), ...(two ? ['markTurns'] : [])];
        add(r, added, withMark(pos, by, k), `mark ${by} on ${api.sqName(s)}${two ? ', two turns' : ''}`);
      }
    }
    if (HOLDS.includes(status) && status !== 'holdsTurn' && pos.haste === undefined && !pos.free) {
      const rage = status === 'raging' ? 1 : status === 'rageMust' ? 2 : status === 'rallying' ? 3 : undefined;
      for (let s = 0; s < 64; s++) {
        const x = pos.board[s];
        if (!x || api.colorOf(x) !== own || api.typeOf(x) === api.K) continue;
        const next: Position = { ...pos, haste: s };
        if (rage) next.rage = rage; else delete next.rage;
        add(rules, keys, next, `haste on ${api.sqName(s)}`);
      }
    }
    if (status === 'spent') for (const s of piecesAt) {
      const t = api.typeOf(pos.board[s]);
      if (t !== api.G && t !== api.T) continue;
      const board = new Uint8Array(pos.board); board[s] |= api.SPENT;
      add(rules, keys, { ...pos, board }, `spent ${api.sqName(s)}`);
    }
  } finally { api.setRules(); }
  return out;
}

/** The plies of a status fixture's line under other rules, up to the first step that does not resolve there. */
function playPrefix(api: Api, f: StatusFixture): Ply[] {
  const plies: Ply[] = [];
  try { api.setRules(clone(f.rules)); } catch { return plies; }
  try {
    let pos = scenarioStart(api, f);
    for (const [index, step] of f.steps.entries()) {
      const legalBefore = api.legalMoves(pos);
      let move: Move;
      try { move = resolveStep(api, pos, legalBefore, step); } catch { break; }
      const after = api.makeMove(pos, move);
      plies.push({ index, before: pos, move, after, legalBefore });
      pos = after;
    }
  } catch { /* an engine throw ends the prefix */ } finally { api.setRules(); }
  return plies;
}

// --- Composing -----------------------------------------------------------------------------------------

interface Base { rules: Partial<Rules>; labKeys: string[]; pos: Position; move: Move; from: string }

/** The FEN and the ply that rebuild `pos` exactly, or null when FEN cannot hold it. */
function textOf(api: Api, pos: Position): { fen: string; ply: number } | null {
  const fen = api.toFen(pos), back = { ...api.fromFen(fen), ply: pos.ply };
  return canon(back) === canon(pos) ? { fen, ply: pos.ply } : null;
}

/** Run one candidate: rules in force; the clean invariants must hold on the ply. */
function tryPly(api: Api, v: Variant, legal: Move[], m: Move, status: StatusId, item: ItemRef): { ply: Ply; kinds: CellKinds; legalAfter: Move[] } | null {
  const after = api.makeMove(v.pos, m), legalAfter = api.legalMoves(after);
  const ply: Ply = { index: 0, before: v.pos, move: m, after, legalBefore: legal };
  const kinds = cellKinds(api, ply, status, item, v.rules);
  if (!kinds.met) return null;
  if (runInvariants(api, ply, { patch: v.rules, legalAfter }, { level: 'full' }).length) return null;
  return { ply, kinds, legalAfter };
}

export interface ComposeResult { witnesses: StatusWitness[]; cells: number; covered: number; carrier: number; carrierOwn: number; byStatus: Record<string, number>; seconds: number }

export function composeStatusWitnesses(api: Api, pairWitnesses: readonly PairWitness[], options: { onlyStatus?: readonly string[]; onlyItems?: readonly string[]; log?: (s: string) => void } = {}): ComposeResult {
  const t0 = performance.now();
  const items: ItemRef[] = [
    ...[...new Set(HOOK_FIXTURES.map(f => f.item.id))].map(id => ({ factor: 'hook' as const, id })),
    ...api.POWERS_LIST.map(p => ({ factor: 'power' as const, id: p.id })),
    ...matrixCards(api).map(c => ({ factor: 'card' as const, id: c.id })),
  ].filter(i => !options.onlyItems || options.onlyItems.includes(`${i.factor}:${i.id}`));
  const statuses = AXIS_STATUSES.filter(s => !options.onlyStatus || options.onlyStatus.includes(s));
  const any = new Map<string, StatusWitness>(), car = new Map<string, StatusWitness>();
  const done = (cell: string) => any.has(cell) && car.get(cell)?.carrier === 2;

  /** Direction B keeps one witness per cell and side the item joins (a block may hold on one side only). */
  const sided = new Map<string, StatusWitness>();
  const keep = (v: Variant, r: { ply: Ply; kinds: CellKinds; legalAfter: Move[] }, status: StatusId, item: ItemRef, from: string, side?: Color) => {
    const cell = cellId(status, item);
    const hit = carrierHit(api, status, r.ply, item, v.rules);
    const own = hit && itemMove(api, r.ply.before, r.ply.move, item, detectorOf(api, item))
      && touched(r.ply.move).some(s => carrierOf(api, status, r.ply.before).includes(s) || carrierOf(api, status, r.ply.after).includes(s));
    const carrier: 0 | 1 | 2 = own ? 2 : hit ? 1 : 0;
    const better = carrier > (car.get(cell)?.carrier ?? 0);
    const sideKey = side === undefined ? '' : `${cell}#${side}`;
    if (any.has(cell) && !better && (!sideKey || sided.has(sideKey))) return;
    const text = textOf(api, v.pos);
    if (!text) return;
    const w: StatusWitness = {
      cell, status, item, scenario: { id: cell, rules: clone(v.rules), fen: text.fen, state: { ply: text.ply }, moves: [moveToJson(r.ply.move)] },
      plyIndex: 0, labKeys: v.labKeys, carrier, via: r.kinds.via!, from: `${from}; ${v.label}`,
      digests: { legalBefore: legalDigest(r.ply.legalBefore), after: aftersDigest([r.ply.after]), kinds: kindsDigest(r.kinds), legalAfter: legalDigest(r.legalAfter) },
    };
    // Replay once from the text before keeping it: the witness must give its own digests.
    if (replayOneStatus(api, w).what.length) return;
    if (!any.has(cell)) any.set(cell, w);
    if (better) car.set(cell, w);
    if (sideKey && !sided.has(sideKey)) sided.set(sideKey, w);
  };

  /** Direction A: one base ply of the item, every status put into it. */
  const runBase = (b: Base, item: ItemRef) => {
    for (const status of statuses) {
      const cell = cellId(status, item);
      if (done(cell)) continue;
      for (const v of variants(api, b, b.pos, status, touched(b.move))) {
        if (done(cell)) break;
        try { api.setRules(clone(v.rules)); } catch { continue; }
        try {
          if (!textOf(api, v.pos)) continue;
          const legal = api.legalMoves(v.pos);
          const d = detectorOf(api, item);
          const first = findLegal(legal, b.move);
          const order = [...(first ? [first] : []), ...legal.filter(m => m !== first && itemMove(api, v.pos, m, item, d))].slice(0, 6);
          for (const m of order) {
            const r = tryPly(api, v, legal, m, status, item);
            if (r) { keep(v, r, status, item, b.from); if (done(cell)) break; }
          }
        } catch { /* an engine throw on a constructed variant: no witness from it */ } finally { api.setRules(); }
      }
    }
  };

  const basesOf = (scenario: Scenario, labKeys: string[], plies: readonly number[], from: string): Base[] => {
    const out: Base[] = [];
    api.setRules(clone(scenario.rules));
    try {
      let pos = scenarioStart(api, scenario);
      scenario.moves.forEach((mj, i) => {
        const m = findLegal(api.legalMoves(pos), mj);
        if (!m) throw new Error(`${from}: move ${i} is not legal`);
        if (plies.includes(i)) out.push({ rules: scenario.rules, labKeys, pos, move: m, from: `${from}#${i}` });
        pos = api.makeMove(pos, m);
      });
    } catch { /* a base that does not replay gives nothing */ } finally { api.setRules(); }
    return out;
  };

  for (const item of items) {
    const key = `${item.factor}:${item.id}`;
    const bases: Base[] = [];
    if (item.factor === 'hook' || item.factor === 'power') {
      const fxs = [...HOOK_FIXTURES, ...POWER_FIXTURES, ...POWER_STATE_FIXTURES.map(x => x.fixture)].filter(f => f.item.factor === item.factor && f.item.id === item.id);
      for (const fx of fxs) {
        let s: Scenario | null = null;
        try { s = fixtureScenario(api, fx); } catch { s = null; } finally { api.setRules(); }
        if (s) bases.push(...basesOf(s, Object.keys(fx.lab ?? {}), [fx.ply], `fixture ${fx.id}`));
      }
    } else {
      for (const f of cardFixtures(api).filter(x => x.item.id === item.id)) {
        let s: Scenario | null = null;
        try { s = playFixture(api, f).scenario; } catch { s = null; }
        if (s) bases.push(...basesOf(s, f.labKeys, [f.fire, ...(f.bite !== undefined ? [f.bite] : [])], `fixture ${f.id}`));
      }
    }
    for (const b of bases) runBase(b, item);
    // Pair witnesses of the item, for the cells still open (at most 12 bases).
    const open = () => statuses.some(s => !done(cellId(s, item)));
    let n = 0;
    for (const w of pairWitnesses) {
      if (n >= 12 || !open()) break;
      if (!w.items.some(i => i.factor === item.factor && i.id === item.id)) continue;
      n++;
      for (const b of basesOf(w.scenario, w.labKeys, [w.plyIndex], `pair ${w.pair}`)) runBase(b, item);
    }
    options.log?.(`${key}: ${statuses.filter(s => any.has(cellId(s, item))).length} of ${statuses.length} (${((performance.now() - t0) / 1000).toFixed(0)} s)`);
  }

  // Direction B: the status fixtures with each power or card added to either side.
  const addItem = (rules: Partial<Rules>, item: ItemRef, side: Color): Partial<Rules> | null => {
    if (item.factor === 'power') {
      const kings: [KingChoice | null, KingChoice | null] = [rules.kings?.[0] ?? null, rules.kings?.[1] ?? null];
      if (kings[side]?.power === item.id) return null;
      kings[side] = kingChoice(item.id as PowerName);
      return { ...rules, kings };
    }
    if (item.factor === 'card') {
      const hands: [CardName[], CardName[]] = [[...(rules.hands?.[0] ?? [])], [...(rules.hands?.[1] ?? [])]];
      if (hands[side].includes(item.id as CardName)) return null;
      hands[side].push(item.id as CardName);
      return { ...rules, hands };
    }
    return null;
  };
  for (const f of statusFixtures(api)) {
    const status = f.item.id as StatusId;
    if (!statuses.includes(status)) continue;
    for (const item of items) {
      if (item.factor === 'hook') continue;
      for (const side of [0, 1] as Color[]) {
        if (done(cellId(status, item)) && sided.has(`${cellId(status, item)}#${side}`)) continue;
        const rules = addItem(f.rules, item, side);
        if (!rules) continue;
        const plies = playPrefix(api, { ...f, rules });
        if (!plies.length) continue;
        try {
          api.setRules(clone(rules));
          for (const p of plies) {
            const v: Variant = { rules, labKeys: [...new Set([...f.labKeys, 'statusFixture'])].sort(), pos: p.before, label: `${item.id} to side ${side}` };
            const r = tryPly(api, v, p.legalBefore, p.move, status, item);
            if (r) keep(v, r, status, item, `status fixture ${f.id}`, side);
          }
        } catch { /* no witness */ } finally { api.setRules(); }
      }
    }
  }

  const witnesses: StatusWitness[] = [];
  const order = new Map(statuses.map((s, i) => [s, i]));
  const all = [...new Set([...any.values(), ...car.values(), ...sided.values()])];
  all.sort((a, b) => (order.get(a.status)! - order.get(b.status)!) || a.cell.localeCompare(b.cell) || a.carrier - b.carrier);
  witnesses.push(...all);
  const byStatus: Record<string, number> = {};
  for (const s of statuses) byStatus[s] = items.filter(i => any.has(cellId(s, i))).length;
  return { witnesses, cells: statuses.length * items.length, covered: any.size, carrier: car.size, carrierOwn: [...car.values()].filter(w => w.carrier === 2).length, byStatus, seconds: (performance.now() - t0) / 1000 };
}

// --- Replay --------------------------------------------------------------------------------------------

export interface StatusMismatch { cell: string; what: string }

/** Replay one status witness: the mismatches and the invariant violations. Resets the rules. */
export function replayOneStatus(api: Api, w: StatusWitness): { what: string[]; violations: RecordedViolation[] } {
  const what: string[] = [], violations: RecordedViolation[] = [];
  try {
    try { api.setRules(clone(w.scenario.rules)); } catch (e) { return { what: [`setRules refuses the patch: ${e instanceof Error ? e.message : String(e)}`], violations }; }
    let pos = scenarioStart(api, w.scenario), held = 0;
    const afters: Position[] = [], line: MoveJson[] = [];
    for (const [i, mj] of w.scenario.moves.entries()) {
      const legal = api.legalMoves(pos), m = findLegal(legal, mj);
      if (!m) { what.push(`move ${i} is not legal`); return { what, violations }; }
      const after = api.makeMove(pos, m), legalAfter = api.legalMoves(after);
      line.push(moveToJson(m));
      const ply: Ply = { index: i, before: pos, move: m, after, legalBefore: legal };
      for (const f of runInvariants(api, ply, { patch: w.scenario.rules, legalAfter, heldBefore: held }, { level: i === w.plyIndex ? 'full' : 'fast' })) {
        const v: Violation = {
          invariant: f.id, layer: 'L4', message: f.message, scenario: { ...w.scenario, moves: [...line] }, plyIndex: i,
          oneMove: { fen: api.toFen(pos), state: { ply: pos.ply }, move: moveToJson(m), lan: api.toLan(pos, m) },
        };
        const id = classify(v, w.labKeys);
        violations.push({ ...v, pair: w.cell, ...(id ? { finding: id } : {}) });
      }
      if (i === w.plyIndex) {
        if (!sameDigest(w.digests.legalBefore, legalDigest(legal))) what.push('the legal set before the witness ply differs');
        if (!sameDigest(w.digests.legalAfter, legalDigest(legalAfter))) what.push('the legal set after the witness ply differs');
        if (!sameDigest(w.digests.kinds, kindsDigest(cellKinds(api, ply, w.status, w.item, w.scenario.rules)))) what.push('the kinds differ');
      }
      afters.push(after);
      held = after.turn === pos.turn ? held + 1 : 0;
      pos = after;
    }
    if (!sameDigest(w.digests.after, aftersDigest(afters))) what.push('a result position differs');
  } catch (e) {
    what.push(`the engine throws: ${e instanceof Error ? e.message : String(e)}`);
  } finally {
    try { api.setRules(); } catch { /* the default rules always load */ }
  }
  return { what, violations };
}

export interface StatusReplay {
  witnesses: number; mismatches: StatusMismatch[]; violations: RecordedViolation[];
  /** The 0-based places of the witnesses with a mismatch or a violation that is not KNOWN (a cell can hold several witnesses). */
  failing: number[];
}

/** Replay stored status witnesses on any engine. Never throws. */
export function replayStatusWitnesses(api: Api, ws: readonly StatusWitness[]): StatusReplay {
  const mismatches: StatusMismatch[] = [], violations: RecordedViolation[] = [], failing: number[] = [];
  for (const [i, w] of ws.entries()) {
    const r = replayOneStatus(api, w);
    for (const what of r.what) mismatches.push({ cell: w.cell, what });
    violations.push(...r.violations);
    if (r.what.length || r.violations.some(v => !v.finding)) failing.push(i);
  }
  return { witnesses: ws.length, mismatches, violations, failing };
}

// --- The stored file -----------------------------------------------------------------------------------

export const STATUS_WITNESSES_FILE = join(dirname(fileURLToPath(import.meta.url)), 'status-witnesses.json');

/**
 * Hex digits of each stored digest: the first 16 of the sha256 (64 bits). The file stays small; a
 * replay compares the stored prefix with the fresh digest.
 */
export const DIGEST_HEX = 16;
const sameDigest = (stored: string, fresh: string): boolean => stored.length >= DIGEST_HEX && fresh.startsWith(stored);

/** The rule keys that vary per witness; the rest of a patch goes into a short table of bases. */
const VARYING = ['kings', 'hands', 'piles'] as const;

/** The compact file: a table of rule bases, a table of patches over them, and each witness as a short row. */
interface StoredFile {
  schemaVersion: 1;
  /** The engine source digest only: a commit id would change the bytes with no engine change. */
  engine: { sourceDigest: string };
  counts: { cells: number; covered: number; carrier: number; carrierOwn: number; witnesses: number };
  bases: Partial<Rules>[];
  /** [base index, kings, hands, piles] (null: the key is absent). */
  rules: [number, unknown, unknown, unknown][];
  /** [cell, rules index, fen, ply, moves, carrier level, via, labKeys, legalBefore, after, kinds, legalAfter] */
  rows: [string, number, string, number, MoveJson[], number, string, string[], string, string, string, string][];
}

export function writeStatusWitnesses(file: string, r: ComposeResult, engine: { sourceDigest: string }): number {
  const text = statusWitnessesText(r, engine);
  writeFileSync(file, text);
  return text.length;
}

/** The text of the stored file for a compose result (`cli.ts all` compares it with the stored file). */
export function statusWitnessesText(r: ComposeResult, engine: { sourceDigest: string }): string {
  const bases: Partial<Rules>[] = [], baseIndex = new Map<string, number>();
  const table: StoredFile['rules'] = [], index = new Map<string, number>();
  const ruleRow = (rules: Partial<Rules>): number => {
    const key = canon(rules);
    if (index.has(key)) return index.get(key)!;
    const base = { ...rules } as Record<string, unknown>;
    for (const k of VARYING) delete base[k];
    const bk = canon(base);
    if (!baseIndex.has(bk)) { baseIndex.set(bk, bases.length); bases.push(base as Partial<Rules>); }
    index.set(key, table.length);
    table.push([baseIndex.get(bk)!, rules.kings ?? null, rules.hands ?? null, rules.piles ?? null]);
    return table.length - 1;
  };
  const cut = (d: string) => d.slice(0, DIGEST_HEX);
  const rows: StoredFile['rows'] = r.witnesses.map(w => {
    const d = w.digests;
    return [w.cell, ruleRow(w.scenario.rules), w.scenario.fen, w.scenario.state?.ply ?? 0, w.scenario.moves, w.carrier, w.via, w.labKeys, cut(d.legalBefore), cut(d.after), cut(d.kinds), cut(d.legalAfter)];
  });
  const body: StoredFile = { schemaVersion: 1, engine: { sourceDigest: engine.sourceDigest }, counts: { cells: r.cells, covered: r.covered, carrier: r.carrier, carrierOwn: r.carrierOwn, witnesses: r.witnesses.length }, bases, rules: table, rows };
  return `${JSON.stringify(body)}\n`;
}

export function readStatusWitnesses(file = STATUS_WITNESSES_FILE): StatusWitness[] {
  const raw = JSON.parse(readFileSync(file, 'utf8')) as StoredFile;
  const rulesOf = (i: number): Partial<Rules> => {
    const [b, kings, hands, piles] = raw.rules[i];
    return clone({ ...raw.bases[b], ...(kings !== null ? { kings } : {}), ...(hands !== null ? { hands } : {}), ...(piles !== null ? { piles } : {}) }) as Partial<Rules>;
  };
  return raw.rows.map(([cell, ri, fen, ply, moves, carrier, via, labKeys, legalBefore, after, kinds, legalAfter]) => {
    const [s, it] = cell.slice('status:'.length).split('|');
    const [factor, id] = it.split(':');
    return {
      cell, status: s as StatusId, item: { factor: factor as ItemRef['factor'], id }, scenario: { id: cell, rules: rulesOf(ri), fen, state: { ply }, moves },
      plyIndex: moves.length - 1, labKeys, carrier: carrier as 0 | 1 | 2, via: via as 'meet' | 'block', from: 'stored', digests: { legalBefore, after, kinds, legalAfter },
    };
  });
}

export const statusFileEngine = (file = STATUS_WITNESSES_FILE): StoredFile['engine'] => (JSON.parse(readFileSync(file, 'utf8')) as StoredFile).engine;

// --- Command ---------------------------------------------------------------------------------------------

/** `tsx tools/rules-matrix/status-witness.ts [--pairs <file>] [--out <file>]`: compose and write the stored file. */
async function main(argv: readonly string[]): Promise<void> {
  const at = (flag: string): string | undefined => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : undefined; };
  const { readPairWitnesses } = await import('./faults');
  const { api, identity } = await loadEngine();
  const pairs = (await readPairWitnesses(api, at('--pairs'))).witnesses;
  const r = composeStatusWitnesses(api, pairs, { log: s => console.log(s) });
  const out = at('--out') ?? STATUS_WITNESSES_FILE;
  const bytes = writeStatusWitnesses(out, r, { sourceDigest: identity.sourceDigest });
  const check = replayStatusWitnesses(api, readStatusWitnesses(out));
  console.log(`status witnesses: ${r.covered} of ${r.cells} cells, carrier ${r.carrier} (own move ${r.carrierOwn}), rows ${r.witnesses.length}, ${bytes} bytes, ${r.seconds.toFixed(1)} s; replay mismatches ${check.mismatches.length}, FAIL ${check.violations.filter(v => !v.finding).length}`);
  console.log(JSON.stringify(r.byStatus));
}

const isMain = (): boolean => { try { return realpathSync(process.argv[1] ?? '') === realpathSync(resolve(dirname(fileURLToPath(import.meta.url)), 'status-witness.ts')); } catch { return false; } };
if (isMain()) main(process.argv.slice(2)).catch(e => { console.error(e); process.exitCode = 1; });

