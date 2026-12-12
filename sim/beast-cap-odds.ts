import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isMainThread, parentPort, workerData } from 'node:worker_threads';
import { KNIGHT_V, setEvaluator } from '../src/ai/eval';
import { DEFAULT_RULES } from '../src/rules/rules';
import { elo } from '../src/sim/analyze';
import { valueSpecs } from '../src/sim/experiments';
import { playGame } from '../src/sim/game';
import { sourceId } from '../src/sim/identity';
import { mulberry32 } from '../src/sim/rng';
import { assertSimulationBudget } from '../src/sim/run';
import { buildJobs, DEFAULTS, OUT_DIR, parseFlags, type Job, type RunSpec } from '../src/sim/spec';
import { tsWorker } from '../src/sim/ts-worker';
import { drawDeal, play } from './beast-cap-deal';

const dealSalt = 0x5f3759df;
const septemberEloPerPawn = 64;

function deal(seed: number) {
  const { pair, hand } = drawDeal(mulberry32(seed), 'default-white');
  return play.rules('both', pair, [hand, hand]);
}

interface Task { job: Job; pawn: boolean; max: 0 | 3 }
interface Row {
  key: string; pair: number; pawn: boolean; swapped: boolean; max: number;
  result: number; plies: number; reason: string; ms: number; longest: number;
}
const key = ({ job, pawn, max }: Task) => `${pawn ? 'pawn' : max}:${job.gameId}`;

function game(spec: RunSpec, task: Task): Row {
  const { job, pawn, max } = task;
  const rules = { ...deal(job.seed ^ dealSalt), beastChainMax: max };
  const r = playGame({ ...spec, rules }, job);
  if (r.moves.slice(r.openingPlies).some(m => m.effectiveEvaluator !== 'linear')) throw Error('Not linear');
  const longest = Math.max(0, ...r.moves.filter(m => m.lan.startsWith('S')).map(m => m.lan.split('x').length - 1));
  if ((pawn && longest) || (max && longest > max)) throw Error('Unexpected Beast chain');
  return { key: key(task), pair: job.pairId, pawn, swapped: job.colourSwapped, max, result: r.result,
    plies: r.plies, reason: r.reason, ms: r.ms, longest };
}

function tasks(spec: RunSpec) {
  const [beast, pawn] = valueSpecs(spec, 'N', 'S');
  const odds = buildJobs({ ...pawn, seed: spec.seed + 1, games: spec.games * 2 });
  const queue: Task[] = [];
  for (const job of buildJobs(beast)) {
    for (const max of [0, 3] as const) queue.push({ job, pawn: false, max });
    for (const index of [2 * job.gameId, 2 * job.gameId + 1]) queue.push({ job: odds[index], pawn: true, max: 0 });
  }
  return queue;
}

const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
function varianceOfMean(a: number[]) {
  const m = mean(a);
  return mean(a.map(x => (x - m) ** 2)) / (a.length - 1);
}
const z = 1.96;
const interval = (estimate: number, variance: number) => {
  const half = z * Math.sqrt(variance);
  return { estimate, ci95: [estimate - half, estimate + half] };
};
const slope = (p: number) => 400 / (Math.LN10 * p * (1 - p));

function arm(rows: Row[], pawn = false) {
  const scores: number[] = [];
  for (const row of rows) {
    const score = row.swapped ? 1 - row.result : row.result;
    scores[row.pair] = (scores[row.pair] ?? 0) + (pawn ? 1 - score : score) / 2;
  }
  const p = mean(scores);
  if (p <= 0 || p >= 1) throw Error('Sweep: no finite Elo estimate');
  const scoreVariance = pawn
    ? mean(Array.from({ length: 8 }, (_, file) => varianceOfMean(scores.filter((_, i) => i % 8 === file)))) / 8
    : varianceOfMean(scores);
  const variance = slope(p) ** 2 * scoreVariance;
  const summary = {
    games: rows.length, pentanomial: [0, 1, 2, 3, 4].map(i => scores.filter(x => x * 4 === i).length),
    score: interval(p, scoreVariance), elo: interval(elo(p), variance),
    draws: rows.filter(r => r.result === 0.5).length, plyCaps: rows.filter(r => r.reason === 'plyCap').length,
    chainsOver3: rows.filter(r => r.longest > 3).length,
  };
  return { scores, p, variance, summary };
}

function report(rows: Row[]) {
  const base = arm(rows.filter(r => !r.pawn && r.max === 0));
  const cap = arm(rows.filter(r => !r.pawn && r.max === 3));
  const pawn = arm(rows.filter(r => r.pawn), true);
  const d = elo(pawn.p), a = d * d - z * z * pawn.variance;
  const usable = d > 20 && a > 0;
  function fieller(n: number, variance: number, offset = 0) {
    if (!usable) return null;
    const radius = z * Math.sqrt(n * n * pawn.variance + a * variance);
    return { estimate: offset + n / d, ci95: [offset + (n * d - radius) / a, offset + (n * d + radius) / a] };
  }
  function septemberScale(n: number, variance: number, offset = 0) {
    return interval(offset + n / septemberEloPerPawn, variance / septemberEloPerPawn ** 2);
  }
  function price(x: typeof base) {
    const value = fieller(elo(x.p), x.variance, KNIGHT_V / 100);
    return { ...x.summary, pawns: value, outsideLinearBand: usable ? Math.abs(elo(x.p) / d) > 1.5 : null,
      fixed64Sensitivity: septemberScale(elo(x.p), x.variance, KNIGHT_V / 100) };
  }
  const diff = cap.scores.map((x, i) => x - base.scores[i]);
  const eloDiff = elo(cap.p) - elo(base.p);
  const variance = varianceOfMean(cap.scores.map((x, i) => slope(cap.p) * x - slope(base.p) * base.scores[i]));
  const changedPairs = diff.filter(x => x !== 0).length;
  const noChangesUpper95 = 1 - 0.05 ** (1 / diff.length);
  return {
    pawn: { ...pawn.summary, usable, scoresByFile: Array.from({ length: 8 }, (_, f) => mean(pawn.scores.filter((_, i) => i % 8 === f))) },
    unlimited: price(base), max3: price(cap),
    max3MinusUnlimited: {
      changedPairs, higher: diff.filter(x => x > 0).length, lower: diff.filter(x => x < 0).length,
      score: changedPairs ? interval(mean(diff), varianceOfMean(diff)) : { estimate: 0, ci95: [-noChangesUpper95, noChangesUpper95] },
      elo: changedPairs ? interval(eloDiff, variance) : { estimate: 0, ci95: null },
      pawns: changedPairs ? fieller(eloDiff, variance) : null,
      fixed64Sensitivity: changedPairs ? septemberScale(eloDiff, variance) : null,
    },
  };
}

async function run() {
  const flags = parseFlags(process.argv.slice(2));
  const depth = Number(flags.depth), pairs = Number(flags.pairs), seed = Number(flags.seed);
  const workers = Number(flags.workers ?? 4);
  if (![3, 4].includes(depth) || !Number.isSafeInteger(pairs) || pairs < 8 || pairs % 4
    || !Number.isSafeInteger(seed) || !Number.isSafeInteger(workers) || workers < 1) {
    throw Error('tsx sim/beast-cap-odds.ts --seed 77 --depth 3 --pairs 176 --workers 4 [--out DIR]');
  }
  if (!DEFAULT_RULES.beastChains || DEFAULT_RULES.promotionSet !== 'standard') throw Error('Check shared pawn calibration');
  const id = `beast-cap-odds-d${depth}-s${seed}`;
  const spec: RunSpec = { id, seed, ai: { depth }, ...DEFAULTS, games: 2 * pairs, ruleBase: 'product', endProfile: 'throughput' };
  const dir = String(flags.out ?? OUT_DIR);
  const file = join(dir, `${id}.jsonl`);
  const todo = new Map(tasks(spec).map(task => [key(task), task]));
  const rows = new Map<string, Row>();
  const src = sourceId();
  if (existsSync(file)) {
    for (const line of readFileSync(file, 'utf8').trim().split('\n')) {
      const row = JSON.parse(line);
      if (row.src !== src || row.id !== id || !todo.delete(row.key)) throw Error('Incompatible or duplicate record');
      rows.set(row.key, row);
    }
  }
  assertSimulationBudget(todo.size, workers);
  mkdirSync(dir, { recursive: true });
  const queue = todo.values();
  const start = Date.now();
  await Promise.all(Array.from({ length: Math.min(workers, todo.size) }, () => new Promise<void>((resolve, reject) => {
    const worker = tsWorker(new URL(import.meta.url), { workerData: spec });
    const next = () => {
      const task = queue.next();
      if (task.done) worker.postMessage(null);
      else worker.postMessage(task.value);
    };
    worker.on('message', (row: Row) => {
      appendFileSync(file, JSON.stringify({ ...row, src, id }) + '\n');
      rows.set(row.key, row);
      if (rows.size % 32 === 0) console.error(`${id}: ${rows.size}/${pairs * 8}, ${(Date.now() - start) / 1000}s`);
      next();
    });
    worker.on('error', reject);
    worker.on('exit', code => code ? reject(new Error(`Worker exit ${code}`)) : resolve());
    next();
  })));
  if (rows.size !== pairs * 8) throw Error('Missing games');
  console.log(JSON.stringify({ id, pairs, src, ...report([...rows.values()]) }, null, 2));
}

if (isMainThread) await run();
else {
  setEvaluator('linear');
  parentPort!.on('message', (task: Task | null) => {
    if (task) parentPort!.postMessage(game(workerData, task));
    else parentPort!.close();
  });
}
