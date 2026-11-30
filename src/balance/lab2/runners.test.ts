import { appendFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => { process.env.KING_DOWN_RESULTS_DIR = `${process.env.TMPDIR ?? '/tmp'}/kingdown-lab2-test-${process.pid}`; });

import { evaluatorName } from '../../ai/eval';
import { ruleDiff, RULES } from '../../rules/rules';
import { schedule } from './contexts';
import { playLabJob, readRecords, readRun, runFiles, runJobs } from './runners';
import type { LabMode, ModeOptions } from './types';

const opts = (mode: LabMode, extra: Partial<ModeOptions> = {}): ModeOptions => ({
  mode, pairs: 1, seed: 2026, search: { depth: 1 }, maxPlies: 40, openingRandomPlies: 4, multiPv: true, ...extra,
});
const dir = mkdtempSync(join(tmpdir(), 'kd-lab2-run-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('playLabJob', () => {
  it('plays residual against linear with a full trace, records the cards played, and restores the shipped state', () => {
    const job = schedule(opts('eval-parity'))[0];
    const r = playLabJob(job);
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
    expect(r.src).toMatch(/^[0-9a-f]{12}$/);
    expect(r.specKey).toBe(job.specKey);
    expect(evaluatorName()).toBe('linear');
    expect(ruleDiff(RULES)).toEqual({});
    expect(playLabJob(job).moves.map(m => m.lan)).toEqual(r.moves.map(m => m.lan));
  });

  it('plays an always-on king beside a hand', () => {
    const job = schedule(opts('powers-x-cards', { cards: ['Control'] }))[0];
    expect(job.kings).toEqual(['Spirit:HolyLight', 'none']);
    const r = playLabJob(job);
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
    expect(readRecords([runFiles(dir, 'r1').jsonl])).toHaveLength(2);
  });

  it('names shard files apart and reads them back with the main file', async () => {
    const jobs = schedule(opts('cards4', { maxPlies: 12 })).slice(0, 2);
    await runJobs(jobs, { out: dir, id: 'r2', workers: 1, shard: { k: 0, n: 2 }, header: {}, log: () => {} });
    expect(runFiles(dir, 'r2', { k: 0, n: 2 }).jsonl).toMatch(/r2\.shard0of2\.jsonl$/);
    expect(readRun(dir, 'r2')).toHaveLength(2);
  });
});
