/**
 * One entry for the rules matrix and fuzzer.
 *
 *   node_modules/.bin/tsx tools/rules-matrix/cli.ts <command> [--seed n] [--plies n] [--out file] [--engine path] [--lab]
 *   node_modules/.bin/tsx tools/rules-matrix/cli.ts pairwise [--seed n] [--out file] [--engine path]
 *   node_modules/.bin/tsx tools/rules-matrix/cli.ts replay --witnesses <coverage.json> [--engine path] [--out file]
 *   node_modules/.bin/tsx tools/rules-matrix/cli.ts faults [--out file] [--only id] [--witnesses <coverage.json>]
 *   node_modules/.bin/tsx tools/rules-matrix/cli.ts matrix [--seed n] [--witnesses <coverage.json>] [--out dir] [--engine path] [--check] [--update-digest]
 *
 * Exit codes: 0 PASS, 1 FAIL, 2 INVALID_INPUT, 3 INCOMPLETE. Each command writes one JSON report
 * (default folder: runs/tools/rules-matrix-and-fuzzer/) and prints a short summary.
 */
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { W, loadEngine } from './bundle';
import { FINDINGS, isKnown } from './findings';
import { OUT, classifiedVerdict, makeReport, summary, writeReport } from './report';
import { EXIT, type Verdict, type Violation } from './types';
import { walk } from './walk';
import { coverageMarkdown, replayWitnesses, runPairwiseParallel, type PairWitness } from './pairwise';
import { buildMatrix, digestRecord, emitMatrix, matrixMarkdown, type InteractionMatrix, type MatrixDigestFile, type MatrixInput } from './matrix';
import { FAULTS, faultsCommand } from './faults';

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
export const EXTRA_FLAGS = new Set(['full-every', 'search-every', 'witnesses', 'only']);
/** Flags with no value (`--name`), read by one command; parseArgs stores them as 'true' in `extra`. */
export const BOOL_FLAGS = new Set(['check', 'update-digest']);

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

async function walkCommand(args: CliArgs): Promise<Verdict> {
  const plies = args.plies ?? 20_000;
  const fullEvery = args.extra['full-every'] !== undefined ? int('--full-every', args.extra['full-every'], 1_000_000) : 4;
  const searchEvery = args.extra['search-every'] !== undefined ? int('--search-every', args.extra['search-every'], 1_000_000) : undefined;
  if (searchEvery === 0) throw new InputError('--search-every wants an integer from 1');
  const { api, identity } = await loadEngine(args.engine);
  const r = walk(api, { seed: args.seed, plies, lab: args.lab, fullEvery, ...(searchEvery ? { searchEvery } : {}), classify: walkClassifier(args.lab) });
  const verdict = classifiedVerdict(r.unknown, !r.error && r.plies >= plies);
  const report = makeReport('walk', identity, { seed: args.seed, plies, lab: args.lab, fullEvery, searchEvery: searchEvery ?? 'default', rules: args.lab ? 'product patch of each mode plus lab variations' : 'product patch of each mode' },
    r.tally, {
      plies: r.plies, games: r.games, fullPlies: r.fullPlies, seconds: Number(r.seconds.toFixed(2)), pliesPerSecond: r.pliesPerSecond, counters: r.counters,
      known: r.known, knownSamples: r.knownSamples, fail: r.unknown, violations: r.violations, ...(r.error ? { error: r.error } : {}),
    }, verdict, r.knownByInvariant);
  const file = args.out ?? `${OUT}/walk-${args.seed}${args.lab ? '-lab' : ''}.json`;
  writeReport(file, report);
  console.log(summary(report, [`plies ${r.plies} in ${r.games} games, ${r.seconds.toFixed(1)} s, ${r.pliesPerSecond} plies/s, full checks on ${r.fullPlies} plies`, ...(r.error ? [`error: ${r.error}`] : []), `report ${file}`], r.known));
  return verdict;
}

/** The bar of the pairwise run (SPEC 3.4): covered / valid at least this, and the wall time under `PAIRWISE_SECONDS`. */
export const PAIRWISE_BAR = 0.95;
export const PAIRWISE_SECONDS = 60;

/**
 * pairwise: the coverage-guided pair composer over worker threads. PASS when covered / valid >= 95%,
 * no FAIL violation and the wall time (bundle load included) under 60 s. Writes coverage.json and,
 * beside it, coverage.md.
 */
async function pairwiseCommand(args: CliArgs): Promise<Verdict> {
  const t0 = performance.now();
  const { api, identity } = await loadEngine(args.engine);
  const r = await runPairwiseParallel(api, { seed: args.seed, checkout: args.engine });
  const wall = (performance.now() - t0) / 1000;
  r.seconds = wall;
  const failN = Object.values(r.fail).reduce((a, b) => a + b, 0), knownN = Object.values(r.known).reduce((a, b) => a + b, 0);
  const verdict: Verdict = failN === 0 && r.coverage >= PAIRWISE_BAR && wall < PAIRWISE_SECONDS ? 'PASS' : 'FAIL';
  const clean = r.witnesses.filter(w => !w.flags.length).length;
  const report = makeReport('pairwise', identity, { seed: args.seed, bar: PAIRWISE_BAR, seconds: PAIRWISE_SECONDS, threads: r.time.threads },
    r.tally, {
      seconds: Number(wall.toFixed(2)), time: r.time, counts: r.counts,
      coverage: Number(r.coverage.toFixed(4)), productCoverage: Number(r.productCoverage.toFixed(4)), cleanCovered: clean,
      byClass: r.byClass, byKinds: r.byKinds, plies: r.plies, setups: r.setups,
      fail: r.fail, known: r.known, violations: r.violations, uncovered: r.uncovered, witnesses: r.witnesses,
    }, verdict, r.knownByInvariant);
  const file = args.out ?? `${OUT}/coverage.json`;
  writeReport(file, report);
  writeFileSync(file.replace(/\.json$/, '') + '.md', coverageMarkdown(r, identity, verdict));
  const c = r.counts.all;
  console.log(summary(report, [
    `covered ${c.covered} of ${c.valid} valid pairs (${(100 * r.coverage).toFixed(1)}%), product only ${c.productOnly} (${(100 * r.productCoverage).toFixed(1)}%), flagged spent-use ${c.flagged}`,
    `wall ${wall.toFixed(1)} s on ${r.time.threads} threads, ${r.plies} plies in ${r.setups} scenarios, FAIL ${failN}, KNOWN ${knownN}, uncovered ${r.uncovered.length}`,
    `report ${file}`,
  ], r.known));
  return verdict;
}

/**
 * replay: the matrix replay oracle (decision 9b). Replays every witness of a coverage report on an
 * engine. PASS when no witness mismatches and no violation is FAIL.
 */
async function replayCommand(args: CliArgs): Promise<Verdict> {
  const from = args.extra.witnesses;
  if (!from) throw new InputError('replay wants --witnesses <coverage.json>');
  let witnesses: PairWitness[];
  try {
    const raw = JSON.parse(readFileSync(resolve(from), 'utf8')) as { result?: { witnesses?: PairWitness[] } };
    if (!Array.isArray(raw.result?.witnesses)) throw new Error('no result.witnesses');
    witnesses = raw.result.witnesses;
  } catch (e) {
    throw new InputError(`--witnesses ${from}: ${e instanceof Error ? e.message : String(e)}`);
  }
  const { api, identity } = await loadEngine(args.engine);
  const t0 = performance.now();
  const r = replayWitnesses(api, witnesses);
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
 * matrix: the executable interaction matrix (SPEC 8). It runs the pairwise composer at --seed, or
 * reads the witnesses of --witnesses <coverage.json>, and builds the matrix on the engine. It writes
 * interaction-matrix.json and .md to the folder --out (default OUT) and prints the counts.
 * --check writes nothing and exits 1 when the content digest differs from the stored digest file.
 * --update-digest also writes that file. PASS when no item's executed layers contradict the scout map.
 */
async function matrixCommand(args: CliArgs): Promise<Verdict> {
  const t0 = performance.now();
  const { api, identity } = await loadEngine(args.engine);
  let m: InteractionMatrix;
  const from = args.extra.witnesses;
  if (from) {
    let raw: { options?: { seed?: number }; result?: { witnesses?: PairWitness[]; uncovered?: MatrixInput['uncovered'] } };
    try {
      raw = JSON.parse(readFileSync(resolve(from), 'utf8')) as typeof raw;
      if (!Array.isArray(raw.result?.witnesses) || !Array.isArray(raw.result?.uncovered)) throw new Error('no result.witnesses or result.uncovered');
    } catch (e) {
      throw new InputError(`--witnesses ${from}: ${e instanceof Error ? e.message : String(e)}`);
    }
    m = buildMatrix(api, identity, { seed: raw.options?.seed ?? args.seed, witnesses: raw.result!.witnesses!, uncovered: raw.result!.uncovered!, source: resolve(from) }, args.engine);
  } else m = (await emitMatrix(api, identity, { seed: args.seed, checkout: args.engine })).matrix;
  const wall = ((performance.now() - t0) / 1000).toFixed(1);
  const p = m.counts.pairs.all, s = m.counts.statusCells, t = m.counts.triples;
  const lines = [
    `pairs: covered ${p.covered}, excluded ${p.excluded}, uncovered ${p.uncovered} (valid ${p.valid}, raw ${p.raw}); product only ${p.productOnly}, flagged spent-use ${p.flagged}`,
    `status cells: sets ${s.sets}, reads ${s.reads}, blocked ${s.blocked}, none ${s.none}`,
    `triples: ${t.universe}, valid ${t.valid}, pairwise-covered ${t.pairwiseCovered}, witnessed directly ${t.direct}`,
    `layer contradictions: ${m.counts.items.contradictions}; sha256 ${m.sha256}; wall ${wall} s`,
  ];
  if (args.extra.check) {
    let stored: MatrixDigestFile;
    try { stored = JSON.parse(readFileSync(MATRIX_DIGEST_FILE, 'utf8')) as MatrixDigestFile; } catch (e) { throw new InputError(`${MATRIX_DIGEST_FILE}: ${e instanceof Error ? e.message : String(e)}`); }
    const same = stored.sha256 === m.sha256;
    console.log([`matrix --check: ${same ? 'PASS' : 'FAIL'} (stored ${stored.sha256.slice(0, 16)}, fresh ${m.sha256.slice(0, 16)})`, ...lines].join('\n'));
    return same ? 'PASS' : 'FAIL';
  }
  const dir = args.out ?? OUT;
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/interaction-matrix.json`, `${JSON.stringify(m, null, 1)}\n`);
  writeFileSync(`${dir}/interaction-matrix.md`, matrixMarkdown(m));
  if (args.extra['update-digest']) writeFileSync(MATRIX_DIGEST_FILE, `${JSON.stringify(digestRecord(m), null, 1)}\n`);
  const verdict: Verdict = m.counts.items.contradictions === 0 ? 'PASS' : 'FAIL';
  console.log([`matrix: ${verdict}`, ...lines, `wrote ${dir}/interaction-matrix.json and .md${args.extra['update-digest'] ? ` and ${MATRIX_DIGEST_FILE}` : ''}`].join('\n'));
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
  // faults [--out file] [--only id] [--witnesses <coverage.json>]: the planted interaction faults (faults.ts).
  faults: args => {
    const only = args.extra.only;
    if (only !== undefined && !FAULTS.some(f => f.id === only)) throw new InputError(`--only: no fault ${only}; the ids: ${FAULTS.map(f => f.id).join(', ')}`);
    return faultsCommand({ out: args.out, only, witnesses: args.extra.witnesses });
  },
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
