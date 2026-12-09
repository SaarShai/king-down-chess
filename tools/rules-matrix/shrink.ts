/**
 * The shrinker: one failing ply of a scenario becomes the smallest reproduction (SPEC 6, SPEC 10
 * decisions 7 and 8).
 *
 * Step 1 writes the position before the failing ply as FEN (plus the ply, which FEN drops: scout
 * gap G1), reads it back, finds the same move object and runs the same invariant. When it still
 * fails, the case has one move. Step 2 runs only when the failure needs history: a ddmin deletion
 * pass, then an exhaustive search of every shorter subsequence of the original line (the port of
 * runs/tools/formal-invariant-fuzzer/shrink.mjs), and a reason why the minimum is above 1. Step 3
 * minimises a 1-move case: it removes pieces (never a king), cards from hands, rule keys and
 * status fields one at a time while the same invariant still fails on the same move, to a fixed
 * point. Every step is deterministic: no random number is drawn.
 */
import type { Mark } from '../../src/rules/engine';
import type { Rules } from '../../src/rules/rules';
import { invariantById } from './invariants';
import { NOT_APPLICABLE, canon, findLegal, scenarioStart, type Api, type CheckContext, type Color, type Invariant, type Move, type MoveJson, type Position, type Scenario, type ScenarioState } from './types';

/** One failing ply: the scenario, the index of the failing move in `scenario.moves` and the invariant id. */
export interface ShrinkFailure { scenario: Scenario; plyIndex: number; invariant: string }

/** What step 3 removed, by kind. */
export interface Removed { pieces: number; cards: number; ruleKeys: number; statusFields: number }

/** A 1-move reproduction: rules, a FEN (plus what FEN drops) and the move object (LAN is not unique: G2). */
export interface ShrunkCase {
  kind: 'one-move';
  invariant: string;
  /** The violation message of the shrunk case on the engine that shrank it. */
  message: string;
  rules: Partial<Rules>;
  fen: string;
  /** Present only when FEN alone gives another ply (after a held turn). No rule reads ply since the G1 repair. */
  state?: ScenarioState;
  move: MoveJson;
  /** The LAN of the move, for people only; a replay finds the move by its object. */
  lan: string;
  plies: 1;
  removed: Removed;
  /** Case size (non-king pieces + cards + rule keys + status fields) before and after step 3. */
  size: { before: number; after: number };
  evaluations: number;
}

/** A line that does not shrink to one move, with its proof of minimality. */
export interface ShrunkLine {
  kind: 'line';
  invariant: string;
  message: string;
  rules: Partial<Rules>;
  fen: string;
  state?: ScenarioState;
  moves: MoveJson[];
  plies: number;
  originalLength: number;
  /** Why one move from a FEN does not reproduce it. */
  reason: string;
  /** Every subsequence of each shorter length was tried and none fails (false when the budget ran out). */
  exhaustive: boolean;
  checkedByLength: { length: number; subsequences: number; allRejected: boolean }[];
  evaluations: number;
}

export type ShrinkResult = ShrunkCase | ShrunkLine;

export interface ShrinkOptions {
  /** Checks beside the registry (for example the pending checks of findings.ts), found by id. */
  extraChecks?: readonly Invariant[];
  /**
   * The clean engine. When given, step 3 keeps a removal only when the clean engine gives the same
   * outcome kind as on the unshrunk case (for a planted fault: still holds), so the case cannot
   * drift into a state that fails on every engine.
   */
  clean?: Api;
  /** The most trials of the exhaustive proof of step 2. Default 20,000. */
  proofBudget?: number;
}

/** The outcome of one move: the invariant fails, holds, does not apply, or the case does not replay. */
export type Outcome =
  | { kind: 'fails'; message: string }
  | { kind: 'holds' }
  | { kind: 'not-applicable' }
  | { kind: 'unplayable'; reason: string };

/** The run facts of a line that a 1-move case does not have (CheckContext). */
type LineContext = Pick<CheckContext, 'heldBefore' | 'blackTurnsDone' | 'history' | 'visits'>;

const clone = <X>(x: X): X => JSON.parse(JSON.stringify(x)) as X;
const other = (c: Color): Color => (c ^ 1) as Color;
const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** The check with this id: the registry first, then the extra checks. Throws on an unknown id. */
export function resolveCheck(id: string, extra: readonly Invariant[] = []): Invariant {
  const x = invariantById(id) ?? extra.find(e => e.id === id);
  if (!x) throw new Error(`unknown invariant ${id}`);
  return x;
}

/** setRules on a copy of the patch; false when setRules refuses it. */
function admit(api: Api, rules: Partial<Rules>): boolean {
  try { api.setRules(clone(rules)); return true; } catch { return false; }
}

/**
 * Play `move` from `pos` under `rules` and run one check. The caller resets the rules. A throw of
 * the check is a violation, as in runInvariants; a throw of the engine before the check makes the
 * case unplayable.
 */
export function runOneMove(api: Api, check: Invariant, rules: Partial<Rules>, pos: Position, move: MoveJson, ctx: LineContext = {}): Outcome {
  if (!admit(api, rules)) return { kind: 'unplayable', reason: 'setRules refuses the patch' };
  let ply, legalAfter;
  try {
    const legal = api.legalMoves(pos);
    const m = findLegal(legal, move);
    if (!m) return { kind: 'unplayable', reason: 'the move is not legal' };
    const after = api.makeMove(pos, m);
    legalAfter = api.legalMoves(after);
    ply = { index: 0, before: pos, move: m, after, legalBefore: legal };
  } catch (e) {
    return { kind: 'unplayable', reason: `the engine throws: ${errorText(e)}` };
  }
  let r;
  try { r = check.check(api, ply, { patch: rules, legalAfter, ...ctx }); } catch (e) { r = `throws: ${errorText(e)}`; }
  return r === NOT_APPLICABLE ? { kind: 'not-applicable' } : r === null ? { kind: 'holds' } : { kind: 'fails', message: r };
}

/** The FEN and the dropped state of a position: `state` only when fromFen gives another ply. */
export function freeze(api: Api, pos: Position): { fen: string; state?: ScenarioState } {
  const fen = api.toFen(pos);
  return api.fromFen(fen).ply === pos.ply ? { fen } : { fen, state: { ply: pos.ply } };
}

/** The position that a frozen case reads back: exactly what a replay of its text gives. */
const thaw = (api: Api, pos: Position): Position => scenarioStart(api, freeze(api, pos));

/**
 * A constructed position that a game can hold: one king a side, the side not to move not in check,
 * each mark on a piece, the haste square on a piece of the side to move, rage only with haste, and
 * a stable FEN. Call after setRules.
 */
function sane(api: Api, pos: Position): boolean {
  const kings = [0, 0];
  for (const x of pos.board) if (x && api.typeOf(x) === api.K) kings[api.colorOf(x)]++;
  if (kings[0] !== 1 || kings[1] !== 1) return false;
  for (const k of pos.marks ?? []) if (k && !pos.board[k.sq]) return false;
  if (pos.haste !== undefined && (!pos.board[pos.haste] || api.colorOf(pos.board[pos.haste]) !== pos.turn)) return false;
  if (pos.rage !== undefined && pos.haste === undefined) return false;
  if (pos.free && pos.haste !== undefined) return false;
  try {
    if (api.inCheck(pos, other(pos.turn))) return false;
    const fen = api.toFen(pos);
    return api.toFen(api.fromFen(fen)) === fen;
  } catch {
    return false;
  }
}

// --- Step 2: the line -------------------------------------------------------------------------------

/**
 * Replay `moves` from the scenario start with the run context of walk.ts (held plies in a row,
 * Black turns done). Returns the index of the first ply where the check fails, -1 when none fails,
 * or null when a move is not legal.
 */
function firstFailure(api: Api, check: Invariant, s: Pick<Scenario, 'rules' | 'fen' | 'state'>, moves: readonly MoveJson[]): { at: number; message: string } | -1 | null {
  if (!admit(api, s.rules)) return null;
  const start = scenarioStart(api, s), played: Move[] = [], seen = new Map<string, number>([[api.repetitionIdentity(start), 1]]);
  let pos = start, heldBefore = 0, blackTurnsDone = 0;
  for (let i = 0; i < moves.length; i++) {
    const legal = api.legalMoves(pos);
    const m = findLegal(legal, moves[i]);
    if (!m) return null;
    const after = api.makeMove(pos, m), legalAfter = api.legalMoves(after), key = api.repetitionIdentity(after);
    seen.set(key, (seen.get(key) ?? 0) + 1);
    let r;
    try {
      r = check.check(api, { index: 0, before: pos, move: m, after, legalBefore: legal },
        { patch: s.rules, legalAfter, heldBefore, blackTurnsDone, history: { start, moves: [...played] }, visits: seen.get(key) });
    } catch (e) { r = `throws: ${errorText(e)}`; }
    if (r !== null && r !== NOT_APPLICABLE) return { at: i, message: r };
    heldBefore = after.turn === pos.turn ? heldBefore + 1 : 0;
    if (pos.turn === 1 && after.turn !== 1) blackTurnsDone++;
    played.push(m);
    pos = after;
  }
  return -1;
}

/**
 * The outcome of `check` on ply `plyIndex` of a scenario, with the run context of the line (held
 * plies in a row, Black turns done, the line before the ply and the visits of the position after).
 * Resets the rules. findings.ts uses it to confirm a known violation that needs its line.
 */
export function lineOutcome(api: Api, check: Invariant, s: Pick<Scenario, 'rules' | 'fen' | 'state' | 'moves'>, plyIndex: number): Outcome {
  try {
    if (!admit(api, s.rules)) return { kind: 'unplayable', reason: 'setRules refuses the patch' };
    const moves = s.moves.slice(0, plyIndex + 1);
    let state;
    try { state = lineState(api, s, moves, plyIndex); } catch (e) { return { kind: 'unplayable', reason: errorText(e) }; }
    return runOneMove(api, check, s.rules, state.pos, moves[plyIndex], state.ctx);
  } finally {
    api.setRules();
  }
}

/** The position before ply `index` of a line, and the run context there. */
function lineState(api: Api, s: Pick<Scenario, 'rules' | 'fen' | 'state'>, moves: readonly MoveJson[], index: number): { pos: Position; ctx: LineContext } {
  if (!admit(api, s.rules)) throw new Error('setRules refuses the scenario patch');
  const start = scenarioStart(api, s), played: Move[] = [], seen = new Map<string, number>([[api.repetitionIdentity(start), 1]]);
  let pos = start, heldBefore = 0, blackTurnsDone = 0;
  for (let i = 0; i < index; i++) {
    const m = findLegal(api.legalMoves(pos), moves[i]);
    if (!m) throw new Error(`move ${i} of the scenario is not legal`);
    const after = api.makeMove(pos, m), key = api.repetitionIdentity(after);
    seen.set(key, (seen.get(key) ?? 0) + 1);
    heldBefore = after.turn === pos.turn ? heldBefore + 1 : 0;
    if (pos.turn === 1 && after.turn !== 1) blackTurnsDone++;
    played.push(m);
    pos = after;
  }
  // The visits of the position after the ply: runOneMove plays the move, so count it here.
  const next = index < moves.length ? findLegal(api.legalMoves(pos), moves[index]) : undefined;
  const visits = next ? (seen.get(api.repetitionIdentity(api.makeMove(pos, next))) ?? 0) + 1 : undefined;
  return { pos, ctx: { heldBefore, blackTurnsDone, history: { start, moves: played }, ...(visits !== undefined ? { visits } : {}) } };
}

function* selections<X>(list: readonly X[], k: number, start = 0, path: X[] = []): Generator<X[]> {
  if (!k) { yield path; return; }
  for (let i = start; i <= list.length - k; i++) yield* selections(list, k - 1, i + 1, [...path, list[i]]);
}

/**
 * The formal shrinker's two phases on a line: ddmin deletion for an upper bound, then every
 * subsequence of the original of each shorter length, in order, to prove the minimum. A trial
 * passes when the check fails on the last move and on no earlier move.
 */
export function shrinkLine(original: readonly MoveJson[], trial: (moves: MoveJson[]) => boolean, budget = 20_000):
  { moves: MoveJson[]; evaluations: number; exhaustive: boolean; checkedByLength: ShrunkLine['checkedByLength'] } {
  const cache = new Map<string, boolean>();
  let evaluations = 0;
  const fails = (moves: MoveJson[]): boolean => {
    const key = canon(moves);
    if (!cache.has(key)) { cache.set(key, trial(moves)); evaluations++; }
    return cache.get(key)!;
  };
  if (!fails([...original])) throw new Error('the original line does not fail on its last move');
  let best = [...original], granularity = 2;
  while (best.length >= 2) {
    const span = Math.ceil(best.length / granularity);
    let reduced = false;
    for (let start = 0; start < best.length; start += span) {
      const candidate = [...best.slice(0, start), ...best.slice(start + span)];
      if (fails(candidate)) { best = candidate; granularity = Math.max(2, granularity - 1); reduced = true; break; }
    }
    if (!reduced) {
      if (granularity >= best.length) break;
      granularity = Math.min(best.length, granularity * 2);
    }
  }
  const checkedByLength: ShrunkLine['checkedByLength'] = [];
  let exhaustive = true;
  const start = evaluations;
  for (let length = 0; length < best.length; length++) {
    let count = 0, found: MoveJson[] | null = null, complete = true;
    for (const candidate of selections(original, length)) {
      if (evaluations - start >= budget) { complete = false; break; }
      count++;
      if (fails(candidate)) { found = candidate; break; }
    }
    checkedByLength.push({ length, subsequences: count, allRejected: !found && complete });
    if (!complete) { exhaustive = false; break; }
    if (found) { best = found; break; }
  }
  return { moves: best, evaluations, exhaustive, checkedByLength };
}

// --- Step 3: board minimisation --------------------------------------------------------------------

interface Work { rules: Partial<Rules>; pos: Position }
type Kind = keyof Removed;

/** Case size: non-king pieces, cards in hands, rule keys and status fields present. */
export function caseSize(api: Api, rules: Partial<Rules>, pos: Position): number {
  let n = 0;
  for (const x of pos.board) if (x && api.typeOf(x) !== api.K) n++;
  for (const h of rules.hands ?? []) n += h.length;
  n += Object.keys(rules).length;
  n += STATUS_FIELDS.filter(f => present(api, pos, f)).length;
  return n;
}

const STATUS_FIELDS = ['used', 'marks.0', 'marks.1', 'free', 'haste', 'rage', 'last', 'drawn', 'lost', 'waiting', 'castle', 'ep', 'halfmove', 'move', 'ply'] as const;
type StatusField = typeof STATUS_FIELDS[number];

function present(api: Api, pos: Position, f: StatusField): boolean {
  if (f === 'marks.0' || f === 'marks.1') return !!pos.marks?.[Number(f.slice(-1))];
  if (f === 'halfmove') return pos.halfmove !== 0;
  if (f === 'move') return (pos.move ?? 1) !== 1;
  if (f === 'ply') return api.fromFen(api.toFen(pos)).ply !== pos.ply;
  return (pos as unknown as Record<string, unknown>)[f] !== undefined;
}

/** The position with one status field cleared (back to its default). */
function clearField(api: Api, pos: Position, f: StatusField): Position {
  const p: Position = { ...pos };
  const rec = p as unknown as Record<string, unknown>;
  if (f === 'marks.0' || f === 'marks.1') {
    const i = Number(f.slice(-1)), marks = [...(pos.marks ?? [undefined, undefined])] as [Mark | undefined, Mark | undefined];
    marks[i] = undefined;
    if (marks[0] || marks[1]) p.marks = marks; else delete p.marks;
  } else if (f === 'haste') { delete p.haste; delete p.rage; }
  else if (f === 'halfmove') p.halfmove = 0;
  else if (f === 'move') { delete p.move; p.ply = pos.turn; }
  else if (f === 'ply') p.ply = api.fromFen(api.toFen(pos)).ply;
  else delete rec[f];
  return p;
}

/** Played bits of a side after card `i` leaves its hand: bit i goes, the bits above move down. */
const dropBit = (u: number, i: number): number => (u & ((1 << i) - 1)) | ((u >>> (i + 1)) << i);

/** The candidates of one kind, each one removal from `w`, in a fixed order. */
function* candidates(api: Api, w: Work, kind: Kind): Generator<Work> {
  if (kind === 'pieces') {
    for (let s = 0; s < 64; s++) {
      const x = w.pos.board[s];
      if (!x || api.typeOf(x) === api.K) continue;
      const board = new Uint8Array(w.pos.board);
      board[s] = 0;
      yield { rules: w.rules, pos: { ...w.pos, board } };
    }
  } else if (kind === 'cards') {
    const hands = w.rules.hands;
    if (!hands) return;
    for (const c of [0, 1] as const) {
      for (let i = hands[c].length - 1; i >= 0; i--) {
        const next = hands.map(h => [...h]);
        next[c].splice(i, 1);
        const used = w.pos.used ? [...w.pos.used] as [number, number] : undefined;
        if (used) used[c] = dropBit(used[c], i);
        const pos: Position = { ...w.pos };
        if (used && (used[0] || used[1])) pos.used = used; else delete pos.used;
        yield { rules: { ...w.rules, hands: next as unknown as Rules['hands'] }, pos };
      }
    }
  } else if (kind === 'ruleKeys') {
    for (const k of Object.keys(w.rules).sort() as (keyof Rules)[]) {
      if (k === 'kings') {
        const kings = w.rules.kings!;
        for (const c of [0, 1] as const) if (kings[c]) {
          const next = [...kings] as [Rules['kings'][0], Rules['kings'][1]];
          next[c] = null;
          yield { rules: { ...w.rules, kings: next }, pos: w.pos };
        }
        if (!kings[0] && !kings[1]) yield { rules: without(w.rules, k), pos: w.pos };
        continue;
      }
      // A hand goes card by card; the key goes only when both hands are empty.
      if (k === 'hands' && w.rules.hands!.some(h => h.length)) continue;
      const pos: Position = { ...w.pos };
      if (k === 'piles') delete pos.drawn;
      yield { rules: without(w.rules, k), pos };
    }
  } else {
    for (const f of STATUS_FIELDS) if (present(api, w.pos, f)) yield { rules: w.rules, pos: clearField(api, w.pos, f) };
  }
}

function without(rules: Partial<Rules>, key: keyof Rules): Partial<Rules> {
  const out = { ...rules };
  delete out[key];
  return out;
}

const KINDS: readonly Kind[] = ['ruleKeys', 'cards', 'pieces', 'statusFields'];

// --- The entry ----------------------------------------------------------------------------------------

/**
 * The smallest reproduction of one failing ply. Throws when the scenario does not replay or the
 * ply does not fail the invariant. Resets the rules of `api` (and of `options.clean`) at the end.
 */
export function shrinkToOneMove(api: Api, failure: ShrinkFailure, options: ShrinkOptions = {}): ShrinkResult {
  const check = resolveCheck(failure.invariant, options.extraChecks);
  const s = failure.scenario;
  const line = s.moves.slice(0, failure.plyIndex + 1);
  let evaluations = 0;
  try {
    // The line must fail on its failing ply, with the run context of the walk.
    evaluations++;
    const replay = firstFailure(api, check, s, line);
    if (replay === null) throw new Error('the scenario does not replay');
    if (replay === -1) throw new Error(`the scenario does not fail ${failure.invariant}`);
    const failing = replay.at === line.length - 1 ? line : line.slice(0, replay.at + 1);

    // Step 1: one move from the FEN before the failing ply.
    const { pos: raw, ctx } = lineState(api, s, failing, failing.length - 1);
    const move = failing[failing.length - 1];
    const start: Work = { rules: clone(s.rules), pos: thaw(api, raw) };
    evaluations++;
    const first = runOneMove(api, check, start.rules, start.pos, move);
    if (first.kind === 'fails') return minimise(api, check, start, move, first.message, evaluations, options);

    // Step 2: the failure needs history. Shrink the line and prove its minimum.
    const proof = shrinkLine(failing, moves => moves.length > 0 && (() => { const r = firstFailure(api, check, s, moves); return r !== null && r !== -1 && r.at === moves.length - 1; })(), options.proofBudget);
    evaluations += proof.evaluations;
    // fromFen reads the live rules (classicChess keeps the castle field): set them before each read.
    admit(api, s.rules);
    if (proof.moves.length === 1) {
      const pos = thaw(api, scenarioStart(api, s));
      evaluations++;
      const one = runOneMove(api, check, s.rules, pos, proof.moves[0]);
      if (one.kind === 'fails') return minimise(api, check, { rules: clone(s.rules), pos }, proof.moves[0], one.message, evaluations, options);
    }
    const last = firstFailure(api, check, s, proof.moves);
    admit(api, s.rules);
    const message = last !== null && last !== -1 ? last.message : '';
    evaluations += 2;
    const withCtx = runOneMove(api, check, s.rules, start.pos, move, ctx);
    const unfrozen = runOneMove(api, check, s.rules, raw, move);
    const reason = withCtx.kind === 'fails'
      ? `the check needs the run context of the line, which a FEN does not hold (held plies in a row ${ctx.heldBefore}, Black turns done ${ctx.blackTurnsDone})`
      : unfrozen.kind === 'fails'
        ? `FEN drops a position field that the failure needs (${fieldDiff(raw, start.pos).join(', ') || 'none named'})`
        : 'the failure needs the earlier moves of the line';
    return {
      kind: 'line', invariant: failure.invariant, message, rules: clone(s.rules), ...freeze(api, scenarioStart(api, s)), moves: proof.moves,
      plies: proof.moves.length, originalLength: failing.length, reason, exhaustive: proof.exhaustive, checkedByLength: proof.checkedByLength, evaluations,
    };
  } finally {
    api.setRules();
    options.clean?.setRules();
  }
}

/** The fields of two positions that differ. */
function fieldDiff(a: Position, b: Position): string[] {
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
  return keys.filter(k => canon((a as never)[k]) !== canon((b as never)[k]));
}

/** Step 3: remove what the failure does not need, one item at a time, to a fixed point. */
function minimise(api: Api, check: Invariant, start: Work, move: MoveJson, message: string, evaluations: number, options: ShrinkOptions): ShrunkCase {
  const clean = options.clean;
  const cleanCheck = clean ? resolveCheck(check.id, options.extraChecks) : undefined;
  const cleanKind = (w: Work): Outcome['kind'] => runOneMove(clean!, cleanCheck!, w.rules, w.pos, move).kind;
  const wantClean = clean ? cleanKind(start) : undefined;
  if (clean) evaluations++;
  const removed: Removed = { pieces: 0, cards: 0, ruleKeys: 0, statusFields: 0 };
  const sizeBefore = caseSize(api, start.rules, start.pos);
  let cur = start, msg = message;
  for (let changed = true; changed;) {
    changed = false;
    for (const kind of KINDS) {
      for (let again = true; again;) {
        again = false;
        for (const cand of candidates(api, cur, kind)) {
          if (!admit(api, cand.rules)) continue;
          if (!sane(api, cand.pos)) continue;
          const pos = thaw(api, cand.pos);
          const next: Work = { rules: cand.rules, pos };
          if (caseSize(api, next.rules, next.pos) >= caseSize(api, cur.rules, cur.pos)) continue;
          evaluations++;
          const r = runOneMove(api, check, next.rules, next.pos, move);
          if (r.kind !== 'fails') continue;
          if (clean) { evaluations++; if (cleanKind(next) !== wantClean) continue; }
          cur = next; msg = r.message; removed[kind]++; changed = again = true;
          break;
        }
      }
    }
  }
  admit(api, cur.rules);
  const m = findLegal(api.legalMoves(cur.pos), move)!;
  return {
    kind: 'one-move', invariant: check.id, message: msg, rules: clone(cur.rules), ...freeze(api, cur.pos), move: clone(move), lan: api.toLan(cur.pos, m),
    plies: 1, removed, size: { before: sizeBefore, after: caseSize(api, cur.rules, cur.pos) }, evaluations,
  };
}
