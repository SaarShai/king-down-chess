/**
 * The planted interaction-fault suite (SPEC 6, SPEC 10 decision 9).
 *
 * Each fault is one exact-once `SourceMutation` of the engine source (engine.ts, or the search
 * mirror in src/ai/search.ts) that breaks how two or more mechanics meet, while each mechanic alone
 * still works. A fault lives only in an in-memory bundle (bundle.ts).
 *
 * The normal run is the same for every fault and for the clean engine: the replay of the corpus (the
 * stored pair witnesses that replay clean, then the status-carrier witnesses of status-witness.ts),
 * then the product walk and the lab walk at the CLI default sizes. The oracle is general: the
 * invariant registry and the witness digests. No fault has its own check. A fault is caught when the
 * normal run reports a FAIL: a witness mismatch, or an invariant violation that matches no known finding.
 *
 * The first catch shrinks to a 1-move case through shrink.ts. An invariant violation shrinks with
 * its invariant. A witness mismatch shrinks with the differential predicate `diff.clean-engine`: on
 * one position and one move, the legal set before, the result position or the legal set after
 * differs from the clean engine's. The predicate names no fault. The stored case of a digest catch
 * keeps the clean engine's digests, so its test runs with no clean bundle.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { W, loadEngine } from './bundle';
import { caseDigests, digestDiff, emitDigestTest, emitRegressionTest, replayOutcome, type CaseDigests } from './emit-test';
import { FINDINGS, PENDING_CHECKS, registeredCleanEngine, useCleanEngine } from './findings';
import { itemLayers } from './layers';
import { diffText, moveSetDiff } from './oracles';
import { classify, replayWitnesses, type PairWitness, type RecordedViolation } from './pairwise';
import { WITNESS_FILE, expandWitnesses, type StoredFile } from './witness-store';
import { OUT } from './report';
import { freeze, shrinkToOneMove, type ShrinkResult, type ShrunkCase } from './shrink';
import { STATUS_WITNESSES_FILE, readStatusWitnesses, replayStatusWitnesses, type StatusWitness } from './status-witness';
import {
  canon, findLegal, moveToJson, scenarioStart,
  type Api, type EngineIdentity, type Invariant, type ItemRef, type Move, type MoveJson, type Position, type Rules, type Scenario, type ScenarioState, type SourceMutation, type Violation,
} from './types';
import { walk } from './walk';

// --- The faults ------------------------------------------------------------------------------------------

export interface PlantedFault {
  id: string;
  /** The mechanics whose meeting the fault breaks (at least two). */
  mechanics: ItemRef[];
  /** One sentence: what goes wrong. */
  what: string;
  mutation: SourceMutation;
}

const E = 'src/rules/engine.ts', SEARCH = 'src/ai/search.ts';
const hook = (id: string): ItemRef => ({ factor: 'hook', id });
const power = (id: string): ItemRef => ({ factor: 'power', id });
const card = (id: string): ItemRef => ({ factor: 'card', id });
const status = (id: string): ItemRef => ({ factor: 'status', id });
const replace = (file: string, from: string, find: string, put: string): SourceMutation => {
  if (from.split(find).length !== 2) throw new Error(`fault text: ${find} must occur once in its anchor`);
  return { file, from, to: from.replace(find, () => put) };
};

const MARCH_ANCHOR = 'must promote. Counted March (the default) is a power move (`genPowerMoves`).\n'
  + '          const s2 = step(from, 0, 2 * dr);\n'
  + '          if ((marchAlways(c) || rank(from) === startRank) && s2 >= 0 && !board[s2]) pawnPush(out, from, s2, EMPTY_CAPS, lastRank);';

export const FAULTS: readonly PlantedFault[] = [
  {
    id: 'mark-shove',
    mechanics: [hook('shove'), power('Freeze')],
    what: 'A mark does not follow a piece that an ogre shoves: it stays on the square the piece left.',
    mutation: replace(E, 'if (m.shove?.from === s) return m.shove.to;', 'return m.shove.to;', 'return s;'),
  },
  {
    id: 'mark-quake',
    mechanics: [card('EarthQuake'), power('IceWall')],
    what: 'A mark does not follow a piece that an Earth Quake pushes.',
    mutation: replace(E, 'if (m.pushes) return m.pushes.find(p => p.from === s)?.to ?? s;', 'm.pushes.find(p => p.from === s)?.to ?? s', 's'),
  },
  {
    id: 'search-mark-swap',
    mechanics: [hook('swap'), power('IceWall')],
    what: "The search's incremental state keeps a mark on its square when a swap carries the marked piece away.",
    mutation: replace(SEARCH, 'const s = markSq[by] >= 0 ? followSq(m, markSq[by]) : -1;', 'followSq(m, markSq[by])', '(m.swap ? markSq[by] : followSq(m, markSq[by]))'),
  },
  {
    id: 'ward-shot',
    mechanics: [hook('shot'), power('IceWall')],
    what: 'An Ice Wall ward does not stop a capture that stays on its square (an archer shot, a Death Touch shot).',
    mutation: replace(E, "blocked = m.captures.includes(mark) || (m.power === 'curse' && m.from === mark)", 'm.captures.includes(mark)', '(m.captures.includes(mark) && m.to !== m.from)'),
  },
  {
    id: 'rally-frozen',
    mechanics: [card('Rally'), power('Freeze')],
    what: "The opponent's Freeze does not bind the side in a Rally follow-up, so the frozen piece may make the second move.",
    mutation: replace(E, 'if (theirs && theirs.left !== 0) filterMarks(c, theirs.sq, (c ^ 1) as Color, out, 0, theirs.ward, theirs.all, pos.board);',
      'theirs.left !== 0)', 'theirs.left !== 0 && pos.rage !== 3)'),
  },
  {
    id: 'rally-swap',
    mechanics: [card('Rally'), hook('swap')],
    what: 'In a Rally follow-up a maester may swap with the piece that made the first move, so that piece moves twice.',
    mutation: replace(E, 'if (!m.captures.length && !(m.swap && m.to === at) && m.shove?.from !== at) out[n++] = m;', '!(m.swap && m.to === at) && ', ''),
  },
  {
    id: 'ward-lapse-rally',
    mechanics: [card('Rally'), power('Freeze')],
    what: "The opponent's mark (any mark; the stored case holds a Freeze) loses its turn on the first move of a Rally, which holds the turn, so it lapses one turn early.",
    mutation: replace(E, 'if (theirs && !hold) {', '!hold', "(!hold || m.power === 'rally')"),
  },
  {
    id: 'mercy-chain',
    mechanics: [hook('chain'), power('Mercy'), power('HolyLight')],
    what: 'A king shelter (Mercy, Holy Light, Darkness) stops only the first capture of a beast chain, so the chain may take a sheltered piece later.',
    mutation: replace(E, 'for (let j = 0; j < caps.length; j++) {\n      if (shelterBars(sheltered(board, caps[j]), t)) continue moves;',
      'j < caps.length', 'j < Math.min(1, caps.length)'),
  },
  {
    id: 'march-promo',
    mechanics: [power('March'), hook('promotes')],
    what: 'An always-on March double step that reaches the last rank does not promote.',
    mutation: replace(E, MARCH_ANCHOR, 'pawnPush(out, from, s2, EMPTY_CAPS, lastRank);', 'out.push({ from, to: s2, captures: [] });'),
  },
  {
    id: 'paladin-reserve',
    mechanics: [hook('selfRemove'), card('Control'), status('lostReserve')],
    what: "A paladin that removes itself in a power move (Control, Burn, Strike) does not join its side's reserve.",
    mutation: replace(E, 'if (m.selfRemove) out[colorOf(mover) * 16 + typeOf(mover)]++;', 'm.selfRemove)', 'm.selfRemove && !m.power)'),
  },
  {
    id: 'burn-guard',
    mechanics: [card('Burn'), card('FireStarter'), hook('immune')],
    what: 'A Burn or Fire Starter card may take an immune guard in its zone.',
    mutation: replace(E, 'if (colorOf(v) !== c && typeOf(v) !== K && zone.includes(to) && canCapture(p, typeOf(v))) {', 'canCapture(p, typeOf(v))', '(typeOf(v) === G || canCapture(p, typeOf(v)))'),
  },
  {
    id: 'deathtouch-mirror',
    mechanics: [power('DeathTouch'), hook('royal')],
    what: "The attack mirror lets a Death Touch king reach two squares on every line, while its moves keep the product's lines.",
    mutation: replace(E, 'if (s2 >= 0 && hits(board, s2, K, by, victim) && (darkTake || touchReaches(-DIRS8[d][0], -DIRS8[d][1], by))) return true;',
      ' && (darkTake || touchReaches(-DIRS8[d][0], -DIRS8[d][1], by))', ''),
  },
  {
    id: 'leap-mirror',
    mechanics: [power('Leap'), hook('royal')],
    what: 'The always-on Leap attack mirror lets an own pawn block a slider, so a check over that pawn goes unseen.',
    mutation: replace(E, 'if (!(t === P && leapAlways(by))) blockedForSliders = true;', 'if (!(t === P && leapAlways(by))) ', ''),
  },
  {
    id: 'search-swap-legality',
    mechanics: [hook('swap'), hook('royal')],
    what: "The search's fast legality test skips no swap, so a swap that brings an enemy piece onto a square that attacks the own king counts as legal. The stored case is a maester swap with an enemy piece: its second rule is the lab rule key maesterSwapEnemy beside the royal hook.",
    mutation: replace(SEARCH, 'm.from !== k && m.to !== k && !m.castle && !m.swap && !m.shove &&', '!m.swap && ', ''),
  },
  {
    id: 'search-salvation-reserve',
    mechanics: [card('Salvation'), status('lostReserve')],
    what: "The search's incremental reserve does not fall when a Salvation brings a piece back.",
    mutation: replace(SEARCH, "if (m.power === 'salvation' && m.drop) lostAdd(own + m.drop, -1);", 'lostAdd(own + m.drop, -1);', '{ /* no return */ }'),
  },
  {
    id: 'darkness-ep',
    mechanics: [power('Darkness'), hook('firstDoubleStep'), status('enPassant')],
    what: 'A double step by a Darkness side (darknessMoves) sets an en passant square, so the other side may take that pawn en passant, which the Darkness rule forbids.',
    mutation: replace(E, "if (powerOf(c) === 'Darkness' || powerOf((c ^ 1) as Color) === 'Darkness') return -1;", "powerOf(c) === 'Darkness' || ", ''),
  },
];

/** The layers of an item (hooks, powers and cards; a status has none in layers.ts). */
const layersOf = (item: ItemRef): string => (item.factor === 'status' ? '' : itemLayers(`${item.factor}:${item.id}`).join(','));

/** Does a fault touch two or more mechanics from two factor families, or two with different layer sets? */
export function spansTwoMechanics(f: Pick<PlantedFault, 'mechanics'>): boolean {
  if (f.mechanics.length < 2) return false;
  if (new Set(f.mechanics.map(m => m.factor)).size >= 2) return true;
  return new Set(f.mechanics.map(layersOf).filter(Boolean)).size >= 2;
}

/** The 1-based line of a fault's anchor in the source of the worktree (the line its text starts on). */
export function anchorLine(m: SourceMutation, root = W): number {
  const text = readFileSync(join(root, m.file), 'utf8'), at = text.indexOf(m.from);
  return at < 0 ? -1 : text.slice(0, at).split('\n').length;
}

// --- The differential predicate -------------------------------------------------------------------------

export const DIFF_ID = 'diff.clean-engine';
const clone = <X>(x: X): X => JSON.parse(JSON.stringify(x)) as X;

/**
 * The general differential predicate: on one position and one move, the engine under test gives the
 * clean engine's legal set before the move, its result position and its legal set after the move.
 * It names no fault. It resets the rules of `clean` when it ends. The shrinker uses it; the stored
 * case of a digest catch keeps the clean digests instead (emit-test.ts `caseDigests`).
 */
export function differentialCheck(clean: Api): Invariant {
  return {
    id: DIFF_ID, class: 'determinism', layer: 'L3', cost: 'full',
    text: "The engine under test gives the clean engine's legal set before the move, result position and legal set after it",
    check(_api, p, ctx) {
      try {
        clean.setRules(clone(ctx.patch));
        const legal = clean.legalMoves(p.before);
        const before = diffText(moveSetDiff(legal, p.legalBefore));
        if (before) return `the legal set before differs (clean first): ${before}`;
        const m = findLegal(legal, p.move);
        if (!m) return 'the move is not legal on the clean engine';
        const after = clean.makeMove(p.before, m);
        if (canon(after) !== canon(p.after)) {
          const keys = [...new Set([...Object.keys(after), ...Object.keys(p.after)])].filter(k => canon((after as never)[k]) !== canon((p.after as never)[k]));
          return `the result position differs in ${keys.sort().join(', ')}`;
        }
        const afterSet = diffText(moveSetDiff(clean.legalMoves(after), ctx.legalAfter));
        return afterSet ? `the legal set after differs (clean first): ${afterSet}` : null;
      } finally {
        clean.setRules();
      }
    },
  };
}

// --- The replay corpus -----------------------------------------------------------------------------------

/** The pair witness store of the composer (SPEC 12 note 6). */
export const STORE_FILE = WITNESS_FILE;

export interface WitnessSource {
  file: string; sha256: string; count: number; engineCommit: string | null; engineDigest: string | null;
  /** Witnesses kept: they replay with no mismatch and no FAIL on the clean engine. */
  kept: number;
  /** Witnesses left out, with the first reason (a stale store after a change of the pair test). */
  dropped: { pair: string; what: string }[];
}

/** The witnesses of a parsed file: a pairwise report (`result.witnesses`) or the compact store. */
function witnessesOf(file: string, raw: unknown): PairWitness[] {
  const r = raw as { result?: { witnesses?: unknown }; witnesses?: unknown; rules?: unknown };
  if (Array.isArray(r.result?.witnesses)) return r.result!.witnesses as PairWitness[];
  if (Array.isArray(r.witnesses) && Array.isArray(r.rules)) return expandWitnesses(raw as StoredFile);
  throw new Error(`${file}: no result.witnesses and not a witness store`);
}

/**
 * The stored pair witnesses: `file` (a coverage report or a store), else the store. Only the witnesses
 * that replay clean on `clean` count (a mismatch there is a stale witness, not a catch).
 */
export async function readPairWitnesses(clean: Api, file?: string): Promise<WitnessSource & { witnesses: PairWitness[] }> {
  const chosen = file ?? STORE_FILE;
  const text = readFileSync(chosen, 'utf8');
  const raw = JSON.parse(text) as { engine?: { commit?: string; sourceDigest?: string } };
  const all = witnessesOf(chosen, raw);
  const witnesses: PairWitness[] = [], dropped: WitnessSource['dropped'] = [];
  for (const w of all) {
    const r = replayWitnesses(clean, [w]);
    const bad = r.mismatches[0]?.what ?? r.violations.find(v => !v.finding)?.invariant;
    if (bad) dropped.push({ pair: w.pair, what: bad }); else witnesses.push(w);
  }
  return {
    file: chosen, sha256: createHash('sha256').update(text).digest('hex'), count: all.length,
    engineCommit: raw.engine?.commit ?? null, engineDigest: raw.engine?.sourceDigest ?? null, kept: witnesses.length, dropped, witnesses,
  };
}

/** The replay corpus of the fault run: the stored pair witnesses and the status witnesses. */
export interface Corpus { pairs: readonly PairWitness[]; statuses: readonly StatusWitness[] }

// --- The normal run --------------------------------------------------------------------------------------

/** The seed and sizes of the normal run: the CLI defaults of `walk` (cli.ts). */
export const NORMAL = Object.freeze({ seed: 20261206, plies: 20_000, fullEvery: 4 });

/** The check ids that a known finding names (its invariant and its other invariants). */
export const KNOWN_CHECKS: ReadonlySet<string> = new Set(FINDINGS.flatMap(f => [f.invariant, ...f.alsoInvariants]));

/** A violation with a check id of a known finding, kept for the isKnown test (SPEC 12 note 7). */
export interface SharedViolation { invariant: string; message: string; rules: Partial<Rules>; labKeys: string[]; oneMove: Violation['oneMove']; classified: string | null }

export interface WalkPart {
  lab: boolean;
  /** Plies run (to the first FAIL when the run stops there). */
  plies: number;
  seconds: number;
  /** CPU seconds of the walk's thread (user + system). */
  cpuSeconds: number;
  /** The first violation that matches no known finding, or null. */
  fail: Violation | null;
  /** Exact FAIL counts by invariant (to the stop). */
  failCounts: Record<string, number>;
  known: Record<string, number>;
  /** The 1-based ply of the first FAIL, or null. */
  firstFailPly: number | null;
  /** The walk ended at its first FAIL (`stopEarly`). */
  stopped?: true;
  /** An engine error that is not the stop at the first FAIL. */
  error?: string;
  /** Not run: the replay already failed (`stopEarly`). */
  skipped?: true;
}

export interface CorpusMismatch { kind: 'pair' | 'status'; id: string; what: string }

export interface NormalRun {
  verdict: 'PASS' | 'FAIL';
  replay: {
    pairs: number; statuses: number; seconds: number; mismatches: CorpusMismatch[]; fail: RecordedViolation[]; known: number;
    /** The 1-based place of the first corpus entry that fails (pair witnesses first, then status witnesses), or 0. */
    firstFailing: number;
  };
  walks: WalkPart[];
  /** Violations with a check id of a known finding (the first few per invariant), for the isKnown test. */
  shared: SharedViolation[];
}

class FirstFail extends Error {}

/** CPU seconds of this thread: the suite runs on worker threads, and `process.cpuUsage` counts them all. */
const cpu = (): number => {
  const p = process as unknown as { threadCpuUsage?: () => NodeJS.CpuUsage };
  const u = p.threadCpuUsage ? p.threadCpuUsage() : process.cpuUsage();
  return (u.user + u.system) / 1e6;
};

/**
 * The normal run of one engine. `stopEarly`: a walk stops at its first FAIL, and the walks are skipped
 * when the replay already fails. The clean run uses `stopEarly: false`.
 */
export function normalRun(api: Api, corpus: Corpus, options: { stopEarly: boolean }): NormalRun {
  const t0 = performance.now();
  const shared: SharedViolation[] = [];
  const share = (v: Violation, labKeys: readonly string[], classified: string | null) => {
    if (!KNOWN_CHECKS.has(v.invariant) || shared.filter(x => x.invariant === v.invariant).length >= 4) return;
    shared.push({ invariant: v.invariant, message: v.message, rules: v.scenario.rules, labKeys: [...labKeys], oneMove: v.oneMove, classified });
  };
  const r = replayWitnesses(api, corpus.pairs);
  const s = replayStatusWitnesses(api, corpus.statuses);
  const violations = [...r.violations, ...s.violations];
  for (const v of violations) share(v, [], v.finding ?? null);
  const failV = violations.filter(v => !v.finding);
  const mismatches: CorpusMismatch[] = [...r.mismatches.map(m => ({ kind: 'pair' as const, id: m.pair, what: m.what })), ...s.mismatches.map(m => ({ kind: 'status' as const, id: m.cell, what: m.what }))];
  // Pair ids are unique; a status cell can hold several witnesses, so the status replay gives places.
  const badPairs = new Set([...r.mismatches.map(m => m.pair), ...r.violations.filter(v => !v.finding).map(v => v.pair)]);
  const pairAt = corpus.pairs.findIndex(w => badPairs.has(w.pair));
  const firstFailing = pairAt >= 0 ? pairAt + 1 : s.failing.length ? corpus.pairs.length + s.failing[0] + 1 : 0;
  const replay = { pairs: r.witnesses, statuses: s.witnesses, seconds: (performance.now() - t0) / 1000, mismatches, fail: failV, known: violations.length - failV.length, firstFailing };
  const walks: WalkPart[] = [];
  /** One walk; with `stop` it ends at its first FAIL. */
  const runWalk = (lab: boolean, stop: boolean): WalkPart => {
    const firstFail: { v: Violation | null } = { v: null };
    const t = performance.now(), c0 = cpu();
    const w = walk(api, {
      seed: NORMAL.seed, plies: NORMAL.plies, lab, fullEvery: NORMAL.fullEvery,
      classify: (v, labKeys) => {
        const id = lab ? classify(v, labKeys) : null;
        share(v, labKeys, id);
        if (!id && !firstFail.v) { firstFail.v = v; if (stop) throw new FirstFail('stop at the first FAIL'); }
        return id;
      },
    });
    const first = firstFail.v, stopped = !!first && stop;
    return {
      lab, plies: stopped ? w.plies + 1 : w.plies, seconds: Number(((performance.now() - t) / 1000).toFixed(2)), cpuSeconds: Number((cpu() - c0).toFixed(2)), fail: first,
      failCounts: stopped && first ? { [first.invariant]: 1 } : w.unknown, known: w.known, firstFailPly: first ? (stopped ? w.plies + 1 : null) : null,
      ...(stopped ? { stopped: true as const } : {}), ...(w.error && !stopped ? { error: w.error } : {}),
    };
  };
  for (const lab of [false, true]) {
    if (options.stopEarly && (mismatches.length || failV.length || walks.some(w => w.fail))) {
      walks.push({ lab, plies: 0, seconds: 0, cpuSeconds: 0, fail: null, failCounts: {}, known: {}, firstFailPly: null, skipped: true });
      continue;
    }
    const part = runWalk(lab, options.stopEarly);
    // A full walk with a FAIL runs again to its first FAIL, for the ply count of the first catch.
    if (part.fail && part.firstFailPly === null) part.firstFailPly = runWalk(lab, true).firstFailPly;
    walks.push(part);
  }
  const failed = mismatches.length > 0 || failV.length > 0 || walks.some(w => w.fail || w.error || (!w.skipped && w.plies < NORMAL.plies));
  return { verdict: failed ? 'FAIL' : 'PASS', replay, walks, shared };
}

// --- Shrinking the first catch ---------------------------------------------------------------------------

export type CaseOracle = 'invariant' | 'pair-digest' | 'status-digest';

export interface CaseRecord {
  /** `invariant`: a registry invariant failed; a digest oracle: a witness mismatch, shrunk with the differential predicate. */
  oracle: CaseOracle;
  /** The source of the shrunk failure: the replay of a witness or a walk. */
  from: string;
  /** The invariant id, or `diff.clean-engine` for a digest catch. */
  invariant: string;
  /** The witness and the digest that failed (a digest catch). */
  digest?: { witness: string; what: string };
  shrunk: ShrinkResult;
  /** A digest catch: the clean engine's digests on the 1-move case (the stored case keeps them). */
  cleanDigests?: CaseDigests;
  /** The outcome of the 1-move case on the mutant and on the clean bundle. */
  verdicts: { mutant: string; clean: string };
  /** The 1-move case fails on the mutant and passes on the clean engine. */
  confirmed: boolean;
}

/**
 * The position and the move of the first ply of a witness line where the engine under test and the
 * clean engine differ (legal set before, result, or legal set after). When the next witness move is
 * not legal under test, the ply plays a move that both engines offer, else any move under test.
 */
function firstDifference(api: Api, clean: Api, w: { id: string; scenario: Scenario }): Scenario | null {
  const diff = differentialCheck(clean);
  try {
    api.setRules(clone(w.scenario.rules));
    let pos: Position = scenarioStart(api, w.scenario);
    for (const mj of w.scenario.moves) {
      const legal = api.legalMoves(pos);
      clean.setRules(clone(w.scenario.rules));
      const cleanLegal = clean.legalMoves(pos);
      api.setRules(clone(w.scenario.rules));
      let m: Move | undefined = findLegal(legal, mj);
      if (!m) m = legal.find(x => findLegal(cleanLegal, x)) ?? legal[0];
      if (!m) return null;
      const after = api.makeMove(pos, m), legalAfter = api.legalMoves(after);
      const r = diff.check(api, { index: 0, before: pos, move: m, after, legalBefore: legal }, { patch: w.scenario.rules, legalAfter });
      api.setRules(clone(w.scenario.rules));
      if (typeof r === 'string') return { id: `${w.id} first difference`, rules: clone(w.scenario.rules), ...freeze(api, pos), moves: [moveToJson(m)] };
      if (canon(m) !== canon(mj)) return null;
      pos = after;
    }
    return null;
  } finally {
    api.setRules();
    clean.setRules();
  }
}

function outcomeText(o: ReturnType<typeof replayOutcome>): string {
  return o.kind === 'fails' ? `fails: ${o.message}` : o.kind === 'unplayable' ? `unplayable: ${o.reason}` : o.kind;
}

/** An invariant case: it fails on the mutant; on the clean engine the move is legal and the check holds or does not apply (the emitted test asserts the same). */
function confirm(mutant: Api, clean: Api, c: ShrunkCase, extra: readonly Invariant[]): CaseRecord['verdicts'] & { confirmed: boolean } {
  const a = replayOutcome(mutant, c, extra), b = replayOutcome(clean, c, extra);
  const cleanPasses = b.kind === 'holds' || b.kind === 'not-applicable';
  return { mutant: outcomeText(a), clean: outcomeText(b), confirmed: a.kind === 'fails' && cleanPasses };
}

/** A digest case: the mutant's digests differ from the clean digests; the clean engine's equal them. */
export function confirmDigests(mutant: Api, clean: Api, c: Pick<ShrunkCase, 'rules' | 'fen' | 'state' | 'move'>, want: CaseDigests): CaseRecord['verdicts'] & { confirmed: boolean } {
  const a = digestDiff(want, caseDigests(mutant, c)), b = digestDiff(want, caseDigests(clean, c));
  return { mutant: a.length ? `fails: ${a.join(', ')}` : 'holds', clean: b.length ? `fails: ${b.join(', ')}` : 'holds', confirmed: a.length > 0 && b.length === 0 };
}

/** Shrink the first catch of a mutant run: replay invariants, then witness digests, then the walks. */
export function shrinkFirstCatch(mutant: Api, clean: Api, run: NormalRun, corpus: Corpus): CaseRecord | { error: string } {
  const viaInvariant = (v: Violation, from: string): CaseRecord => {
    const shrunk = shrinkToOneMove(mutant, { scenario: v.scenario, plyIndex: v.plyIndex, invariant: v.invariant }, { clean });
    const ver = shrunk.kind === 'one-move' ? confirm(mutant, clean, shrunk, []) : { mutant: 'not a 1-move case', clean: 'not run', confirmed: false };
    return { oracle: 'invariant', from, invariant: v.invariant, shrunk, verdicts: { mutant: ver.mutant, clean: ver.clean }, confirmed: ver.confirmed };
  };
  try {
    if (run.replay.fail.length) { const v = run.replay.fail[0]; return viaInvariant(v, `replay of ${v.pair}`); }
    const tried = new Set<string>();
    for (const mm of run.replay.mismatches) {
      if (tried.has(`${mm.kind} ${mm.id}`)) continue;
      tried.add(`${mm.kind} ${mm.id}`);
      // One id can hold several witnesses (a status cell keeps one per side): try each of them.
      const ws = mm.kind === 'pair' ? corpus.pairs.filter(x => x.pair === mm.id) : corpus.statuses.filter(x => x.cell === mm.id);
      let scenario: Scenario | null = null;
      for (const w of ws) if ((scenario = firstDifference(mutant, clean, { id: mm.id, scenario: w.scenario }))) break;
      if (!scenario) continue;
      const diff = differentialCheck(clean);
      const shrunk = shrinkToOneMove(mutant, { scenario, plyIndex: 0, invariant: DIFF_ID }, { clean, extraChecks: [diff] });
      const oracle: CaseOracle = mm.kind === 'pair' ? 'pair-digest' : 'status-digest';
      const base = { oracle, from: `replay of ${mm.kind} witness ${mm.id}`, invariant: DIFF_ID, digest: { witness: mm.id, what: mm.what }, shrunk };
      if (shrunk.kind !== 'one-move') return { ...base, verdicts: { mutant: 'not a 1-move case', clean: 'not run' }, confirmed: false };
      const want = caseDigests(clean, shrunk);
      if ('unplayable' in want) return { ...base, verdicts: { mutant: 'not run', clean: `unplayable: ${want.unplayable}` }, confirmed: false };
      const ver = confirmDigests(mutant, clean, shrunk, want);
      return { ...base, cleanDigests: want, verdicts: { mutant: ver.mutant, clean: ver.clean }, confirmed: ver.confirmed };
    }
    for (const w of run.walks) if (w.fail) return viaInvariant(w.fail, `${w.lab ? 'lab' : 'product'} walk, seed ${NORMAL.seed}`);
    if (run.replay.mismatches.length) return { error: `no ply of the ${run.replay.mismatches.length} mismatching witnesses differs from the clean engine on its own legal sets and results (a kinds-only mismatch)` };
    return { error: 'nothing to shrink' };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

// --- The suite -------------------------------------------------------------------------------------------

export interface FaultRecord {
  id: string;
  mechanics: ItemRef[];
  what: string;
  anchor: { file: string; line: number; text: string };
  loads: boolean;
  caught: boolean;
  /**
   * The oracles of the normal run that failed: `kind` lists them (`invariant`, `pair-digest`,
   * `status-digest`), with the invariant ids and the witnesses whose digests differ.
   */
  oracle: { kind: string; invariants: string[]; pairDigests: { pair: string; what: string }[]; statusDigests: { cell: string; what: string }[] };
  /** The first catch of the normal run in run order: the oracle and where (a corpus entry, or a walk ply). */
  first: { oracle: string; where: string } | null;
  /** Corpus entries until the first failing one (1-based, 0: none) and plies of each walk until its first FAIL (null: none or skipped). */
  until: { witnesses: number; productPlies: number | null; labPlies: number | null };
  run?: Omit<NormalRun, 'walks' | 'shared'> & { walks: Omit<WalkPart, 'fail'>[] };
  /** Mutant violations with a check id of a known finding whose 1-move case fails on the mutant and not on the clean engine (the fault's own), and their class. */
  shared?: SharedViolation[];
  case?: CaseRecord;
  caseError?: string;
  /** The file of the emitted test text (evidence only). */
  emitted?: string;
  /**
   * The class of the oracle that caught the fault: a named invariant of the registry, or the replay of
   * the clean engine's recorded digests only (SPEC 10.9 b: change detection, no stated law).
   */
  oracleClass?: 'named invariant' | 'clean-digest replay only';
  /** Caught by a walk only (no corpus entry fails): the result of the normal walks at seeds 1 to 4. */
  seeds?: SeedResult[];
  /** Other faults whose stored 1-move case is the same case (rules, FEN, state and move). */
  sameCaseAs?: string[];
  mutantDigest?: string;
  seconds: number;
  error?: string;
}

export interface SuiteResult {
  engine: EngineIdentity;
  /** The stored pair witnesses: the file, its sha256, the counts, and the engine that wrote them. */
  witnesses: Omit<WitnessSource, 'dropped'> & { dropped: number; droppedReasons: Record<string, number> };
  /** The status witnesses: the file and the count. */
  statusWitnesses: { file: string; count: number; sha256: string };
  /** Each mutant walk stopped at its first FAIL and the walks were skipped after a replay failure. */
  stopEarly: boolean;
  clean: { verdict: 'PASS' | 'FAIL'; seconds: number; replay: NormalRun['replay']; walks: Omit<WalkPart, 'fail'>[] };
  faults: FaultRecord[];
  totals: { faults: number; caught: number; shrunkToOneMove: number; confirmed: number; byOracle: Record<string, number>; byClass: Record<string, number>; threads: number; seconds: number };
  /** What the catch rate does not say (SUITE_NOTES). */
  notes: readonly string[];
  ok: boolean;
}

/**
 * What the catch rate does not say. A catch by a clean-digest replay only is change detection against
 * recorded clean behaviour, not a stated law: it also fires on an intended rule change in that cell,
 * and it cannot see a defect the clean engine had when the witnesses were recorded.
 */
export const SUITE_NOTES: readonly string[] = [
  "A 'clean-digest replay only' catch is change detection against the recorded clean engine, not a rule law: it fires on any intended rule change in that cell, and it cannot see a defect that the clean engine already had.",
  "darkness-ep rests on the status-witness 'block' meet: its only catches are the digests of the cell status:enPassant|power:Darkness, and the two 'block' witnesses of the store are both in that cell. The 'block' meet came in the round that followed the escape of darkness-ep.",
  'The holdout first run (10 of 12) reuses planted sites: two holdout mutants equal a planted mutant, and four more edit a planted statement. On new statements the holdout catches 4 of 6. This round does not run the holdout set again.',
  "A walk-only catch lists the result of seeds 1 to 4 ('seeds'); a catch that holds on seed 20261206 only is a catch at that seed, not a general one.",
];

export const EMIT_DIR = join(OUT, 'fault-suite');

const slim = (w: WalkPart): Omit<WalkPart, 'fail'> => { const { fail: _, ...rest } = w; return rest; };

export interface SuiteOptions {
  /** The fault set (default `planted`). */
  set?: FaultSet;
  only?: string;
  witnessesFile?: string;
  statusFile?: string;
  /** Write the emitted test texts here (default EMIT_DIR); null writes none. */
  emitDir?: string | null;
  /** Stop each mutant walk at its first FAIL and skip the walks when the replay fails (default true). */
  stopEarly?: boolean;
  /** Worker threads (default: the job count, at most the CPU count minus 2); 0 runs every job in this thread. */
  workers?: number;
  onFault?: (r: FaultRecord) => void;
}

type CleanPart = SuiteResult['clean'];

/** The clean engine's normal run (no early stop). */
function cleanJob(clean: Api, corpus: Corpus): CleanPart {
  const t = performance.now();
  const run = normalRun(clean, corpus, { stopEarly: false });
  return { verdict: run.verdict, seconds: Number(((performance.now() - t) / 1000).toFixed(2)), replay: run.replay, walks: run.walks.map(slim) };
}

/** The oracle kinds of a run, as one label. */
function oracleKind(invariants: number, pairs: number, statuses: number): string {
  const k = [...(invariants ? ['invariant'] : []), ...(pairs ? ['pair-digest'] : []), ...(statuses ? ['status-digest'] : [])];
  return k.length ? k.join('+') : 'none';
}

/** The first catch in run order: the first failing corpus entry, else the first walk FAIL. */
function firstCatch(run: NormalRun, corpus: Corpus): FaultRecord['first'] {
  const n = run.replay.firstFailing;
  if (n > 0) {
    const pairs = corpus.pairs.length, id = n <= pairs ? corpus.pairs[n - 1].pair : corpus.statuses[n - pairs - 1].cell;
    const v = run.replay.fail.find(x => x.pair === id);
    const m = run.replay.mismatches.find(x => x.id === id);
    const oracle = v ? `invariant ${v.invariant}` : `${m!.kind} witness digest (${m!.what})`;
    return { oracle, where: `${n <= pairs ? 'pair' : 'status'} witness ${id} (corpus entry ${n}, ply ${v ? v.plyIndex + 1 : 'witness'})` };
  }
  for (const w of run.walks) if (w.fail) return { oracle: `invariant ${w.fail.invariant}`, where: `${w.lab ? 'lab' : 'product'} walk ply ${w.firstFailPly}` };
  return null;
}

/** The extra seeds of a walk-only catch (the review asked how fragile such a catch is). */
export const EXTRA_SEEDS: readonly number[] = [1, 2, 3, 4];

/** The walks of one extra seed on a mutant: the first FAIL of the product walk and of the lab walk, or null. */
export interface SeedResult { seed: number; product: string | null; lab: string | null; caught: boolean }

/** The product and lab walk at the normal sizes and `seed`, each to its first FAIL. */
export function seedWalks(api: Api, seed: number): SeedResult {
  const first = (lab: boolean): string | null => {
    let hit: string | null = null;
    walk(api, {
      seed, plies: NORMAL.plies, lab, fullEvery: NORMAL.fullEvery,
      classify: (v, labKeys) => {
        const id = lab ? classify(v, labKeys) : null;
        if (!id && !hit) { hit = `${v.invariant} at game ${v.scenario.id}, ply ${v.plyIndex + 1}`; throw new FirstFail('stop at the first FAIL'); }
        return id;
      },
    });
    return hit;
  };
  const product = first(false), lab = first(true);
  return { seed, product, lab, caught: !!(product || lab) };
}

/** One fault: load the mutant, the normal run, then shrink, confirm and emit the first catch. */
async function faultJob(clean: Api, f: PlantedFault, corpus: Corpus, stopEarly: boolean, emitDir: string | null): Promise<FaultRecord> {
  const t = performance.now();
  const rec: FaultRecord = {
    id: f.id, mechanics: f.mechanics, what: f.what, anchor: { file: f.mutation.file, line: anchorLine(f.mutation), text: f.mutation.from },
    loads: false, caught: false, oracle: { kind: 'none', invariants: [], pairDigests: [], statusDigests: [] }, first: null, until: { witnesses: 0, productPlies: null, labPlies: null }, seconds: 0,
  };
  try {
    const { api: mutant, identity: mid } = await loadEngine(W, { mutations: [f.mutation] });
    rec.loads = true;
    rec.mutantDigest = mid.sourceDigest;
    const run = normalRun(mutant, corpus, { stopEarly });
    const { shared, ...rest } = run;
    rec.run = { ...rest, walks: run.walks.map(slim) };
    // The fault's own shared violations: the 1-move case fails on the mutant and not on the clean engine.
    // (A known finding that needs its whole line, such as a chain bound, does not fail as one move.)
    rec.shared = shared.filter(v => {
      const c = { invariant: v.invariant, rules: v.rules, fen: v.oneMove.fen, state: v.oneMove.state, move: v.oneMove.move };
      return replayOutcome(mutant, c, PENDING_CHECKS).kind === 'fails' && replayOutcome(clean, c, PENDING_CHECKS).kind !== 'fails';
    });
    rec.caught = run.verdict === 'FAIL';
    const invariants = new Set<string>([...run.replay.fail.map(v => v.invariant), ...run.walks.flatMap(w => Object.keys(w.failCounts))]);
    const pairDigests = run.replay.mismatches.filter(m => m.kind === 'pair').map(m => ({ pair: m.id, what: m.what }));
    const statusDigests = run.replay.mismatches.filter(m => m.kind === 'status').map(m => ({ cell: m.id, what: m.what }));
    rec.oracle = { kind: oracleKind(invariants.size, pairDigests.length, statusDigests.length), invariants: [...invariants].sort(), pairDigests, statusDigests };
    rec.first = firstCatch(run, corpus);
    if (rec.caught) rec.oracleClass = invariants.size ? 'named invariant' : 'clean-digest replay only';
    if (rec.caught && !run.replay.mismatches.length && !run.replay.fail.length) rec.seeds = EXTRA_SEEDS.map(seed => seedWalks(mutant, seed));
    rec.until = { witnesses: run.replay.firstFailing, productPlies: run.walks[0].firstFailPly, labPlies: run.walks[1].firstFailPly };
    if (rec.caught) {
      const c = shrinkFirstCatch(mutant, clean, run, corpus);
      if ('error' in c) rec.caseError = c.error;
      else {
        rec.case = c;
        if (c.shrunk.kind === 'one-move' && emitDir) {
          mkdirSync(emitDir, { recursive: true });
          rec.emitted = join(emitDir, `${f.id}.test.ts.txt`);
          writeFileSync(rec.emitted, c.cleanDigests
            ? emitDigestTest(c.shrunk, c.cleanDigests, { name: `fault-${f.id}`, what: c.digest?.what ?? 'a digest' })
            : emitRegressionTest(c.shrunk, { name: `fault-${f.id}`, engine: 'clean-must-pass' }));
        }
      }
    }
  } catch (e) {
    rec.error = e instanceof Error ? e.message : String(e);
  }
  rec.seconds = Number(((performance.now() - t) / 1000).toFixed(2));
  return rec;
}

/** The fault sets: the planted suite of this file, or the blind holdout set of faults-holdout.ts (SPEC 12 note 8). */
export type FaultSet = 'planted' | 'holdout';

/**
 * The faults of a set. A holdout fault keeps its id, mechanics, text and mutation; its `probe` (the
 * author's proof that the mutant differs) takes no part in the run. The holdout file loads only here.
 */
export async function faultsOf(set: FaultSet): Promise<readonly PlantedFault[]> {
  if (set === 'planted') return FAULTS;
  const { HOLDOUT_FAULTS } = await import('./faults-holdout');
  return HOLDOUT_FAULTS.map(f => ({ id: f.id, mechanics: f.mechanics.map(m => ({ factor: m.factor, id: m.id })), what: f.what, mutation: f.mutation }));
}

/** A worker's job: the job ids ('clean' or a fault id) and a shared counter from which the workers take the next one. */
interface WorkerJob { faultsWorker: true; set: FaultSet; jobs: string[]; next: SharedArrayBuffer; witnessesFile: string | undefined; statusFile: string; stopEarly: boolean; emitDir: string | null }
type WorkerReply = { ok: true; clean?: CleanPart; faults: FaultRecord[] } | { ok: false; error: string };

/** The tsx loader of the worktree that holds this tool: a worker thread loads this TypeScript module through it. */
const TSX_LOADER = pathToFileURL(resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'node_modules/tsx/dist/loader.mjs')).href;

/** The corpus as one thread reads it: the pair witnesses that replay clean, and the status witnesses. */
export async function readCorpus(clean: Api, witnessesFile?: string, statusFile = STATUS_WITNESSES_FILE): Promise<{ corpus: Corpus; source: WitnessSource }> {
  const { witnesses, ...source } = await readPairWitnesses(clean, witnessesFile);
  const statuses = existsSync(statusFile) ? readStatusWitnesses(statusFile) : [];
  return { corpus: { pairs: witnesses, statuses }, source };
}

/** Run jobs from the shared counter with one clean bundle; used by a worker and by the one-thread run. */
async function runJobs(job: Omit<WorkerJob, 'faultsWorker'>, onFault?: (r: FaultRecord) => void): Promise<Extract<WorkerReply, { ok: true }>> {
  const { api: clean } = await loadEngine(W);
  // The known test confirms on a clean bundle of its own: `clean` also runs as the engine under test.
  if (!registeredCleanEngine()) useCleanEngine((await loadEngine(W)).api);
  const { corpus } = await readCorpus(clean, job.witnessesFile, job.statusFile);
  const list = await faultsOf(job.set);
  const counter = new Int32Array(job.next);
  const out: Extract<WorkerReply, { ok: true }> = { ok: true, faults: [] };
  for (let i = Atomics.add(counter, 0, 1); i < job.jobs.length; i = Atomics.add(counter, 0, 1)) {
    const id = job.jobs[i];
    if (id === 'clean') { out.clean = cleanJob(clean, corpus); continue; }
    const f = list.find(x => x.id === id);
    if (!f) throw new Error(`no fault with id ${id}`);
    const rec = await faultJob(clean, f, corpus, job.stopEarly, job.emitDir);
    out.faults.push(rec);
    onFault?.(rec);
  }
  return out;
}

/** Run the clean engine and every fault through the normal run, then shrink, confirm and emit each catch. */
export async function runFaultSuite(options: SuiteOptions = {}): Promise<SuiteResult> {
  const t0 = performance.now();
  const set = options.set ?? 'planted';
  const all = await faultsOf(set);
  const faults = options.only ? all.filter(f => f.id === options.only) : all;
  if (!faults.length) throw new Error(`no fault with id ${options.only}`);
  const statusFile = options.statusFile ?? STATUS_WITNESSES_FILE;
  const { api: clean0, identity } = await loadEngine(W);
  if (!registeredCleanEngine()) useCleanEngine((await loadEngine(W)).api);
  const { source, corpus } = await readCorpus(clean0, options.witnessesFile, statusFile);
  const emitDir = options.emitDir === undefined ? EMIT_DIR : options.emitDir;
  // The clean run is the longest job: it goes first.
  const base = { set, jobs: ['clean', ...faults.map(f => f.id)], next: new SharedArrayBuffer(4), witnessesFile: source.file, statusFile, stopEarly: options.stopEarly ?? true, emitDir };
  const n = options.workers ?? Math.min(base.jobs.length, Math.max(1, availableParallelism() - 2));
  let replies: Extract<WorkerReply, { ok: true }>[];
  if (n <= 0) replies = [await runJobs(base, options.onFault)];
  else {
    const all = await Promise.all(Array.from({ length: n }, () => new Promise<WorkerReply>(done => {
      const worker = new Worker(new URL(import.meta.url), { workerData: { faultsWorker: true, ...base } satisfies WorkerJob, execArgv: ['--import', TSX_LOADER] });
      let settled = false;
      const settle = (r: WorkerReply) => { if (!settled) { settled = true; done(r); } };
      worker.on('message', (r: WorkerReply | { progress: FaultRecord }) => {
        if ('progress' in r) { options.onFault?.(r.progress); return; }
        settle(r);
        void worker.terminate();
      });
      worker.once('error', e => settle({ ok: false, error: e instanceof Error ? e.message : String(e) }));
      worker.once('exit', code => settle({ ok: false, error: `a worker exits with code ${code} before it replies` }));
    })));
    const failed = all.find((r): r is { ok: false; error: string } => !r.ok);
    if (failed) throw new Error(`faults worker: ${failed.error}`);
    replies = all as Extract<WorkerReply, { ok: true }>[];
  }
  const cleanPart = replies.find(r => r.clean)?.clean;
  if (!cleanPart) throw new Error('no worker ran the clean engine');
  const order = new Map(all.map((f, i) => [f.id, i]));
  const records = replies.flatMap(r => r.faults).sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  // Two faults may store the same 1-move case (the review found rally-frozen and ward-lapse-rally): name it.
  const caseKey = (r: FaultRecord): string | null => r.case?.shrunk.kind === 'one-move' ? canon({ rules: r.case.shrunk.rules, fen: r.case.shrunk.fen, state: r.case.shrunk.state ?? null, move: r.case.shrunk.move }) : null;
  for (const r of records) {
    const k = caseKey(r), same = k ? records.filter(x => x !== r && caseKey(x) === k).map(x => x.id) : [];
    if (same.length) r.sameCaseAs = same;
  }
  const byOracle: Record<string, number> = {};
  for (const r of records) byOracle[r.oracle.kind] = (byOracle[r.oracle.kind] ?? 0) + 1;
  const byClass: Record<string, number> = {};
  for (const r of records) if (r.oracleClass) byClass[r.oracleClass] = (byClass[r.oracleClass] ?? 0) + 1;
  const totals = {
    faults: records.length, caught: records.filter(r => r.caught).length,
    shrunkToOneMove: records.filter(r => r.case?.shrunk.kind === 'one-move').length,
    confirmed: records.filter(r => r.case?.confirmed).length, byOracle, byClass, threads: Math.max(1, n), seconds: Number(((performance.now() - t0) / 1000).toFixed(2)),
  };
  // A store witness that does not replay clean is a stale store, not a catch: the run then fails.
  const staleStore = source.file === STORE_FILE && source.dropped.length > 0;
  const ok = !staleStore && cleanPart.verdict === 'PASS' && records.every(r => r.loads && r.caught && r.case?.shrunk.kind === 'one-move' && r.case.confirmed);
  const droppedReasons: Record<string, number> = {};
  for (const d of source.dropped) { const k = d.what.split(':')[0]; droppedReasons[k] = (droppedReasons[k] ?? 0) + 1; }
  const statusText = existsSync(statusFile) ? readFileSync(statusFile, 'utf8') : '';
  return {
    engine: identity, witnesses: { ...source, dropped: source.dropped.length, droppedReasons },
    statusWitnesses: { file: statusFile, count: corpus.statuses.length, sha256: createHash('sha256').update(statusText).digest('hex') },
    stopEarly: base.stopEarly, clean: cleanPart, faults: records, totals, notes: SUITE_NOTES, ok,
  };
}

if (!isMainThread && (workerData as Partial<WorkerJob> | null)?.faultsWorker === true) {
  const job = workerData as WorkerJob;
  runJobs(job, rec => parentPort?.postMessage({ progress: rec }))
    .then(r => parentPort?.postMessage(r satisfies WorkerReply))
    .catch((e: unknown) => parentPort?.postMessage({ ok: false, error: e instanceof Error ? e.message : String(e) } satisfies WorkerReply));
}

// --- The stored fault cases (SPEC 12 note 6) -------------------------------------------------------------

/** The stored 1-move case of each caught fault: `tools/rules-matrix/fault-cases.json`. */
export const FAULT_CASES_FILE = join(W, 'tools/rules-matrix/fault-cases.json');

export interface StoredFaultCase {
  fault: string;
  oracle: CaseOracle;
  /** The invariant id of an invariant catch. */
  check?: string;
  /** The clean engine's digests of a digest catch. */
  clean?: CaseDigests;
  /** The witness and the digest that failed in the normal run (a digest catch). */
  digest?: { witness: string; what: string };
  rules: Partial<Rules>;
  fen: string;
  state?: ScenarioState;
  move: MoveJson;
  lan: string;
  /** The first catch of the normal run. */
  first: FaultRecord['first'];
}

export interface StoredFaultCases {
  schemaVersion: 1;
  /** The engine source digest only: a commit id would change the bytes with no engine change. */
  engine: { sourceDigest: string };
  /** Caught of all, as measured by the full normal run that wrote the file. */
  rate: { caught: number; faults: number; escaped: string[] };
  cases: StoredFaultCase[];
  /** Mutant violations with a check id of a known finding (the fault's own), for the isKnown test. */
  shared: (SharedViolation & { fault: string })[];
}

export function storedCases(r: SuiteResult): StoredFaultCases {
  const cases: StoredFaultCase[] = [];
  for (const f of r.faults) {
    const c = f.case;
    if (!c || c.shrunk.kind !== 'one-move' || !c.confirmed) continue;
    const s = c.shrunk;
    cases.push({
      fault: f.id, oracle: c.oracle, ...(c.oracle === 'invariant' ? { check: c.invariant } : { clean: c.cleanDigests, digest: c.digest }),
      rules: s.rules, fen: s.fen, ...(s.state ? { state: s.state } : {}), move: s.move, lan: s.lan, first: f.first,
    });
  }
  return {
    schemaVersion: 1, engine: { sourceDigest: r.engine.sourceDigest },
    rate: { caught: r.totals.caught, faults: r.totals.faults, escaped: r.faults.filter(f => !f.caught).map(f => f.id) },
    cases, shared: r.faults.flatMap(f => (f.shared ?? []).map(v => ({ ...v, fault: f.id }))),
  };
}

export const readStoredCases = (file = FAULT_CASES_FILE): StoredFaultCases => JSON.parse(readFileSync(file, 'utf8')) as StoredFaultCases;

/** The default report of the `faults` command. */
export const SUITE_FILE = join(OUT, 'fault-suite.json');
/** The report of the one run of the holdout set (SPEC 12 note 8). */
export const HOLDOUT_FILE = join(OUT, 'holdout-first-run.json');

/** The dry run of a fault set: each mutation loads into its own bundle (its anchor matches once). Writes nothing. */
export async function listFaults(set: FaultSet): Promise<{ id: string; mechanics: string; loads: boolean; digest?: string; error?: string }[]> {
  const out: { id: string; mechanics: string; loads: boolean; digest?: string; error?: string }[] = [];
  for (const f of await faultsOf(set)) {
    const mechanics = f.mechanics.map(m => `${m.factor}:${m.id}`).join(' x ');
    try {
      const { identity } = await loadEngine(W, { mutations: [f.mutation] });
      out.push({ id: f.id, mechanics, loads: true, digest: identity.sourceDigest });
    } catch (e) {
      out.push({ id: f.id, mechanics, loads: false, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return out;
}

/**
 * The `faults` command (cli.ts): the whole suite with full mutant runs (no early stop), the emitted
 * test texts beside the report, the report, and (for the whole planted suite) the stored cases in
 * `tools/rules-matrix/fault-cases.json`. PASS only when the clean run passes and every fault is
 * caught, shrinks to a 1-move case, fails on its mutant and passes on the clean engine.
 * `set: 'holdout'` runs the holdout faults with the same normal run; its report goes to
 * `HOLDOUT_FILE` and its emitted texts to `holdout-suite/`; it writes no stored case.
 * `list` loads each mutant bundle of the set and runs nothing; it writes no file.
 */
export async function faultsCommand(args: { out?: string; only?: string; witnesses?: string; set?: FaultSet; list?: boolean }): Promise<'PASS' | 'FAIL'> {
  const set = args.set ?? 'planted';
  if (args.list) {
    const rows = await listFaults(set);
    for (const r of rows) console.log(`${r.loads ? 'LOADS' : 'DOES NOT LOAD'} ${r.id} [${r.mechanics}]${r.digest ? ` digest ${r.digest.slice(0, 12)}` : ''}${r.error ? `: ${r.error}` : ''}`);
    const ok = rows.every(r => r.loads);
    console.log(`faults --list (${set}): ${rows.filter(r => r.loads).length} of ${rows.length} mutant bundles load; nothing ran, nothing written`);
    return ok ? 'PASS' : 'FAIL';
  }
  const file = args.out ?? (set === 'holdout' ? HOLDOUT_FILE : SUITE_FILE);
  const r = await runFaultSuite({
    set, only: args.only, witnessesFile: args.witnesses ? resolve(args.witnesses) : undefined, stopEarly: false,
    emitDir: join(dirname(file), set === 'holdout' ? 'holdout-suite' : 'fault-suite'),
  });
  const verdict = r.ok ? 'PASS' : 'FAIL';
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify({ schemaVersion: 2, command: 'faults', set, createdAt: new Date().toISOString(), verdict, ...r }, null, 1)}\n`);
  if (!args.only && set === 'planted') writeFileSync(FAULT_CASES_FILE, `${JSON.stringify(storedCases(r), null, 1)}\n`);
  const t = r.totals;
  console.log([
    `faults (${set}): ${verdict}`,
    `engine ${r.engine.commit.slice(0, 9)}${r.engine.dirty ? ' (dirty)' : ''} digest ${r.engine.sourceDigest.slice(0, 12)}; pair witnesses ${r.witnesses.kept} of ${r.witnesses.count} (sha256 ${r.witnesses.sha256.slice(0, 12)}${r.witnesses.dropped ? `; ${r.witnesses.dropped} dropped: ${JSON.stringify(r.witnesses.droppedReasons)}` : ''}), status witnesses ${r.statusWitnesses.count}`,
    `clean run: ${r.clean.verdict} in ${r.clean.seconds} s (replay mismatches ${r.clean.replay.mismatches.length}, FAIL ${r.clean.replay.fail.length + r.clean.walks.reduce((n, w) => n + Object.values(w.failCounts).reduce((a, b) => a + b, 0), 0)})`,
    ...r.faults.map(faultLine),
    `caught ${t.caught} of ${t.faults}, 1-move cases ${t.shrunkToOneMove}, confirmed ${t.confirmed}; by oracle ${JSON.stringify(t.byOracle)}; by oracle class ${JSON.stringify(t.byClass)}; wall ${t.seconds} s on ${t.threads} threads`,
    `report ${file}`,
  ].join('\n'));
  return verdict;
}

/** One line per fault for the terminal. */
export function faultLine(r: FaultRecord): string {
  const c = r.case;
  const where = c ? `${c.oracle} ${c.invariant}${c.digest ? ` (${c.digest.witness})` : ''}, ${c.shrunk.kind}${c.confirmed ? ', confirmed' : ', NOT confirmed'}` : r.caseError ? `no case: ${r.caseError}` : '';
  const first = r.first ? `first: ${r.first.oracle} at ${r.first.where}; ` : '';
  const seeds = r.seeds ? `; seeds ${r.seeds.map(x => `${x.seed} ${x.caught ? 'caught' : 'escaped'}`).join(', ')}` : '';
  const same = r.sameCaseAs ? `; same case as ${r.sameCaseAs.join(', ')}` : '';
  return `${r.caught ? 'CAUGHT' : 'ESCAPED'} ${r.id} [${r.oracle.kind}${r.oracleClass ? `, ${r.oracleClass}` : ''}] ${first}${where}${seeds}${same}${r.error ? `; error: ${r.error}` : ''} (${r.seconds} s)`;
}
