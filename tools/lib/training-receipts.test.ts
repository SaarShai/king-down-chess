import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openStudyReceipts, sha256 } from './study-receipts.mjs';
import { recordTraining } from './training-receipts.mjs';

const sourceFixture = vi.hoisted(() => ({ policy: '' }));
vi.mock('node:fs', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs')>();
  return {
    ...fs,
    readFileSync: (path, options?) => sourceFixture.policy && String(path).endsWith('/tools/policy-train.ts')
      ? Buffer.from(sourceFixture.policy)
      : fs.readFileSync(path, options),
  };
});

let root: string;
const input = () => Buffer.from('synthetic training row');
const candidate = Buffer.from('synthetic candidate');
const sidecar = 'synthetic report';
const fixture = () => ({
  trainer: 'fixture', seed: 17, artifactId: 'candidate',
  inputs: [{ id: 'corpus', bytes: input(), expectedSha256: sha256(input()) }],
  outputs: { candidate: join(root, 'model.bin'), report: join(root, 'report.json') },
  rules: { fixture: true },
  setup: { split: 'fixture' },
  bot: { evaluator: 'fixture' },
  budget: { epochs: 2, batch: 1, positions: 1 },
  metric: 'Synthetic loss',
  stoppingRule: 'Return the fixture',
});
const options = () => ({ root, log: () => {} });

beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'training-receipts-')); });
afterEach(() => {
  sourceFixture.policy = '';
  rmSync(root, { recursive: true, force: true });
});

function inspect() {
  const ids = readdirSync(join(root, 'study-receipts'));
  expect(ids).toHaveLength(1);
  const result = openStudyReceipts(root).reconcileStudy(ids[0]);
  expect(result.attempts).toHaveLength(1);
  return result;
}

it('persists the study, attempt and local acceptance before fit, then verifies the exact output bytes', async () => {
  const plan = fixture();
  writeFileSync(plan.outputs.candidate, candidate);
  await recordTraining(plan, write => {
    expect(inspect()).toMatchObject({
      study: { record: {
        kind: 'training', budget: plan.budget, seeds: [plan.seed], bot: plan.bot,
        source: { commit: expect.stringMatching(/^[a-f0-9]{40,64}$/), contentSha256: expect.stringMatching(/^[a-f0-9]{64}$/) },
        setup: { inputs: [{ id: 'corpus', bytes: input().length, sha256: sha256(input()) }] },
      } },
      attempts: [{ dispatch: { status: 'accepted' }, returnStatus: 'unknown' }],
      missingJobIds: ['fit'],
      verified: [],
    });
    write('candidate', candidate);
    write('report', sidecar);
    return { bestEpoch: 2 };
  }, options());
  const result = inspect();
  expect(result).toMatchObject({
    attempts: [{ returnStatus: 'complete' }], missingJobIds: [],
    verified: [{ row: { status: 'finished', seed: plan.seed, artifactId: 'candidate', artifactSha256: sha256(candidate),
      metrics: { bestEpoch: 2, outputSha256: { candidate: sha256(candidate), report: sha256(Buffer.from(sidecar)) } } } }],
  });
  const artifact = join(root, 'study-receipts', result.study.record.id, 'attempts',
    result.attempts[0].attempt.record.id, 'artifacts', sha256(candidate));
  writeFileSync(plan.outputs.candidate, 'fixture live path was replaced');
  expect(readFileSync(artifact)).toEqual(candidate);
  expect(inspect().verified).toHaveLength(1);
});

it('refuses a mismatched corpus hash without running the fit', async () => {
  const plan = fixture();
  plan.inputs[0].expectedSha256 = sha256(Buffer.from('different fixture input'));
  const fit = vi.fn(() => ({}));
  await expect(recordTraining(plan, fit, options())).rejects.toThrow('Training input hash differs');
  expect(fit).not.toHaveBeenCalled();
  expect(inspect()).toMatchObject({
    attempts: [{ dispatch: { status: 'refused' }, returnStatus: 'notExpected' }], verified: [],
  });
});

it('keeps a returned but incomplete fit partial even if the missing path holds a stale file', async () => {
  const plan = fixture();
  writeFileSync(plan.outputs.report, sidecar);
  await expect(recordTraining(plan, write => {
    write('candidate', candidate);
    return {};
  }, options())).rejects.toThrow('without writing all declared outputs');
  expect(inspect()).toMatchObject({
    attempts: [{ dispatch: { status: 'accepted' }, returnStatus: 'partial' }], verified: [], missingJobIds: ['fit'],
  });
});

it('records a thrown fit as failed without publishing outputs or raw error text', async () => {
  const plan = fixture();
  const error = new Error('fixture-only detail');
  await expect(recordTraining(plan, async write => {
    write('candidate', candidate);
    throw error;
  }, options())).rejects.toBe(error);
  const result = inspect();
  expect(result).toMatchObject({
    attempts: [{ dispatch: { status: 'accepted' }, returnStatus: 'failed', failures: [{ jobId: 'fit' }] }],
    verified: [], missingJobIds: ['fit'],
  });
  expect(JSON.stringify(result)).not.toContain(error.message);
});

it.each(['input', 'output', 'tool source'])('fails a completed callback if the %s changed during fit', async kind => {
  const plan = fixture();
  await expect(recordTraining(plan, write => {
    write('candidate', candidate);
    write('report', sidecar);
    if (kind === 'input') plan.inputs[0].bytes.fill(0);
    if (kind === 'output') writeFileSync(plan.outputs.report, 'fixture mutation');
    if (kind === 'tool source') sourceFixture.policy = 'fixture edit to the policy trainer';
    return {};
  }, options())).rejects.toThrow(/Training (input changed|output hash differs|source changed)/);
  expect(inspect()).toMatchObject({ attempts: [{ returnStatus: 'failed' }], verified: [] });
});

it('does not fit when the receipt root is not provisioned', async () => {
  const fit = vi.fn(() => ({}));
  await expect(recordTraining(fixture(), fit, { root: join(root, 'absent') })).rejects.toThrow('Provision the results root');
  expect(fit).not.toHaveBeenCalled();
  expect(existsSync(fixture().outputs.candidate)).toBe(false);
});
