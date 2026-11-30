/**
 * Balance Lab 2.0 runners: play lab jobs with `playGame`, in this thread or in worker threads, one
 * JSON line per game. A run resumes by game id; its header (`<id>.lab2.json`) must match.
 */
import { createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isMainThread, parentPort, workerData } from 'node:worker_threads';
import type { Worker } from 'node:worker_threads';
import { evalParams, setEvalParams } from '../../ai/eval';
import { setPowerHold } from '../../ai/search';
import { RULES, setRules } from '../../rules/rules';
import type { CardName } from '../../rules/rules';
import { playGame } from '../../sim/game';
import type { GameRecord } from '../../sim/game';
import { leadMetrics } from '../../sim/metrics';
import { replayRecord } from '../../sim/replay';
import { sourceId } from '../../sim/identity';
import { tsWorker } from '../../sim/ts-worker';
import { gameSpec } from './contexts';
import type { EvalFiles } from './contexts';
import type { CardPlay, LabJob, LabRecord } from './types';

/** Write the two evaluator files once per process (the shipped tables; only the evaluator differs). */
let evalDir: EvalFiles | null = null;
export function evalFiles(): EvalFiles {
  if (evalDir) return evalDir;
  const dir = join(tmpdir(), `kd-lab2-eval-${process.pid}`);
  mkdirSync(dir, { recursive: true });
  setEvalParams();
  const shipped = evalParams();
  const files = { linear: join(dir, 'linear.json'), residual: join(dir, 'residual.json') };
  writeFileSync(files.linear, JSON.stringify({ ...shipped, evaluator: 'linear' }));
  writeFileSync(files.residual, JSON.stringify({ ...shipped, evaluator: 'residual' }));
  return (evalDir = files);
}

/** The cards each side played, from the hand bits of `Position.used`. Needs the game's rules set. */
export function cardPlays(rec: GameRecord, hands: readonly [readonly CardName[], readonly CardName[]]): CardPlay[] {
  const out: CardPlay[] = [];
  if (!hands[0].length && !hands[1].length) return out;
  replayRecord(rec, (pos, _m, next, ply) => {
    const c = pos.turn;
    const before = pos.used?.[c] ?? 0, after = next.used?.[c] ?? 0;
    const fresh = after & ~before;
    for (let k = 0; k < hands[c].length; k++) if (fresh >> k & 1) out.push({ side: c as 0 | 1, card: hands[c][k], ply });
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

let src: string | null = null;
/** Play one lab job and keep what the lab reports. Restores the shipped evaluation and rules after. */
export function playLabJob(j: LabJob): LabRecord {
  const files = j.evaluators[0] !== 'linear' || j.evaluators[1] !== 'linear' ? evalFiles() : undefined;
  const { spec, job } = gameSpec(j, files);
  src ??= sourceId();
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
      src, specKey: j.specKey,
    };
  } finally {
    setEvalParams();
    setPowerHold();
    setRules();
  }
}

export interface RunFiles { jsonl: string; header: string }
export const runFiles = (out: string, id: string, shard?: { k: number; n: number }): RunFiles => ({
  jsonl: join(out, `${id}${shard ? `.shard${shard.k}of${shard.n}` : ''}.jsonl`),
  header: join(out, `${id}.lab2.json`),
});

/** Every record of a run id: its main file and its shard files, each game once. */
export function readRun(out: string, id: string): LabRecord[] {
  if (!existsSync(out)) return [];
  const names = readdirSync(out).filter(f => f === `${id}.jsonl` || (f.startsWith(`${id}.shard`) && f.endsWith('.jsonl')));
  return readRecords(names.map(f => join(out, f)));
}

/** Records from JSONL files; a torn last line (a stopped run) is skipped. */
export function readRecords(paths: readonly string[]): LabRecord[] {
  const seen = new Map<string, LabRecord>();
  for (const p of paths) {
    for (const line of readFileSync(p, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      let r: LabRecord;
      try { r = JSON.parse(line) as LabRecord; } catch { continue; }
      seen.set(`${r.mode}|${r.gameId}`, r);
    }
  }
  return [...seen.values()].sort((a, b) => a.mode.localeCompare(b.mode) || a.gameId - b.gameId);
}

export interface RunOptions {
  out: string;
  id: string;
  workers: number;
  shard?: { k: number; n: number };
  /** The header that the run's files must match (mode options, schedule size, source hash). */
  header: Record<string, unknown>;
  log?: (line: string) => void;
}

/** Play the jobs not yet in the run's files. Returns the number of games played now. */
export async function runJobs(jobs: readonly LabJob[], o: RunOptions): Promise<number> {
  const log = o.log ?? console.log;
  mkdirSync(o.out, { recursive: true });
  const f = runFiles(o.out, o.id, o.shard);
  const header = JSON.stringify(o.header, null, 2) + '\n';
  if (existsSync(f.header)) {
    if (readFileSync(f.header, 'utf8') !== header) throw new Error(`[${o.id}] ${f.header} holds another run; give this one a new --id`);
  } else writeFileSync(f.header, header);
  const done = new Set(readRun(o.out, o.id).map(r => r.gameId));
  const todo = jobs.filter(j => !done.has(j.gameId));
  log(`[${o.id}] ${jobs.length} games (${jobs.length - todo.length} done), ${Math.min(o.workers, todo.length)} workers -> ${f.jsonl}`);
  if (!todo.length) return 0;
  const stream = createWriteStream(f.jsonl, { flags: 'a' });
  const write = (r: LabRecord): void => { stream.write(JSON.stringify(r) + '\n'); };
  let finished = 0;
  try {
    if (o.workers <= 1) {
      for (const j of todo) { write(playLabJob(j)); finished++; log(`[${o.id}] ${finished}/${todo.length} ${j.arm}`); }
    } else {
      await new Promise<void>((resolve, reject) => {
        const workers: Worker[] = [];
        const retired = new Set<Worker>();
        let next = 0;
        for (let i = 0; i < Math.min(o.workers, todo.length); i++) {
          const w = tsWorker(new URL(import.meta.url), { workerData: { role: 'lab2' } });
          w.on('message', (r: LabRecord) => {
            write(r);
            finished++;
            log(`[${o.id}] ${finished}/${todo.length} ${r.arm} (${r.reason}, ${r.plies} plies)`);
            if (next < todo.length) w.postMessage(todo[next++]);
            else { retired.add(w); void w.terminate(); if (finished === todo.length) resolve(); }
          });
          w.on('error', reject);
          w.on('exit', code => { if (!retired.has(w)) reject(new Error(`[${o.id}] a worker exited (code ${code}) with ${todo.length - finished} games unplayed`)); });
          workers.push(w);
        }
        for (const w of workers) if (next < todo.length) w.postMessage(todo[next++]);
      });
    }
  } finally {
    await new Promise<void>(res => stream.end(res));
  }
  return finished;
}

if (!isMainThread && (workerData as { role?: string } | null)?.role === 'lab2') {
  parentPort!.on('message', (j: LabJob) => parentPort!.postMessage(playLabJob(j)));
}
