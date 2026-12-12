import { z } from 'zod';
import { CANON } from '../../src/rules/game-config';
import { COMMIT_ID, SOURCE_ID, type SourceStamp } from './source';

export const EVIDENCE_SCHEMA = 'king-down/gameplay-evidence/1';
export const SHA256 = /^[0-9a-f]{64}$/;
const count = z.int().nonnegative();
const source = z.object({
  commit: z.string().regex(COMMIT_ID).nullish(),
  sourceId: z.string().regex(/^[a-z0-9-]{1,32}:[0-9a-f]{64}$/).nullish(),
}).optional();
const canaries = ['C1', 'C4', 'C8', 'C9'] as const;
const probability = z.number().min(0).max(1);
const interval = z.tuple([probability, probability]).refine(([lo, hi]) => lo <= hi);
const measurement = z.object({ source, samples: count.nullish() });
const schema = z.object({
  schema: z.literal(EVIDENCE_SCHEMA),
  kernel: z.object({ source, cases: count.positive(), failed: count, covered: count, required: count.positive() })
    .refine(k => k.failed <= k.cases && k.covered <= k.required).optional(),
  empirical: z.array(z.discriminatedUnion('kind', [
    measurement.extend({ kind: z.enum(['balance', 'playtest', 'synergy']) }),
    z.object({ kind: z.literal('oracle'), source: z.unknown().optional(), samples: z.unknown().optional() }),
  ])).default([]),
  playtester: z.object({
    source, harnessId: z.string().regex(SHA256).nullish(),
    results: z.partialRecord(z.enum(canaries), z.enum(['PASS', 'FAIL'])),
  }).optional(),
  ladder: z.object({
    source, cardPlays: count, chooserBurns: count, issues: count,
    evaluators: z.array(z.enum(['browser', 'other'])),
    modes: z.partialRecord(z.enum(CANON.modes), z.object({ focusedVsFriendly: interval, fierceVsFocused: interval })),
  }).optional(),
});

type Evidence = z.infer<typeof schema>;
export type Assessment = { status: 'pass' | 'fail' | 'stale' | 'unknown' | 'missing'; reason: string };
const result = <T extends Assessment['status']>(status: T, reason: string) => ({ status, reason });

export function parseEvidence(text: string): Evidence {
  let value: unknown;
  try { value = JSON.parse(text); }
  catch { throw new Error('evidence_not_json'); }
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new Error('evidence_schema_invalid');
  return parsed.data;
}

function sourceStatus(reported: z.infer<typeof source>, current: SourceStamp) {
  if (reported?.sourceId) {
    if (!SOURCE_ID.test(reported.sourceId)) return result('unknown', 'source_id_version_unsupported');
    if (reported.sourceId !== current.sourceId) return result('stale', 'source_id_differs');
    if (current.dirty) return result('unknown', 'source_worktree_dirty');
    return result('pass', 'source_id_matches');
  }
  if (reported?.commit && reported.commit !== current.commit) return result('stale', 'commit_differs');
  return result('unknown', reported?.commit ? 'commit_without_source_id' : 'source_identity_missing');
}

export function assessEvidence(evidence: Evidence | undefined, current: SourceStamp, harnessId?: string) {
  function assess<T extends { source?: z.infer<typeof source> }>(row: T | undefined, check: (data: T) => Assessment): Assessment {
    if (!row) return result('missing', evidence ? 'record_missing' : 'evidence_missing');
    const fresh = sourceStatus(row.source, current);
    return fresh.status === 'pass' ? check(row) : fresh;
  }
  const measurements = (evidence?.empirical ?? []).map(row => {
    const input = row.kind === 'oracle' ? measurement.safeParse(row) : { success: true as const, data: row };
    if (!input.success) return { kind: row.kind, ...result('unknown', 'oracle_metadata_invalid'), freshness: 'unknown' as const };
    const { source, samples } = input.data;
    const fresh = sourceStatus(source, current);
    if (fresh.status !== 'pass') return { kind: row.kind, ...fresh, freshness: fresh.status };
    const measured = samples ? result('pass', 'samples_reported')
      : result('unknown', samples === 0 ? 'no_samples' : 'sample_count_missing');
    return { kind: row.kind, ...measured, freshness: 'current' as const };
  });
  const eligible = measurements.filter(row => row.kind !== 'oracle');
  const empirical = !eligible.length ? result('missing', evidence ? 'non_oracle_measurement_missing' : 'evidence_missing')
    : eligible.some(row => row.status === 'pass') ? result('pass', 'current_measurement_reported')
      : eligible.every(row => row.status === 'stale') ? result('stale', 'no_current_measurement')
        : result('unknown', 'no_current_measurement');
  const kernel = assess(evidence?.kernel, row => row.failed === 0 && row.covered === row.required
    ? result('pass', 'kernel_checks_passed') : result('fail', 'kernel_failed_or_coverage_short'));
  const playtester = assess(evidence?.playtester, row => {
    if (!harnessId || !row.harnessId) return result('unknown', 'harness_identity_missing');
    if (row.harnessId !== harnessId) return result('stale', 'harness_id_differs');
    if (canaries.some(id => row.results[id] === 'FAIL')) return result('fail', 'required_canary_failed');
    if (canaries.some(id => row.results[id] !== 'PASS')) return result('missing', 'required_canary_missing');
    return result('pass', 'required_canaries_passed');
  });
  const ladder = assess(evidence?.ladder, row => {
    if (row.issues || row.chooserBurns || row.evaluators.some(evaluator => evaluator !== 'browser')) {
      return result('fail', 'ladder_identity_or_card_burn_failure');
    }
    if (!row.evaluators.length || !row.cardPlays || CANON.modes.some(mode => !row.modes[mode])) {
      return result('missing', 'ladder_modes_card_plays_or_evaluator_missing');
    }
    if (Object.values(row.modes).some(m => m.focusedVsFriendly[0] <= 0.5 || m.fierceVsFocused[0] <= 0.5)) {
      return result('fail', 'adjacent_skill_intervals_overlap_half');
    }
    return result('pass', 'browser_ladder_checks_passed');
  });
  return { kernel, empirical, playtester, ladder, measurements };
}
