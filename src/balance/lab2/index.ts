/** Balance Lab command line for bounded studies, registered campaigns and position pilots. */
import { existsSync, lstatSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { POWERS_BALANCED } from '../../rules/rules';
import { OUT_DIR } from '../../sim/spec';
import { digest, sourceId } from '../../sim/identity';
import { LAB_ROOT, MODE_DEFAULTS, armsFor, cardPairs, schedule, shardJobs } from './contexts';
import { readLegacyRecords, readRun, runFiles, runJobs } from './runners';
import { agreement, certification, renderAdaptiveStates, renderReport, summarize, type SprtOptions } from './stats';
import { FAIR_BAND, LAB_MODES } from './types';
import type { FairCard, LabJob, LabMode, LabRecord, ModeOptions } from './types';
import { checkHost, LabError, loadCampaign, parseBand, parseSprt, positive, readJson, requireLab, whole } from './campaign';
import { campaignHeader, collectCampaign } from './collection';
import { pairPositionReadings, producePositionReadings, validateBank } from './positions';
import { exclusiveJson } from './storage';
import { pentanomialOf, SprtTracker, type SprtConfig, type SprtState } from './pentanomial-sprt';
import { AdaptiveMatchmaker, DEFAULT_BAND, nextRoundJobs, replayStates, type ArmState, type Band, type ReplayedArm } from './adaptive-matchmaker';
import { fitSynergy, gamesFromRecords, renderSynergyMarkdown, synergyReport, type SynergyOptions } from './synergy-matrix';
import { synergyCanon } from './synergy-canon';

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
    if (key === 'no-multipv' || key === 'adaptive') {
      requireLab(eq < 0, `Use --${key} without a value`);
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
/** A decimal flag (alpha, beta, Elo per pawn, scale error). */
const dec = (f: Flags, k: string, d: number): number => {
  const v = str(f, k);
  if (v === undefined) return d;
  requireLab(/^-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(v) && Number.isFinite(Number(v)), 'Invalid number for --' + k);
  return Number(v);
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

/** The matchmaker settings of an adaptive run (the module defaults, recorded in the header). */
export interface AdaptiveConfig { seed: number; band: Band; floor: number; alpha: number; policy: 'adaptive'; posterior: 'normal' }

/**
 * The `sequential` block of a sequential study header. `rounds` bounds the round files: SPRT takes
 * ceil(pairs / batch) rounds at most, because every active arm plays `batch` new pairs a round. An
 * adaptive round plays at least one new pair until the run stops, so the bound is the number of
 * pairs of the played arms (`playedArms.length * pairs`). Mirror arms are never played.
 */
export type Sequential =
  | { kind: 'sprt'; config: SprtConfig; batch: number; rounds: number; playedArms: string[] }
  | { kind: 'adaptive'; config: AdaptiveConfig; batch: number; rounds: number; playedArms: string[] };

export interface SequentialArm { id: string; pairs: number; total: number; state: SprtState['verdict'] | ArmState; sprt?: SprtState }
export interface RoundPlan { round: number; jobs: LabJob[]; done: boolean; reason: string; arms: SequentialArm[]; counts: Record<string, number> }

/**
 * The modes whose played arms are not centred: the subject holds more than its reference (cards against an
 * empty hand, a king power against none), so a healthy arm scores far from 0.5. The default band
 * (DEFAULT_BAND, 46-54%) flags every such arm high, so an adaptive run in these modes needs `--band`.
 */
export const OFF_CENTRE_MODES: readonly LabMode[] = ['cards4', 'pairs55', 'powers-x-cards'];

/** The sequential block for a mode and its played arms. `band` (adaptive only) replaces DEFAULT_BAND. */
export function sequentialFor(o: ModeOptions, kind: 'sprt' | 'adaptive', batch: number, sprt?: SprtConfig, band?: Band): Sequential {
  const playedArms = armsFor(o).filter(a => !a.mirror).map(a => a.id);
  requireLab(playedArms.length, 'A sequential run needs an arm that is not a mirror');
  requireLab(positive(batch) && positive(o.pairs), 'Invalid sequential batch or pairs');
  if (kind === 'sprt') {
    requireLab(sprt, 'Missing SPRT config');
    requireLab(!band, 'Use --band with --adaptive: the SPRT tests normalized Elo against 0 and has no band');
    return { kind, config: sprt, batch, rounds: Math.ceil(o.pairs / batch), playedArms };
  }
  const b = band ?? DEFAULT_BAND;
  requireLab(b.lo >= 0 && b.lo < b.hi && b.hi <= 1, `Invalid band [${b.lo}, ${b.hi}]`);
  return { kind, config: { seed: o.seed, band: { lo: b.lo, hi: b.hi }, floor: 10, alpha: 0.05, policy: 'adaptive', posterior: 'normal' },
    batch, rounds: playedArms.length * o.pairs, playedArms };
}

/**
 * The round stepper of a sequential run. `next` plans the next round from the completed rounds only;
 * `complete` takes that round's rows. Pairs are whole colour-swapped pairs of the full schedule, taken
 * in schedule order, never in worker arrival order.
 */
export class SequentialPlanner {
  readonly seq: Sequential;
  private readonly jobs: readonly LabJob[];
  private readonly pairs = new Map<string, LabJob[][]>();
  private readonly points = new Map<string, number[]>();
  private readonly trackers = new Map<string, SprtTracker>();
  private readonly mm?: AdaptiveMatchmaker;
  private readonly rows: LabRecord[] = [];
  private round = 0;
  private pending: LabJob[] | null = null;
  private stopped: RoundPlan | null = null;

  constructor(seq: Sequential, jobs: readonly LabJob[]) {
    this.seq = seq;
    this.jobs = jobs;
    requireLab(positive(seq.batch) && positive(seq.rounds) && seq.playedArms.length, 'Invalid sequential block');
    const groups = new Map<string, LabJob[]>();
    for (const j of jobs) {
      if (!seq.playedArms.includes(j.arm)) continue;
      const k = `${j.arm}\u0000${j.pairId}`;
      let g = groups.get(k);
      if (!g) {
        groups.set(k, g = []);
        const list = this.pairs.get(j.arm) ?? [];
        list.push(g);
        this.pairs.set(j.arm, list);
      }
      g.push(j);
    }
    for (const id of seq.playedArms) {
      const list = this.pairs.get(id);
      requireLab(list?.length, 'Played arm is not in the schedule: ' + id);
      requireLab(list.every(g => g.length === 2 && g[0].subjectWhite !== g[1].subjectWhite), 'Played arm is not colour-swapped: ' + id);
      list.sort((a, b) => a[0].pair - b[0].pair || a[0].pairId - b[0].pairId);
      this.points.set(id, []);
      if (seq.kind === 'sprt') this.trackers.set(id, new SprtTracker(seq.config, seq.batch));
    }
    if (seq.kind === 'adaptive') {
      const c = seq.config;
      this.mm = new AdaptiveMatchmaker({ ids: seq.playedArms, seed: c.seed, band: c.band, floor: c.floor, alpha: c.alpha, policy: c.policy, posterior: c.posterior });
    }
  }

  private view(): { arms: SequentialArm[]; counts: Record<string, number> } {
    const counts: Record<string, number> = {};
    const arms = this.seq.playedArms.map(id => {
      const pairs = this.points.get(id)!.length, total = this.pairs.get(id)!.length;
      const sprt = this.trackers.get(id)?.state ?? undefined;
      const state = this.mm ? this.mm.stateOf(id) : sprt?.verdict ?? 'INCONCLUSIVE';
      counts[state] = (counts[state] ?? 0) + 1;
      return { id, pairs, total, state, ...(sprt ? { sprt } : {}) };
    });
    return { arms, counts };
  }

  private stop(reason: string): RoundPlan {
    this.stopped = { round: this.round, jobs: [], done: true, reason, ...this.view() };
    return this.stopped;
  }

  /** The next round. Call `complete` with its rows before the next call. */
  next(): RoundPlan {
    if (this.stopped) return this.stopped;
    requireLab(!this.pending, 'Round ' + this.round + ' is not complete');
    let jobs: LabJob[];
    if (this.seq.kind === 'sprt') {
      const active = this.seq.playedArms.filter(id => {
        const st = this.trackers.get(id)!.state;
        return (st?.verdict ?? 'INCONCLUSIVE') === 'INCONCLUSIVE' && this.points.get(id)!.length < this.pairs.get(id)!.length;
      });
      if (!active.length) return this.stop('no arm is active: each arm has a verdict or has used all its pairs');
      if (this.round >= this.seq.rounds) return this.stop('the round bound is reached');
      const take = new Set<number>();
      for (const id of active) {
        const used = this.points.get(id)!.length;
        for (const g of this.pairs.get(id)!.slice(used, used + this.seq.batch)) for (const j of g) take.add(j.gameId);
      }
      jobs = this.jobs.filter(j => take.has(j.gameId));
    } else {
      if (this.round >= this.seq.rounds) return this.stop('the round bound is reached');
      const mm = this.mm!;
      // An arm with no unplayed pair is retired after each round, so a pick that finds no pair is rare. Each
      // pick that gets no pair is cancelled, and an arm whose picks all got none is retired, then the round
      // is drawn again. Each retry retires at least one arm, so the played-arm count bounds the retries.
      jobs = [];
      for (let tries = 0; !jobs.length; tries++) {
        const open = mm.summary().open;
        if (!open) return this.stop('every arm is decided or has used all its pairs');
        requireLab(tries <= this.seq.playedArms.length, `Round ${this.round}: the matchmaker picks find no unplayed pair`);
        const picks = mm.nextBatch(this.seq.batch * open);
        jobs = nextRoundJobs(this.jobs, this.rows, picks);
        const issued = new Map<string, number>(), picked = new Map<string, number>();
        for (const id of picks) picked.set(id, (picked.get(id) ?? 0) + 1);
        for (let i = 0; i < jobs.length; i += 2) issued.set(jobs[i].arm, (issued.get(jobs[i].arm) ?? 0) + 1);
        for (const [id, n] of picked) {
          const got = issued.get(id) ?? 0;
          if (got < n) mm.cancel(id, n - got);
          if (!got) mm.retire(id);
        }
      }
    }
    this.pending = jobs;
    return { round: this.round, jobs, done: false, reason: 'playing', ...this.view() };
  }

  /** Take the rows of the pending round (rows of other games are ignored) and update the arms. */
  complete(rows: readonly LabRecord[]): void {
    const jobs = this.pending;
    requireLab(jobs, 'No round is pending');
    const byGame = new Map<number, LabRecord>();
    for (const r of rows) {
      const old = byGame.get(r.gameId);
      requireLab(!old || old === r || digest(old) === digest(r), `Game ${r.gameId} appears twice with different content`);
      byGame.set(r.gameId, r);
    }
    const got = jobs.map(j => {
      const r = byGame.get(j.gameId);
      requireLab(r && r.mode === j.mode && r.arm === j.arm && r.pairId === j.pairId && r.subjectWhite === j.subjectWhite, `Round ${this.round} lacks game ${j.gameId}`);
      return r;
    });
    const touched = new Set<string>();
    for (let i = 0; i < jobs.length; i++) {
      if (i + 1 < jobs.length && jobs[i + 1].pairId === jobs[i].pairId) {
        const pts = got[i].subjectScore + got[i + 1].subjectScore;
        const list = this.points.get(jobs[i].arm)!;
        list.push(pts);
        this.mm?.observe(jobs[i].arm, pts / 2);
        if (list.length === this.pairs.get(jobs[i].arm)!.length) this.mm?.retire(jobs[i].arm);
        touched.add(jobs[i].arm);
        i++;
      } else throw new LabError('Round holds a half pair: game ' + jobs[i].gameId);
    }
    for (const id of this.seq.playedArms) {
      const t = this.trackers.get(id);
      if (!t || !touched.has(id)) continue;
      // An MLE failure gives this round an INCONCLUSIVE state with `error`; the arm plays on and the next round
      // tries again. Other throws are input errors.
      try { t.update(pentanomialOf(this.points.get(id)!)); }
      catch (e) { throw new LabError(`SPRT update of ${id} after ${this.points.get(id)!.length} pairs failed: ${e instanceof Error ? e.message : String(e)}`); }
    }
    this.rows.push(...got);
    this.pending = null;
    this.round++;
  }
}

/**
 * The plan of round `round`, a pure function of the full schedule and the completed rows. It replays
 * rounds 0 to round - 1 from the rows of their planned games only (other rows are ignored, in any order),
 * so a resume recomputes the same subsets. A run that stopped earlier gives a done plan. A gameId that
 * appears twice with different content is a LabError (exact repeats are allowed).
 */
export function planSequentialRound(seq: Sequential, jobs: readonly LabJob[], rows: readonly LabRecord[], round: number): RoundPlan {
  requireLab(whole(round), 'Invalid round');
  const p = new SequentialPlanner(seq, jobs);
  for (let k = 0; k < round; k++) {
    const plan = p.next();
    if (plan.done) return plan;
    p.complete(rows);
  }
  return p.next();
}

/**
 * The matchmaker states for the report of an adaptive run. The report replays the run's planner over the
 * records, round by round, as a resume does: the jobs of a round depend only on the rows of the earlier
 * rounds. The replay stops at the first round whose games are not all in `recs`. `replayStates` then makes
 * the table from the rows of the finished rounds only, and each state and pair count must equal the
 * planner's. `finished`: the planner stopped. Otherwise `round` is the first round that is not complete.
 */
export function adaptiveReportStates(seq: Sequential, jobs: readonly LabJob[], recs: readonly LabRecord[]): { arms: ReplayedArm[]; finished: boolean; round: number } {
  if (seq.kind !== 'adaptive') throw new LabError('A matchmaker state table needs an adaptive run');
  const planner = new SequentialPlanner(seq, jobs), have = new Set(recs.map(r => r.gameId)), used = new Set<number>();
  let plan = planner.next();
  while (!plan.done && plan.jobs.every(j => have.has(j.gameId))) {
    planner.complete(recs);
    for (const j of plan.jobs) used.add(j.gameId);
    plan = planner.next();
  }
  const arms = replayStates(recs.filter(r => used.has(r.gameId)), { ids: seq.playedArms, ...seq.config });
  const ran = new Map(plan.arms.map(a => [a.id, a]));
  for (const a of arms) {
    const b = ran.get(a.id);
    requireLab(b && b.state === a.state && b.pairs === a.pairs, `The replayed state of arm ${a.id} differs from the planner's`);
  }
  return { arms, finished: plan.done, round: plan.round };
}

const roundLine = (id: string, seq: Sequential, p: RoundPlan): string => {
  const played = p.arms.reduce((n, a) => n + a.pairs, 0);
  const counts = Object.entries(p.counts).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k} ${v}`).join(', ');
  const flagged = p.arms.filter(a => a.state === 'flagged-high' || a.state === 'flagged-low').map(a => `${a.id} ${a.state}`);
  const errors = p.arms.filter(a => a.sprt?.error !== undefined).map(a => `${a.id} after ${a.pairs} pairs: ${a.sprt!.error}`);
  return p.done
    ? `[${id}] ${seq.kind} stops before round ${p.round}: ${p.reason}. ${played} pairs played; ${counts}.${flagged.length ? ` Flagged: ${flagged.join(', ')}.` : ''}${errors.length ? ` MLE errors (INCONCLUSIVE): ${errors.join('; ')}.` : ''}`
    : `[${id}] ${seq.kind} round ${p.round}/${seq.rounds}: ${new Set(p.jobs.map(j => j.arm)).size} active arms, ${p.jobs.length / 2} pairs this round, ${played} pairs played; ${counts}.`;
};

async function runSequential(o: ModeOptions, f: Flags, log: (s: string) => void): Promise<{ id: string; out: string; seq: Sequential }> {
  requireLab(!f.sprt || !f.adaptive, 'Use either --sprt or --adaptive: the matchmaker allocation breaks the per-arm SPRT batch bookkeeping');
  requireLab(f.shard === undefined && f.limit === undefined, 'A sequential run (--sprt or --adaptive) plays whole rounds: it refuses --shard and --limit');
  const sprt = typeof f.sprt === 'string' ? parseSprt(f.sprt, str(f, 'sprt-alpha'), str(f, 'sprt-beta')) : undefined;
  const band = typeof f.band === 'string' ? parseBand(f.band) : undefined;
  requireLab(!f.adaptive || band || !OFF_CENTRE_MODES.includes(o.mode),
    `An adaptive ${o.mode} run needs --band lo,hi: its arms are not centred, and the default band (${DEFAULT_BAND.lo}-${DEFAULT_BAND.hi} mean pair score) flags every arm high`);
  const seq = sequentialFor(o, sprt ? 'sprt' : 'adaptive', num(f, 'batch', 4), sprt, band);
  const workers = num(f, 'workers', 2), arms = armsFor(o);
  requireLab(positive(workers), 'Invalid study allocation');
  const machine = str(f, 'machine');
  verifyStudyHost(machine);
  checkCap(2 * seq.playedArms.length * o.pairs, workers, machine);
  const id = str(f, 'id') ?? `${runId(o)}-${seq.kind}${band ? `-b${band.lo}-${band.hi}` : ''}`, out = str(f, 'out') ?? OUT_DIR;
  const all = schedule(o);
  const header = { schema: 'king-down/lab2-study/2', id, options: o, arms: arms.length, scheduled: all.length,
    shardCount: seq.rounds, limit: null, src: sourceId(LAB_ROOT), scheduleDigest: digest(all), sequential: seq };
  const mirrors = arms.filter(a => a.mirror).map(a => a.id);
  if (mirrors.length) log(`[${id}] a sequential run does not play the mirror arms: ${mirrors.join(', ')}`);
  const planner = new SequentialPlanner(seq, all);
  for (;;) {
    const plan = planner.next();
    log(roundLine(id, seq, plan));
    if (plan.done) break;
    const shard = { k: plan.round, n: seq.rounds };
    await runJobs(plan.jobs, { out, id, workers, shard, header, log });
    planner.complete(readLegacyRecords([runFiles(out, id, shard).jsonl]));
  }
  return { id, out, seq };
}

/** What a report needs to replay the planner of an adaptive run: its block, its full schedule, and `cap`, the most pairs an arm may play. */
export interface AdaptiveReport { seq: Extract<Sequential, { kind: 'adaptive' }>; jobs: LabJob[]; cap: number }
export type ReportOptions = SprtOptions & { sequential?: Sequential['kind']; band?: Band; adaptive?: AdaptiveReport };

/**
 * The report options of a run: the kind of a sequential header, the SPRT config of an SPRT run, and the
 * band and matchmaker settings of an adaptive run.
 */
export function reportOptions(out: string, id: string): ReportOptions {
  const path = runFiles(out, id).header;
  if (!existsSync(path)) return {};
  const h = readJson(path) as { options?: ModeOptions; sequential?: Sequential; scheduleDigest?: string };
  if (!h.sequential) return {};
  if (h.sequential.kind === 'sprt') return { sequential: 'sprt', sprt: h.sequential.config, batch: h.sequential.batch };
  const o = h.options;
  requireLab(o && positive(o.pairs), 'The header of an adaptive run has no options: ' + path);
  const jobs = schedule(o);
  requireLab(digest(jobs) === h.scheduleDigest, 'The schedule of this code differs from the header of the run: ' + path);
  return { sequential: 'adaptive', band: h.sequential.config.band, adaptive: { seq: h.sequential, jobs, cap: o.pairs } };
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

function reportFiles(recs: readonly LabRecord[], f: Flags, log: (s: string) => void, title: string, opts?: ReportOptions): void {
  if (!recs.length) throw new Error('no records to report');
  const sums = opts?.sprt ? summarize(recs, { sprt: opts.sprt, batch: opts.batch }) : summarize(recs);
  const a = opts?.adaptive;
  const caveat = opts?.sequential ? `\nThis run stopped by a sequential rule (${opts.sequential}). The score intervals, the Bradley-Terry ratings and the card table use fixed-N formulas. On an arm that stopped early they are biased toward the side that stopped it. Use the ${opts.sequential === 'sprt' ? 'SPRT verdicts' : `matchmaker states below (band ${opts.band?.lo}-${opts.band?.hi} of the mean pair score)`} for decisions, and a fixed-N run for estimates.${a ? ' The score intervals are fixed-N 95% intervals for each arm. The confidence sequences of the matchmaker hold at every pair count and use alpha/K over all K arms, so they are wider. An undecided arm can show a score interval inside the band.' : ''}` : '';
  let states = '';
  if (a) {
    const r = adaptiveReportStates(a.seq, a.jobs, recs), c = a.seq.config;
    states = `\n\n${renderAdaptiveStates(r.arms, { band: c.band, alpha: c.alpha, cap: a.cap, ...(r.finished ? {} : { unfinished: r.round }) })}`;
  }
  const md = `## ${title}\n\n${renderReport(sums)}${caveat}${states}`;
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
    const f = parseStrictRunOptions(args, 'mode pairs limit depth think-ms workers seed shard id out cards hold-scale shares max-plies opening-plies end-profile no-multipv machine md artifact sprt sprt-alpha sprt-beta batch adaptive band', [], true);
    const mode = str(f, 'mode') as LabMode | undefined;
    requireLab(mode && LAB_MODES.includes(mode), 'Choose one mode: ' + LAB_MODES.join(', '));
    const sequential = !!(f.sprt || f.adaptive);
    requireLab(f.sprt || (f['sprt-alpha'] === undefined && f['sprt-beta'] === undefined), 'Use --sprt-alpha and --sprt-beta with --sprt');
    requireLab(sequential || f.batch === undefined, 'Use --batch with --sprt or --adaptive');
    requireLab(f.adaptive || f.band === undefined, 'Use --band with --adaptive: the SPRT and fixed-N runs have no band');
    const o = modeOptions(mode, f);
    const { id, out } = sequential ? await runSequential(o, f, log) : await runMode(o, f, log);
    const report = f.md || f.artifact;
    if (report) reportFiles(readRun(out, id), f, log, id, sequential ? reportOptions(out, id) : undefined);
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
    reportFiles(recs, f, log, paths.length ? paths.join(', ') : id!, id ? reportOptions(str(f, 'out') ?? OUT_DIR, id) : undefined);
    return f.artifact ? 3 : 0;
  }
  if (cmd === 'synergy') {
    const paths: string[] = [];
    const f = parseStrictRunOptions(args, 'id out in identify elo-per-pawn scale-error json md canon-json source-label source-commit', paths, true);
    const id = str(f, 'id');
    requireLab(!!id !== !!paths.length && (!paths.length || !f.out), 'Use --id ID [--out DIR] or --in FILE [--in FILE]');
    requireLab(f['canon-json'] !== undefined || (f['source-label'] === undefined && f['source-commit'] === undefined), 'Use --source-label and --source-commit with --canon-json');
    const canonLabel = str(f, 'source-label') ?? id ?? paths[0].split(/[\\/]/).filter(Boolean).at(-1) ?? 'synergy';
    requireLab(f['canon-json'] === undefined || !/[\\/]/.test(canonLabel), 'Use --source-label without a path separator');
    const canonCommit = str(f, 'source-commit');
    requireLab(canonCommit === undefined || /^[a-f0-9]{40}$/.test(canonCommit), 'Use --source-commit with 40 hex characters');
    const identify = str(f, 'identify');
    requireLab(identify === 'singletons' || identify === 'row-sum-zero', 'Use --identify singletons or --identify row-sum-zero');
    const given = f['elo-per-pawn'] !== undefined || f['scale-error'] !== undefined;
    const o: SynergyOptions = { identify, eloPerPawn: dec(f, 'elo-per-pawn', 64), scaleError: dec(f, 'scale-error', 0.25) };
    requireLab(o.eloPerPawn > 0 && o.scaleError >= 0 && o.scaleError < 1, 'Use --elo-per-pawn above 0 and --scale-error in [0, 1)');
    const recs = paths.length ? readLegacyRecords(paths) : readRun(str(f, 'out') ?? OUT_DIR, id!);
    requireLab(recs.length, 'No records for the synergy fit', 3);
    let report: ReturnType<typeof synergyReport>;
    try { report = synergyReport(fitSynergy(gamesFromRecords(recs), o), o, { source: paths.length ? paths.join(', ') : id! }); }
    catch (e) { throw new LabError('Synergy fit failed: ' + (e instanceof Error ? e.message : String(e))); }
    const label = given ? 'Calibration from the command line.'
      : 'Card-report calibration (the default): the card reports carry 64 Elo per pawn with about 25% scale error. It is not measured in this experiment.';
    report = { ...report, calibration: { ...report.calibration, note: `${label} ${report.calibration.note}` } };
    const md = renderSynergyMarkdown(report);
    log(md);
    writeOut(str(f, 'md'), md);
    writeOut(str(f, 'json'), JSON.stringify(report, null, 2) + '\n');
    if (f['canon-json']) {
      const { canon, skipped } = synergyCanon(report, { label: canonLabel, ...(canonCommit ? { commit: canonCommit } : {}) });
      writeOut(str(f, 'canon-json'), JSON.stringify(canon, null, 2) + '\n');
      log(`Canon synergy: ${canon.pairs.length} pairs written, ${skipped.length} skipped${skipped.length ? ' (' + skipped.map(x => `${x.a} + ${x.b}: ${x.reason}`).join('; ') + ')' : ''}.`);
    }
    return 0;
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
  '       balance-lab-2 run --mode MODE [--pairs CAP] (--sprt elo0,elo1 [--sprt-alpha 0.05] [--sprt-beta 0.05] | --adaptive [--band lo,hi]) [--batch 4]',
  '       balance-lab-2 smoke [--games-per-mode 4] [--workers 2] [--think-ms 80] [--report FILE]',
  '       balance-lab-2 report --id ID [--out DIR] [--md FILE]',
  '       balance-lab-2 import --in FILE [--in FILE] [--md FILE]',
  '       balance-lab-2 synergy (--id ID [--out DIR] | --in FILE [--in FILE]) --identify singletons|row-sum-zero [--elo-per-pawn 64] [--scale-error 0.25] [--json FILE] [--md FILE] [--canon-json FILE [--source-label NAME] [--source-commit SHA]]',
  '       balance-lab-2 emit-commands [--ref 7b086674f]',
  `modes: ${LAB_MODES.join(', ')}`,
].join('\n');

if (process.argv[1] && fileURLToPath(import.meta.url) === resolvePath(process.argv[1])) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code; }, e => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
}
