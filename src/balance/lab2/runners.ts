/**
 * Balance Lab 2.0 runners: play lab jobs with `playGame`, in this thread or in worker threads, one
 * JSON line per game. A run resumes by game id; its header (`<id>.lab2.json`) must match.
 */
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isMainThread, parentPort, workerData } from 'node:worker_threads';
import type { Worker } from 'node:worker_threads';
import { captureEvalState, evaluate, setEvalParams, VALUES } from '../../ai/eval';
import { leafPowers, setPowerHold, withPowerHold } from '../../ai/search';
import { G, TAG_POWER } from '../../rules/engine';
import { RULES, setRules } from '../../rules/rules';
import type { CardName } from '../../rules/rules';
import { playGame } from '../../sim/game';
import { resolvedPatch } from '../../sim/rule-base';
import type { GameRecord } from '../../sim/game';
import { leadMetrics } from '../../sim/metrics';
import { replayRecord } from '../../sim/replay';
import { digest, sourceId } from '../../sim/identity';
import { tsWorker } from '../../sim/ts-worker';
import { evaluatorTables, gameSpec, LAB_ROOT, REGISTERED_HOLD, schedule } from './contexts';
import type { EvalFiles } from './contexts';
import type { CardPlay, LabJob, LabRecord, ModeOptions } from './types';
import { Game } from '../../game';
import { readJson, requireLab, same, whole } from './campaign';
import { runFiles, runShard, validateRecord } from './storage';
export { runFiles } from './storage';

/** Write the same shipped tables for both evaluators. */
const fileCache = new Map<string, EvalFiles>();
export function evalFiles(out = tmpdir()): EvalFiles {
  const hit = fileCache.get(out);
  if (hit) return hit;
  const dir = mkdtempSync(join(out, 'kd-lab2-eval-'));
  const files = { linear: join(dir, 'linear.json'), residual: join(dir, 'residual.json') };
  writeFileSync(files.linear, JSON.stringify(evaluatorTables('linear')), { flag: 'wx' });
  writeFileSync(files.residual, JSON.stringify(evaluatorTables('residual')), { flag: 'wx' });
  fileCache.set(out, files);
  return files;
}
function verifyEvalFiles(files: EvalFiles | undefined): void {
  if (!files) return;
  for (const name of ['linear', 'residual'] as const) {
    if (readFileSync(files[name], 'utf8') !== JSON.stringify(evaluatorTables(name))) throw new Error('Lab evaluator file changed: ' + name);
  }
}

/** The cards each side played, from the hand bits of `Position.used`. Needs the game's rules set. */
export function cardPlays(rec: Pick<GameRecord, 'gameId' | 'startFen' | 'moves'>, hands: readonly [readonly CardName[], readonly CardName[]]): CardPlay[] {
  const out: CardPlay[] = [];
  if (!hands[0].length && !hands[1].length) return out;
  replayRecord(rec, (pos, move, next, ply) => {
    const c = pos.turn;
    const before = pos.used?.[c] ?? 0, after = next.used?.[c] ?? 0;
    const fresh = after & ~before;
    for (let k = 0; k < hands[c].length; k++) if (fresh >> k & 1) {
      out.push({ side: c, card: hands[c][k], ply, ...(move.via && move.power && { effect: TAG_POWER[move.power] }) });
    }
  });
  return out;
}

/**
 * Full moves (a White turn and a Black turn), not plies: count the changes of mover, since a
 * Haste-shaped move or a free mark takes two plies of one side.
 */
export function turnsOf(rec: GameRecord): number {
  const sides = rec.moves.reduce((n, m, i) => n + (i === 0 || (m.by ?? i & 1) !== (rec.moves[i - 1].by ?? (i - 1) & 1) ? 1 : 0), 0);
  return Math.ceil(sides / 2);
}

export function neutralGrades(j: LabJob, rec: Pick<GameRecord, 'startFen' | 'moves'>): number[] {
  const { spec } = gameSpec(j, { linear: '', residual: '' });
  const prior = { ...RULES }, evaluation = captureEvalState();
  try {
    const played = resolvedPatch(spec.rules, spec.ruleBase); // the patch that playGame set for this game
    setRules(played);
    setEvalParams(evaluatorTables('linear'));
    const game = new Game(j.backRank, played);
    game.load(game.context.fromFen(rec.startFen));
    return withPowerHold(REGISTERED_HOLD, () => rec.moves.map(({ lan }) => {
      const { pos } = game;
      const side = pos.turn;
      const waiting = (pos.waiting?.[side] ?? 0) - (pos.waiting?.[side ^ 1] ?? 0);
      const cp = (evaluate(pos) + leafPowers(pos).term + waiting * VALUES[G]) * (side === 0 ? 1 : -1);
      if (game.playLan([lan]) !== 1) throw new Error('Illegal move in neutral grade: ' + lan);
      return cp;
    }));
  } finally {
    setEvalParams(evaluation);
    Object.assign(RULES, prior);
  }
}

let source: string | undefined;
/** Play one lab job and keep what the lab reports. Restores the shipped evaluation and rules after. */
export function playLabJob(j: LabJob, files?: EvalFiles, stamp = source ??= sourceId(LAB_ROOT)): LabRecord {
  if (!files && (j.expected || j.evaluators.some(e => e !== 'linear'))) files = evalFiles();
  const { spec, job } = gameSpec(j, files);
  setEvalParams();
  try {
    const rec = playGame(spec, job);
    const rulesNow = { ...RULES };
    const plays = cardPlays(rec, j.hands);
    return {
      mode: j.mode, arm: j.arm, gameId: j.gameId, pairId: j.pairId, pair: j.pair, subjectWhite: j.subjectWhite,
      white: j.white, black: j.black, seed: j.seed, backRank: j.backRank, kings: j.kings, hands: j.hands, evaluators: j.evaluators,
      result: rec.result, subjectScore: j.subjectWhite ? rec.result : 1 - rec.result,
      reason: rec.reason, plies: rec.plies, turns: turnsOf(rec), ms: rec.ms,
      lead: leadMetrics(rec, rulesNow), cardPlays: plays, moves: rec.moves,
      src: stamp, specKey: j.specKey, startFen: rec.startFen,
      endProfile: rec.endProfile, rulesStatus: rec.rulesStatus, cutoff: rec.cutoff, continuationKey: rec.continuationKey,
      ...(j.expected && {
        ...j.expected, stratum: j.stratum,
        ...(j.mode === 'cards4' && j.arm === 'four-mirror' && { gradeWhiteCp: neutralGrades(j, rec) }),
      }),
    };
  } finally {
    setEvalParams();
    setPowerHold();
    setRules();
  }
}

/** Read completed study shards. Historical imports use a separate path. */
export function readRun(out: string, id: string): LabRecord[] {
  const { header } = runFiles(out, id);
  if (!existsSync(out)) return [];
  const names = readdirSync(out).filter(f => f === `${id}.jsonl` || (f.startsWith(`${id}.shard`) && f.endsWith('.jsonl')));
  if (!names.length) return [];
  const rows = readStudyRows(names.map(f => join(out, f)), false);
  const saved = readJson(header) as { schema?: string; options?: ModeOptions; src?: string; scheduleDigest?: string };
  if (saved.schema === 'king-down/lab2-study/2') {
    requireLab(saved.options && saved.src === sourceId(LAB_ROOT, { fresh: true }), 'Study source differs from this checkout');
    const jobs = schedule(saved.options);
    requireLab(saved.scheduleDigest === digest(jobs), 'Study schedule differs from the header');
    for (const row of rows) {
      const job = jobs[row.gameId];
      requireLab(job, 'Foreign study game');
      validateRecord(row, job, saved.src, true);
    }
  }
  return rows;
}

function readStudyRows(paths: readonly string[], legacy: boolean): LabRecord[] {
  const seen = new Map<string, LabRecord>();
  for (const p of paths) {
    const raw = readFileSync(p, 'utf8');
    if (!legacy && !raw.endsWith('\n')) throw new Error('Incomplete line in ' + p);
    const lines = raw.split('\n');
    for (const [i, line] of lines.entries()) {
      if (!line.trim()) continue;
      let r: LabRecord;
      try { r = JSON.parse(line) as LabRecord; }
      catch (e) {
        if (legacy && i === lines.length - 1 && !raw.endsWith('\n')) break;
        throw e;
      }
      if (r.startKey !== undefined || r.sourceId !== undefined) throw new Error('Use collect for registered game rows');
      if (!legacy) {
        requireLab(r.endProfile === 'natural' || r.endProfile === 'throughput', 'Use import for historical game rows');
        requireLab(typeof r.mode === 'string' && typeof r.arm === 'string' && whole(r.gameId) && whole(r.pair) &&
          /^kd-source-v1:[a-f0-9]{64}$/.test(r.src) && /^[a-f0-9]{64}$/.test(r.specKey) && [0, 0.5, 1].includes(r.result) &&
          Array.isArray(r.moves) && r.plies === r.moves.length, 'Invalid study row');
      }
      const k = JSON.stringify([r.mode, r.gameId]);
      if (seen.has(k) && !same(seen.get(k), r)) throw new Error('Conflicting retry in ' + p);
      seen.set(k, r);
    }
  }
  return [...seen.values()].sort((a, b) => a.mode.localeCompare(b.mode) || a.gameId - b.gameId);
}

export const readLegacyRecords = (paths: readonly string[]): LabRecord[] => readStudyRows(paths, true);

export interface RunOptions {
  out: string;
  id: string;
  workers: number;
  shard?: { k: number; n: number };
  header: Record<string, unknown>;
  log?: (line: string) => void;
}

export async function runJobs(jobs: readonly LabJob[], o: RunOptions): Promise<number> {
  const log = o.log ?? console.log;
  const f = runFiles(o.out, o.id, o.shard);
  const src = sourceId(LAB_ROOT, { fresh: true });
  for (const job of jobs) if (job.expected && job.expected.sourceId !== src) throw new Error('Game source differs from the scheduled source');
  let files: EvalFiles | undefined;
  return runShard(f, o.header, jobs, src, async (todo, write) => {
    log(`[${o.id}] ${jobs.length} games, ${todo.length} to play, ${Math.min(o.workers, todo.length)} workers`);
    if (!todo.length) return;
    files = todo.some(j => j.expected || j.evaluators.some(e => e !== 'linear')) ? evalFiles(o.out) : undefined;
    verifyEvalFiles(files);
    let finished = 0;
    const save = (r: LabRecord): void => {
      write(r);
      log(`[${o.id}] ${++finished}/${todo.length} ${r.arm} (${r.reason}, ${r.plies} plies)`);
    };
    if (o.workers <= 1) {
      for (const j of todo) save(playLabJob(j, files, src));
      return;
    }

    const workers: Worker[] = [];
    let stopped = false;
    try {
      await new Promise<void>((resolve, reject) => {
        let next = 0;
        const fail = (err: unknown): void => { stopped = true; reject(err); };
        const send = (worker: Worker): void => {
          if (!stopped && next < todo.length) worker.postMessage(todo[next++]);
        };
        for (let i = 0; i < Math.min(o.workers, todo.length); i++) {
          const worker = tsWorker(new URL(import.meta.url), { workerData: { role: 'lab2', files, src } });
          workers.push(worker);
          worker.on('error', fail);
          worker.on('exit', code => { if (!stopped) fail(new Error(`Worker exited with code ${code}`)); });
          worker.on('message', (row: LabRecord) => {
            if (stopped) return;
            try {
              save(row);
              if (finished === todo.length) { stopped = true; resolve(); }
              else send(worker);
            } catch (err) { fail(err); }
          });
          send(worker);
        }
      });
    } finally {
      stopped = true;
      await Promise.allSettled(workers.map(w => w.terminate()));
    }
  }, () => {
    verifyEvalFiles(files);
    if (src !== sourceId(LAB_ROOT, { fresh: true })) throw new Error('Game source changed while running the shard');
  });
}

if (!isMainThread && (workerData as { role?: string } | null)?.role === 'lab2') {
  const { files, src } = workerData as { files?: EvalFiles; src: string };
  if (src !== sourceId(LAB_ROOT, { fresh: true })) throw new Error('Worker loaded a different game source');
  verifyEvalFiles(files);
  parentPort!.on('message', (j: LabJob) => parentPort!.postMessage(playLabJob(j, files, src)));
}
