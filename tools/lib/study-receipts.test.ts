import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openStudyReceipts, receiptBytes, sha256 } from './study-receipts.mjs';

const target = { host: 'fixture-host', provider: 'fixture-provider', jobIds: ['game-w', 'game-b'] };
const accepted = { status: 'accepted', providerJobId: 'fixture-submit' };
const startSha256 = sha256(Buffer.from('fixture position'));
const source = { commit: '1'.repeat(40), contentSha256: sha256(Buffer.from('fixture source')) };
const plan = {
  id: 'fixture-study', kind: 'comparison', question: 'Does the fixture differ by colour?', source,
  rules: { profile: 'fixture' }, setup: { profile: 'fixture' }, bot: { profile: 'fixture' }, budget: { plies: 2 },
  seeds: [0], metric: 'white score', stoppingRule: 'Finish the scheduled pair',
  schedule: ['white', 'black'].map((color, index) => ({
    jobId: target.jobIds[index], pairId: 'fixture-pair', color, seed: 0, startSha256,
  })),
};
const white = { ...plan.schedule[0], status: 'finished', endReason: 'checkmate', result: 1 };
const black = { ...plan.schedule[1], status: 'finished', endReason: 'plyCap', result: 0.5 };
const envelope = (value: unknown) => {
  const bytes = receiptBytes(value);
  return { bytes, sha256: sha256(bytes) };
};
let root: string;
let store: ReturnType<typeof openStudyReceipts>;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'study-receipts-'));
  store = openStudyReceipts(root);
});
afterEach(() => {
  vi.useRealTimers();
  rmSync(root, { recursive: true, force: true });
});

function packet(study, attempt, status: string, rows: object[], extra: object = {}) {
  return envelope({ version: 1, studyId: study.record.id, studySha256: study.sha256, source: study.record.source,
    attemptId: attempt.record.id, attemptSha256: attempt.sha256, providerJobId: accepted.providerJobId, status, rows, ...extra });
}

it('persists before dispatch and leaves an ambiguous launch unknown after reopening', async () => {
  const study = store.registerStudy(plan);
  const studyDir = join(root, 'study-receipts', plan.id);
  let attemptId = '';
  await expect(store.dispatchAttempt(plan.id, target, async ({ study, attempt }) => {
    attemptId = attempt.record.id;
    for (const [path, hash] of [[join(studyDir, 'study.json'), study.sha256],
      [join(studyDir, 'attempts', attemptId, 'attempt.json'), attempt.sha256]]) {
      expect(sha256(readFileSync(path))).toBe(hash);
      expect(statSync(path).mode & 0o777).toBe(0o600);
    }
    throw new Error('fixture lost acknowledgement');
  })).rejects.toThrow('lost acknowledgement');
  const reopened = openStudyReceipts(root);
  expect(reopened.reconcileStudy(plan.id)).toMatchObject({
    study, verified: [], missingJobIds: target.jobIds,
    attempts: [{ attempt: { record: { id: attemptId, ...target } }, dispatch: { status: 'unknown' }, returnStatus: 'unknown' }],
  });
  const attempt = reopened.reconcileStudy(plan.id).attempts[0].attempt;
  reopened.stageReturn(plan.id, attemptId, packet(study, attempt, 'complete', [white, black]));
  expect(reopened.reconcileStudy(plan.id)).toMatchObject({
    attempts: [{ dispatch: { status: 'unknown' }, returnStatus: 'complete', returns: [{ providerJobId: accepted.providerJobId }] }],
    missingJobIds: [], completePairs: [{ pairId: 'fixture-pair' }],
  });
  reopened.recordDispatch(plan.id, attemptId, accepted);
  expect(reopened.reconcileStudy(plan.id).attempts[0].dispatch).toEqual(accepted);
});

it('does not invoke the launcher if the study is absent or the attempt write fails', async () => {
  const launch = vi.fn(() => accepted);
  await expect(store.dispatchAttempt(plan.id, target, launch)).rejects.toThrow('Study is not registered');
  const dir = join(root, 'study-receipts', plan.id);
  mkdirSync(join(dir, 'study.json'), { recursive: true });
  expect(() => store.registerStudy(plan)).toThrow('not a regular file');
  expect(launch).not.toHaveBeenCalled();
  rmSync(join(dir, 'study.json'), { recursive: true });
  store.registerStudy(plan);
  writeFileSync(join(dir, 'attempts'), 'fixture write blocker');
  await expect(store.dispatchAttempt(plan.id, target, launch)).rejects.toThrow();
  expect(launch).not.toHaveBeenCalled();
});

it('distinguishes acceptance without a return from a recorded refusal', async () => {
  store.registerStudy(plan);
  const refusal = { status: 'refused', reason: 'fixture capacity' };
  const first = await store.dispatchAttempt(plan.id, target, () => accepted);
  const second = await store.dispatchAttempt(plan.id, target, () => refusal);
  expect(first.record.id).not.toBe(second.record.id);
  const attempts = openStudyReceipts(root).reconcileStudy(plan.id).attempts;
  expect(attempts.find(a => a.attempt.record.id === first.record.id)).toMatchObject({ dispatch: accepted, returnStatus: 'unknown' });
  expect(attempts.find(a => a.attempt.record.id === second.record.id)).toMatchObject({ dispatch: refusal, returnStatus: 'notExpected' });
  expect(() => store.recordDispatch(plan.id, second.record.id, accepted)).toThrow('Immutable receipt');
});

it('records the request time without changing idempotent study or dispatch records', async () => {
  const requested = '2000-01-01T00:00:00.000Z';
  const retried = '2000-01-02T00:00:00.000Z';
  vi.useFakeTimers();
  vi.setSystemTime(new Date(requested));
  const study = store.registerStudy(plan);
  const first = await store.dispatchAttempt(plan.id, target, () => accepted);
  const ack = store.recordDispatch(plan.id, first.record.id, accepted);
  vi.setSystemTime(new Date(retried));
  expect(store.registerStudy(plan)).toEqual(study);
  expect(store.recordDispatch(plan.id, first.record.id, accepted)).toBe(ack);
  const second = await store.dispatchAttempt(plan.id, target, () => accepted);
  const attempts = openStudyReceipts(root).reconcileStudy(plan.id).attempts;
  expect(attempts.find(a => a.attempt.record.id === first.record.id).attempt.record.createdAt).toBe(requested);
  expect(attempts.find(a => a.attempt.record.id === second.record.id).attempt.record.createdAt).toBe(retried);
});

it.skipIf(process.getuid?.() === 0)('does not open directories above the results root for syncing', async () => {
  const results = join(root, 'results');
  mkdirSync(results, { mode: 0o700 });
  const nested = openStudyReceipts(results);
  chmodSync(root, 0o111);
  try {
    expect(() => readdirSync(root)).toThrow(/EACCES/);
    const study = nested.registerStudy(plan);
    const attempt = await nested.dispatchAttempt(plan.id, target, () => accepted);
    nested.stageReturn(plan.id, attempt.record.id, packet(study, attempt, 'complete', [white, black]));
    expect(nested.reconcileStudy(plan.id).completePairs).toHaveLength(1);
  } finally {
    chmodSync(root, 0o700);
  }
});

it('requires a pre-existing results root so its parent need not be synced', () => {
  const missing = openStudyReceipts(join(root, 'unprovisioned'));
  expect(() => missing.registerStudy(plan)).toThrow('Provision the results root');
});

it('holds contradictory provider job claims until acceptance can be corroborated', async () => {
  const study = store.registerStudy(plan);
  await expect(store.dispatchAttempt(plan.id, target, () => { throw new Error('fixture timeout'); })).rejects.toThrow('timeout');
  const attempt = store.reconcileStudy(plan.id).attempts[0].attempt;
  for (const providerJobId of [accepted.providerJobId, 'conflicting-submit']) {
    store.stageReturn(plan.id, attempt.record.id, packet(study, attempt, 'complete', [white, black], { providerJobId }));
  }
  expect(store.reconcileStudy(plan.id)).toMatchObject({ verified: [], attempts: [{
    dispatch: { status: 'unknown' }, returnStatus: 'unknown', invalidReturns: [
      expect.objectContaining({ reason: 'Returns claim different provider job IDs' }),
      expect.objectContaining({ reason: 'Returns claim different provider job IDs' }),
    ],
  }] });
  store.recordDispatch(plan.id, attempt.record.id, accepted);
  expect(store.reconcileStudy(plan.id)).toMatchObject({ completePairs: [{ pairId: white.pairId }], attempts: [{
    dispatch: accepted, returnStatus: 'complete', invalidReturns: [expect.objectContaining({ reason: 'Return does not match dispatch' })],
  }] });
});

it('keeps partials and failures visible and never counts an orphan as a complete pair', async () => {
  const study = store.registerStudy(plan);
  const attempt = await store.dispatchAttempt(plan.id, target, () => accepted);
  const failed = { jobId: black.jobId, status: 'failed', reason: 'fixture interrupted' };
  store.stageReturn(plan.id, attempt.record.id, packet(study, attempt, 'partial', [white, failed]));
  expect(store.reconcileStudy(plan.id)).toMatchObject({
    attempts: [{ returnStatus: 'partial', failures: [{ jobId: black.jobId, reason: failed.reason }], missingJobIds: [black.jobId] }],
    verified: [{ row: white }], completePairs: [], unpairedJobIds: [white.jobId], missingJobIds: [black.jobId],
  });
  store.stageReturn(plan.id, attempt.record.id, packet(study, attempt, 'failed', [white], { reason: 'fixture ended' }));
  expect(store.reconcileStudy(plan.id).attempts[0]).toMatchObject({
    returnStatus: 'failed', returns: expect.arrayContaining([{ sha256: expect.any(String), status: 'failed',
      providerJobId: accepted.providerJobId, reason: 'fixture ended' }]),
  });
});

it('deduplicates double imports and identical retries and flags cutoff pairs', async () => {
  const study = store.registerStudy(plan);
  const first = await store.dispatchAttempt(plan.id, target, () => accepted);
  const report = packet(study, first, 'complete', [white, black, white]);
  expect(store.stageReturn(plan.id, first.record.id, report)).toBe(report.sha256);
  expect(store.stageReturn(plan.id, first.record.id, report)).toBe(report.sha256);
  const retry = await store.dispatchAttempt(plan.id, target, () => accepted);
  store.stageReturn(plan.id, retry.record.id, packet(study, retry, 'complete', [black, white]));
  const summary = openStudyReceipts(root).reconcileStudy(plan.id);
  expect(summary.attempts.map(attempt => attempt.returns.length)).toEqual([1, 1]);
  expect(summary.verified).toHaveLength(2);
  expect(summary.verified.every(row => row.sources.length === 2)).toBe(true);
  expect(summary.conflicts).toEqual([]);
  expect(summary.completePairs).toEqual([{ pairId: white.pairId, white, black, cutoff: true }]);
});

it('quarantines both variants of a conflicting retry without dropping the matching colour', async () => {
  const study = store.registerStudy(plan);
  const attempt = await store.dispatchAttempt(plan.id, target, () => accepted);
  const retry = await store.dispatchAttempt(plan.id, target, () => accepted);
  const conflictingWhite = { ...white, result: 0 };
  store.stageReturn(plan.id, retry.record.id, packet(study, retry, 'complete', [conflictingWhite, black]));
  store.stageReturn(plan.id, attempt.record.id, packet(study, attempt, 'complete', [white, black]));
  expect(store.reconcileStudy(plan.id)).toMatchObject({
    conflicts: [{ jobId: white.jobId, variants: expect.arrayContaining([{ row: white, sources: [expect.any(Object)] },
      { row: conflictingWhite, sources: [expect.any(Object)] }]) }],
    verified: [{ row: black }], completePairs: [], unpairedJobIds: [black.jobId],
  });
});

it('rejects changed versions, mismatched identities, invalid schedules and corrupt returns', async () => {
  expect(() => store.registerStudy({ ...plan, version: 2 })).toThrow('Unsupported study receipt version');
  expect(() => store.registerStudy({ ...plan, schedule: [plan.schedule[0]] })).toThrow('unpaired colour');
  const study = store.registerStudy(plan);
  expect(() => store.registerStudy({ ...plan, source: { ...source, contentSha256: '2'.repeat(64) } })).toThrow('Immutable receipt');
  expect(store.registerStudy({ ...plan, source: { ...source } }).sha256).toBe(study.sha256);
  const attempt = await store.dispatchAttempt(plan.id, target, () => accepted);
  const stage = payload => store.stageReturn(plan.id, attempt.record.id, payload);
  for (const extra of [{ source: { ...source, commit: '2'.repeat(40) } },
    { source: { ...source, contentSha256: '2'.repeat(64) } }, { attemptId: 'different-attempt' }, { studySha256: '2'.repeat(64) }]) {
    expect(() => stage(packet(study, attempt, 'complete', [white, black], extra))).toThrow('identity differs');
  }
  expect(() => stage(packet(study, attempt, 'partial', [{ ...white, color: 'black' }]))).toThrow('schedule differs');
  expect(() => stage(packet(study, attempt, 'partial', [{ ...white, endReason: 'unknown' }]))).toThrow('game end reason');
  expect(() => stage(packet(study, attempt, 'complete', [white]))).toThrow('missing successful jobs');
  expect(() => stage(packet(study, attempt, 'partial', [], { providerJobId: 'other-submit' }))).toThrow('match dispatch');
  const report = packet(study, attempt, 'complete', [white, black]);
  expect(() => stage({ ...report, sha256: '3'.repeat(64) })).toThrow('hash differs');
  expect(store.reconcileStudy(plan.id).verified).toEqual([]);
  stage(report);
  writeFileSync(join(root, 'study-receipts', plan.id, 'attempts', attempt.record.id, 'returns', `${report.sha256}.json`), 'fixture corruption');
  expect(store.reconcileStudy(plan.id)).toMatchObject({ verified: [], attempts: [
    { returnStatus: 'unknown', invalidReturns: [{ sha256: report.sha256, reason: 'Staged return hash differs' }] },
  ] });
});

it('flags overlapping starts across registered versions without sharing their results', async () => {
  const study = store.registerStudy(plan);
  const next = store.registerStudy({ ...plan, id: 'fixture-next', source: { ...source, commit: '2'.repeat(40) } });
  const attempt = await store.dispatchAttempt(plan.id, target, () => accepted);
  store.stageReturn(plan.id, attempt.record.id, packet(study, attempt, 'complete', [white, black]));
  expect(store.reconcileStudy(next.record.id)).toMatchObject({
    verified: [], reusedStarts: [{ startSha256, uses: [
      { studyId: next.record.id, pairId: white.pairId }, { studyId: plan.id, pairId: white.pairId },
    ] }],
  });
});

it('verifies the scheduled training artifact ID and the bytes, including on reconciliation', async () => {
  const job = { jobId: 'train-a', seed: 0, artifactId: 'fixture-checkpoint' };
  const study = store.registerStudy({ ...plan, id: 'fixture-training', kind: 'training', schedule: [job] });
  const attempt = await store.dispatchAttempt(study.record.id, { ...target, jobIds: [job.jobId] }, () => accepted);
  const artifact = Buffer.from('fixture artifact');
  const hash = sha256(artifact);
  const row = { ...job, status: 'finished', artifactSha256: hash };
  const stage = (row, bytes?) => store.stageReturn(study.record.id, attempt.record.id, {
    ...packet(study, attempt, 'complete', [row]), artifacts: bytes ? new Map([[hash, bytes]]) : new Map(),
  });
  expect(() => stage({ ...row, artifactId: 'wrong-checkpoint' }, artifact)).toThrow('artifact identity differs');
  expect(() => stage(row)).toThrow('Missing or changed training artifact');
  expect(() => stage(row, Buffer.from('wrong bytes'))).toThrow('artifact hash differs');
  expect(stage(row, artifact)).toBe(stage(row));
  expect(store.reconcileStudy(study.record.id)).toMatchObject({ verified: [{ row }], missingJobIds: [] });
  writeFileSync(join(root, 'study-receipts', study.record.id, 'attempts', attempt.record.id, 'artifacts', hash), 'fixture corruption');
  expect(store.reconcileStudy(study.record.id)).toMatchObject({ verified: [], attempts: [
    { invalidReturns: [{ reason: 'Staged artifact hash differs' }] },
  ] });
});
