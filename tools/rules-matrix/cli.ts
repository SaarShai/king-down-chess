/**
 * One entry for the rules matrix and fuzzer.
 *
 *   node_modules/.bin/tsx tools/rules-matrix/cli.ts <command> [--seed n] [--plies n] [--out file] [--engine path] [--lab]
 *   node_modules/.bin/tsx tools/rules-matrix/cli.ts walk [--lab] [--seed n] [--plies n] [--mutant <planted fault id>] [--emit-dir dir]
 *   node_modules/.bin/tsx tools/rules-matrix/cli.ts pairwise [--seed n] [--out file] [--engine path] [--store]
 *   node_modules/.bin/tsx tools/rules-matrix/cli.ts replay [--witnesses <coverage.json | witnesses.json>] [--engine path] [--out file]
 *   node_modules/.bin/tsx tools/rules-matrix/cli.ts faults [--suite planted|holdout] [--list] [--out file] [--only id] [--witnesses <file>]
 *   node_modules/.bin/tsx tools/rules-matrix/cli.ts matrix [--fresh [--seed n]] [--witnesses <coverage.json>] [--out dir] [--engine path] [--check] [--update-digest]
 *   node_modules/.bin/tsx tools/rules-matrix/cli.ts contract [--check]
 *   node_modules/.bin/tsx tools/rules-matrix/cli.ts all [--seed n] [--out file]
 *   node_modules/.bin/tsx tools/rules-matrix/cli.ts causal [--engine path] [--out file]
 *
 * Exit codes: 0 PASS, 1 FAIL, 2 INVALID_INPUT, 3 INCOMPLETE. Each command writes one JSON report
 * (default folder: runs/tools/rules-matrix-and-fuzzer/) and prints a short summary.
 * On a FAIL violation, walk, pairwise and all shrink the first violation of each check to a 1-move
 * case and write a regression test into --emit-dir (default OUT/emitted); a walk below its coverage
 * floors is INCOMPLETE (walk.ts WALK_FLOORS).
 */
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { W, loadEngine } from './bundle';
import { FINDINGS, isKnown, useCleanEngine } from './findings';
import { emitFailures, emittedLines, type EmittedFailure } from './emit-test';
import { OUT, makeReport, summary, writeReport } from './report';
import { EXIT, type Api, type Verdict, type Violation } from './types';
import { walk, walkVerdict } from './walk';
import { FIRST_RUN_VALID, coverageMarkdown, firstRunHeld, replayWitnesses, runPairwiseParallel, type PairWitness } from './pairwise';
import { compactWitnesses, expandWitnesses, readWitnesses, storeText, WITNESS_FILE, writeStore, type StoredFile } from './witness-store';
import { buildMatrix, coverageInput, digestRecord, emitMatrix, layerVerdict, layerVerdictText, matrixMarkdown, storedMatrixInput, type InteractionMatrix, type MatrixDigestFile, type MatrixInput } from './matrix';
import { FAULTS, FAULT_CASES_FILE, faultsCommand, readPairWitnesses, runFaultSuite, storedCases, type FaultSet } from './faults';
import { STATUS_WITNESSES_FILE, composeStatusWitnesses, statusWitnessesText } from './status-witness';
import { CONTRACT_MODES, DEFAULT_CONTRACT_FILE, TREE_CONTRACT_FILE, contractText, differingKeys, modeContract, type ModeContract } from './mode-contract';
import { pairUniverse } from './factors';
import { validPairs } from './exclusions';

export interface CliArgs {
  command: string;
  seed: number;
  plies?: number;
  out?: string;
  engine: string;
  lab: boolean;
  /** The values of `EXTRA_FLAGS`: flags that one command reads (`--name value`). */
  extra: Record<string, string>;
}

/** Flags beyond the common ones, each with a value. A command that reads a new flag adds it here; any other flag is INVALID_INPUT. */
export const EXTRA_FLAGS = new Set(['full-every', 'search-every', 'witnesses', 'only', 'suite', 'mutant', 'emit-dir']);
/** Flags with no value (`--name`), read by one command; parseArgs stores them as 'true' in `extra`. */
export const BOOL_FLAGS = new Set(['check', 'update-digest', 'fresh', 'store', 'list']);

export class InputError extends Error {}

const DEFAULT_SEED = 20261206;

function int(flag: string, raw: string | undefined, max: number): number {
  if (raw === undefined || !/^\d+$/.test(raw) || Number(raw) > max) throw new InputError(`${flag} wants an integer from 0 to ${max}`);
  return Number(raw);
}

export function parseArgs(argv: readonly string[]): CliArgs {
  const [command, ...rest] = argv;
  if (!command || command.startsWith('--')) throw new InputError(`a command first: ${Object.keys(COMMANDS).join(', ')}`);
  const out: CliArgs = { command, seed: DEFAULT_SEED, engine: W, lab: false, extra: {} };
  for (let i = 0; i < rest.length; i++) {
    const flag = rest[i];
    const value = (): string => { const v = rest[++i]; if (v === undefined || v.startsWith('--')) throw new InputError(`${flag} wants a value`); return v; };
    if (flag === '--seed') out.seed = int(flag, value(), 0xffffffff);
    else if (flag === '--plies') out.plies = int(flag, value(), 10_000_000);
    else if (flag === '--out') out.out = resolve(value());
    else if (flag === '--engine') out.engine = resolve(value());
    else if (flag === '--lab') out.lab = true;
    else if (flag.startsWith('--') && EXTRA_FLAGS.has(flag.slice(2))) out.extra[flag.slice(2)] = value();
    else if (flag.startsWith('--') && BOOL_FLAGS.has(flag.slice(2))) out.extra[flag.slice(2)] = 'true';
    else throw new InputError(`unknown argument ${flag}`);
  }
  return out;
}

/** One command: it loads what it needs, writes its report and returns its verdict. */
export type Command = (args: CliArgs) => Promise<Verdict>;

/**
 * The known-finding classifier of a walk (SPEC 10 decision 7). A product walk has no known finding:
 * every violation there is FAIL. A lab walk counts a violation as KNOWN only in a game with lab keys,
 * and only for a finding whose scope is lab.
 */
export function walkClassifier(lab: boolean): (v: Violation, labKeys: readonly string[]) => string | null {
  if (!lab) return () => null;
  return (v, labKeys) => {
    if (!labKeys.length) return null;
    const id = isKnown(v);
    return id && FINDINGS.find(f => f.id === id)?.scope.lab ? id : null;
  };
}

/** The folder of emitted regression tests: --emit-dir, else OUT/emitted. */
const emitDir = (args: CliArgs): string => resolve(args.extra['emit-dir'] ?? `${OUT}/emitted`);

/** The clean engine of the repository (a bundle of its own): it confirms KNOWN and each emitted case. */
let cleanBundle: Api | null = null;
async function cleanEngine(): Promise<Api> {
  if (!cleanBundle) { cleanBundle = (await loadEngine(W)).api; useCleanEngine(cleanBundle); }
  return cleanBundle;
}

/** Shrink, confirm and emit the FAIL violations of one run; print each emitted path and its command. */
async function emitOnFail(api: Api, violations: readonly Violation[], dir: string, source: string): Promise<EmittedFailure[]> {
  if (!violations.length) return [];
  const list = emitFailures(api, await cleanEngine(), violations, { dir, source });
  console.log(emittedLines(list).join('\n'));
  return list;
}

async function walkCommand(args: CliArgs): Promise<Verdict> {
  const plies = args.plies ?? 20_000;
  const fullEvery = args.extra['full-every'] !== undefined ? int('--full-every', args.extra['full-every'], 1_000_000) : 4;
  const searchEvery = args.extra['search-every'] !== undefined ? int('--search-every', args.extra['search-every'], 1_000_000) : undefined;
  if (searchEvery === 0) throw new InputError('--search-every wants an integer from 1');
  // --mutant <fault id>: the engine with that planted fault's mutation, in memory (faults.ts FAULTS).
  const mutantId = args.extra.mutant;
  const fault = mutantId === undefined ? undefined : FAULTS.find(f => f.id === mutantId);
  if (mutantId !== undefined && !fault) throw new InputError(`--mutant: no planted fault ${mutantId}; the ids: ${FAULTS.map(f => f.id).join(', ')}`);
  await cleanEngine();
  const { api, identity } = await loadEngine(args.engine, fault ? { mutations: [fault.mutation] } : {});
  const r = walk(api, { seed: args.seed, plies, lab: args.lab, fullEvery, ...(searchEvery ? { searchEvery } : {}), classify: walkClassifier(args.lab) });
  const { verdict, floors } = walkVerdict(r, args.lab);
  const source = `cli.ts walk${args.lab ? ' --lab' : ''} --seed ${args.seed} --plies ${plies}${fault ? ` --mutant ${fault.id}` : ''}`;
  const emitted = await emitOnFail(api, r.violations, emitDir(args), source);
  const report = makeReport('walk', identity, { seed: args.seed, plies, lab: args.lab, fullEvery, searchEvery: searchEvery ?? 'default', mutant: fault?.id ?? null, rules: args.lab ? 'product patch of each mode plus lab variations' : 'product patch of each mode' },
    r.tally, {
      plies: r.plies, games: r.games, fullPlies: r.fullPlies, seconds: Number(r.seconds.toFixed(2)), pliesPerSecond: r.pliesPerSecond, counters: r.counters, floors,
      known: r.known, knownSamples: r.knownSamples, fail: r.unknown, violations: r.violations, emitted, ...(r.error ? { error: r.error } : {}),
    }, verdict, r.knownByInvariant);
  const file = args.out ?? `${OUT}/walk-${args.seed}${args.lab ? '-lab' : ''}${fault ? `-${fault.id}` : ''}.json`;
  writeReport(file, report);
  const floorText = !floors.applied ? 'floors: not applied (a short run: INCOMPLETE unless a FAIL)' : floors.missing.length ? `floors missed: ${floors.missing.map(m => `${m.counter} ${m.observed} < ${m.floor}`).join(', ')}` : 'floors: all met';
  console.log(summary(report, [`plies ${r.plies} in ${r.games} games, ${r.seconds.toFixed(1)} s, ${r.pliesPerSecond} plies/s, full checks on ${r.fullPlies} plies`, floorText, ...(r.error ? [`error: ${r.error}`] : []), `report ${file}`], r.known));
  return verdict;
}

/** The bar of the pairwise run (SPEC 3.4): covered / valid at least this, and the wall time under `PAIRWISE_SECONDS`. */
export const PAIRWISE_BAR = 0.95;
export const PAIRWISE_SECONDS = 60;

/**
 * pairwise: the coverage-guided pair composer over worker threads. PASS when covered / valid >= 95%,
 * no FAIL violation and the wall time (bundle load included) under 60 s. Writes coverage.json and,
 * beside it, coverage.md. Prints the 40 pairs with the most CPU time. With --store it also writes
 * the compact witness store (witness-store.ts, `WITNESS_FILE`).
 */
async function pairwiseCommand(args: CliArgs): Promise<Verdict> {
  await cleanEngine();
  const t0 = performance.now();
  const { api, identity } = await loadEngine(args.engine);
  const r = await runPairwiseParallel(api, { seed: args.seed, checkout: args.engine });
  const wall = (performance.now() - t0) / 1000;
  r.seconds = wall;
  const failN = Object.values(r.fail).reduce((a, b) => a + b, 0), knownN = Object.values(r.known).reduce((a, b) => a + b, 0);
  const verdict: Verdict = failN === 0 && !r.refuted.length && r.coverage >= PAIRWISE_BAR && wall < PAIRWISE_SECONDS ? 'PASS' : 'FAIL';
  const report = makeReport('pairwise', identity, { seed: args.seed, bar: PAIRWISE_BAR, seconds: PAIRWISE_SECONDS, threads: r.time.threads, barSet: 'frozen' },
    r.tally, {
      seconds: Number(wall.toFixed(2)), time: r.time, counts: r.counts,
      coverage: Number(r.coverage.toFixed(4)), productCoverage: Number(r.productCoverage.toFixed(4)),
      amended: { counts: r.amended.counts, coverage: Number(r.amended.coverage.toFixed(4)), productCoverage: Number(r.amended.productCoverage.toFixed(4)) },
      refuted: r.refuted,
      byClass: r.byClass, byKinds: r.byKinds, byClause: r.byClause, deal: r.deal, plies: r.plies, setups: r.setups,
      fail: r.fail, known: r.known, violations: r.violations, uncovered: r.uncovered, witnesses: r.witnesses,
    }, verdict, r.knownByInvariant);
  const file = args.out ?? `${OUT}/coverage.json`;
  writeReport(file, report);
  writeFileSync(file.replace(/\.json$/, '') + '.md', coverageMarkdown(r, identity, verdict));
  const c = r.counts.all, a = r.amended.counts.all;
  const top = [...r.pairTimes].sort((a, b) => b.cpu - a.cpu || (a.pair < b.pair ? -1 : 1)).slice(0, 40);
  console.log('CPU seconds per pair, top 40 (pair, cpu s, plies, setups, tier):');
  for (const t of top) console.log(`  ${t.pair} ${t.cpu.toFixed(3)} ${t.plies} ${t.setups} ${t.tier ?? 'uncovered'}`);
  const stored = args.extra.store ? writeStore(compactWitnesses(r.witnesses, { seed: args.seed, valid: c.valid })) : 0;
  await emitOnFail(api, r.violations.filter(v => !v.finding), emitDir(args), `cli.ts pairwise --seed ${args.seed}`);
  console.log(summary(report, [
    `frozen valid set: covered ${c.covered} of ${c.valid} (${(100 * r.coverage).toFixed(1)}%), no lab rule key ${c.productOnly} (${(100 * r.productCoverage).toFixed(1)}%)`,
    `amended valid set: covered ${a.covered} of ${a.valid} (${(100 * r.amended.coverage).toFixed(1)}%), no lab rule key ${a.productOnly} (${(100 * r.amended.productCoverage).toFixed(1)}%); witnesses that refute an amended rule: ${r.refuted.length}`,
    `clause split (all witnesses): ${Object.entries(r.byClause.all).map(([k, n]) => `${k} ${n}`).join(', ')}`,
    `search CPU ${(r.time.cpu ?? 0).toFixed(1)} s`,
    ...(stored ? [`store ${WITNESS_FILE} (${stored} bytes)`] : []),
    `wall ${wall.toFixed(1)} s on ${r.time.threads} threads, ${r.plies} plies in ${r.setups} scenarios, FAIL ${failN}, KNOWN ${knownN}, uncovered ${r.uncovered.length}`,
    `report ${file}`,
  ], r.known));
  return verdict;
}

/**
 * replay: the matrix replay oracle (decision 9b). Replays every witness of the store (`WITNESS_FILE`)
 * or of --witnesses (a coverage report or a store file) on an engine. PASS when no witness mismatches
 * and no violation is FAIL.
 */
async function replayCommand(args: CliArgs): Promise<Verdict> {
  const from = args.extra.witnesses ?? WITNESS_FILE;
  let witnesses: PairWitness[];
  let count: number | undefined;
  try {
    const raw = JSON.parse(readFileSync(resolve(from), 'utf8')) as { result?: { witnesses?: PairWitness[] } } & Partial<StoredFile>;
    if (Array.isArray(raw.result?.witnesses)) witnesses = raw.result.witnesses;
    else if (Array.isArray(raw.witnesses) && Array.isArray(raw.rules)) { witnesses = expandWitnesses(raw as StoredFile); count = typeof raw.count === 'number' ? raw.count : undefined; }
    else throw new Error('no result.witnesses and not a witness store');
  } catch (e) {
    throw new InputError(`--witnesses ${from}: ${e instanceof Error ? e.message : String(e)}`);
  }
  await cleanEngine();
  const { api, identity } = await loadEngine(args.engine);
  const t0 = performance.now();
  const r = replayWitnesses(api, witnesses, { count });
  const failing = r.violations.filter(v => !v.finding);
  const verdict: Verdict = r.mismatches.length || failing.length ? 'FAIL' : 'PASS';
  const report = makeReport('replay', identity, { witnesses: resolve(from) }, r.tally, {
    seconds: Number(((performance.now() - t0) / 1000).toFixed(2)), witnesses: r.witnesses, mismatches: r.mismatches, violations: r.violations,
  }, verdict);
  const file = args.out ?? `${OUT}/replay.json`;
  writeReport(file, report);
  console.log(summary(report, [`witnesses ${r.witnesses}, mismatches ${r.mismatches.length}, violations ${r.violations.length} (FAIL ${failing.length})`, `report ${file}`]));
  return verdict;
}

/** The stored digest of the matrix content: matrix.test.ts and `matrix --check` compare a fresh emission with it. */
export const MATRIX_DIGEST_FILE = resolve(W, 'tools/rules-matrix/interaction-matrix.digest.json');

/**
 * matrix: the executable interaction matrix (SPEC 8). It builds the matrix on the engine from the
 * stored witnesses (matrix.ts `storedMatrixInput`), from --witnesses <coverage.json>, or with --fresh
 * from a fresh pairwise run at --seed. It writes
 * interaction-matrix.json and .md to the folder --out (default OUT) and prints the counts.
 * --check writes nothing and exits 1 when the content digest differs from the stored digest file.
 * --update-digest also writes that file. One layer rule for both (and the `all` bar): an item contradiction or an
 * executed code digit outside the stated layers that is not on matrix.ts ACCEPTED_LAYER_EXCEPTIONS fails.
 */
async function matrixCommand(args: CliArgs): Promise<Verdict> {
  const t0 = performance.now();
  const { api, identity } = await loadEngine(args.engine);
  let m: InteractionMatrix;
  const from = args.extra.witnesses;
  if (from) {
    let input: MatrixInput;
    try {
      input = coverageInput(resolve(from));
    } catch (e) {
      throw new InputError(`--witnesses ${from}: ${e instanceof Error ? e.message : String(e)}`);
    }
    m = buildMatrix(api, identity, input, args.engine);
  } else if (args.extra.fresh) m = (await emitMatrix(api, identity, { seed: args.seed, checkout: args.engine })).matrix;
  else m = buildMatrix(api, identity, storedMatrixInput(), args.engine);
  const wall = ((performance.now() - t0) / 1000).toFixed(1);
  const p = m.counts.pairs.all, s = m.counts.statusCells, t = m.counts.triples, layers = layerVerdict(m);
  const lines = [
    `pairs: covered ${p.covered}, excluded ${p.excluded} (amended ${p.amended}), uncovered ${p.uncovered} (valid ${p.valid}, raw ${p.raw}); product only ${p.productOnly}`,
    `status cells: sets ${s.sets}, reads ${s.reads}, blocked ${s.blocked}, none ${s.none}`,
    `triples: ${t.universe}, valid ${t.valid}, pairwise-covered ${t.pairwiseCovered}, witnessed directly ${t.direct}`,
    `layer contradictions: ${m.counts.items.contradictions}; code digits outside the stated layers ${m.pairContradictions.length}; sha256 ${m.sha256}; wall ${wall} s`,
    layerVerdictText(layers),
    `evidence (executed/anchored): pair cells ${m.counts.evidence.pairCells.executed}/${m.counts.evidence.pairCells.anchored}, status cells ${m.counts.evidence.statusCells.executed}/${m.counts.evidence.statusCells.anchored}, layer digits ${m.counts.evidence.layerDigits.all.executed}/${m.counts.evidence.layerDigits.all.anchored}`,
  ];
  if (args.extra.check) {
    let stored: MatrixDigestFile;
    try { stored = JSON.parse(readFileSync(MATRIX_DIGEST_FILE, 'utf8')) as MatrixDigestFile; } catch (e) { throw new InputError(`${MATRIX_DIGEST_FILE}: ${e instanceof Error ? e.message : String(e)}`); }
    const same = stored.sha256 === m.sha256;
    const pass = same && layers.pass;
    console.log([`matrix --check: ${pass ? 'PASS' : 'FAIL'} (digest ${same ? 'equal' : 'differs'}: stored ${stored.sha256.slice(0, 16)}, fresh ${m.sha256.slice(0, 16)})`, ...lines,
      ...(same ? [] : ['stale digest? run: node_modules/.bin/tsx tools/rules-matrix/cli.ts matrix --update-digest'])].join('\n'));
    return pass ? 'PASS' : 'FAIL';
  }
  const dir = args.out ?? OUT;
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/interaction-matrix.json`, `${JSON.stringify(m, null, 1)}\n`);
  writeFileSync(`${dir}/interaction-matrix.md`, matrixMarkdown(m));
  if (args.extra['update-digest']) writeFileSync(MATRIX_DIGEST_FILE, `${JSON.stringify(digestRecord(m), null, 1)}\n`);
  const verdict: Verdict = layers.pass ? 'PASS' : 'FAIL';
  console.log([`matrix: ${verdict}`, ...lines, `wrote ${dir}/interaction-matrix.json and .md${args.extra['update-digest'] ? ` and ${MATRIX_DIGEST_FILE}` : ''}`].join('\n'));
  return verdict;
}

/** The keys where a fresh mode contract differs from the stored file (per mode: the base patch, the slots and the resolved probe rules; plus the digests). */
export function contractDrift(file = DEFAULT_CONTRACT_FILE): { keys: string[]; same: boolean; digest: string } {
  const fresh = modeContract();
  let stored: ModeContract | null = null;
  let text = '';
  try { text = readFileSync(file, 'utf8'); stored = JSON.parse(text) as ModeContract; } catch { /* a missing file drifts on every key */ }
  const keys: string[] = [];
  for (const mode of CONTRACT_MODES) {
    const a = stored?.modes?.[mode], b = fresh.modes[mode];
    if (!a) { keys.push(`${mode}: missing`); continue; }
    for (const k of differingKeys(a.base, b.base)) keys.push(`${mode}.base.${k}`);
    for (const k of differingKeys(a.probe as unknown as Record<string, unknown>, b.probe as unknown as Record<string, unknown>)) keys.push(`${mode}.probe.${k}`);
    for (const slot of ['kings', 'hands'] as const) if (JSON.stringify(a[slot]) !== JSON.stringify(b[slot])) keys.push(`${mode}.${slot}`);
  }
  for (const k of ['defaultRules', 'powersBalanced'] as const) if (stored?.digests?.[k] !== fresh.digests[k]) keys.push(`digests.${k}`);
  return { keys, same: text === contractText(fresh), digest: fresh.digest };
}

/** The two copies of the emitted contract: the one in OUT that the outside harnesses read, and the one in this tree that the test reads. */
export const CONTRACT_FILES: readonly string[] = [DEFAULT_CONTRACT_FILE, TREE_CONTRACT_FILE];

/** The drift of both copies: each key is prefixed with the copy (`out` or `tree`). */
export function contractDriftBoth(): { keys: string[]; same: boolean; digest: string } {
  const [out, tree] = CONTRACT_FILES.map(f => contractDrift(f));
  return { keys: [...out.keys.map(k => `out:${k}`), ...tree.keys.map(k => `tree:${k}`)], same: out.same && tree.same, digest: out.digest };
}

/** contract: the drift keys of both stored copies against a fresh contract; --check writes nothing. Without --check it writes both copies. */
async function contractCommand(args: CliArgs): Promise<Verdict> {
  const d = contractDriftBoth();
  if (!args.extra.check) {
    for (const f of CONTRACT_FILES) writeFileSync(f, contractText());
    console.log(`contract: wrote ${CONTRACT_FILES.join(' and ')} (digest ${d.digest}); drift before the write: ${d.keys.length ? d.keys.join(', ') : 'none'}`);
    return 'PASS';
  }
  console.log(`contract --check: ${d.keys.length || !d.same ? 'FAIL' : 'PASS'}; drift keys ${d.keys.length ? d.keys.join(', ') : 'none'}; both copies ${d.same ? 'equal' : 'do not both equal'} a fresh emission`);
  return d.keys.length || !d.same ? 'FAIL' : 'PASS';
}

/**
 * One row of the `all` table: what it measures, the value, the bar, and whether it holds. A row with
 * `gate: false` is information: it does not count in the verdict, and its `holds` is true.
 */
export interface Bar { name: string; value: string; bar: string; holds: boolean; gate: boolean }

/** A stored JSON file and a fresh build of it, compared as text with the `engine` stamp left out of both. */
function sameButStamp(storedText: string, freshText: string): boolean {
  const strip = (text: string): string => { const o = JSON.parse(text) as Record<string, unknown>; delete o.engine; return JSON.stringify(o); };
  return strip(storedText) === strip(freshText);
}

/** The `all` table as Markdown (OUT/all.md). */
export function allMarkdown(r: { verdict: Verdict; seconds: number; seed: number; engine: { commit: string; dirty: boolean; sourceDigest: string }; createdAt: string; bars: readonly Bar[] }): string {
  const cell = (s: string) => s.replace(/\|/g, '\\|');
  return [
    '# `cli.ts all`',
    '',
    `Verdict: ${r.verdict}. Seed ${r.seed}. ${r.seconds} s. Engine ${r.engine.commit.slice(0, 9)}${r.engine.dirty ? ' (dirty)' : ''}, source digest ${r.engine.sourceDigest.slice(0, 12)}. Written ${r.createdAt}.`,
    '',
    'A row marked "info" is information only and does not count in the verdict.',
    '',
    '| Row | Value | Bar | Result |',
    '|---|---|---|---|',
    ...r.bars.map(b => `| ${cell(b.name)} | ${cell(b.value)} | ${cell(b.bar)} | ${b.gate ? (b.holds ? 'HOLDS' : 'FAILS') : 'info'} |`),
    '',
    'Scope notes:',
    '',
    '- The frozen valid set is the bar of record (SPEC 3.5). The amended set and the first-run denominator stand beside it (SPEC 12 note 4, SPEC 13 note 3). `all` fails while the frozen bar fails, by design.',
    '- The clause row counts pairs whose strongest witness is `same-move` or `intercept-changes` (SPEC 13 note 2), over the frozen valid set. The clause tag makes no pair covered or uncovered.',
    "- The contract file row compares the two emitted copies with a fresh emission from gameConfig('play'). It proves no site agreement by itself. The contract rows run the product paths of contract-rows.ts in place; the play rows are the reference, equal by construction, and count apart. saved.ts rulesOf (a second reference row), the text pins and the match builds run in mode-contract.test.ts only.",
    '- Harness drift outside this tree (runs/week2-rc-vs-main) is a manual run of OUT/harness-drift.ts. `all` does not run it.',
    '- The holdout fault set is outside `all`: SPEC 12 note 8 allows one run, and it is done.',
    '- The stored status witnesses and fault cases are rebuilt here and compared with the stored files as text, with the engine stamp left out.',
    '',
  ].join('\n');
}

/**
 * all: the contract check and contract rows, the product walk, the lab walk, a fresh pair search
 * (compared with the store), the replay of the store, `matrix --check`, the planted fault suite and a
 * fresh build of the stored fault cases and status witnesses, on the clean engine of this checkout. It
 * prints one table and writes OUT/all.json and OUT/all.md (or --out and its .md). PASS only when every
 * gated row holds. It writes no stored file: the store, the matrix digest, the status witnesses and
 * the fault cases stay as they are. The holdout set is not part of it (SPEC 12 note 8).
 */
async function allCommand(args: CliArgs): Promise<Verdict> {
  const t0 = performance.now();
  const bars: Bar[] = [];
  const steps: Record<string, unknown> = {};
  const bar = (name: string, value: string, want: string, holds: boolean) => bars.push({ name, value, bar: want, holds, gate: true });
  const info = (name: string, value: string, note: string) => bars.push({ name, value, bar: note, holds: true, gate: false });
  const sec = (t: number) => Number(((performance.now() - t) / 1000).toFixed(1));
  const pct = (x: number) => `${(100 * x).toFixed(1)}%`;

  let t = performance.now();
  const drift = contractDriftBoth();
  steps.contract = { ...drift, files: CONTRACT_FILES, seconds: sec(t) };
  bar("mode contract file vs gameConfig('play') drift keys", `${drift.keys.length ? drift.keys.join(', ') : '0'}; both copies ${drift.same ? 'equal' : 'do not both equal'} a fresh emission`, '0, both copies equal a fresh emission', !drift.keys.length && drift.same);
  t = performance.now();
  const { contractRows } = await import('./contract-rows');
  const rows = contractRows();
  const measuredKeys = Object.values(rows.measured.bySurface).reduce((a, s) => a + s.keys.length, 0);
  steps.contractRows = { ...rows, seconds: sec(t) };
  bar('mode contract rows, measured', `${rows.measured.rows} rows, differing keys ${measuredKeys} (${Object.entries(rows.measured.bySurface).map(([s, v]) => `${s} ${v.rows}/${v.keys.length}`).join(', ')})`, 'differing keys 0', measuredKeys === 0);
  info('mode contract rows, reference', `${rows.reference.rows} rows, differing keys ${rows.reference.keys.length}`, "gameConfig('play').rules: the contract source, equal by construction (not a measurement)");

  await cleanEngine();
  const { api, identity } = await loadEngine(args.engine);
  for (const lab of [false, true]) {
    t = performance.now();
    const plies = args.plies ?? 20_000;
    const r = walk(api, { seed: args.seed, plies, lab, fullEvery: 4, classify: walkClassifier(lab) });
    const failN = Object.values(r.unknown).reduce((a, b) => a + b, 0), knownN = Object.values(r.known).reduce((a, b) => a + b, 0);
    const { verdict: v, floors } = walkVerdict(r, lab);
    const emitted = await emitOnFail(api, r.violations, emitDir(args), `cli.ts all, ${lab ? 'lab' : 'product'} walk, seed ${args.seed}`);
    steps[lab ? 'labWalk' : 'productWalk'] = { verdict: v, plies: r.plies, games: r.games, pliesPerSecond: r.pliesPerSecond, fail: r.unknown, known: r.known, floors, emitted, seconds: sec(t), ...(r.error ? { error: r.error } : {}) };
    const knownText = knownN ? ` (${Object.entries(r.known).map(([k, n]) => `${k} ${n}`).join(', ')})` : '';
    bar(`${lab ? 'lab' : 'product'} walk`, `${v}: ${r.plies} plies, FAIL ${failN}, KNOWN ${knownN}${knownText}, floors ${floors.missing.length ? `missed ${floors.missing.map(m => m.counter).join(', ')}` : floors.applied ? 'met' : 'not applied'}, ${r.pliesPerSecond} plies/s`, `${plies} plies, FAIL 0${lab ? '' : ', KNOWN 0'}, floors met`, v === 'PASS' && (lab || knownN === 0));
  }

  t = performance.now();
  const p = await runPairwiseParallel(api, { seed: args.seed, checkout: args.engine });
  const wall = sec(t);
  const storedText = readFileSync(WITNESS_FILE, 'utf8');
  const freshText = storeText(compactWitnesses(p.witnesses, { seed: args.seed, valid: p.counts.all.valid }));
  const failN = Object.values(p.fail).reduce((a, b) => a + b, 0);
  await emitOnFail(api, p.violations.filter(v => !v.finding), emitDir(args), `cli.ts all, pair search, seed ${args.seed}`);
  const frozenValid = new Set(validPairs(pairUniverse(api), 'frozen').map(x => x.id));
  const strong = p.witnesses.filter(w => frozenValid.has(w.pair) && (w.clause === 'same-move' || w.clause === 'intercept-changes'));
  const byClause: Record<string, number> = {};
  for (const w of p.witnesses) if (frozenValid.has(w.pair)) byClause[w.clause ?? 'untagged'] = (byClause[w.clause ?? 'untagged'] ?? 0) + 1;
  const first = firstRunHeld(p.witnesses);
  steps.pairwise = {
    wall, threads: p.time.threads, cpu: p.time.cpu, plies: p.plies, setups: p.setups, fail: p.fail, known: p.known, refuted: p.refuted,
    frozen: { ...p.counts.all, coverage: p.coverage, productCoverage: p.productCoverage }, amended: { ...p.amended.counts.all, coverage: p.amended.coverage, productCoverage: p.amended.productCoverage },
    firstRun: { valid: FIRST_RUN_VALID, held: first.held, returnedPairs: first.returned.size }, clauseFrozen: { strong: strong.length, valid: frozenValid.size, byClause },
    storeEqual: freshText === storedText, uncovered: p.uncovered.map(u => u.pair),
  };
  bar('pair coverage, frozen valid set (bar of record, SPEC 3.5)', `${p.counts.all.covered} of ${p.counts.all.valid} (${pct(p.coverage)}); no lab rule key ${p.counts.all.productOnly} (${pct(p.productCoverage)})`, `>= ${PAIRWISE_BAR * 100}%`, p.coverage >= PAIRWISE_BAR);
  bar('pair coverage, amended valid set (beside the bar of record, SPEC 12 note 4)', `${p.amended.counts.all.covered} of ${p.amended.counts.all.valid} (${pct(p.amended.coverage)}); no lab rule key ${p.amended.counts.all.productOnly} (${pct(p.amended.productCoverage)})`, `>= ${PAIRWISE_BAR * 100}%`, p.amended.coverage >= PAIRWISE_BAR);
  info('pair coverage, first-run denominator', `${first.held} of ${FIRST_RUN_VALID} (${pct(first.held / FIRST_RUN_VALID)}), pairs the first run held; the ${first.returned.size} pairs the sweep gave back add ${p.witnesses.length - first.held}`, 'SPEC 13 note 3: the first-run denominator beside the current one');
  info('pairs whose strongest witness is same-move or intercept-changes', `${strong.length} of ${frozenValid.size} frozen valid (${pct(strong.length / frozenValid.size)}); by clause ${Object.entries(byClause).map(([k, n]) => `${k} ${n}`).join(', ')}`, 'SPEC 13 note 2: the clause split beside the coverage');
  bar('pair search wall time', `${wall} s on ${p.time.threads} threads (search CPU ${p.time.cpu} s)`, `< ${PAIRWISE_SECONDS} s`, wall < PAIRWISE_SECONDS);
  bar('pair search: FAIL, refuted amended rules, store bytes', `FAIL ${failN}, KNOWN ${Object.values(p.known).reduce((a, b) => a + b, 0)}, refuted ${p.refuted.length}, store ${freshText === storedText ? 'equal' : 'differs'}`, 'FAIL 0, refuted 0, equal', !failN && !p.refuted.length && freshText === storedText);

  t = performance.now();
  const stored = readWitnesses();
  const rp = replayWitnesses(api, stored);
  const rpFail = rp.violations.filter(v => !v.finding).length;
  steps.replay = { witnesses: rp.witnesses, mismatches: rp.mismatches, fail: rpFail, known: rp.violations.length - rpFail, seconds: sec(t) };
  bar('replay of the store', `${rp.witnesses} witnesses, mismatches ${rp.mismatches.length}, FAIL ${rpFail}, KNOWN ${rp.violations.length - rpFail}`, 'mismatches 0, FAIL 0', !rp.mismatches.length && !rpFail);

  t = performance.now();
  const m = buildMatrix(api, identity, storedMatrixInput(), args.engine);
  const storedDigest = (JSON.parse(readFileSync(MATRIX_DIGEST_FILE, 'utf8')) as MatrixDigestFile).sha256;
  const layers = layerVerdict(m);
  steps.matrix = { sha256: m.sha256, stored: storedDigest, contradictions: m.counts.items.contradictions, codeDigitsOutside: m.pairContradictions.length, layerExceptions: { open: layers.open, accepted: layers.accepted.length }, seconds: sec(t) };
  bar('matrix --check', `digest ${m.sha256 === storedDigest ? 'equal' : 'differs'}; ${layerVerdictText(layers)}`, 'digest equal, open layer exceptions 0', m.sha256 === storedDigest && layers.pass);

  t = performance.now();
  const f = await runFaultSuite({ stopEarly: false, emitDir: null });
  const byOracle: Record<string, number> = {};
  for (const r of f.faults) if (r.caught) byOracle[r.oracle.kind] = (byOracle[r.oracle.kind] ?? 0) + 1;
  steps.faults = { ok: f.ok, totals: f.totals, clean: f.clean.verdict, escaped: f.faults.filter(r => !r.caught).map(r => r.id), byOracle, seconds: sec(t) };
  const list = (o: Record<string, number>) => Object.entries(o).map(([k, n]) => `${k} ${n}`).join(', ');
  bar('planted fault catch rate', `${f.totals.caught} of ${f.totals.faults} (1-move ${f.totals.shrunkToOneMove}, confirmed ${f.totals.confirmed}); clean run ${f.clean.verdict}; by oracle ${list(byOracle)}; by oracle class ${list(f.totals.byClass)}; ${f.totals.seconds} s on ${f.totals.threads} threads`, 'all caught, shrunk and confirmed; clean PASS', f.ok);

  // A fresh build of the stored fault cases and status witnesses, compared with the stored files without the engine stamp (unification F6 b).
  t = performance.now();
  const casesSame = sameButStamp(readFileSync(FAULT_CASES_FILE, 'utf8'), `${JSON.stringify(storedCases(f), null, 1)}\n`);
  const composed = composeStatusWitnesses(api, (await readPairWitnesses(api)).witnesses);
  const statusSame = sameButStamp(readFileSync(STATUS_WITNESSES_FILE, 'utf8'), statusWitnessesText(composed, { sourceDigest: identity.sourceDigest }));
  steps.storedFiles = { faultCasesSame: casesSame, statusWitnessesSame: statusSame, statusCells: { covered: composed.covered, cells: composed.cells, rows: composed.witnesses.length }, seconds: sec(t) };
  bar('stored fault cases and status witnesses vs a fresh build (no stamp)', `fault-cases.json ${casesSame ? 'equal' : 'differs'}, status-witnesses.json ${statusSame ? 'equal' : 'differs'} (fresh: ${composed.covered} of ${composed.cells} cells, ${composed.witnesses.length} rows)`, 'both equal (stale: cli.ts faults; status-witness.ts)', casesSame && statusSame);

  const verdict: Verdict = bars.every(b => !b.gate || b.holds) ? 'PASS' : 'FAIL';
  const file = args.out ?? `${OUT}/all.json`;
  mkdirSync(dirname(file), { recursive: true });
  const createdAt = new Date().toISOString(), seconds = sec(t0);
  writeFileSync(file, `${JSON.stringify({ schemaVersion: 2, command: 'all', createdAt, engine: identity, seed: args.seed, seconds, verdict, bars, steps }, null, 1)}\n`);
  writeFileSync(file.replace(/\.json$/, '') + '.md', allMarkdown({ verdict, seconds, seed: args.seed, engine: identity, createdAt, bars }));
  const w = [Math.max(...bars.map(b => b.name.length)), Math.max(...bars.map(b => b.value.length))];
  console.log([
    `all: ${verdict} (${seconds} s)`,
    ...bars.map(b => `${!b.gate ? 'INFO ' : b.holds ? 'HOLDS' : 'FAILS'}  ${b.name.padEnd(w[0])}  ${b.value.padEnd(w[1])}  bar: ${b.bar}`),
    `report ${file} and .md`,
  ].join('\n'));
  return verdict;
}

/**
 * The second measurement (SPEC 14): replay the three causal stores with `causalVerdict` (real hook
 * switches and switch limits) and check each row's line against its clean digest and the invariants
 * (causal-store.ts). Line 1 is the 14.1 result line; proven-empty comes from the reviewed claim groups
 * (causal-claims.json). Three disclosed sub-counts of the covered rows follow (causal-store.ts
 * `causalSubCounts`); they change no bucket. Writes a JSON report only when --out is given. Not part of `all`.
 */
async function causalCommand(args: CliArgs): Promise<Verdict> {
  const t0 = performance.now();
  await cleanEngine();
  const { api, identity } = await loadEngine(args.engine);
  const { realHookOff } = await import('./causal');
  const cs = await import('./causal-store');
  const hookOff = await realHookOff();
  const rows = cs.loadCausalStores();
  const replayed = cs.replayCausal(api, hookOff, rows);
  const catches = cs.causalCatches(api, rows);
  const fams = Object.keys(cs.FAMILY_SIZE) as (keyof typeof cs.FAMILY_SIZE)[];
  const universe = Object.fromEntries(fams.map(f => [f, pairUniverse(api).filter(p => p.kind === f && !p.items.some(i => i.factor === 'hook' && i.id === 'nextToKing')).map(p => p.id)])) as Record<(typeof fams)[number], string[]>;
  const c = cs.causalCount(universe, rows, replayed, cs.readClaims());
  const sub = cs.causalSubCounts(replayed);
  const seconds = Number(((performance.now() - t0) / 1000).toFixed(2));
  const verdict: Verdict = c.notHeld.length || catches.length ? 'FAIL' : 'PASS';
  const list = (o: Record<string, number>) => Object.entries(o).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([k, v]) => `${k} ${v}`).join(', ');
  console.log([
    cs.resultLine(c),
    `per class: ${list(c.perClass)}`,
    `per family: ${fams.map(f => `${f} covered ${c.perFamily[f].covered} / proven-empty ${c.perFamily[f].provenEmpty} / unknown ${c.perFamily[f].unknown} of ${c.perFamily[f].size}`).join('; ')}`,
    `per tag (counting hits of covered rows): ${list(c.perTag)}`,
    `disclosed sub-counts of the covered rows (they change no bucket; a row may be in more than one):`,
    ...(Object.keys(cs.SUB_COUNT_RULES) as (keyof typeof cs.SUB_COUNT_RULES)[]).map(k => `  ${k} ${sub.lists[k].length} (${cs.SUB_COUNT_RULES[k]}): ${sub.lists[k].join(', ') || 'none'}`),
    `covered without these three: ${sub.without}`,
    `rows not held ${c.notHeld.length}${c.notHeld.length ? `: ${c.notHeld.slice(0, 5).map(r => `${r.pair} (${r.why})`).join('; ')}` : ''}; digest or invariant catches on this engine ${catches.length}${catches.length ? `: ${catches.slice(0, 5).map(r => `${r.pair} (${r.what})`).join('; ')}` : ''}`,
    `causal: ${verdict} (${seconds} s wall)`,
  ].join('\n'));
  if (args.out) {
    mkdirSync(dirname(args.out), { recursive: true });
    writeFileSync(args.out, `${JSON.stringify({ schemaVersion: 1, command: 'causal', createdAt: new Date().toISOString(), engine: identity, seconds, verdict, line1: cs.resultLine(c), count: c, subCounts: { rules: cs.SUB_COUNT_RULES, ...sub }, catches }, null, 1)}\n`);
    console.log(`report ${args.out}`);
  }
  return verdict;
}

/**
 * The dispatch table. Later stages add their commands here: matrix, pairwise, faults, replay,
 * contract and all (SPEC 11). Each entry is a `Command`.
 */
export const COMMANDS: Record<string, Command> = {
  walk: walkCommand,
  pairwise: pairwiseCommand,
  replay: replayCommand,
  matrix: matrixCommand,
  // faults [--suite planted|holdout] [--list] [--out file] [--only id] [--witnesses <file>]: the fault sets (faults.ts).
  faults: args => {
    const only = args.extra.only, set = (args.extra.suite ?? 'planted') as FaultSet;
    if (set !== 'planted' && set !== 'holdout') throw new InputError(`--suite wants planted or holdout, not ${set}`);
    if (only !== undefined && set === 'planted' && !FAULTS.some(f => f.id === only)) throw new InputError(`--only: no fault ${only}; the ids: ${FAULTS.map(f => f.id).join(', ')}`);
    return faultsCommand({ out: args.out, only, witnesses: args.extra.witnesses, set, list: !!args.extra.list });
  },
  contract: contractCommand,
  all: allCommand,
  // causal [--engine path] [--out file]: the second measurement's stores (causal-store.ts); not part of all.
  causal: causalCommand,
};

export async function main(argv: readonly string[]): Promise<number> {
  let args: CliArgs;
  try {
    args = parseArgs(argv);
    if (!(args.command in COMMANDS)) throw new InputError(`unknown command ${args.command}: ${Object.keys(COMMANDS).join(', ')}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return EXIT.INVALID_INPUT;
  }
  try {
    return EXIT[await COMMANDS[args.command](args)];
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return error instanceof InputError ? EXIT.INVALID_INPUT : EXIT.INCOMPLETE;
  }
}

const isMain = (): boolean => { try { return realpathSync(process.argv[1] ?? '') === realpathSync(resolve(W, 'tools/rules-matrix/cli.ts')); } catch { return false; } };
if (isMain()) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code; });
}
