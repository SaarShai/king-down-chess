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
  checks: number; violations: number; notApplicable: number; status: 'pass' | 'fail' | 'not-run';
}

/** The invariant table: every registry entry, with its counts (zero when it never ran). */
export function invariantTable(tally: Record<string, InvariantTally>): InvariantRow[] {
  return INVARIANTS.map(x => {
    const t = tally[x.id] ?? { checks: 0, violations: 0, notApplicable: 0 };
    return { id: x.id, class: x.class, layer: x.layer, cost: x.cost, text: x.text, ...t, status: t.violations ? 'fail' : t.checks ? 'pass' : 'not-run' };
  });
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
  tally: Record<string, InvariantTally>, result: Record<string, unknown>, verdict: Verdict): Report {
  return {
    schemaVersion: SCHEMA_VERSION, command, createdAt: new Date().toISOString(), engine, options,
    invariants: invariantTable(tally), exclusions: EXCLUSIONS, result, verdict,
  };
}

export function writeReport(file: string, report: Report): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(report, null, 1)}\n`);
}

/** A few lines for the terminal: the verdict, the engine, and each invariant that failed. */
export function summary(report: Report, extra: string[] = []): string {
  const failed = report.invariants.filter(r => r.status === 'fail');
  const checks = report.invariants.reduce((n, r) => n + r.checks, 0);
  const lines = [
    `${report.command}: ${report.verdict}`,
    `engine ${report.engine.commit.slice(0, 9)}${report.engine.dirty ? ' (dirty)' : ''} digest ${report.engine.sourceDigest.slice(0, 12)}${report.engine.mutated.length ? ` mutated ${report.engine.mutated.join(',')}` : ''}`,
    ...extra,
    `invariants: ${report.invariants.length}, checks ${checks}, failed ${failed.length}`,
    ...failed.map(r => `  FAIL ${r.id} (${r.class}, ${r.layer}): ${r.violations} of ${r.checks}`),
  ];
  return lines.join('\n');
}
