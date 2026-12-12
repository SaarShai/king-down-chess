import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { openStudyReceipts } from './lib/study-receipts.mjs';
import { reconcileCollection } from './reconcile-studies.mjs';
import { exportEvidence } from './study-evidence.mjs';

const collect = (root: string, source: string) => execFileSync('python3', ['-B', '-c', `
import runpy,sys
from pathlib import Path
store=runpy.run_path('tools/results-store.py')
store['merge'](Path(sys.argv[1]),Path(sys.argv[2]),'fixture')
`, root, source], { timeout: 2_000 });

it('collects private attempts twice without hiding lost launches or conflicting plans', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'study-collect-'));
  const source = join(dir, 'source'), root = join(dir, 'store');
  try {
    mkdirSync(source);
    mkdirSync(root);
    const store = openStudyReceipts(source);
    const study = store.registerStudy({
      id: 'fixture', kind: 'training', question: 'Fixture?', source: { commit: 'a'.repeat(40), contentSha256: 'b'.repeat(64) },
      rules: { name: 'fixture' }, setup: { test: true }, bot: { test: true }, budget: { steps: 1 },
      seeds: [0], metric: 'loss', stoppingRule: 'one step', schedule: [{ jobId: 'fit', seed: 0, artifactId: 'test' }],
    });
    await expect(store.dispatchAttempt('fixture', { host: 'fixture', provider: 'fixture', jobIds: ['fit'] },
      () => { throw new Error('lost'); })).rejects.toThrow('lost');
    const file = 'study-receipts/fixture/study.json';
    writeFileSync(join(source, 'study-receipts/fixture/.write-interrupted'), 'temporary');
    collect(root, source);
    collect(root, source);
    expect(statSync(join(root, file)).mode & 0o777).toBe(0o600);
    expect(statSync(join(root, 'study-receipts/fixture/.write-interrupted'), { throwIfNoEntry: false })).toBeUndefined();
    expect(reconcileCollection(root)).toMatchObject([{
      study: study.sha256, scheduled: 1, verified: 0, missing: 1, storageConflict: false,
      attempts: [{ dispatch: 'unknown', returned: 'unknown' }],
    }]);
    writeFileSync(join(source, file), 'different');
    collect(root, source);
    const printed = execFileSync(process.execPath, ['tools/reconcile-studies.mjs', root], { encoding: 'utf8', timeout: 2_000 });
    expect(JSON.parse(printed)).toMatchObject({ study: study.sha256, storageConflict: true });
    expect(printed).not.toContain('fixture');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it('quarantines a different plan with its attempts and still reports unrelated studies', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'study-collision-'));
  const source = join(dir, 'source'), root = join(dir, 'store');
  try {
    mkdirSync(source);
    mkdirSync(root);
    const plan = {
      id: 'collision', kind: 'training', question: 'One?', source: { commit: 'a'.repeat(40), contentSha256: 'b'.repeat(64) },
      rules: { fixture: true }, setup: { fixture: true }, bot: { fixture: true }, budget: { steps: 1 },
      seeds: [0], metric: 'loss', stoppingRule: 'one step', schedule: [{ jobId: 'fit', seed: 0, artifactId: 'test' }],
    };
    const first = openStudyReceipts(root), second = openStudyReceipts(source);
    const original = first.registerStudy(plan);
    const alternate = second.registerStudy({ ...plan, question: 'Two?' });
    const unrelated = second.registerStudy({ ...plan, id: 'unrelated' });
    const target = { host: 'fixture', provider: 'fixture', jobIds: ['fit'] };
    const refused = () => ({ status: 'refused', reason: 'Fixture' });
    await first.dispatchAttempt(plan.id, target, refused);
    const incoming = await second.dispatchAttempt(plan.id, target, refused);
    collect(root, source);
    collect(root, source);
    const conflict = { study: original.sha256, storageConflict: true };
    const check = () => expect(reconcileCollection(root)).toEqual(expect.arrayContaining([
      expect.objectContaining(conflict), expect.objectContaining({ study: unrelated.sha256, storageConflict: false }),
    ]));
    check();
    const path = join('study-receipts', plan.id, 'attempts', incoming.record.id);
    expect(first.reconcileStudy(plan.id).attempts).toHaveLength(1);
    expect(statSync(join(root, '.variants', alternate.sha256, path, 'attempt.json')).isFile()).toBe(true);
    cpSync(join(source, path), join(root, path), { recursive: true });
    check();
    expect(() => exportEvidence(plan.id, 'KD-2026-12-12-FIXTURE', root)).toThrow('conflicts');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
