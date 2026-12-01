/** Balance Lab command line for bounded studies, registered campaigns and position pilots. */
import { existsSync, lstatSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { POWERS_BALANCED } from '../../rules/rules';
import { OUT_DIR } from '../../sim/spec';
import { digest, sourceId } from '../../sim/identity';
import { LAB_ROOT, MODE_DEFAULTS, armsFor, cardPairs, schedule, shardJobs } from './contexts';
import { readLegacyRecords, readRun, runJobs } from './runners';
import { agreement, certification, renderReport, summarize } from './stats';
import { FAIR_BAND, LAB_MODES } from './types';
import type { FairCard, LabJob, LabMode, LabRecord, ModeOptions } from './types';
import { checkHost, LabError, loadCampaign, positive, readJson, requireLab, whole } from './campaign';
import { campaignHeader, collectCampaign } from './collection';
import { pairPositionReadings, producePositionReadings, validateBank } from './positions';
import { exclusiveJson } from './storage';

export * from './types';
export * from './contexts';
export * from './stats';
export * from './runners';

/** This Mac's limits for a local run (AGENTS.md, "Runs and compute"). */
export const LOCAL_CAP = { games: 20, workers: 2 } as const;
export const DEFAULT_REF = '7b086674f';
export const DEFAULT_SEED = 2026;

type Flags = Record<string, string | true>;

export function parseStrictRunOptions(args: readonly string[], allowed: readonly string[] | string, repeat: string[] = [], equals = false): Flags {
  const names = typeof allowed === 'string' ? allowed.split(' ') : allowed;
  const flags: Flags = Object.create(null);
  for (let i = 0; i < args.length; i++) {
    const token = args[i], eq = equals ? token.indexOf('=') : -1;
    const key = token.slice(2, eq < 0 ? undefined : eq);
    requireLab(token.startsWith('--') && names.includes(key) && (!(key in flags) || key === 'in'), 'Invalid or repeated option ' + token);
    if (key === 'no-multipv') {
      requireLab(eq < 0, 'Use --no-multipv without a value');
      flags[key] = true;
      continue;
    }
    const value = eq < 0 ? args[++i] : token.slice(eq + 1);
    requireLab(value && !value.startsWith('--'), 'Missing value for ' + token);
    if (key === 'in') repeat.push(value);
    flags[key] = value;
  }
  return flags;
}
const str = (f: Flags, k: string): string | undefined => (typeof f[k] === 'string' ? f[k] as string : undefined);
const num = (f: Flags, k: string, d: number): number => {
  const v = str(f, k);
  if (v === undefined) return d;
  const n = Number(v);
  requireLab(/^-?\d+$/.test(v) && Number.isSafeInteger(n), 'Invalid number for --' + k);
  return n;
};
const list = (f: Flags, k: string): number[] | undefined => str(f, k)?.split(',').filter(Boolean).map(Number);

export function parseCards(text: string | undefined): FairCard[] | undefined {
  if (!text) return undefined;
  return text.split(',').filter(Boolean).map(t => {
    const c = FAIR_BAND.find(x => x.toLowerCase() === t.trim().toLowerCase());
    if (!c) throw new Error(`--cards: "${t}" is not a fair-band card (${FAIR_BAND.join(', ')})`);
    return c;
  });
}

export function parseShard(text: string | undefined): { k: number; n: number } | undefined {
  if (!text) return undefined;
  const m = /^(\d+)\/(\d+)$/.exec(text);
  requireLab(m && whole(+m[1]) && positive(+m[2]) && +m[1] < +m[2], 'Use --shard k/N with 0 <= k < N');
  return { k: +m[1], n: +m[2] };
}

/** Mode options from flags. Fixed depth 3 unless `--think-ms` asks for a timed search. */
export function modeOptions(mode: LabMode, f: Flags): ModeOptions {
  requireLab(!(f.depth && f['think-ms']), 'Use either --depth or --think-ms');
  const think = str(f, 'think-ms');
  const endProfile = str(f, 'end-profile') ?? 'throughput';
  requireLab(endProfile === 'natural' || endProfile === 'throughput', 'Unknown end profile');
  const o: ModeOptions = {
    mode, pairs: num(f, 'pairs', MODE_DEFAULTS[mode].pairs), seed: num(f, 'seed', DEFAULT_SEED),
    search: think !== undefined ? { timeMs: num(f, 'think-ms', 80) } : { depth: num(f, 'depth', 3) },
    maxPlies: num(f, 'max-plies', 300), openingRandomPlies: num(f, 'opening-plies', 4), multiPv: !f['no-multipv'], endProfile,
    ...(parseCards(str(f, 'cards')) ? { cards: parseCards(str(f, 'cards')) } : {}),
    ...(list(f, 'hold-scale') ? { holdScale: list(f, 'hold-scale') } : {}),
    ...(list(f, 'shares') ? { shares: list(f, 'shares') } : {}),
  };
  requireLab(positive(o.pairs) && whole(o.seed) && positive(o.search.depth ?? o.search.timeMs) &&
    (o.search.depth ?? 0) <= 32 && positive(o.maxPlies) && whole(o.openingRandomPlies) &&
    o.holdScale?.some(x => !Number.isFinite(x) || x < 0) !== true &&
    o.shares?.some(x => !Number.isFinite(x) || x < 0 || x > 1) !== true, 'Invalid study size, search or holds');
  return o;
}

export const runId = (o: ModeOptions): string =>
  `lab2-${o.mode}-s${o.seed}-${o.search.timeMs !== undefined ? `t${o.search.timeMs}` : `d${o.search.depth}`}`;

/** Refuse a local run over this Mac's cap. */
export function checkCap(games: number, workers: number, machine?: string): void {
  if (machine === 'm1' || machine === 'kaggle') return;
  if (machine !== undefined) throw new Error(`--machine ${machine}: m1 or kaggle`);
  if (games > LOCAL_CAP.games || workers > LOCAL_CAP.workers) {
    throw new Error(`this Mac plays at most ${LOCAL_CAP.games} games with ${LOCAL_CAP.workers} workers; this run asks for ${games} games with ${workers}. Use --limit, or run it on M1 or Kaggle (--emit-commands).`);
  }
}

/** The jobs of one `run`: schedule, shard, then the `--limit` prefix. */
export function planRun(o: ModeOptions, shard?: { k: number; n: number }, limit?: number): LabJob[] {
  const jobs = shardJobs(schedule(o), shard);
  return limit !== undefined ? jobs.slice(0, limit) : jobs;
}

function verifyStudyHost(machine?: string): void {
  if (machine === 'm1') checkHost(machine);
  else if (machine === 'kaggle') requireLab(process.platform === 'linux' && existsSync('/kaggle/input') &&
    realpathSync(process.cwd()).startsWith('/kaggle/working/'), 'Execution host does not match Kaggle');
  else requireLab(machine === undefined, 'Unknown study machine');
}

async function runMode(o: ModeOptions, f: Flags, log: (s: string) => void): Promise<{ id: string; out: string }> {
  const shard = parseShard(str(f, 'shard'));
  const limit = str(f, 'limit') !== undefined ? num(f, 'limit', 0) : undefined;
  const workers = num(f, 'workers', 2), arms = armsFor(o).length, pairs = arms * o.pairs;
  requireLab(positive(pairs) && positive(workers) && (limit === undefined || positive(limit)), 'Invalid study allocation');
  const count = 2 * (shard ? Math.max(0, Math.ceil((pairs - shard.k) / shard.n)) : pairs);
  const machine = str(f, 'machine');
  verifyStudyHost(machine);
  checkCap(Math.min(count, limit ?? count), workers, machine);
  const id = str(f, 'id') ?? runId(o), out = str(f, 'out') ?? OUT_DIR;
  const all = schedule(o), mine = shardJobs(all, shard), jobs = limit === undefined ? mine : mine.slice(0, limit);
  await runJobs(jobs, {
    out, id, workers, shard, log,
    header: { schema: 'king-down/lab2-study/2', id, options: o, arms, scheduled: all.length,
      shardCount: shard?.n ?? 1, limit: limit ?? null, src: sourceId(LAB_ROOT), scheduleDigest: digest(all) },
  });
  return { id, out };
}

/** The smoke plan: few arms per mode, chosen to touch the share holds, Salvation, Firewall and Control. */
export const SMOKE_CARDS: Readonly<Record<LabMode, { cards?: FairCard[]; holdScale?: number[]; shares?: number[] }>> = {
  'hold-cal': { cards: ['Sacrifice', 'Control'], holdScale: [0], shares: [1] },
  cards4: {},
  pairs55: { cards: ['Salvation', 'Firewall', 'Control', 'Mimic'] },
  'powers-x-cards': { cards: ['Firewall', 'Control'] },
  'eval-parity': {},
};

export function smokeOptions(mode: LabMode, f: Flags): { o: ModeOptions; limit: number } {
  const per = num(f, 'games-per-mode', 4);
  const base = modeOptions(mode, { 'think-ms': str(f, 'think-ms') ?? '80', seed: str(f, 'seed') ?? String(DEFAULT_SEED) });
  const o: ModeOptions = { ...base, ...SMOKE_CARDS[mode] };
  const arms = armsFor(o).length;
  return { o: { ...o, pairs: Math.max(1, Math.ceil(per / (2 * arms))) }, limit: per };
}

function writeOut(path: string | undefined, text: string): void {
  if (!path) return;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

function reportFiles(recs: readonly LabRecord[], f: Flags, log: (s: string) => void, title: string): void {
  if (!recs.length) throw new Error('no records to report');
  const sums = summarize(recs);
  const md = `## ${title}\n\n${renderReport(sums)}`;
  log(md);
  writeOut(str(f, 'md') ?? str(f, 'report'), md + '\n');
  writeOut(str(f, 'artifact'), JSON.stringify(certification(sums, new Date().toISOString()), null, 2) + '\n');
}

/** `--rule k=v` flags for `POWERS_BALANCED` and the two named targets, as tournament.ts reads them. */
export function ruleFlags(): string[] {
  const flags = Object.entries(POWERS_BALANCED).map(([k, v]) => `--rule ${k}=${v}`);
  return [...flags, '--rule archerShots=far2', '--rule guardNextToKing=true'];
}

/**
 * Ready-to-run commands. The Kaggle lines run `src/sim/tournament.ts` at `ref` (on origin/main
 * now). The M1 lines run this lab, which is on `feat/balance-lab-2` only: they need that branch pushed.
 */
export function emitCommands(ref = DEFAULT_REF, seed = DEFAULT_SEED): string {
  const pool = FAIR_BAND.join(',');
  const rules = ruleFlags().join(' ');
  const pairs = cardPairs().map(([a, b]) => `card:${a}+${b}`).join(',');
  const remote = (body: string): string => `ssh M1 'export PATH=/usr/local/bin:$PATH; cd ~/projects/king-down-runs && ${body}'`;
  const m1Run = (mode: LabMode, shard: string): string => {
    const id = `lab2-${mode}-s${seed}-d3`;
    const tag = shard.replace('/', 'of');
    return remote(`nohup npx tsx src/balance/lab2/index.ts run --mode ${mode} --pairs ${MODE_DEFAULTS[mode].pairs} --depth 3 --seed ${seed} --workers 8 --machine m1 --shard ${shard} --id ${id} > sim/out/${id}.shard${tag}.log 2>&1 &`);
  };
  return [
    `# Balance Lab 2.0 commands (generated; nothing is pushed or started).`,
    `# Kaggle: tournament.ts at ${ref}, which is on origin/main now. Run from the repository root.`,
    `# Each push writes sim/out/<id>.kaggle.json; then use status, pull and report.`,
    '',
    `# 1. cards4 exploratory study, 11-card pool vs a plain king: 600 pairs = 1,200 games.`,
    `node tools/kaggle-tournament.mjs push --id lab2-cards4-vs-none --shards 8 --ref ${ref} -- --powers cards4,none --anchor none --cardPool ${pool} --armies perPair --pairs 600 --depth 3 --seed ${seed} ${rules}`,
    `# 2. cards4 mirror (both sides hold the same four cards): 600 games, first-move edge and draws.`,
    `node tools/kaggle-tournament.mjs push --id lab2-cards4-mirror --shards 4 --ref ${ref} -- --powers cards4 --mirrorOnly --cardPool ${pool} --armies perPair --pairs 600 --depth 3 --seed ${seed} ${rules}`,
    `# 3. pairs55: the 55 two-card hands vs a plain king, 100 pairs each = 11,000 games.`,
    `node tools/kaggle-tournament.mjs push --id lab2-pairs55 --shards 10 --ref ${ref} -- --powers ${pairs},none --anchor none --armies perPair --pairs 100 --depth 3 --seed ${seed} ${rules}`,
    `# Then, for each id: node tools/kaggle-tournament.mjs status --id <id>; ... pull --id <id>; npx tsx src/sim/tournament.ts report --id <id>`,
    `# Note: tournament.ts keeps no evaluation trace, so these runs give scores, draws and lengths, not the Browne metrics.`,
    '',
    `# M1: this lab (full traces, Browne metrics). These need feat/balance-lab-2 pushed first (owner's word).`,
    remote(`git fetch -q --depth 1 --filter=blob:none origin feat/balance-lab-2 && git checkout -q FETCH_HEAD && npm ci --no-audit --no-fund --loglevel=error`),
    `# 4. hold-cal: ${MODE_DEFAULTS['hold-cal'].note}, ${MODE_DEFAULTS['hold-cal'].pairs} pairs each = ${armsFor({ mode: 'hold-cal' }).length * MODE_DEFAULTS['hold-cal'].pairs * 2} games, 2 shards.`,
    m1Run('hold-cal', '0/2'),
    m1Run('hold-cal', '1/2'),
    `# 5. powers-x-cards: ${MODE_DEFAULTS['powers-x-cards'].note}, ${MODE_DEFAULTS['powers-x-cards'].pairs} pairs each = ${armsFor({ mode: 'powers-x-cards' }).length * MODE_DEFAULTS['powers-x-cards'].pairs * 2} games.`,
    m1Run('powers-x-cards', '0/1'),
    `# 6. eval-parity: ${MODE_DEFAULTS['eval-parity'].note}, ${MODE_DEFAULTS['eval-parity'].pairs} pairs per arm = ${MODE_DEFAULTS['eval-parity'].pairs * 6} games.`,
    m1Run('eval-parity', '0/1'),
    `# Collect on this Mac: python3 tools/results-store.py collect --m1`,
    `# Report: npx tsx tools/balance-lab-2.ts report --id lab2-hold-cal-s${seed}-d3 --md <file> --artifact <file>`,
    '',
  ].join('\n');
}

async function registeredCommand(cmd: string, argv: readonly string[], log: (s: string) => void): Promise<number> {
  const f = parseStrictRunOptions(argv, cmd === 'collect' ? 'manifest machine out positions' : cmd === 'positions' ? 'manifest machine out' : 'manifest machine shard out');
  const manifest = str(f, 'manifest'), machine = str(f, 'machine');
  requireLab(manifest && machine, 'Use --manifest and --machine');
  const run = loadCampaign(resolvePath(manifest), machine);
  const m = run.manifest;
  if (run.bank) validateBank(run.bank, m.defaults.search);
  const out = resolvePath(str(f, 'out') ?? join(OUT_DIR, m.id));
  if (cmd === 'collect') {
    requireLab(lstatSync(out, { throwIfNoEntry: false })?.isDirectory(), 'Missing run directory', 3);
    const positionFile = join(out, m.id + '.positions.json');
    const result = await collectCampaign(run, out, str(f, 'positions') ?? (existsSync(positionFile) ? positionFile : undefined));
    log(JSON.stringify(result));
    return result.code;
  }
  if (cmd === 'positions') requireLab(run.bank, 'No registered position bank', 3);
  const shard = parseShard(str(f, 'shard')) ?? { k: 0, n: run.shards.length };
  requireLab(shard.n === run.shards.length, 'Shard count differs from registration');
  let stat = lstatSync(out, { throwIfNoEntry: false });
  if (cmd === 'resume') requireLab(stat?.isDirectory(), 'Missing run directory', 3);
  if (!stat) {
    try { mkdirSync(out, { mode: 0o700 }); }
    catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e; }
    stat = lstatSync(out);
  }
  requireLab(stat.isDirectory(), 'Output is not a regular directory');
  if (cmd === 'positions') {
    const readings = producePositionReadings(run.bank, m.defaults.search);
    const pairs = pairPositionReadings(run.bank, readings, m.defaults.search);
    exclusiveJson(join(out, m.id + '.positions.json'), readings, true);
    log(JSON.stringify({ code: 3, status: 'paired pilot', readings: readings.length, agreement: agreement(pairs) }));
    return 3;
  }
  const games = await runJobs(run.shards[shard.k], { out, id: m.id, workers: m.workers, shard, header: campaignHeader(run), log });
  log(JSON.stringify({ code: 0, games, scheduleDigest: run.scheduleDigest }));
  return 0;
}

async function dispatch(argv: readonly string[], log: (s: string) => void): Promise<number> {
  const [head, ...args] = argv;
  const cmd = head === '--emit-commands' ? 'emit-commands' : head ?? 'help';
  if (cmd === 'collect' || cmd === 'resume' || (cmd === 'run' || cmd === 'positions') && args.includes('--manifest')) {
    return registeredCommand(cmd, args, log);
  }
  if (cmd === 'positions') {
    const f = parseStrictRunOptions(args, 'bank depth nodes out');
    const bankFile = str(f, 'bank'), out = str(f, 'out');
    requireLab(bankFile && out, 'Use --bank and --out');
    const search = {
      depth: num(f, 'depth', 3), openingRandomPlies: 0, maxPlies: 300,
      ...(f.nodes && { nodeBudget: num(f, 'nodes', 0) }),
    };
    const bank = readJson(bankFile), states = validateBank(bank, search);
    requireLab(states.length <= LOCAL_CAP.games, 'Local position pilot allows at most 20 states');
    const readings = producePositionReadings(bank, search);
    const pairs = pairPositionReadings(bank, readings, search);
    exclusiveJson(resolvePath(out), readings);
    log(JSON.stringify({ code: 3, status: 'paired pilot', readings: readings.length, agreement: agreement(pairs) }));
    return 3;
  }
  if (cmd === 'emit-commands') {
    const f = parseStrictRunOptions(args, 'ref seed file', [], true);
    const text = emitCommands(str(f, 'ref') ?? DEFAULT_REF, num(f, 'seed', DEFAULT_SEED));
    log(text);
    writeOut(str(f, 'file'), text);
    return 0;
  }
  if (cmd === 'run') {
    const f = parseStrictRunOptions(args, 'mode pairs limit depth think-ms workers seed shard id out cards hold-scale shares max-plies opening-plies end-profile no-multipv machine md artifact', [], true);
    const mode = str(f, 'mode') as LabMode | undefined;
    requireLab(mode && LAB_MODES.includes(mode), 'Choose one mode: ' + LAB_MODES.join(', '));
    const { id, out } = await runMode(modeOptions(mode, f), f, log);
    const report = f.md || f.artifact;
    if (report) reportFiles(readRun(out, id), f, log, id);
    return f.artifact ? 3 : 0;
  }
  if (cmd === 'smoke') {
    const f = parseStrictRunOptions(args, 'games-per-mode workers think-ms seed machine out report artifact', [], true);
    const per = num(f, 'games-per-mode', 4), workers = num(f, 'workers', 2);
    requireLab(positive(per) && positive(workers), 'Invalid smoke allocation');
    verifyStudyHost(str(f, 'machine'));
    checkCap(per * LAB_MODES.length, workers, str(f, 'machine'));
    const out = str(f, 'out') ?? OUT_DIR;
    const recs: LabRecord[] = [];
    for (const mode of LAB_MODES) {
      const { o, limit } = smokeOptions(mode, f);
      const id = `lab2-smoke-${mode}-s${o.seed}-t${o.search.timeMs}`;
      const completed = await runMode(o, { ...f, id, out, limit: String(limit) }, log);
      recs.push(...readRun(completed.out, completed.id));
    }
    reportFiles(recs, f, log, `Smoke with ${recs.length} games on ${workers} workers`);
    return f.artifact ? 3 : 0;
  }
  if (cmd === 'report' || cmd === 'import') {
    const paths: string[] = [];
    const f = parseStrictRunOptions(args, cmd === 'import' ? 'in md' : 'id out md artifact in', paths, true);
    const id = str(f, 'id');
    requireLab(!!id !== !!paths.length && (!paths.length || !f.out && !f.artifact), 'Use a study id or historical inputs');
    const recs = paths.length ? readLegacyRecords(paths) : readRun(str(f, 'out') ?? OUT_DIR, id!);
    requireLab(recs.length, 'No records to report', 3);
    reportFiles(recs, f, log, paths.length ? paths.join(', ') : id!);
    return f.artifact ? 3 : 0;
  }
  log(USAGE);
  return cmd === 'help' ? 0 : 2;
}

/** Return stable validation and evidence exit codes to both CLI entry points. */
export async function main(argv: readonly string[], log: (s: string) => void = console.log): Promise<number> {
  try { return await dispatch(argv, log); }
  catch (e) {
    if (!(e instanceof LabError) && !argv.some(x => ['--manifest', 'collect', 'resume', 'positions'].includes(x))) throw e;
    const code = e instanceof LabError ? e.code : 2;
    log(JSON.stringify({ code, reason: e instanceof Error ? e.message : String(e) }));
    return code;
  }
}

export const USAGE = [
  'usage: balance-lab-2 run --manifest FILE --machine m1 [--shard k/N] [--out DIR]',
  '       balance-lab-2 resume --manifest FILE --machine m1 [--shard k/N] [--out DIR]',
  '       balance-lab-2 collect --manifest FILE --machine m1 [--out DIR] [--positions FILE]',
  '       balance-lab-2 positions --bank FILE --out FILE [--depth N] [--nodes N]',
  '       balance-lab-2 positions --manifest FILE --machine m1 [--out DIR]',
  '       balance-lab-2 run --mode MODE [--pairs N] [--limit G] [--end-profile natural|throughput]',
  '       balance-lab-2 smoke [--games-per-mode 4] [--workers 2] [--think-ms 80] [--report FILE]',
  '       balance-lab-2 report --id ID [--out DIR] [--md FILE]',
  '       balance-lab-2 import --in FILE [--in FILE] [--md FILE]',
  '       balance-lab-2 emit-commands [--ref 7b086674f]',
  `modes: ${LAB_MODES.join(', ')}`,
].join('\n');

if (process.argv[1] && fileURLToPath(import.meta.url) === resolvePath(process.argv[1])) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code; }, e => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
}
