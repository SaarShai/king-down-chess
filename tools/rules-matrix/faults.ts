/**
 * The planted interaction-fault suite (SPEC 6, SPEC 10 decision 9).
 *
 * Each fault is one exact-once `SourceMutation` of the engine source (engine.ts, or the search
 * mirror in src/ai/search.ts) that breaks how two or more mechanics meet, while each mechanic alone
 * still works. A fault lives only in an in-memory bundle (bundle.ts).
 *
 * The normal run is the same for every fault and for the clean engine: the matrix replay of the
 * stored coverage witnesses (`replayWitnesses`), then the product walk and the lab walk at the CLI
 * default sizes. The oracle is general: the invariant registry and the witness digests. No fault has
 * its own check. A fault is caught when the normal run reports a FAIL: a witness mismatch, or an
 * invariant violation that matches no known finding.
 *
 * The first catch shrinks to a 1-move case through shrink.ts. An invariant violation shrinks with
 * its invariant. A witness mismatch shrinks with the differential predicate `diff.clean-engine`: on
 * one position and one move, the legal set before, the result position or the legal set after
 * differs from the clean engine's. The predicate names no fault.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { W, loadEngine } from './bundle';
import { replayOutcome, emitRegressionTest } from './emit-test';
import { itemLayers } from './layers';
import { diffText, moveSetDiff } from './oracles';
import { classify, replayWitnesses, type PairWitness, type RecordedViolation, type ReplayMismatch } from './pairwise';
import { OUT } from './report';
import { freeze, shrinkToOneMove, type ShrinkResult, type ShrunkCase } from './shrink';
import {
  canon, findLegal, moveToJson, scenarioStart,
  type Api, type EngineIdentity, type Invariant, type ItemRef, type Move, type Position, type Scenario, type SourceMutation, type Violation,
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
  + '          if ((marchAlways(c) || rank(from) === startRank) && s2 >= 0 && !board[s2]) pawnPush(out, from, s2, [], lastRank);';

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
    mechanics: [card('Rally'), power('IceWall')],
    what: "The opponent's mark loses its turn on the first move of a Rally, which holds the turn, so it lapses one turn early.",
    mutation: replace(E, 'if (theirs && !hold) {', '!hold', "(!hold || m.power === 'rally')"),
  },
  {
    id: 'mercy-chain',
    mechanics: [hook('chain'), power('Mercy'), power('HolyLight')],
    what: 'A king shelter (Mercy, Holy Light, Darkness) stops only the first capture of a beast chain, so the chain may take a sheltered piece later.',
    mutation: replace(E, 'for (let j = 0; j < caps.length; j++) {\n      if (shelterBars(sheltered(board, caps[j]), t)) { out.splice(i, 1); break; }',
      'j < caps.length', 'j < Math.min(1, caps.length)'),
  },
  {
    id: 'march-promo',
    mechanics: [power('March'), hook('promotes')],
    what: 'An always-on March double step that reaches the last rank does not promote.',
    mutation: replace(E, MARCH_ANCHOR, 'pawnPush(out, from, s2, [], lastRank);', 'out.push({ from, to: s2, captures: [] });'),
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
    mechanics: [card('FirewallB'), hook('swap'), hook('royal')],
    what: "The search's fast legality test skips no swap, so a FirewallB swap that brings an enemy piece onto a square that attacks the own king counts as legal.",
    mutation: replace(SEARCH, 'm.from !== k && m.to !== k && !m.castle && !m.swap && !m.shove &&', '!m.swap && ', ''),
  },
  {
    id: 'search-salvation-reserve',
    mechanics: [card('Salvation'), power('Sacrifice'), status('lostReserve')],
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
 * It names no fault. It resets the rules of `clean` when it ends.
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

// --- The normal run --------------------------------------------------------------------------------------

/** The seed and sizes of the normal run: the CLI defaults of `walk` (cli.ts). */
export const NORMAL = Object.freeze({ seed: 20261206, plies: 20_000, fullEvery: 4 });

export interface WalkPart {
  lab: boolean;
  /** Plies run (to the first FAIL when the run stops there). */
  plies: number;
  seconds: number;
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

export interface NormalRun {
  verdict: 'PASS' | 'FAIL';
  replay: {
    witnesses: number; seconds: number; mismatches: ReplayMismatch[]; fail: RecordedViolation[]; known: number;
    /** The 1-based place of the first witness that fails (in the stored order), or 0. */
    firstFailing: number;
  };
  walks: WalkPart[];
}

class FirstFail extends Error {}

/**
 * The normal run of one engine. `stopEarly`: a walk stops at its first FAIL, and the walks are skipped
 * when the replay already fails. The clean run uses `stopEarly: false`.
 */
export function normalRun(api: Api, witnesses: readonly PairWitness[], options: { stopEarly: boolean }): NormalRun {
  const t0 = performance.now();
  const r = replayWitnesses(api, witnesses);
  const failV = r.violations.filter(v => !v.finding);
  const bad = new Set([...r.mismatches.map(m => m.pair), ...failV.map(v => v.pair)]);
  const firstFailing = witnesses.findIndex(w => bad.has(w.pair)) + 1;
  const replay = { witnesses: r.witnesses, seconds: (performance.now() - t0) / 1000, mismatches: r.mismatches, fail: failV, known: r.violations.length - failV.length, firstFailing };
  const walks: WalkPart[] = [];
  /** One walk; with `stop` it ends at its first FAIL. */
  const runWalk = (lab: boolean, stop: boolean): WalkPart => {
    const firstFail: { v: Violation | null } = { v: null };
    const t = performance.now();
    const w = walk(api, {
      seed: NORMAL.seed, plies: NORMAL.plies, lab, fullEvery: NORMAL.fullEvery,
      classify: (v, labKeys) => {
        const id = lab ? classify(v, labKeys) : null;
        if (!id && !firstFail.v) { firstFail.v = v; if (stop) throw new FirstFail('stop at the first FAIL'); }
        return id;
      },
    });
    const first = firstFail.v, stopped = !!first && stop;
    return {
      lab, plies: stopped ? w.plies + 1 : w.plies, seconds: Number(((performance.now() - t) / 1000).toFixed(2)), fail: first,
      failCounts: stopped && first ? { [first.invariant]: 1 } : w.unknown, known: w.known, firstFailPly: first ? (stopped ? w.plies + 1 : null) : null,
      ...(stopped ? { stopped: true as const } : {}), ...(w.error && !stopped ? { error: w.error } : {}),
    };
  };
  for (const lab of [false, true]) {
    if (options.stopEarly && (r.mismatches.length || failV.length || walks.some(w => w.fail))) {
      walks.push({ lab, plies: 0, seconds: 0, fail: null, failCounts: {}, known: {}, firstFailPly: null, skipped: true });
      continue;
    }
    const part = runWalk(lab, options.stopEarly);
    // A full walk with a FAIL runs again to its first FAIL, for the ply count of the first catch.
    if (part.fail && part.firstFailPly === null) part.firstFailPly = runWalk(lab, true).firstFailPly;
    walks.push(part);
  }
  const failed = r.mismatches.length > 0 || failV.length > 0 || walks.some(w => w.fail || w.error || (!w.skipped && w.plies < NORMAL.plies));
  return { verdict: failed ? 'FAIL' : 'PASS', replay, walks };
}

// --- Shrinking the first catch ---------------------------------------------------------------------------

export interface CaseRecord {
  /** `invariant`: a registry invariant failed; `witness-digest`: a witness mismatch, shrunk with the differential predicate. */
  oracle: 'invariant' | 'witness-digest';
  /** The source of the shrunk failure: the replay of a witness (with its pair) or a walk. */
  from: string;
  /** The invariant id, or `diff.clean-engine` with the digest mismatch it stands for. */
  invariant: string;
  digest?: { pair: string; what: string };
  shrunk: ShrinkResult;
  /** Step 5: the outcome of the 1-move case on the mutant and on the clean bundle. */
  verdicts: { mutant: string; clean: string };
  /** The 1-move case fails on the mutant and passes on the clean engine. */
  confirmed: boolean;
}

/**
 * The position and the move of the first ply of a witness line where the engine under test and the
 * clean engine differ (legal set before, result, or legal set after). When the next witness move is
 * not legal under test, the ply plays a move that both engines offer, else any move under test.
 */
function firstDifference(api: Api, clean: Api, w: PairWitness): Scenario | null {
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
      if (typeof r === 'string') return { id: `${w.pair} first difference`, rules: clone(w.scenario.rules), ...freeze(api, pos), moves: [moveToJson(m)] };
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

/** Step 5 on a 1-move case: it fails on the mutant; on the clean engine it holds, does not apply, or the move is not legal there. */
function confirm(mutant: Api, clean: Api, c: ShrunkCase, extra: readonly Invariant[]): CaseRecord['verdicts'] & { confirmed: boolean } {
  const a = replayOutcome(mutant, c, extra), b = replayOutcome(clean, c, extra);
  const cleanPasses = b.kind === 'holds' || b.kind === 'not-applicable' || (b.kind === 'unplayable' && b.reason === 'the move is not legal');
  return { mutant: outcomeText(a), clean: outcomeText(b), confirmed: a.kind === 'fails' && cleanPasses };
}

/** Shrink the first catch of a mutant run: replay invariants, then witness digests, then the walks. */
export function shrinkFirstCatch(mutant: Api, clean: Api, run: NormalRun, witnesses: readonly PairWitness[]): CaseRecord | { error: string } {
  const viaInvariant = (v: Violation, from: string): CaseRecord => {
    const shrunk = shrinkToOneMove(mutant, { scenario: v.scenario, plyIndex: v.plyIndex, invariant: v.invariant }, { clean });
    const ver = shrunk.kind === 'one-move' ? confirm(mutant, clean, shrunk, []) : { mutant: 'not a 1-move case', clean: 'not run', confirmed: false };
    return { oracle: 'invariant', from, invariant: v.invariant, shrunk, verdicts: { mutant: ver.mutant, clean: ver.clean }, confirmed: ver.confirmed };
  };
  try {
    if (run.replay.fail.length) { const v = run.replay.fail[0]; return viaInvariant(v, `replay of ${v.pair}`); }
    for (const mm of run.replay.mismatches) {
      const w = witnesses.find(x => x.pair === mm.pair);
      if (!w) continue;
      const scenario = firstDifference(mutant, clean, w);
      if (!scenario) continue;
      const diff = differentialCheck(clean);
      const shrunk = shrinkToOneMove(mutant, { scenario, plyIndex: 0, invariant: DIFF_ID }, { clean, extraChecks: [diff] });
      const ver = shrunk.kind === 'one-move' ? confirm(mutant, clean, shrunk, [diff]) : { mutant: 'not a 1-move case', clean: 'not run', confirmed: false };
      return { oracle: 'witness-digest', from: `replay of ${w.pair}`, invariant: DIFF_ID, digest: { pair: mm.pair, what: mm.what }, shrunk, verdicts: { mutant: ver.mutant, clean: ver.clean }, confirmed: ver.confirmed };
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
  /** The oracles of the normal run that failed: invariant ids and witness digests with their pair. */
  oracle: { kind: 'invariant' | 'witness-digest' | 'both' | 'none'; invariants: string[]; digests: { pair: string; what: string }[] };
  /** Witnesses until the first failing one (1-based, 0: none) and plies of each walk until its first FAIL (null: none or skipped). */
  until: { witnesses: number; productPlies: number | null; labPlies: number | null };
  run?: Omit<NormalRun, 'walks'> & { walks: Omit<WalkPart, 'fail'>[] };
  case?: CaseRecord;
  caseError?: string;
  /** The file of the emitted test text (evidence only). */
  emitted?: string;
  mutantDigest?: string;
  seconds: number;
  error?: string;
}

export interface SuiteResult {
  engine: EngineIdentity;
  /** The stored witnesses: the file, its sha256, the count, and the engine that wrote them. */
  witnesses: WitnessSource;
  /** Each mutant walk stopped at its first FAIL and the walks were skipped after a replay failure. */
  stopEarly: boolean;
  clean: { verdict: 'PASS' | 'FAIL'; seconds: number; replay: NormalRun['replay']; walks: Omit<WalkPart, 'fail'>[] };
  faults: FaultRecord[];
  totals: { faults: number; caught: number; shrunkToOneMove: number; confirmed: number; byOracle: Record<string, number>; threads: number; seconds: number };
  ok: boolean;
}

export const WITNESSES_FILE = join(OUT, 'coverage.json');
export const EMIT_DIR = join(OUT, 'fault-suite');

/** The stored coverage witnesses (`result.witnesses` of a pairwise report). */
export function readWitnesses(file = WITNESSES_FILE): PairWitness[] {
  return readWitnessSource(file).witnesses;
}

export interface WitnessSource { file: string; sha256: string; count: number; engineCommit: string | null; engineDigest: string | null }

function readWitnessSource(file: string): WitnessSource & { witnesses: PairWitness[] } {
  const text = readFileSync(file, 'utf8');
  const raw = JSON.parse(text) as { engine?: { commit?: string; sourceDigest?: string }; result?: { witnesses?: PairWitness[] } };
  if (!Array.isArray(raw.result?.witnesses)) throw new Error(`${file}: no result.witnesses`);
  return {
    file, sha256: createHash('sha256').update(text).digest('hex'), count: raw.result.witnesses.length,
    engineCommit: raw.engine?.commit ?? null, engineDigest: raw.engine?.sourceDigest ?? null, witnesses: raw.result.witnesses,
  };
}

const slim = (w: WalkPart): Omit<WalkPart, 'fail'> => { const { fail: _, ...rest } = w; return rest; };

export interface SuiteOptions {
  only?: string;
  witnessesFile?: string;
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
function cleanJob(clean: Api, witnesses: readonly PairWitness[]): CleanPart {
  const t = performance.now();
  const run = normalRun(clean, witnesses, { stopEarly: false });
  return { verdict: run.verdict, seconds: Number(((performance.now() - t) / 1000).toFixed(2)), replay: run.replay, walks: run.walks.map(slim) };
}

/** One fault: load the mutant, the normal run, then shrink, confirm and emit the first catch. */
async function faultJob(clean: Api, f: PlantedFault, witnesses: readonly PairWitness[], stopEarly: boolean, emitDir: string | null): Promise<FaultRecord> {
  const t = performance.now();
  const rec: FaultRecord = {
    id: f.id, mechanics: f.mechanics, what: f.what, anchor: { file: f.mutation.file, line: anchorLine(f.mutation), text: f.mutation.from },
    loads: false, caught: false, oracle: { kind: 'none', invariants: [], digests: [] }, until: { witnesses: 0, productPlies: null, labPlies: null }, seconds: 0,
  };
  try {
    const { api: mutant, identity: mid } = await loadEngine(W, { mutations: [f.mutation] });
    rec.loads = true;
    rec.mutantDigest = mid.sourceDigest;
    const run = normalRun(mutant, witnesses, { stopEarly });
    rec.run = { ...run, walks: run.walks.map(slim) };
    rec.caught = run.verdict === 'FAIL';
    const invariants = new Set<string>([...run.replay.fail.map(v => v.invariant), ...run.walks.flatMap(w => Object.keys(w.failCounts))]);
    const digests = run.replay.mismatches.map(m => ({ pair: m.pair, what: m.what }));
    rec.oracle = { kind: invariants.size && digests.length ? 'both' : invariants.size ? 'invariant' : digests.length ? 'witness-digest' : 'none', invariants: [...invariants].sort(), digests };
    rec.until = { witnesses: run.replay.firstFailing, productPlies: run.walks[0].firstFailPly, labPlies: run.walks[1].firstFailPly };
    if (rec.caught) {
      const c = shrinkFirstCatch(mutant, clean, run, witnesses);
      if ('error' in c) rec.caseError = c.error;
      else {
        rec.case = c;
        if (c.shrunk.kind === 'one-move' && emitDir) {
          mkdirSync(emitDir, { recursive: true });
          rec.emitted = join(emitDir, `${f.id}.test.ts.txt`);
          writeFileSync(rec.emitted, emitRegressionTest(c.shrunk, { name: `fault-${f.id}`, engine: 'clean-must-pass' }));
        }
      }
    }
  } catch (e) {
    rec.error = e instanceof Error ? e.message : String(e);
  }
  rec.seconds = Number(((performance.now() - t) / 1000).toFixed(2));
  return rec;
}

/** A worker's job: the job ids ('clean' or a fault id) and a shared counter from which the workers take the next one. */
interface WorkerJob { faultsWorker: true; jobs: string[]; next: SharedArrayBuffer; witnessesFile: string; stopEarly: boolean; emitDir: string | null }
type WorkerReply = { ok: true; clean?: CleanPart; faults: FaultRecord[] } | { ok: false; error: string };

/** The tsx loader of the worktree that holds this tool: a worker thread loads this TypeScript module through it. */
const TSX_LOADER = pathToFileURL(resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'node_modules/tsx/dist/loader.mjs')).href;

/** Run jobs from the shared counter with one clean bundle; used by a worker and by the one-thread run. */
async function runJobs(job: Omit<WorkerJob, 'faultsWorker'>, onFault?: (r: FaultRecord) => void): Promise<Extract<WorkerReply, { ok: true }>> {
  const witnesses = readWitnesses(job.witnessesFile);
  const { api: clean } = await loadEngine(W);
  const counter = new Int32Array(job.next);
  const out: Extract<WorkerReply, { ok: true }> = { ok: true, faults: [] };
  for (let i = Atomics.add(counter, 0, 1); i < job.jobs.length; i = Atomics.add(counter, 0, 1)) {
    const id = job.jobs[i];
    if (id === 'clean') { out.clean = cleanJob(clean, witnesses); continue; }
    const f = FAULTS.find(x => x.id === id);
    if (!f) throw new Error(`no fault with id ${id}`);
    const rec = await faultJob(clean, f, witnesses, job.stopEarly, job.emitDir);
    out.faults.push(rec);
    onFault?.(rec);
  }
  return out;
}

/** Run the clean engine and every fault through the normal run, then shrink, confirm and emit each catch. */
export async function runFaultSuite(options: SuiteOptions = {}): Promise<SuiteResult> {
  const t0 = performance.now();
  const faults = options.only ? FAULTS.filter(f => f.id === options.only) : FAULTS;
  if (!faults.length) throw new Error(`no fault with id ${options.only}`);
  const witnessesFile = options.witnessesFile ?? WITNESSES_FILE;
  const { witnesses: _, ...source } = readWitnessSource(witnessesFile);
  const { identity } = await loadEngine(W);
  const emitDir = options.emitDir === undefined ? EMIT_DIR : options.emitDir;
  // The clean run is the longest job: it goes first.
  const base = { jobs: ['clean', ...faults.map(f => f.id)], next: new SharedArrayBuffer(4), witnessesFile, stopEarly: options.stopEarly ?? true, emitDir };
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
  const clean = replies.find(r => r.clean)?.clean;
  if (!clean) throw new Error('no worker ran the clean engine');
  const order = new Map(FAULTS.map((f, i) => [f.id, i]));
  const records = replies.flatMap(r => r.faults).sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  const byOracle: Record<string, number> = {};
  for (const r of records) byOracle[r.oracle.kind] = (byOracle[r.oracle.kind] ?? 0) + 1;
  const totals = {
    faults: records.length, caught: records.filter(r => r.caught).length,
    shrunkToOneMove: records.filter(r => r.case?.shrunk.kind === 'one-move').length,
    confirmed: records.filter(r => r.case?.confirmed).length, byOracle, threads: Math.max(1, n), seconds: Number(((performance.now() - t0) / 1000).toFixed(2)),
  };
  const ok = clean.verdict === 'PASS' && records.every(r => r.loads && r.caught && r.case?.shrunk.kind === 'one-move' && r.case.confirmed);
  return { engine: identity, witnesses: source, stopEarly: base.stopEarly, clean, faults: records, totals, ok };
}

if (!isMainThread && (workerData as Partial<WorkerJob> | null)?.faultsWorker === true) {
  const job = workerData as WorkerJob;
  runJobs(job, rec => parentPort?.postMessage({ progress: rec }))
    .then(r => parentPort?.postMessage(r satisfies WorkerReply))
    .catch((e: unknown) => parentPort?.postMessage({ ok: false, error: e instanceof Error ? e.message : String(e) } satisfies WorkerReply));
}

/** The default report of the `faults` command. */
export const SUITE_FILE = join(OUT, 'fault-suite.json');

/**
 * The `faults` command (cli.ts): the whole suite with full mutant runs (no early stop), the emitted
 * test texts beside the report in `fault-suite/`, and the report. PASS only when the clean run
 * passes and every fault is caught, shrinks to a 1-move case, fails on its mutant and passes on the
 * clean engine.
 */
export async function faultsCommand(args: { out?: string; only?: string; witnesses?: string }): Promise<'PASS' | 'FAIL'> {
  const file = args.out ?? SUITE_FILE;
  const r = await runFaultSuite({
    only: args.only, witnessesFile: args.witnesses ? resolve(args.witnesses) : undefined, stopEarly: false,
    emitDir: join(dirname(file), 'fault-suite'),
  });
  const verdict = r.ok ? 'PASS' : 'FAIL';
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify({ schemaVersion: 1, command: 'faults', createdAt: new Date().toISOString(), verdict, ...r }, null, 1)}\n`);
  const t = r.totals;
  console.log([
    `faults: ${verdict}`,
    `engine ${r.engine.commit.slice(0, 9)}${r.engine.dirty ? ' (dirty)' : ''} digest ${r.engine.sourceDigest.slice(0, 12)}; witnesses ${r.witnesses.count} (sha256 ${r.witnesses.sha256.slice(0, 12)})`,
    `clean run: ${r.clean.verdict} in ${r.clean.seconds} s (replay mismatches ${r.clean.replay.mismatches.length}, FAIL ${r.clean.replay.fail.length + r.clean.walks.reduce((n, w) => n + Object.values(w.failCounts).reduce((a, b) => a + b, 0), 0)})`,
    ...r.faults.map(faultLine),
    `caught ${t.caught} of ${t.faults}, 1-move cases ${t.shrunkToOneMove}, confirmed ${t.confirmed}; wall ${t.seconds} s on ${t.threads} threads`,
    `report ${file}`,
  ].join('\n'));
  return verdict;
}

/** One line per fault for the terminal. */
export function faultLine(r: FaultRecord): string {
  const c = r.case;
  const where = c ? `${c.oracle} ${c.invariant}${c.digest ? ` (${c.digest.pair})` : ''}, ${c.shrunk.kind}${c.confirmed ? ', confirmed' : ', NOT confirmed'}` : r.caseError ? `no case: ${r.caseError}` : '';
  return `${r.caught ? 'CAUGHT' : 'ESCAPED'} ${r.id} [${r.oracle.kind}] witnesses ${r.until.witnesses}, product ${r.until.productPlies ?? '-'}, lab ${r.until.labPlies ?? '-'}; ${where}${r.error ? `; error: ${r.error}` : ''} (${r.seconds} s)`;
}
