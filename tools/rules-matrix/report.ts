/**
 * The JSON report of one command and its short text summary. Each command adds its own section
 * under `result`; the head (schema, engine, invariant table, verdict) is the same for all.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { EXCLUSIONS, INVARIANTS, type InvariantTally } from './invariants';
import type { EngineIdentity, Verdict } from './types';

export const SCHEMA_VERSION = 1;
/** The default folder of reports. */
export const OUT = '/Users/za/Documents/king down (fresh)/runs/tools/rules-matrix-and-fuzzer';

export interface InvariantRow {
  id: string; class: string; layer: string; cost: string; text: string;
  checks: number; violations: number; notApplicable: number;
  /** Violations that match a known finding (SPEC 10 decision 7). */
  known: number;
  /** `known` when every violation matches a known finding; `fail` when one does not. */
  status: 'pass' | 'fail' | 'known' | 'not-run';
}

/** The invariant table: every registry entry, with its counts (zero when it never ran) and its known violations. */
export function invariantTable(tally: Record<string, InvariantTally>, knownByInvariant: Record<string, number> = {}): InvariantRow[] {
  return INVARIANTS.map(x => {
    const t = tally[x.id] ?? { checks: 0, violations: 0, notApplicable: 0 };
    const known = knownByInvariant[x.id] ?? 0;
    const status: InvariantRow['status'] = t.violations > known ? 'fail' : t.violations ? 'known' : t.checks ? 'pass' : 'not-run';
    return { id: x.id, class: x.class, layer: x.layer, cost: x.cost, text: x.text, ...t, known, status };
  });
}

/** The verdict of a walk-like run: FAIL only when a violation matches no known finding. */
export function classifiedVerdict(unknown: Record<string, number>, complete: boolean): Verdict {
  return Object.values(unknown).some(n => n > 0) ? 'FAIL' : complete ? 'PASS' : 'INCOMPLETE';
}

export interface Report {
  schemaVersion: number;
  command: string;
  createdAt: string;
  engine: EngineIdentity;
  options: Record<string, unknown>;
  invariants: InvariantRow[];
  exclusions: Readonly<Record<string, string>>;
  result: Record<string, unknown>;
  verdict: Verdict;
}

export function makeReport(command: string, engine: EngineIdentity, options: Record<string, unknown>,
  tally: Record<string, InvariantTally>, result: Record<string, unknown>, verdict: Verdict, knownByInvariant: Record<string, number> = {}): Report {
  return {
    schemaVersion: SCHEMA_VERSION, command, createdAt: new Date().toISOString(), engine, options,
    invariants: invariantTable(tally, knownByInvariant), exclusions: EXCLUSIONS, result, verdict,
  };
}

export function writeReport(file: string, report: Report): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(report, null, 1)}\n`);
}

/**
 * A few lines for the terminal: the verdict, the engine, each known finding with its count, and each
 * invariant with a violation that matches no known finding.
 */
export function summary(report: Report, extra: string[] = [], known: Record<string, number> = {}): string {
  const failed = report.invariants.filter(r => r.status === 'fail');
  const checks = report.invariants.reduce((n, r) => n + r.checks, 0);
  const lines = [
    `${report.command}: ${report.verdict}`,
    `engine ${report.engine.commit.slice(0, 9)}${report.engine.dirty ? ' (dirty)' : ''} digest ${report.engine.sourceDigest.slice(0, 12)}${report.engine.mutated.length ? ` mutated ${report.engine.mutated.join(',')}` : ''}`,
    ...extra,
    `invariants: ${report.invariants.length}, checks ${checks}, failed ${failed.length}, known findings ${Object.keys(known).length}`,
    ...Object.entries(known).sort().map(([id, n]) => `  KNOWN ${id}: ${n}`),
    ...failed.map(r => `  FAIL ${r.id} (${r.class}, ${r.layer}): ${r.violations - r.known} of ${r.checks}`),
  ];
  return lines.join('\n');
}
