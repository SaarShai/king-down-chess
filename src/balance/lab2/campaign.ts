import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { BUILT, DEFAULT_RULES, KINGS, POWERS_OCTOBER } from '../../rules/rules';
import { canonical, digest, sourceId, specKey } from '../../sim/identity';
import { mulberry32 } from '../../sim/rng';
import { BASE_RULES, drawProductArmy, evaluatorDigests, fileHash, LAB_ROOT, REGISTERED_HOLD } from './contexts';
import { ALWAYS_ON, FAIR_BAND, SHIPPED_POOL } from './types';
import type { EvaluatorName, LabJob, ScheduleColor, ScheduledKey, Stratum } from './types';
import { validateSprt, type SprtConfig } from './pentanomial-sprt';
import type { Band } from './adaptive-matchmaker';

export type ExitCode = 0 | 1 | 2 | 3;
export class LabError extends Error {
  constructor(message: string, readonly code: Exclude<ExitCode, 0> = 2) { super(message); }
}
export function requireLab(ok: unknown, message: string, code: 1 | 2 | 3 = 2): asserts ok {
  if (!ok) throw new LabError(message, code);
}
export const same = (a: unknown, b: unknown): boolean => canonical(a) === canonical(b);
export const whole = (n: unknown): n is number => Number.isSafeInteger(n) && Number(n) >= 0;
export const positive = (n: unknown): n is number => whole(n) && n > 0;
export const sha256 = (s: unknown): s is string => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
export function exactKeys(x: unknown, keys: readonly string[], label: string): void {
  requireLab(x && typeof x === 'object' && !Array.isArray(x) && same(Object.keys(x).sort(), [...keys].sort()), 'Invalid fields in ' + label);
}
export function readJson(path: string): unknown {
  try { return JSON.parse(readFileSync(path, 'utf8')); }
  catch (e) {
    throw new LabError('Cannot read JSON: ' + path, (e as NodeJS.ErrnoException).code === 'ENOENT' ? 3 : 2);
  }
}

const FILES = { 'T1-02': 't1-02-eval-parity.json', 'T1-03': 't1-03-cards4-live11.json' } as const;
export type Track = keyof typeof FILES;
const DESIGN = {
  'T1-02': {
    'residual-vs-linear': ['residual', 'linear'],
    'residual-mirror': ['residual', 'residual'],
    'linear-mirror': ['linear', 'linear'],
  },
  'T1-03': {
    'four-vs-empty': ['four', 'empty'],
    'four-mirror': ['four', 'four'],
    'empty-mirror': ['empty', 'empty'],
  },
} as const;

export const HOST = { machine: 'm1', localHostName: 'm1', hardwareModel: 'MacBookPro18,2', account: 'new' } as const;
const ANALYSIS_FILES = [
  'campaign-contract.ts', 'kernel-contract.ts', 'promotion.ts', 'balance-gate.ts', 'canon-gen.ts',
  'coach-core.ts', 'decision-grade.ts', 'comeback.ts', 'fun-scorecard.ts', 'power-planner.ts',
];
const REFERENCE = 'baselines/kernel-reference-2026-12-01.json';
const PLAN = 'baselines/power-plan-2026-12-01.json';
const BANK = 'campaigns/t1-02-position-bank.json';

const git = (root: string, ...args: string[]): string =>
  execFileSync('git', ['--no-optional-locks', '-C', root, ...args], { encoding: 'utf8' }).trim();
const readHost = (cmd: string, args: string[]): string => execFileSync(cmd, args, { encoding: 'utf8' }).trim();

export function checkHost(machine: string, observed?: Record<string, string>): void {
  requireLab(machine === HOST.machine, 'Execution host does not match the registered machine');
  if (!observed) {
    requireLab(process.platform === 'darwin', 'Execution host does not match the registered machine');
    observed = {
      machine, localHostName: readHost('/usr/sbin/scutil', ['--get', 'LocalHostName']).toLowerCase(),
      hardwareModel: readHost('/usr/sbin/sysctl', ['-n', 'hw.model']), account: userInfo().username,
    };
  }
  requireLab(same(observed, HOST), 'Execution host does not match the registered machine');
}

type PositionSearch = { depth: number; openingRandomPlies: number; maxPlies: number };
export function defaultsFor(track: Track) {
  return {
    rules: { ...DEFAULT_RULES, ...BASE_RULES },
    evaluatorPolicy: track === 'T1-02' ? 'per-arm' : 'residual-on-both-sides',
    colors: ['white', 'black'], engineAdapter: 'lab2/registered-pairs-v1',
    block: 'shared-army-deal-kings-opening', sampler: 'web/two-new-types/v1', pool: SHIPPED_POOL,
    deal: [...FAIR_BAND], powerPool: [...BUILT], handPowerPool: [...ALWAYS_ON],
    strata: (track === 'T1-02' ? ['powers-only', 'combined'] : ['cards-only']) as Stratum[],
    allocation: 'cycle-strata-by-block', colorPolicy: 'reverse-files-and-swap-sides', kingPolicy: 'independent-side-choices',
    search: { depth: 3, openingRandomPlies: 0, maxPlies: 300 } satisfies PositionSearch,
    endProfile: 'natural' as const, powerHoldSides: [{ ...REGISTERED_HOLD }, { ...REGISTERED_HOLD }],
    evaluatorDigests: evaluatorDigests(),
  };
}

function contrastsFor(track: Track) {
  const row = (metricId: string, arms: string[], bounds: [number | null, number | null], unit: string, population: string) => ({
    metricId, formulaVersion: 1, arms, bounds, unit, population, family: track,
    interval: 'simultaneous-block', stopping: 'registered-fixed-holdout', minimum: 'endpoint power plan',
  });
  return track === 'T1-02' ? [
    row('subjectScoreMinusHalf', ['residual-vs-linear'], [-0.03, 0.03], 'score', 'color pairs'),
    row('drawDifference', ['residual-mirror', 'linear-mirror'], [-0.03, 0.03], 'rate difference', 'matched starts'),
    row('positionCorrelation', ['residual-mirror', 'linear-mirror'], [0.90, null], 'correlation', 'identical positions'),
  ] : [
    row('mirrorWhiteScore', ['four-mirror'], [0.48, 0.52], 'score', 'White starts'),
    row('drawDifference', ['four-mirror', 'empty-mirror'], [null, 0], 'rate difference', 'matched starts, point at most -0.06, upper strictly below zero'),
    row('comeback', ['four-mirror'], [0.15, null], 'rate', 'naturally observed exposed sides with censor bounds'),
  ];
}

interface CampaignArm { armId: string; condition: string; reference: string; pairs: number }
export interface Campaign {
  schema: 'king-down/campaign/2';
  id: string;
  track: Track;
  status: 'registered' | 'staged-awaiting-game-pr';
  commitSha: string;
  sourceId: string;
  targetDigest: string;
  analysisDigest: string;
  seed: number;
  holdoutSeed: number;
  machine: string;
  hostGuard: typeof HOST;
  workers: number;
  command: string[];
  defaults: ReturnType<typeof defaultsFor>;
  arms: CampaignArm[];
  contrasts: ReturnType<typeof contrastsFor>;
  positionBank: { file: string; sha256: string; evaluators: string[]; use: string } | null;
  planning: { file: string; sha256: string; status: string; endpoints: object };
  expectedGames: number;
}

export function validateCampaign(value: unknown): Campaign {
  checkManifest(value, 'current');
  return value as Campaign;
}

/** Verify the frozen plans in place. They cannot supply a Campaign to the runner. */
export function checkOriginalPlan(value: unknown): void {
  checkManifest(value, '2026-12-01');
}

function checkManifest(value: unknown, version: 'current' | '2026-12-01'): void {
  exactKeys(value, [
    'schema', 'id', 'track', 'status', 'commitSha', 'sourceId', 'targetDigest', 'analysisDigest',
    'seed', 'holdoutSeed', 'machine', 'hostGuard', 'workers', 'command', 'defaults', 'arms', 'contrasts',
    'positionBank', 'planning', 'expectedGames',
  ], 'campaign');
  const m = value as Campaign;
  requireLab(Object.hasOwn(FILES, m.track) && m.schema === 'king-down/campaign/2' &&
    m.id === FILES[m.track].replace('.json', '') + '-20261201', 'Invalid campaign identity');
  requireLab(m.status === 'registered' || m.status === 'staged-awaiting-game-pr', 'Unknown campaign status');
  requireLab(whole(m.seed) && whole(m.holdoutSeed) && m.seed !== m.holdoutSeed &&
    positive(m.workers) && m.workers <= 4, 'Invalid seeds or workers');
  requireLab(m.machine === HOST.machine && same(m.hostGuard, HOST) &&
    same(m.command, ['run', '--manifest', 'gameplay/campaigns/' + FILES[m.track], '--machine', HOST.machine]), 'Invalid command or host guard');
  const expected = defaultsFor(m.track);
  if (version === '2026-12-01') {
    requireLab(m.status === 'staged-awaiting-game-pr', 'The original campaign must stay staged');
    // Before the Beast cap, the rule was absent. The plan has the powers of that day (POWERS_OCTOBER). Compare the exact old shape, including every other field.
    const { beastChainMax: _cap, ...rules } = { ...expected.rules, ...POWERS_OCTOBER };
    requireLab(same(m.defaults, { ...expected, rules }), 'Original plan: Rules, evaluator bytes, holds, pools or budget differ');
  } else {
    requireLab(same(m.defaults, expected), 'Rules, evaluator bytes, holds, pools or budget differ');
  }
  requireLab(same(m.contrasts, contrastsFor(m.track)), 'Campaign contrasts differ');
  requireLab(typeof m.commitSha === 'string' && /^[a-f0-9]{40}$/.test(m.commitSha) &&
    typeof m.sourceId === 'string' && /^kd-source-v1:[a-f0-9]{64}$/.test(m.sourceId) &&
    sha256(m.targetDigest) && sha256(m.analysisDigest), 'Invalid campaign provenance');
  const design: Record<string, readonly string[]> = DESIGN[m.track];
  requireLab(Array.isArray(m.arms) && m.arms.length === Object.keys(design).length, 'Missing or extra control arm');
  const seen = new Set<string>();
  for (const a of m.arms) {
    exactKeys(a, ['armId', 'condition', 'reference', 'pairs'], 'campaign arm');
    requireLab(Object.hasOwn(design, a.armId) && !seen.has(a.armId) &&
      same([a.condition, a.reference], design[a.armId]) && positive(a.pairs), 'Unknown, duplicate or misconfigured arm');
    seen.add(a.armId);
  }
  const games = 2 * m.arms.reduce((sum, a) => sum + a.pairs, 0);
  requireLab(positive(games) && m.expectedGames === games, 'Expected game count differs from arm sum');
  exactKeys(m.planning, ['file', 'sha256', 'status', 'endpoints'], 'campaign power plan');
  requireLab(m.planning.file === PLAN && sha256(m.planning.sha256) && typeof m.planning.status === 'string' &&
    m.planning.endpoints && typeof m.planning.endpoints === 'object' && !Array.isArray(m.planning.endpoints), 'Invalid power plan');
  if (m.track === 'T1-02') {
    exactKeys(m.positionBank, ['file', 'sha256', 'evaluators', 'use'], 'position bank reference');
    requireLab(m.positionBank?.file === BANK && sha256(m.positionBank.sha256) &&
      same(m.positionBank.evaluators, ['linear', 'residual']) && m.positionBank.use === 'paired pilot', 'Invalid bank reference');
  } else requireLab(m.positionBank === null, 'Unexpected position bank');
}

export function registeredDraw(seed: number, block: number) {
  const rng = mulberry32(parseInt(digest([seed, block]).slice(0, 8), 16));
  const army = drawProductArmy(rng);
  const deal = [...FAIR_BAND];
  for (let k = deal.length - 1; k > 0; k--) {
    const j = Math.floor(rng() * (k + 1));
    [deal[k], deal[j]] = [deal[j], deal[k]];
  }
  const powers = Object.entries(KINGS).flatMap(([king, ps]) => ps.map(p => king + ':' + p));
  const choose = (pool: readonly string[]): [string, string] =>
    [pool[Math.floor(rng() * pool.length)], pool[Math.floor(rng() * pool.length)]];
  return { army, hand: deal.slice(0, 4), powers: choose(powers), alwaysOn: choose(ALWAYS_ON) };
}

/** Order and key inputs match scheduledKeys in the campaign contract. */
export function scheduleRegistered(m: Campaign): LabJob[] {
  const jobs: LabJob[] = [];
  const draws = Array.from({ length: Math.max(...m.arms.map(a => a.pairs)) }, (_, block) => registeredDraw(m.holdoutSeed, block));
  const { depth, maxPlies, openingRandomPlies } = m.defaults.search;
  const [whiteHold, blackHold] = m.defaults.powerHoldSides;
  const mode = m.track === 'T1-02' ? 'eval-parity' : 'cards4';
  for (const arm of m.arms) {
    const key = specKey({
      id: m.id, games: 2 * arm.pairs, seed: m.holdoutSeed, ai: { depth },
      powerHoldSides: [whiteHold, blackHold], adjudicate: false, maxPlies,
    }, { campaign: m.id, sourceId: m.sourceId, analysis: m.analysisDigest, defaults: m.defaults, arm });
    for (let block = 0; block < arm.pairs; block++) {
      const d = draws[block], stratum = m.defaults.strata[block % m.defaults.strata.length];
      const kings: LabJob['kings'] = stratum === 'powers-only' ? d.powers : stratum === 'combined' ? d.alwaysOn : ['none', 'none'];
      const labels = [arm.condition, arm.reference] as [string, string];
      const hands: LabJob['hands'] = labels.map(x => stratum === 'combined' || x === 'four' ? [...d.hand] : []) as LabJob['hands'];
      const evaluators = m.track === 'T1-02' ? labels as [EvaluatorName, EvaluatorName] : ['residual', 'residual'] as const;
      const pairId = jobs.length / 2;
      for (const color of ['white', 'black'] as const) {
        const swap = color === 'black';
        const order = <T>(xs: readonly [T, T]): [T, T] => swap ? [xs[1], xs[0]] : [xs[0], xs[1]];
        const army = swap ? [...d.army].reverse().join('') : d.army;
        const start = { stratum, army, kings: order(kings), hands: order(hands), opening: [] };
        const expected: ScheduledKey = { arm: arm.armId, block, color, startKey: digest(start), specKey: key, sourceId: m.sourceId };
        const [white, black] = order(labels);
        jobs.push({
          mode, arm: arm.armId, pair: block, pairId, gameId: jobs.length, subjectWhite: arm.condition === arm.reference || !swap,
          white, black, seed: m.holdoutSeed, backRank: army, kings: start.kings, hands: start.hands,
          holds: order([whiteHold, blackHold]), evaluators: order(evaluators), search: { depth }, openingRandomPlies,
          maxPlies, multiPv: false, endProfile: 'natural', specKey: key, stratum, expected,
        });
      }
    }
  }
  return jobs;
}

export const rowKey = (arm: string, block: number, color: ScheduleColor): string => canonical([arm, block, color]);

interface Throughput {
  file: string;
  sha256: string;
}
interface Execution {
  scheduleDigest: string;
  shardDigests: string[];
  throughput: Throughput;
}
export interface Registration {
  manifestDigest: string;
  minBlocks: Record<string, number>;
  jointPower: number;
  execution: Execution;
  evidenceDigest?: string;
}
interface Reference {
  schema: string;
  targetsSha256: string;
  baselineSha256: string;
  collections: Partial<Record<Track, Registration>>;
}

export interface CampaignRun {
  manifest: Campaign;
  registration: Registration;
  jobs: LabJob[];
  shards: LabJob[][];
  scheduleDigest: string;
  bank?: unknown;
  baselineSha256: string;
}

export function splitRegistered(m: Campaign, jobs: LabJob[], execution: Execution, rate: number) {
  exactKeys(execution, ['scheduleDigest', 'shardDigests', 'throughput'], 'execution registration');
  const scheduleDigest = digest({ keys: jobs.map(j => j.expected), contrasts: m.contrasts });
  requireLab(execution.scheduleDigest === scheduleDigest, 'Registered schedule digest differs');
  const n = execution.shardDigests?.length;
  requireLab(Array.isArray(execution.shardDigests) && positive(n) && n <= jobs.length / 2, 'Invalid shard allocation');
  const shards = Array.from({ length: n }, (): LabJob[] => []);
  for (const job of jobs) shards[job.pair % n].push(job);
  for (let i = 0; i < n; i++) {
    requireLab(shards[i].length && digest(shards[i].map(j => j.expected)) === execution.shardDigests[i], 'Registered shard keys differ');
    requireLab(Number.isFinite(rate) && rate > 0 && shards[i].length / rate < 9 * 3600, 'Shard reaches the nine-hour limit');
  }
  return { shards, scheduleDigest };
}

function inside(root: string, path: string): string {
  requireLab(typeof path === 'string' && path.length, 'Invalid campaign file path');
  const candidate = resolve(root, path);
  requireLab(candidate.startsWith(root + sep), 'Campaign data leaves its checkout');
  requireLab(lstatSync(candidate, { throwIfNoEntry: false }), 'Missing campaign file: ' + path, 3);
  requireLab(realpathSync(candidate) === candidate, 'Campaign data leaves its checkout');
  return candidate;
}

function readReference(root: string): Reference {
  const ref = readJson(inside(root, REFERENCE)) as Reference;
  requireLab(ref?.schema === 'king-down/kernel-reference/1' && ref.collections &&
    sha256(ref.baselineSha256) && sha256(ref.targetsSha256), 'Invalid campaign reference');
  return ref;
}

export function registrationRoot(): string {
  const root = join(homedir(), '.config', 'king-down', 'registrations', 'lab2-v1');
  requireLab(lstatSync(root, { throwIfNoEntry: false })?.isDirectory(), 'Missing independent Lab 2 registration bundle', 3);
  const real = realpathSync(root);
  requireLab(!real.startsWith(realpathSync(LAB_ROOT) + sep) && real !== realpathSync(LAB_ROOT), 'Registration belongs outside the game checkout');
  return real;
}

export function loadCampaign(path: string, machine: string): CampaignRun {
  const m = validateCampaign(readJson(path));
  checkHost(machine);
  requireLab(m.status === 'registered', 'Staged campaign has no execution registration', 3);
  const root = registrationRoot();
  const ref = readReference(root);
  const r = ref.collections[m.track];
  requireLab(r, 'Missing independent execution registration', 3);
  exactKeys(r, ['manifestDigest', 'minBlocks', 'jointPower', 'execution', ...('evidenceDigest' in r ? ['evidenceDigest'] : [])], 'campaign registration');
  requireLab(r.manifestDigest === digest(m), 'Campaign manifest differs from its registration');
  requireLab(r.evidenceDigest === undefined || sha256(r.evidenceDigest), 'Invalid independent evidence receipt');
  requireLab(m.commitSha === git(LAB_ROOT, 'rev-parse', '--verify', 'HEAD') && m.sourceId === sourceId(LAB_ROOT, { fresh: true }) &&
    !git(LAB_ROOT, 'status', '--porcelain=v1', '--untracked-files=all'), 'Foreign or dirty game checkout');
  requireLab(m.targetDigest === ref.targetsSha256 && fileHash(inside(root, 'baselines/targets.json')) === ref.targetsSha256 &&
    fileHash(inside(root, 'baselines/live-1.0.json')) === ref.baselineSha256 &&
    m.analysisDigest === digest(ANALYSIS_FILES.map(name => [name, fileHash(inside(root, 'tools/' + name))])), 'Campaign provenance differs');
  const planPath = inside(root, m.planning.file);
  requireLab(fileHash(planPath) === m.planning.sha256, 'Power plan bytes differ');
  const plan = readJson(planPath) as { staging?: Partial<Record<Track, { status: string; endpoints: object; arms: object; expectedGames: number }>> };
  const row = plan.staging?.[m.track];
  requireLab(row && row.status === m.planning.status && same(row.endpoints, m.planning.endpoints) &&
    row.expectedGames === m.expectedGames && same(row.arms, Object.fromEntries(m.arms.map(a => [a.armId, a.pairs]))), 'Schedule differs from power plan');
  const scopes = m.defaults.strata.length > 1 ? m.defaults.strata : [];
  const endpoints = m.contrasts.flatMap(c => [c.metricId, ...scopes.map(s => c.metricId + '/' + s)]);
  requireLab(typeof r.jointPower === 'number' && r.jointPower >= 0.8 && r.jointPower <= 1 && r.minBlocks &&
    endpoints.every(key => positive(r.minBlocks[key])) && !/PROVISIONAL|UNRESOLVED|AWAITING|PROXY/i.test(row.status),
    'Missing fixed holdout or measured endpoint power', 3);
  exactKeys(r.minBlocks, endpoints, 'endpoint power minima');
  for (const c of m.contrasts.filter(c => c.metricId !== 'positionCorrelation')) {
    const matched = Math.min(...m.arms.filter(a => c.arms.includes(a.armId)).map(a => a.pairs));
    requireLab(matched >= r.minBlocks[c.metricId] &&
      scopes.every((s, i) => Math.ceil((matched - i) / scopes.length) >= r.minBlocks[c.metricId + '/' + s]),
    'Power minimum exceeds the registered schedule', 3);
  }
  requireLab(r.execution, 'Missing execution registration', 3);
  exactKeys(r.execution.throughput, ['file', 'sha256'], 'throughput reference');
  const throughput = inside(root, r.execution.throughput.file);
  requireLab(sha256(r.execution.throughput.sha256) && fileHash(throughput) === r.execution.throughput.sha256, 'Throughput pilot bytes differ');
  const pilot = readJson(throughput) as Record<string, unknown>;
  exactKeys(pilot, ['schema', 'sourceId', 'host', 'workers', 'defaultsDigest', 'seed', 'games', 'seconds', 'conservativeGamesPerSecond'], 'throughput pilot');
  const rate = pilot.conservativeGamesPerSecond;
  requireLab(pilot.schema === 'king-down/lab2-throughput/1' && pilot.sourceId === m.sourceId && same(pilot.host, m.hostGuard) &&
    pilot.workers === m.workers && pilot.defaultsDigest === digest(m.defaults) && pilot.seed === m.seed &&
    positive(pilot.games) && typeof pilot.seconds === 'number' && Number.isFinite(pilot.seconds) && pilot.seconds > 0 &&
    typeof rate === 'number' && rate > 0 && rate <= pilot.games / pilot.seconds, 'Throughput pilot differs from the execution plan');
  const jobs = scheduleRegistered(m);
  const split = splitRegistered(m, jobs, r.execution, rate);
  let bank: unknown;
  if (m.positionBank) {
    const bankFile = inside(root, m.positionBank.file);
    requireLab(fileHash(bankFile) === m.positionBank.sha256, 'Position bank bytes differ');
    bank = readJson(bankFile);
  }
  return { manifest: m, registration: r, jobs, ...split, bank, baselineSha256: ref.baselineSha256 };
}

/**
 * The stopping rule of every registered campaign. A registered campaign is a fixed holdout: it plays
 * every scheduled game and never stops early. The study options `--sprt` and `--adaptive` do not apply to it.
 */
export const REGISTERED_STOPPING = 'registered-fixed-holdout';

const DECIMAL = /^-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i;
const decimal = (text: string, label: string): number => {
  const t = text.trim();
  requireLab(DECIMAL.test(t) && Number.isFinite(Number(t)), `Invalid number for ${label}: ${text}`);
  return Number(t);
};

/**
 * An SPRT config from `--sprt elo0,elo1` (normalized Elo) and the optional alpha and beta (default 0.05).
 * Refuses non-finite numbers, elo0 >= elo1, and alpha or beta outside (0, 0.5).
 */
export function parseSprt(spec: string, alpha = '0.05', beta = '0.05'): SprtConfig {
  const parts = spec.split(',');
  requireLab(parts.length === 2, 'Use --sprt elo0,elo1 (normalized Elo)');
  const cfg = { elo0: decimal(parts[0], '--sprt'), elo1: decimal(parts[1], '--sprt'), alpha: decimal(alpha, '--sprt-alpha'), beta: decimal(beta, '--sprt-beta') };
  try { return validateSprt(cfg); }
  catch (e) { throw new LabError(e instanceof Error ? e.message : String(e)); }
}

/**
 * A matchmaker band from `--band lo,hi`: the fair band of the mean pair score, in [0, 1]. Refuses
 * non-finite numbers, lo >= hi, bounds outside [0, 1], and the whole of [0, 1] (it clears every arm at once).
 */
export function parseBand(spec: string): Band {
  const parts = spec.split(',');
  requireLab(parts.length === 2, 'Use --band lo,hi (the mean pair score, 0 to 1)');
  const lo = decimal(parts[0], '--band'), hi = decimal(parts[1], '--band');
  requireLab(lo >= 0 && lo < hi && hi <= 1, `Use --band lo,hi with 0 <= lo < hi <= 1 (the mean pair score): ${spec}`);
  requireLab(lo > 0 || hi < 1, 'A --band of 0,1 clears every arm at once');
  return { lo: lo + 0, hi };
}
