import { lstatSync } from 'node:fs';
import { join } from 'node:path';
import { digest } from '../../sim/identity';
import { readJson, requireLab, rowKey, same, type CampaignRun, type ExitCode } from './campaign';
import { pairPositionReadings, type PositionReading } from './positions';
import { gameFact, registeredStats, type GameFact } from './registered-stats';
import { neutralGrades } from './runners';
import { exclusiveJson, readRows, runFiles } from './storage';
import type { LabJob, LabRecord } from './types';

export function campaignHeader(run: CampaignRun) {
  return {
    schema: 'king-down/lab2-run/2', campaign: run.manifest.id, sourceId: run.manifest.sourceId,
    manifestDigest: run.registration.manifestDigest, scheduleDigest: run.scheduleDigest,
    shards: run.registration.execution.shardDigests, endProfile: run.manifest.defaults.endProfile,
    host: run.manifest.hostGuard, workerCount: run.manifest.workers,
  };
}

interface ShardFiles { path: string; partial?: string; jobs: readonly LabJob[] }

export async function collectGames(shards: readonly ShardFiles[], src: string,
  reduce: (record: LabRecord, job: LabJob) => void) {
  const jobs = shards.flatMap(s => s.jobs), seen = new Map<string, string>();
  const scheduled = new Map(jobs.map(j => {
    requireLab(j.expected && j.expected.sourceId === src && j.expected.startKey, 'Invalid scheduled key');
    return [rowKey(j.expected.arm, j.expected.block, j.expected.color), j];
  }));
  requireLab(jobs.length && scheduled.size === jobs.length, 'Empty or duplicate scheduled keys');
  const opposite = (r: NonNullable<LabJob['expected']>): string => rowKey(r.arm, r.block, r.color === 'white' ? 'black' : 'white');
  for (const j of jobs) requireLab(scheduled.has(opposite(j.expected!)), 'Unpaired scheduled game');
  let missingShard = false;
  const receipts: { gameKeys: number; completed: number; bytes: string }[] = [];
  for (const { path, partial, jobs: subset } of shards) {
    const completed = lstatSync(path, { throwIfNoEntry: false });
    const incomplete = partial && lstatSync(partial, { throwIfNoEntry: false });
    requireLab(!(completed && incomplete), 'Completed and partial shard both exist');
    if (!completed) missingShard = true;
    if (!completed && !incomplete) continue;
    let count = 0;
    const { bytes } = await readRows(completed ? path : partial!, subset, src, (key, row, hash) => {
      if (seen.has(key)) {
        requireLab(seen.get(key) === hash, 'Conflicting retry');
        return;
      }
      seen.set(key, hash);
      count++;
      reduce(row, scheduled.get(key)!);
    });
    receipts.push({ gameKeys: subset.length, completed: count, bytes });
  }
  for (const key of seen.keys()) requireLab(seen.has(opposite(scheduled.get(key)!.expected!)), 'Orphan color');
  requireLab(seen.size === scheduled.size && !missingShard, 'Missing complete blocks or unpublished shards', 3);
  return { games: seen.size, shards: receipts };
}

export async function collectCampaign(run: CampaignRun, out: string, positionsPath?: string) {
  const m = run.manifest;
  const paths = run.shards.map((jobs, k) => {
    const { jsonl } = runFiles(out, m.id, { k, n: run.shards.length });
    return { path: jsonl, partial: jsonl + '.part', jobs };
  });
  const header = readJson(runFiles(out, m.id).header);
  requireLab(same(header, campaignHeader(run)), 'Collection header differs from the registered run');
  const facts: GameFact[] = [];
  const collected = await collectGames(paths, m.sourceId, (row, job) => {
    if (row.gradeWhiteCp) {
      requireLab(same(row.gradeWhiteCp, neutralGrades(job, { startFen: row.startFen!, moves: row.moves })), 'Neutral grade differs from replay');
    }
    facts.push(gameFact(row));
  });
  requireLab(m.track !== 'T1-02' || positionsPath, 'Missing paired position evidence', 3);
  let positions: PositionReading[] | undefined;
  let pairs: ReturnType<typeof pairPositionReadings> = [];
  if (positionsPath) {
    requireLab(m.track === 'T1-02' && run.bank, 'Position evidence is outside this campaign');
    pairs = pairPositionReadings(run.bank, readJson(positionsPath), m.defaults.search);
    positions = pairs.flat();
  }
  // File arrival and worker order do not change the aggregate or its receipt.
  facts.sort((a, b) => a.block - b.block || a.arm.localeCompare(b.arm));
  const stats = registeredStats(m, run.registration, facts, pairs);
  const evidence = {
    schema: 'king-down/scoped-evidence/1', scope: m.track, commitSha: m.commitSha, sourceId: m.sourceId,
    targetsSha256: m.targetDigest, baselineSha256: run.baselineSha256, campaignDigest: run.registration.manifestDigest,
    metrics: stats.metrics, ...(positions && { positionReadings: positions }),
  };
  const evidenceDigest = digest(evidence);
  const pinned = run.registration.evidenceDigest;
  requireLab(!pinned || pinned === evidenceDigest, 'Collection differs from its independent evidence receipt');
  const receipt = {
    schema: 'king-down/lab2-collection/1', campaign: m.id, scheduleDigest: run.scheduleDigest, ...collected,
    evidenceDigest, checks: stats.checks, positionAgreement: stats.positionAgreement,
  };
  exclusiveJson(join(out, m.id + '.collection.json'), receipt, true);
  exclusiveJson(join(out, m.id + '.evidence.json'), evidence, true);
  const code: ExitCode = stats.code === 0 && !pinned ? 3 : stats.code;
  return {
    code, games: collected.games, evidenceDigest,
    reason: !pinned ? 'Independent evidence receipt is absent' : undefined, checks: stats.checks,
  };
}
