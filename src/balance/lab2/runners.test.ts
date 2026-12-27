import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterAll, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => { process.env.KING_DOWN_RESULTS_DIR = `${process.env.TMPDIR ?? '/tmp'}/kingdown-lab-test-${process.pid}`; });

import { evaluatorName } from '../../ai/eval';
import { ruleDiff, RULES, setRules } from '../../rules/rules';
import { gameRules, schedule } from './contexts';
import { cardPlays, evalFiles, playLabJob, readLegacyRecords, readRun, runFiles, runJobs } from './runners';
import type { LabMode, ModeOptions } from './types';

const opts = (mode: LabMode, extra: Partial<ModeOptions> = {}): ModeOptions => ({
  mode, pairs: 1, seed: 2026, search: { depth: 1 }, maxPlies: 40, openingRandomPlies: 4, multiPv: true, ...extra,
});
const dir = mkdtempSync(join(tmpdir(), 'kd-lab2-run-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('playLabJob', () => {
  it('plays residual against linear with a full trace, records the cards played, and restores the shipped state', () => {
    const job = schedule(opts('eval-parity'))[0];
    const r = playLabJob(job, job.evaluators.includes('residual') ? evalFiles(dir) : undefined);
    expect(r.plies).toBeGreaterThan(0);
    expect(r.evaluators).toEqual(['residual', 'linear']);
    expect(r.moves.some(m => m.cp !== undefined)).toBe(true);
    expect(r.moves.some(m => m.gap !== undefined)).toBe(true); // multiPv: the decision cost has data
    expect(r.lead.uncertaintyLate).toBeGreaterThanOrEqual(0);
    expect(r.lead.uncertaintyLate).toBeLessThanOrEqual(1);
    expect(r.subjectScore).toBe(r.subjectWhite ? r.result : 1 - r.result);
    // At fixed depth the game is repeatable; this one plays cards (Burn, Salvation).
    expect(r.cardPlays.length).toBeGreaterThan(0);
    for (const p of r.cardPlays) {
      expect(r.hands[p.side]).toContain(p.card);
      expect(r.moves[p.ply].by).toBe(p.side);
      expect(r.moves[p.ply].lan).toMatch(/![A-Z]|!$|~|@/);
    }
    expect(r.src).toMatch(/^kd-source-v1:[0-9a-f]{64}$/);
    expect(r.specKey).toBe(job.specKey);
    expect(evaluatorName()).toBe('linear');
    expect(ruleDiff(RULES)).toEqual({});
    expect(playLabJob(job, evalFiles(dir)).moves.map(m => m.lan)).toEqual(r.moves.map(m => m.lan));
  }, 20_000);

  it('plays an always-on king beside a hand', () => {
    const job = schedule(opts('powers-x-cards', { cards: ['Control'] }))[0];
    expect(job.kings).toEqual(['Spirit:HolyLight', 'none']);
    const r = playLabJob(job, job.evaluators.includes('residual') ? evalFiles(dir) : undefined);
    expect(r.kings).toEqual(['Spirit:HolyLight', 'none']);
    expect(r.turns).toBeGreaterThanOrEqual(Math.ceil(r.plies / 2) - 1);
  });
});

describe('runJobs', () => {
  it('writes one line per game, resumes by game id, and refuses another run under the same id', async () => {
    const jobs = schedule(opts('hold-cal', { cards: ['Control'], holdScale: [0], maxPlies: 12 }));
    const header = { test: 1 };
    const log = (): void => {};
    expect(await runJobs(jobs, { out: dir, id: 'r1', workers: 1, header, log })).toBe(2);
    expect(await runJobs(jobs, { out: dir, id: 'r1', workers: 1, header, log })).toBe(0);
    expect(readRun(dir, 'r1').map(r => r.gameId)).toEqual([0, 1]);
    await expect(runJobs(jobs, { out: dir, id: 'r1', workers: 1, header: { test: 2 }, log })).rejects.toThrow(/another run/);
    appendFileSync(runFiles(dir, 'r1').jsonl, '{"torn');
    expect(() => readRun(dir, 'r1')).toThrow(/Incomplete line/);
    const rows = readLegacyRecords([runFiles(dir, 'r1').jsonl]);
    expect(rows).toHaveLength(2);
    const legacy = join(dir, 'legacy.jsonl');
    writeFileSync(legacy, rows.map(r => JSON.stringify(r)).join('\n'));
    expect(readLegacyRecords([legacy])).toEqual(rows);
  });

  it('names shard files apart and reads them back with the main file', async () => {
    const jobs = schedule(opts('cards4', { maxPlies: 12 })).slice(0, 2);
    await runJobs(jobs, { out: dir, id: 'r2', workers: 1, shard: { k: 0, n: 2 }, header: {}, log: () => {} });
    expect(runFiles(dir, 'r2', { k: 0, n: 2 }).jsonl).toMatch(/r2\.shard0of2\.jsonl$/);
    expect(readRun(dir, 'r2')).toHaveLength(2);
  });
});

it('records a last-ply mate in both end profiles', () => {
  const [base] = schedule(opts('cards4', { maxPlies: 1, openingRandomPlies: 0, search: { depth: 2 } }));
  for (const endProfile of ['natural', 'throughput'] as const) {
    const record = playLabJob({
      ...base, fen: '7k/8/5KQ1/8/8/8/8/8 w - - 0 1', hands: [[], []],
      endProfile, adjudication: { resignCp: 1, resignPlies: 1 },
    });
    expect(record.moves.map(m => m.lan)).toEqual(['Qg6-g7']);
    expect(record).toMatchObject({ endProfile, reason: 'checkmate', rulesStatus: 'checkmate', result: 1, cutoff: null });
  }
});

it('attributes MirrorB spending to the holder and Freeze as its copied effect on both colors', () => {
  try {
    for (const side of [0, 1] as const) {
      const fen = side === 0 ? '4k3/7p/8/8/8/8/8/4K3 w - - 0 1' : '4k3/8/8/8/8/8/7P/4K3 b - - 0 1';
      const hands: [[], ['MirrorB', 'Freeze']] | [['MirrorB', 'Freeze'], []] = side ? [[], ['MirrorB', 'Freeze']] : [['MirrorB', 'Freeze'], []];
      setRules(gameRules(['none', 'none'], hands));
      const moves = [{ lan: side ? '!F:h2!Z' : '!F:h7!Z', ms: 0, legal: 1 }];
      expect(cardPlays({ gameId: 0, startFen: fen, moves }, hands)).toEqual([{ side, card: 'MirrorB', effect: 'Freeze', ply: 0 }]);
    }
  } finally { setRules(); }
});

it('observes an early cutoff in a matched natural continuation', () => {
  const [base] = schedule(opts('cards4', { maxPlies: 1, openingRandomPlies: 0, search: { depth: 1 } }));
  const j = { ...base, fen: '7k/8/8/8/8/8/Q7/K7 w - - 0 1', hands: [[], []] as [[], []],
    adjudication: { resignCp: 1, resignPlies: 1 }, continuationKey: 'matched-test-start' };
  const natural = playLabJob({ ...j, endProfile: 'natural' });
  const throughput = playLabJob({ ...j, endProfile: 'throughput' });
  const standalone = playLabJob({ ...j, endProfile: 'natural', continuationKey: undefined });
  expect(natural).toMatchObject({ reason: 'plyCap', rulesStatus: 'playing', result: 0.5, cutoff: throughput.cutoff, continuationKey: j.continuationKey });
  expect(throughput).toMatchObject({ reason: 'adjudicatedResign', rulesStatus: 'playing', result: 1 });
  expect(standalone).toMatchObject({ reason: 'plyCap', cutoff: { reason: 'plyCap', ply: 1, result: 0.5 }, continuationKey: null });
});
