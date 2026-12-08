/**
 * Balance Lab 2.0: the synergy writer. It turns a synergy report into the canon evidence input
 * `king-down.synergy/1`, which the canon generator reads (`--synergy FILE`).
 *
 * Each pair becomes a score difference: sigma(logit) - 0.5, so every value lies in -0.5 to 0.5.
 * The interval comes from the report's Elo bounds, which use the wider of the model and robust SE.
 * A pair that has no canon row is left out and listed in `skipped`. The list is not part of the file.
 *
 * The module is pure: it imports only types.
 */
import type { SynergyReport, SynergyStatus } from './synergy-matrix';

export const SYNERGY_CANON_SCHEMA = 'king-down.synergy/1';

export type SynergyCanonFlag = 'synergy' | 'anti-synergy' | 'neutral';

/** The run that made the games. `label` is a short name, never a path. `commit` is 40 hex characters. */
export interface SynergyCanonSource { label: string; commit?: string; sourceId?: string }

export interface SynergyCanonPair {
  a: string; b: string; flag: SynergyCanonFlag;
  /** Score difference in -0.5 to 0.5. */
  estimate: number;
  /** 95% interval of the score difference: [lo, hi], with lo <= estimate <= hi. */
  interval: [number, number];
  /** Games of the pair. */
  n: number;
}

/** The object written to the file. It has exactly these keys. */
export interface SynergyCanon { schema: typeof SYNERGY_CANON_SCHEMA; source: SynergyCanonSource; pairs: SynergyCanonPair[] }

export type SkipReason = 'not-identified' | 'no-estimate' | 'name' | 'same-key' | 'duplicate';
export interface SkippedPair { a: string; b: string; reason: SkipReason }

const LOGIT_ELO = 400 / Math.LN10;
const DECIMALS = 6;

const FLAG: Record<SynergyStatus, SynergyCanonFlag | null> = {
  'broken-superadditive': 'synergy',
  'dead-anti-synergy': 'anti-synergy',
  'suspect-superadditive': 'neutral',
  'suspect-anti-synergy': 'neutral',
  ok: 'neutral',
  'not-identified': null,
};

/** Score difference of a logit. It is exact at 0 and tends to +-0.5. */
const score = (logit: number): number => 1 / (1 + Math.exp(-logit)) - 0.5;
const fixed = (x: number): number => { const v = Number(x.toFixed(DECIMALS)); return v === 0 ? 0 : v; };

/**
 * The bare canon name of a report id. The lab writes a king power as `King:Power` (for example
 * `Spirit:Mercy`); the canon names the power `Power`. A prefix such as `card:` goes the same way.
 * It returns null when no bare name remains.
 */
export function bareName(id: string): string | null {
  const name = id.slice(id.lastIndexOf(':') + 1).trim();
  return /^[A-Za-z][A-Za-z0-9]*$/.test(name) ? name : null;
}

function checkSource(source: SynergyCanonSource): SynergyCanonSource {
  if (typeof source.label !== 'string' || !source.label || /[\\/]/.test(source.label)) throw new Error('Synergy canon: source.label must be a short name without a path separator');
  if (source.commit !== undefined && !/^[a-f0-9]{40}$/.test(source.commit)) throw new Error('Synergy canon: source.commit must be 40 hex characters');
  if (source.sourceId !== undefined && !/^kd-source-v1:[a-f0-9]{64}$/.test(source.sourceId)) throw new Error('Synergy canon: source.sourceId must be a kd-source-v1 digest');
  return { label: source.label, ...(source.commit !== undefined ? { commit: source.commit } : {}), ...(source.sourceId !== undefined ? { sourceId: source.sourceId } : {}) };
}

/**
 * Convert a report. The pairs keep the report order. A pair is skipped when:
 * - its status is not-identified, or the report has no logit or interval for it;
 * - a name has no bare canon form, or both names are the same canon key (a power and a card of one name);
 * - its canon pair appears more than once (every copy is skipped: the data does not say which one is right).
 */
export function synergyCanon(report: SynergyReport, source: SynergyCanonSource): { canon: SynergyCanon; skipped: SkippedPair[] } {
  const checked = checkSource(source), skipped: SkippedPair[] = [];
  const rows: SynergyCanonPair[] = [];
  const seen = new Map<string, number>();
  for (const p of report.pairs) {
    const flag = FLAG[p.status];
    if (flag === null) { skipped.push({ a: p.a, b: p.b, reason: 'not-identified' }); continue; }
    const [a, b] = [bareName(p.a), bareName(p.b)];
    if (a === null || b === null) { skipped.push({ a: p.a, b: p.b, reason: 'name' }); continue; }
    if (a === b) { skipped.push({ a: p.a, b: p.b, reason: 'same-key' }); continue; }
    if (p.logit === null || p.eloLo === null || p.eloHi === null || !Number.isInteger(p.games) || p.games < 0) { skipped.push({ a: p.a, b: p.b, reason: 'no-estimate' }); continue; }
    const estimate = fixed(score(p.logit));
    // The bounds are rounded Elo values. Widen the interval to hold the estimate after rounding.
    const lo = Math.min(fixed(score(p.eloLo / LOGIT_ELO)), estimate), hi = Math.max(fixed(score(p.eloHi / LOGIT_ELO)), estimate);
    const pair = a < b ? [a, b] : [b, a], id = pair.join('\0');
    seen.set(id, (seen.get(id) ?? 0) + 1);
    rows.push({ a: pair[0], b: pair[1], flag, estimate, interval: [lo, hi], n: p.games });
  }
  const pairs: SynergyCanonPair[] = [];
  for (const r of rows) {
    if (seen.get([r.a, r.b].join('\0')) === 1) pairs.push(r);
    else skipped.push({ a: r.a, b: r.b, reason: 'duplicate' });
  }
  return { canon: { schema: SYNERGY_CANON_SCHEMA, source: checked, pairs }, skipped };
}
