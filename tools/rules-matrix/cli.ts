/**
 * One entry for the rules matrix and fuzzer.
 *
 *   node_modules/.bin/tsx tools/rules-matrix/cli.ts <command> [--seed n] [--plies n] [--out file] [--engine path] [--lab]
 *   node_modules/.bin/tsx tools/rules-matrix/cli.ts pairwise [--seed n] [--out file] [--engine path] [--store]
 *   node_modules/.bin/tsx tools/rules-matrix/cli.ts replay [--witnesses <coverage.json | witnesses.json>] [--engine path] [--out file]
 *   node_modules/.bin/tsx tools/rules-matrix/cli.ts faults [--suite planted|holdout] [--list] [--out file] [--only id] [--witnesses <file>]
 *   node_modules/.bin/tsx tools/rules-matrix/cli.ts matrix [--fresh [--seed n]] [--witnesses <coverage.json>] [--out dir] [--engine path] [--check] [--update-digest]
 *   node_modules/.bin/tsx tools/rules-matrix/cli.ts contract [--check]
 *   node_modules/.bin/tsx tools/rules-matrix/cli.ts all [--seed n] [--out file]
 *
 * Exit codes: 0 PASS, 1 FAIL, 2 INVALID_INPUT, 3 INCOMPLETE. Each command writes one JSON report
 * (default folder: runs/tools/rules-matrix-and-fuzzer/) and prints a short summary.
 */
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { W, loadEngine } from './bundle';
import { FINDINGS, isKnown } from './findings';
import { OUT, classifiedVerdict, makeReport, summary, writeReport } from './report';
import { EXIT, type Verdict, type Violation } from './types';
import { walk } from './walk';
import { coverageMarkdown, replayWitnesses, runPairwiseParallel, type PairWitness } from './pairwise';
import { compactWitnesses, expandWitnesses, readWitnesses, storeText, WITNESS_FILE, writeStore, type StoredFile } from './witness-store';
import { buildMatrix, coverageInput, digestRecord, emitMatrix, matrixMarkdown, storedMatrixInput, type InteractionMatrix, type MatrixDigestFile, type MatrixInput } from './matrix';
import { FAULTS, faultsCommand, runFaultSuite, type FaultSet } from './faults';
import { CONTRACT_MODES, DEFAULT_CONTRACT_FILE, contractText, differingKeys, modeContract, type ModeContract } from './mode-contract';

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
export const EXTRA_FLAGS = new Set(['full-every', 'search-every', 'witnesses', 'only', 'suite']);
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
 * beside it, coverage.md. Prints the 40 pairs with the most CPU time. With --store it also writes
 * the compact witness store (witness-store.ts, `WITNESS_FILE`).
 */
async function pairwiseCommand(args: CliArgs): Promise<Verdict> {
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
      byClass: r.byClass, byKinds: r.byKinds, plies: r.plies, setups: r.setups,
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
  console.log(summary(report, [
    `frozen valid set: covered ${c.covered} of ${c.valid} (${(100 * r.coverage).toFixed(1)}%), product only ${c.productOnly} (${(100 * r.productCoverage).toFixed(1)}%)`,
    `amended valid set: covered ${a.covered} of ${a.valid} (${(100 * r.amended.coverage).toFixed(1)}%), product only ${a.productOnly} (${(100 * r.amended.productCoverage).toFixed(1)}%); witnesses that refute an amended rule: ${r.refuted.length}`,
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
  try {
    const raw = JSON.parse(readFileSync(resolve(from), 'utf8')) as { result?: { witnesses?: PairWitness[] } } & Partial<StoredFile>;
    if (Array.isArray(raw.result?.witnesses)) witnesses = raw.result.witnesses;
    else if (Array.isArray(raw.witnesses) && Array.isArray(raw.rules)) witnesses = expandWitnesses(raw as StoredFile);
    else throw new Error('no result.witnesses and not a witness store');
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
 * matrix: the executable interaction matrix (SPEC 8). It builds the matrix on the engine from the
 * stored witnesses (matrix.ts `storedMatrixInput`), from --witnesses <coverage.json>, or with --fresh
 * from a fresh pairwise run at --seed. It writes
 * interaction-matrix.json and .md to the folder --out (default OUT) and prints the counts.
 * --check writes nothing and exits 1 when the content digest differs from the stored digest file.
 * --update-digest also writes that file. PASS when no item's executed layers contradict layers.ts.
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
  const p = m.counts.pairs.all, s = m.counts.statusCells, t = m.counts.triples;
  const lines = [
    `pairs: covered ${p.covered}, excluded ${p.excluded} (amended ${p.amended}), uncovered ${p.uncovered} (valid ${p.valid}, raw ${p.raw}); product only ${p.productOnly}`,
    `status cells: sets ${s.sets}, reads ${s.reads}, blocked ${s.blocked}, none ${s.none}`,
    `triples: ${t.universe}, valid ${t.valid}, pairwise-covered ${t.pairwiseCovered}, witnessed directly ${t.direct}`,
    `layer contradictions: ${m.counts.items.contradictions}; sha256 ${m.sha256}; wall ${wall} s`,
    `evidence (executed/anchored): pair cells ${m.counts.evidence.pairCells.executed}/${m.counts.evidence.pairCells.anchored}, status cells ${m.counts.evidence.statusCells.executed}/${m.counts.evidence.statusCells.anchored}, layer digits ${m.counts.evidence.layerDigits.all.executed}/${m.counts.evidence.layerDigits.all.anchored}`,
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

/** contract: the drift keys of the stored mode contract against a fresh one; --check writes nothing. Without --check it writes the file. */
async function contractCommand(args: CliArgs): Promise<Verdict> {
  const d = contractDrift();
  if (!args.extra.check) {
    writeFileSync(DEFAULT_CONTRACT_FILE, contractText());
    console.log(`contract: wrote ${DEFAULT_CONTRACT_FILE} (digest ${d.digest}); drift before the write: ${d.keys.length ? d.keys.join(', ') : 'none'}`);
    return 'PASS';
  }
  console.log(`contract --check: ${d.keys.length || !d.same ? 'FAIL' : 'PASS'}; drift keys ${d.keys.length ? d.keys.join(', ') : 'none'}; file ${d.same ? 'equals' : 'differs from'} a fresh emission`);
  return d.keys.length || !d.same ? 'FAIL' : 'PASS';
}

/** One bar of the `all` table: what it measures, the value, the bar, and whether it holds. */
export interface Bar { name: string; value: string; bar: string; holds: boolean }

/**
 * all: the contract check, the product walk, the lab walk, a fresh pair search (compared with the
 * store), the replay of the store, `matrix --check` and the planted fault suite, on the clean engine
 * of this checkout. It prints one table with each bar and writes OUT/all.json (or --out). PASS only
 * when every bar holds. It writes no stored file: the store, the matrix digest and the fault cases
 * stay as they are.
 */
async function allCommand(args: CliArgs): Promise<Verdict> {
  const t0 = performance.now();
  const bars: Bar[] = [];
  const steps: Record<string, unknown> = {};
  const bar = (name: string, value: string, want: string, holds: boolean) => bars.push({ name, value, bar: want, holds });
  const sec = (t: number) => Number(((performance.now() - t) / 1000).toFixed(1));

  let t = performance.now();
  const drift = contractDrift();
  steps.contract = { ...drift, seconds: sec(t) };
  bar('mode contract drift keys', drift.keys.length ? drift.keys.join(', ') : '0', '0, file equals a fresh emission', !drift.keys.length && drift.same);

  const { api, identity } = await loadEngine(args.engine);
  for (const lab of [false, true]) {
    t = performance.now();
    const plies = args.plies ?? 20_000;
    const r = walk(api, { seed: args.seed, plies, lab, fullEvery: 4, classify: walkClassifier(lab) });
    const failN = Object.values(r.unknown).reduce((a, b) => a + b, 0), knownN = Object.values(r.known).reduce((a, b) => a + b, 0);
    const v = classifiedVerdict(r.unknown, !r.error && r.plies >= plies);
    steps[lab ? 'labWalk' : 'productWalk'] = { verdict: v, plies: r.plies, games: r.games, fail: r.unknown, known: r.known, seconds: sec(t), ...(r.error ? { error: r.error } : {}) };
    bar(`${lab ? 'lab' : 'product'} walk`, `${r.plies} plies, FAIL ${failN}, KNOWN ${knownN}`, `${plies} plies, FAIL 0${lab ? '' : ', KNOWN 0'}`, v === 'PASS' && (lab || knownN === 0));
  }

  t = performance.now();
  const p = await runPairwiseParallel(api, { seed: args.seed, checkout: args.engine });
  const wall = sec(t);
  const storedText = readFileSync(WITNESS_FILE, 'utf8');
  const freshText = storeText(compactWitnesses(p.witnesses, { seed: args.seed, valid: p.counts.all.valid }));
  const failN = Object.values(p.fail).reduce((a, b) => a + b, 0);
  const pct = (x: number) => `${(100 * x).toFixed(1)}%`;
  steps.pairwise = {
    wall, threads: p.time.threads, cpu: p.time.cpu, plies: p.plies, setups: p.setups, fail: p.fail, refuted: p.refuted,
    frozen: { ...p.counts.all, coverage: p.coverage, productCoverage: p.productCoverage }, amended: { ...p.amended.counts.all, coverage: p.amended.coverage, productCoverage: p.amended.productCoverage },
    storeEqual: freshText === storedText, uncovered: p.uncovered.map(u => u.pair),
  };
  bar('pair coverage, frozen valid set', `${p.counts.all.covered} of ${p.counts.all.valid} (${pct(p.coverage)}); product only ${pct(p.productCoverage)}`, `>= ${PAIRWISE_BAR * 100}%`, p.coverage >= PAIRWISE_BAR);
  bar('pair coverage, amended valid set', `${p.amended.counts.all.covered} of ${p.amended.counts.all.valid} (${pct(p.amended.coverage)}); product only ${pct(p.amended.productCoverage)}`, `>= ${PAIRWISE_BAR * 100}%`, p.amended.coverage >= PAIRWISE_BAR);
  bar('pair search wall time', `${wall} s on ${p.time.threads} threads (CPU ${p.time.cpu} s)`, `< ${PAIRWISE_SECONDS} s`, wall < PAIRWISE_SECONDS);
  bar('pair search: FAIL, refuted amended rules, store bytes', `FAIL ${failN}, refuted ${p.refuted.length}, store ${freshText === storedText ? 'equal' : 'differs'}`, 'FAIL 0, refuted 0, equal', !failN && !p.refuted.length && freshText === storedText);

  t = performance.now();
  const stored = readWitnesses();
  const rp = replayWitnesses(api, stored);
  const rpFail = rp.violations.filter(v => !v.finding).length;
  steps.replay = { witnesses: rp.witnesses, mismatches: rp.mismatches, fail: rpFail, seconds: sec(t) };
  bar('replay of the store', `${rp.witnesses} witnesses, mismatches ${rp.mismatches.length}, FAIL ${rpFail}`, 'mismatches 0, FAIL 0', !rp.mismatches.length && !rpFail);

  t = performance.now();
  const m = buildMatrix(api, identity, storedMatrixInput(), args.engine);
  const storedDigest = (JSON.parse(readFileSync(MATRIX_DIGEST_FILE, 'utf8')) as MatrixDigestFile).sha256;
  steps.matrix = { sha256: m.sha256, stored: storedDigest, contradictions: m.counts.items.contradictions, seconds: sec(t) };
  bar('matrix --check', `digest ${m.sha256 === storedDigest ? 'equal' : 'differs'}; layer contradictions ${m.counts.items.contradictions}`, 'digest equal', m.sha256 === storedDigest);

  t = performance.now();
  const f = await runFaultSuite({ stopEarly: false, emitDir: null });
  const byOracle: Record<string, number> = {};
  for (const r of f.faults) if (r.caught) byOracle[r.oracle.kind] = (byOracle[r.oracle.kind] ?? 0) + 1;
  steps.faults = { ok: f.ok, totals: f.totals, clean: f.clean.verdict, escaped: f.faults.filter(r => !r.caught).map(r => r.id), byOracle, seconds: sec(t) };
  bar('planted fault catch rate', `${f.totals.caught} of ${f.totals.faults} (1-move ${f.totals.shrunkToOneMove}, confirmed ${f.totals.confirmed}); clean run ${f.clean.verdict}; by oracle ${Object.entries(byOracle).map(([k, n]) => `${k} ${n}`).join(', ')}`, 'all caught, shrunk and confirmed; clean PASS', f.ok);

  const verdict: Verdict = bars.every(b => b.holds) ? 'PASS' : 'FAIL';
  const file = args.out ?? `${OUT}/all.json`;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify({ schemaVersion: 1, command: 'all', createdAt: new Date().toISOString(), engine: identity, seed: args.seed, seconds: sec(t0), verdict, bars, steps }, null, 1)}\n`);
  const w = [Math.max(...bars.map(b => b.name.length)), Math.max(...bars.map(b => b.value.length))];
  console.log([
    `all: ${verdict} (${sec(t0)} s)`,
    ...bars.map(b => `${b.holds ? 'HOLDS' : 'FAILS'}  ${b.name.padEnd(w[0])}  ${b.value.padEnd(w[1])}  bar: ${b.bar}`),
    `report ${file}`,
  ].join('\n'));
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
