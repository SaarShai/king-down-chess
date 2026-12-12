import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { openStudyReceipts, sha256 } from './lib/study-receipts.mjs';
import { resultsRoot } from './lib/results-root.mjs';

export function hasStoredConflict(root, id) {
  const variants = join(root, '.variants');
  return existsSync(variants) && readdirSync(variants).some(hash => existsSync(join(variants, hash, 'study-receipts', id)));
}

export function reconcileCollection(root = resultsRoot()) {
  const store = openStudyReceipts(root);
  const home = join(root, 'study-receipts');
  const reports = [];
  if (!existsSync(home)) return reports;
  for (const entry of readdirSync(home, { withFileTypes: true })) {
    const plan = join(home, entry.name, 'study.json');
    if (!entry.isDirectory() || !existsSync(plan)) continue;
    if (hasStoredConflict(root, entry.name)) {
      reports.push({ study: sha256(readFileSync(plan)), storageConflict: true });
      continue;
    }
    const { study, attempts, verified, conflicts, missingJobIds, reusedStarts, completePairs } = store.reconcileStudy(entry.name);
    reports.push({
      study: study.sha256, kind: study.record.kind, scheduled: study.record.schedule.length,
      verified: verified.length, pairs: completePairs.length, cutoffs: completePairs.filter(pair => pair.cutoff).length,
      conflicts: conflicts.length, missing: missingJobIds.length, reused: reusedStarts.length,
      storageConflict: false,
      attempts: attempts.map(({ attempt, dispatch, returnStatus, invalidReturns, failures }) => ({
        id: attempt.record.id, dispatch: dispatch.status, returned: returnStatus,
        invalid: invalidReturns.length, failed: failures.length,
      })),
    });
  }
  return reports;
}

if (process.argv[1] && import.meta.filename === realpathSync(process.argv[1])) {
  for (const report of reconcileCollection(process.argv[2])) console.log(JSON.stringify(report));
}
