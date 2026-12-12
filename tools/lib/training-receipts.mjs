import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sourceId } from '../../src/sim/identity.ts';
import { resultsRoot } from './results-root.mjs';
import { openStudyReceipts, receiptBytes, sha256 } from './study-receipts.mjs';

const checkout = fileURLToPath(new URL('../../', import.meta.url));
const extraSource = [
  'package.json', 'package-lock.json', 'tsconfig.json', 'tools/policy-data.ts', 'tools/policy-train.ts', 'tools/q6-chain.sh',
  'tools/lib/results-root.mjs', 'tools/lib/study-receipts.mjs', 'tools/lib/training-receipts.mjs',
];

function trainingSource() {
  const commit = execFileSync('git', ['rev-parse', '--verify', 'HEAD^{commit}'], { cwd: checkout, encoding: 'utf8' }).trim();
  const contentSha256 = sha256(receiptBytes({
    version: 1,
    src: sourceId(checkout, { fresh: true }),
    tools: Object.fromEntries(extraSource.map(path => [path, sha256(readFileSync(join(checkout, path)))])),
  }));
  return { commit, contentSha256 };
}

export async function recordTraining(plan, fit, { root, log = console.log } = {}) {
  const results = root ?? resultsRoot();
  if (root === undefined && results === 'sim/out' && !process.env.KING_DOWN_RESULTS_DIR) {
    mkdirSync(results, { recursive: true, mode: 0o700 });
  }
  const receipts = openStudyReceipts(results);
  const { trainer, seed, inputs, outputs, artifactId, rules, setup, bot, budget, metric, stoppingRule } = plan;
  const source = trainingSource();
  const inputHashes = inputs.map(({ id, bytes }) => ({ id, bytes: bytes.byteLength, sha256: sha256(bytes) }));
  const outputPaths = new Map(Object.entries(outputs).map(([id, path]) => [id, resolve(path)]));
  const job = { jobId: 'fit', artifactId, seed };
  const id = `${trainer}-${randomUUID()}`;
  const study = receipts.registerStudy({
    id, kind: 'training', question: `Fit a candidate with ${trainer}`, source, rules, bot, budget, metric, stoppingRule,
    setup: { ...setup, inputs: inputHashes, outputs: [...outputPaths.keys()], node: process.versions.node },
    seeds: [seed], schedule: [job],
  });

  let refusal;
  const attempt = await receipts.dispatchAttempt(id, { host: 'local', provider: 'cli', jobIds: [job.jobId] }, ({ attempt }) => {
    try {
      if (new Set(inputHashes.map(input => input.id)).size !== inputHashes.length ||
          new Set(outputPaths.values()).size !== outputPaths.size || !outputPaths.has(artifactId)) {
        throw new Error('Training inputs and outputs must have distinct identities');
      }
      for (const [i, { id, expectedSha256 }] of inputs.entries()) {
        if (expectedSha256 !== undefined && expectedSha256 !== inputHashes[i].sha256) {
          throw new Error(`Training input hash differs: ${id}`);
        }
      }
      plan.validate?.();
    } catch (error) {
      refusal = error;
      return { status: 'refused', reason: 'Training preflight failed' };
    }
    return { status: 'accepted', providerJobId: attempt.record.id };
  });
  const attemptId = attempt.record.id;
  log(`[training-receipts] ${id} / ${attemptId}: ${attempt.outcome.status}`);
  if (attempt.outcome.status === 'refused') {
    receipts.reconcileStudy(id);
    throw refusal;
  }

  const writes = new Map();
  const write = (output, content) => {
    if (!outputPaths.has(output)) throw new Error(`Undeclared training output: ${output}`);
    const bytes = Buffer.from(content);
    writeFileSync(outputPaths.get(output), bytes);
    writes.set(output, sha256(bytes));
  };
  const envelope = (status, rows, reason) => receiptBytes({
    version: 1, studyId: id, studySha256: study.sha256, source, attemptId, attemptSha256: attempt.sha256,
    providerJobId: attempt.outcome.providerJobId, status, rows, ...(reason === undefined ? {} : { reason }),
  });
  let bytes, artifacts, failure;
  try {
    const metrics = await fit(write);
    if (!inputs.every(({ bytes }, i) => sha256(bytes) === inputHashes[i].sha256)) {
      throw new Error('Training input changed during fit');
    }
    const current = trainingSource();
    if (current.commit !== source.commit || current.contentSha256 !== source.contentSha256) {
      throw new Error('Training source changed during fit');
    }
    for (const [output, hash] of writes) {
      const path = outputPaths.get(output);
      if (!lstatSync(path).isFile()) throw new Error(`Training output is not a regular file: ${output}`);
      const blob = readFileSync(path);
      if (!blob.length || sha256(blob) !== hash) throw new Error(`Training output hash differs: ${output}`);
      if (output === artifactId) artifacts = new Map([[hash, blob]]);
    }
    if (writes.size === outputPaths.size) {
      bytes = envelope('complete', [{
        ...job, status: 'finished', artifactSha256: writes.get(artifactId),
        metrics: { ...metrics, outputSha256: Object.fromEntries(writes) },
      }]);
    } else {
      const reason = 'Fit returned without writing all declared outputs';
      bytes = envelope('partial', [], reason);
      failure = { error: new Error(reason) };
      artifacts = undefined;
    }
  } catch (error) {
    const reason = 'Training or output verification failed';
    bytes = envelope('failed', [{ jobId: job.jobId, status: 'failed', reason }], reason);
    failure = { error };
    artifacts = undefined;
  }

  const returnHash = sha256(bytes);
  try {
    receipts.stageReturn(id, attemptId, { bytes, sha256: returnHash, artifacts });
    const reconciled = receipts.reconcileStudy(id).attempts.find(entry => entry.attempt.record.id === attemptId);
    if (!reconciled?.returns.some(entry => entry.sha256 === returnHash)) throw new Error('Training return did not reconcile');
  } catch (error) {
    if (failure) throw new AggregateError([failure.error, error], 'Training and receipt publication failed');
    throw error;
  }
  if (failure) throw failure.error;
}
