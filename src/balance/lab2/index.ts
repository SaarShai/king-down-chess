/**
 * Balance Lab 2.0: the shipped rules, the eleven fair-band cards, five `playGame` modes, the
 * statistics and the Kaggle and M1 commands. `tools/balance-lab-2.ts` is the command line; this file
 * runs directly too (`npx tsx src/balance/lab2/index.ts ...`), because the M1 and Kaggle checkouts
 * hold `src/` only.
 *
 *   run    --mode <hold-cal|cards4|pairs55|powers-x-cards|eval-parity> [--pairs N] [--limit G]
 *          [--depth D | --think-ms T] [--workers W] [--seed S] [--shard k/N] [--id ID] [--out DIR]
 *          [--cards A,B] [--hold-scale 0,0.5,2,4] [--shares 0,0.25,0.75,1] [--max-plies 300]
 *          [--opening-plies 4] [--no-multipv] [--machine m1|kaggle]
 *   smoke  [--games-per-mode 4] [--workers 2] [--think-ms 80] [--seed S] [--out DIR] [--report FILE] [--artifact FILE]
 *   report (--in FILE ... | --id ID [--out DIR]) [--md FILE] [--artifact FILE]
 *   emit-commands [--ref 7b086674f]   (also: --emit-commands)
 *
 * This Mac plays at most 20 games with at most 2 workers (AGENTS.md); `--machine m1|kaggle` lifts
 * the cap for those machines only.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { POWERS_BALANCED } from '../../rules/rules';
import { OUT_DIR, parseFlags } from '../../sim/spec';
import { sourceId } from '../../sim/identity';
import { MODE_DEFAULTS, armsFor, cardPairs, schedule, shardJobs } from './contexts';
import { readRecords, readRun, runJobs } from './runners';
import { certification, renderReport, summarize } from './stats';
import { FAIR_BAND, LAB_MODES } from './types';
import type { FairCard, LabJob, LabMode, LabRecord, ModeOptions } from './types';

export * from './types';
export * from './contexts';
export * from './stats';
export * from './runners';

/** This Mac's limits for a local run (AGENTS.md, "Runs and compute"). */
export const LOCAL_CAP = { games: 20, workers: 2 } as const;
export const DEFAULT_REF = '7b086674f';
export const DEFAULT_SEED = 2026;

type Flags = Record<string, string | true>;
const str = (f: Flags, k: string): string | undefined => (typeof f[k] === 'string' ? f[k] as string : undefined);
const num = (f: Flags, k: string, d: number): number => {
  const v = str(f, k);
  if (v === undefined) return d;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`--${k} ${v}: not a number`);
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
  if (!m || +m[1] >= +m[2]) throw new Error(`--shard ${text}: write k/N with 0 <= k < N`);
  return { k: +m[1], n: +m[2] };
}

/** Mode options from flags. Fixed depth 3 unless `--think-ms` asks for a timed search. */
export function modeOptions(mode: LabMode, f: Flags): ModeOptions {
  const think = str(f, 'think-ms');
  return {
    mode, pairs: num(f, 'pairs', MODE_DEFAULTS[mode].pairs), seed: num(f, 'seed', DEFAULT_SEED),
    search: think !== undefined ? { timeMs: Number(think) } : { depth: num(f, 'depth', 3) },
    maxPlies: num(f, 'max-plies', 300), openingRandomPlies: num(f, 'opening-plies', 4), multiPv: !f['no-multipv'],
    ...(parseCards(str(f, 'cards')) ? { cards: parseCards(str(f, 'cards')) } : {}),
    ...(list(f, 'hold-scale') ? { holdScale: list(f, 'hold-scale') } : {}),
    ...(list(f, 'shares') ? { shares: list(f, 'shares') } : {}),
  };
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

async function runMode(o: ModeOptions, f: Flags, log: (s: string) => void): Promise<{ id: string; out: string }> {
  const shard = parseShard(str(f, 'shard'));
  const limit = str(f, 'limit') !== undefined ? num(f, 'limit', 0) : undefined;
  const jobs = planRun(o, shard, limit);
  const workers = num(f, 'workers', 2);
  checkCap(jobs.length, workers, str(f, 'machine'));
  const id = str(f, 'id') ?? runId(o);
  const out = str(f, 'out') ?? OUT_DIR;
  await runJobs(jobs, {
    out, id, workers, ...(shard ? { shard } : {}), log,
    header: { lab: 'balance-lab-2', id, options: o, arms: armsFor(o).length, scheduled: schedule(o).length, limit: limit ?? null, src: sourceId() },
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
    `# 1. cards4 certification, 11-card pool vs a plain king: 600 pairs = 1,200 games.`,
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
    `# 6. eval-parity: ${MODE_DEFAULTS['eval-parity'].note}, ${MODE_DEFAULTS['eval-parity'].pairs} pairs = ${MODE_DEFAULTS['eval-parity'].pairs * 2} games.`,
    m1Run('eval-parity', '0/1'),
    `# Collect on this Mac: python3 tools/results-store.py collect --m1`,
    `# Report: npx tsx tools/balance-lab-2.ts report --id lab2-hold-cal-s${seed}-d3 --md <file> --artifact <file>`,
    '',
  ].join('\n');
}

/** The command line. Returns the exit code. */
export async function main(argv: readonly string[], log: (s: string) => void = console.log): Promise<number> {
  const f = parseFlags(argv);
  const cmd = argv[0] && !argv[0].startsWith('--') ? argv[0] : f['emit-commands'] ? 'emit-commands' : 'help';
  if (cmd === 'emit-commands') {
    const text = emitCommands(str(f, 'ref') ?? DEFAULT_REF, num(f, 'seed', DEFAULT_SEED));
    log(text);
    writeOut(str(f, 'file'), text);
    return 0;
  }
  if (cmd === 'run') {
    const mode = str(f, 'mode') as LabMode | undefined;
    if (!mode || !LAB_MODES.includes(mode)) throw new Error(`--mode: one of ${LAB_MODES.join(', ')}`);
    const { id, out } = await runMode(modeOptions(mode, f), f, log);
    if (str(f, 'md') || str(f, 'artifact')) reportFiles(readRun(out, id), f, log, id);
    return 0;
  }
  if (cmd === 'smoke') {
    const per = num(f, 'games-per-mode', 4), workers = num(f, 'workers', 2);
    checkCap(per * LAB_MODES.length, workers, str(f, 'machine'));
    const out = str(f, 'out') ?? OUT_DIR;
    const recs: LabRecord[] = [];
    for (const mode of LAB_MODES) {
      const { o, limit } = smokeOptions(mode, f);
      const id = `lab2-smoke-${mode}-s${o.seed}-t${o.search.timeMs}`;
      await runJobs(planRun(o, undefined, limit), {
        out, id, workers, log,
        header: { lab: 'balance-lab-2', id, options: o, arms: armsFor(o).length, scheduled: schedule(o).length, limit, src: sourceId() },
      });
      recs.push(...readRun(out, id));
    }
    reportFiles(recs, f, log, `Smoke: ${recs.length} games, ${workers} workers, ${smokeOptions('cards4', f).o.search.timeMs} ms a move`);
    return 0;
  }
  if (cmd === 'report') {
    const ins = argv.flatMap((a, i) => (a === '--in' ? [argv[i + 1]] : a.startsWith('--in=') ? [a.slice(5)] : []));
    const id = str(f, 'id');
    const recs = ins.length ? readRecords(ins) : id ? readRun(str(f, 'out') ?? OUT_DIR, id) : [];
    reportFiles(recs, f, log, ins.length ? ins.join(', ') : id!);
    return 0;
  }
  log(USAGE);
  return cmd === 'help' ? 0 : 1;
}

export const USAGE = [
  'usage: balance-lab-2 run --mode <mode> [--pairs N] [--limit G] [--depth D | --think-ms T] [--workers W] [--shard k/N] [--machine m1|kaggle]',
  '       balance-lab-2 smoke [--games-per-mode 4] [--workers 2] [--think-ms 80] [--report FILE] [--artifact FILE]',
  '       balance-lab-2 report (--in FILE ... | --id ID) [--md FILE] [--artifact FILE]',
  '       balance-lab-2 emit-commands [--ref 7b086674f]',
  `modes: ${LAB_MODES.join(', ')}`,
].join('\n');


if (process.argv[1] && fileURLToPath(import.meta.url) === resolvePath(process.argv[1])) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code; }, e => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
}
