import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { resultsRoot } from './lib/results-root.mjs';
import { openStudyReceipts, receiptBytes, sha256 } from './lib/study-receipts.mjs';
import { hasStoredConflict } from './reconcile-studies.mjs';

const hash = z.string().regex(/^[a-f0-9]{64}$/);
const score = z.number().min(0).max(1);
const common = {
  version: z.literal(1), study: hash, receipt: hash,
  commit: z.string().regex(/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/), content: hash,
  decision: z.string().regex(/^KD-\d{4}-\d{2}-\d{2}-[A-Z0-9-]{1,60}$/),
  playerTesting: z.literal('Not tested with players'),
};

function bounds(mean, pairs) {
  const radius = Math.sqrt(Math.log(40) / (2 * pairs));
  return [Math.max(0, mean - radius), Math.min(1, mean + radius)];
}

export const evidenceSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    ...common, kind: z.literal('comparison'), comparison: z.literal('White vs Black, paired seat swaps'), metric: z.literal('White score'),
    pairs: z.int().positive(), games: z.int().positive(), estimate: score,
    interval: z.tuple([score, score]), method: z.literal('95% Hoeffding bound on independent pair means'),
    reusedStarts: z.int().nonnegative(), limitation: z.literal('Paired natural endings only. Reused starts are not independent confirmation.'),
  }),
  z.strictObject({
    ...common, kind: z.literal('training'), artifact: hash,
    limitation: z.literal('One completed fit. No claim of playing strength or adoption.'),
  }),
]).refine(row => row.kind === 'training' || (row.games === 2 * row.pairs && row.reusedStarts <= row.pairs &&
  bounds(row.estimate, row.pairs).every((bound, i) => bound === row.interval[i])), 'Inconsistent sample or interval');

export function exportEvidence(id, decision, root = resultsRoot()) {
  if (hasStoredConflict(root, id)) throw new Error('Resolve stored conflicts before citing this study');
  const { study, attempts, completePairs, verified, reusedStarts, missingJobIds, conflicts } = openStudyReceipts(root).reconcileStudy(id);
  if (missingJobIds.length || conflicts.length ||
      attempts.some(a => a.invalidReturns.length || a.returnStatus === 'unknown' || a.dispatch.status === 'unknown')) {
    throw new Error('Resolve unknown attempts, missing jobs and conflicts before citing this study');
  }
  if (attempts.some(a => a.returnStatus === 'partial')) {
    throw new Error('Resolve every partial attempt before citing this study');
  }
  const complete = new Set(attempts.flatMap(a => a.returns.filter(r => r.status === 'complete').map(r => r.sha256)));
  if (verified.some(v => !v.sources.some(s => complete.has(s.returnSha256)))) {
    throw new Error('A partial or failed return cannot establish a completed study');
  }
  const receipt = sha256(receiptBytes(attempts.map(a => ({
    attempt: a.attempt.sha256, dispatch: a.dispatch, returns: a.returns.map(r => r.sha256),
  }))));
  const base = {
    version: 1, decision, receipt, study: study.sha256, commit: study.record.source.commit,
    content: study.record.source.contentSha256, playerTesting: 'Not tested with players',
  };
  if (study.record.kind === 'training') {
    if (verified.length !== 1) throw new Error('Select a single fitted candidate');
    return evidenceSchema.parse({ ...base, kind: 'training', artifact: verified[0].row.artifactSha256,
      limitation: 'One completed fit. No claim of playing strength or adoption.' });
  }
  const pairs = completePairs.length;
  if (!pairs || completePairs.some(p => p.cutoff) || new Set(completePairs.map(p => p.white.startSha256)).size !== pairs) {
    throw new Error('This estimator needs distinct starts with two natural endings each');
  }
  const estimate = completePairs.reduce((sum, pair) => sum + pair.white.result + pair.black.result, 0) / (2 * pairs);
  return evidenceSchema.parse({
    ...base, kind: 'comparison', comparison: 'White vs Black, paired seat swaps', metric: study.record.metric, pairs, games: 2 * pairs, estimate,
    interval: bounds(estimate, pairs), method: '95% Hoeffding bound on independent pair means',
    reusedStarts: reusedStarts.length, limitation: 'Paired natural endings only. Reused starts are not independent confirmation.',
  });
}

if (process.argv[1] && import.meta.filename === realpathSync(process.argv[1])) {
  const [, , id, decision] = process.argv;
  if (!id || !decision || process.argv.length !== 4) throw new Error('Usage: node tools/study-evidence.mjs STUDY_ID DECISION_ID');
  const proof = exportEvidence(id, decision);
  const dir = join('docs', 'balance', 'evidence');
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${proof.study}.json`);
  writeFileSync(path, JSON.stringify(proof, null, 2) + '\n', { flag: 'wx' });
  console.log(`Link ${path} from ${proof.decision} in docs/gameplay/DECISIONS.md`);
}
