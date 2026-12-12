import { realpathSync } from 'node:fs';
import { sha256 } from '../rules-matrix/mode-contract';
import { buildCanon, checkCanon } from './canon-gen';
import { assessEvidence, parseEvidence, SHA256, type Assessment } from './evidence';
import { readOptional } from './source';

const SCHEMA = 'king-down/gameplay-certify/1';

function invalid(reason: string) {
  return { schema: SCHEMA, code: 2, verdict: 'INVALID_INPUT', reason } as const;
}

export function certify(canonFile: string, evidenceText?: string, harnessId?: string) {
  let evidence;
  try { evidence = evidenceText === undefined ? undefined : parseEvidence(evidenceText); }
  catch (error) { return invalid((error as Error).message); }
  if (harnessId !== undefined && !SHA256.test(harnessId)) return invalid('harness_id_invalid');

  const run = buildCanon();
  const source = run.spec.source;
  const canon = checkCanon(run, canonFile);
  const { measurements, ...evidenceChecks } = assessEvidence(evidence, source, harnessId);
  const checks = {
    source: source.dirty ? { status: 'unknown', reason: 'source_worktree_dirty' } : { status: 'pass', reason: 'source_worktree_clean' },
    canon: { status: canon.status === 'CURRENT' ? 'pass' : canon.status === 'MISSING' ? 'missing' : 'fail',
      reason: canon.reason, failed: run.failed },
    ...evidenceChecks,
  } satisfies Record<string, Assessment & { failed?: string[] }>;
  const states = Object.values(checks).map(check => check.status);
  const code = states.includes('fail') ? 1 : states.every(status => status === 'pass') ? 0 : 3;
  return {
    schema: SCHEMA, code, verdict: code === 0 ? 'PASS' : code === 1 ? 'FAIL' : 'INCOMPLETE',
    source, checks, measurements, evidenceSha256: evidenceText === undefined ? null : sha256(evidenceText),
  } as const;
}

export function runCertify(args: string[]) {
  const options = new Map<string, string>();
  for (let i = 0; i < args.length; i += 2) {
    const [flag, value] = [args[i], args[i + 1]];
    if (!['--canon', '--evidence', '--harness-id'].includes(flag) || options.has(flag) || !value || value.startsWith('--')) {
      return invalid('use --canon FILE [--evidence FILE] [--harness-id SHA256]');
    }
    options.set(flag, value);
  }
  const canon = options.get('--canon'), evidence = options.get('--evidence');
  if (!canon) return invalid('canon_argument_missing');
  const evidenceText = evidence ? readOptional(evidence) : undefined;
  return {
    ...certify(canon, evidenceText, options.get('--harness-id')),
    evidenceInput: evidenceText !== undefined ? 'read' : evidence ? 'file_missing' : 'not_supplied',
  };
}

if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  let result;
  try { result = runCertify(process.argv.slice(2)); }
  catch { result = invalid('source_or_file_unavailable'); }
  console.log(JSON.stringify(result));
  process.exitCode = result.code;
}
