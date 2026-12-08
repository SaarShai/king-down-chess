import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../sim/rng';
import { FAIR_BAND } from './types';
import { fitSynergy, synergyReport, STATUS_ORDER, type SynergyGame, type SynergyOptions, type SynergyReport, type SynergyStatus } from './synergy-matrix';
import { SYNERGY_CANON_SCHEMA, bareName, synergyCanon } from './synergy-canon';

const E = 400 / Math.LN10;
const sig = (z: number): number => 1 / (1 + Math.exp(-z));
const pawn = (x: number): number => (x * 64) / E;
const SOURCE = { label: 'unit-run' };

type Row = SynergyReport['pairs'][number];
/** A report row with only the fields the writer reads. */
function row(a: string, b: string, status: SynergyStatus, logit: number | null = 0.1, elo: [number | null, number | null] = [-10, 30], games = 200): Row {
  return { a, b, games, logit, eloLo: elo[0], eloHi: elo[1], status } as unknown as Row;
}
const reportOf = (pairs: Row[]): SynergyReport => ({ pairs }) as unknown as SynergyReport;

describe('synergy canon: flags', () => {
  it('maps all six statuses', () => {
    const want: Record<SynergyStatus, string | null> = {
      'broken-superadditive': 'synergy', 'dead-anti-synergy': 'anti-synergy', 'suspect-superadditive': 'neutral',
      'suspect-anti-synergy': 'neutral', ok: 'neutral', 'not-identified': null,
    };
    const names = ['Burn', 'Control', 'Firewall', 'Flight', 'Freeze', 'Mimic'];
    const { canon, skipped } = synergyCanon(reportOf(STATUS_ORDER.map((s, i) => row(names[i], 'Vault', s))), SOURCE);
    expect(canon.schema).toBe(SYNERGY_CANON_SCHEMA);
    for (const [i, s] of STATUS_ORDER.entries()) {
      const p = canon.pairs.find(x => x.a === names[i] && x.b === 'Vault') ?? canon.pairs.find(x => x.a === 'Vault' && x.b === names[i]);
      expect(p?.flag ?? null).toBe(want[s]);
    }
    expect(canon.pairs).toHaveLength(5);
    expect(skipped).toEqual([{ a: names[STATUS_ORDER.indexOf('not-identified')], b: 'Vault', reason: 'not-identified' }]);
  });

  it('leaves a not-identified pair out and keeps skipped outside the written object', () => {
    const { canon, skipped } = synergyCanon(reportOf([row('Burn', 'Vault', 'not-identified', null, [null, null])]), SOURCE);
    expect(canon.pairs).toEqual([]);
    expect(skipped).toHaveLength(1);
    expect(Object.keys(canon)).toEqual(['schema', 'source', 'pairs']);
  });
});

describe('synergy canon: values', () => {
  it('keeps the estimate inside its interval and inside the limits for extreme logits', () => {
    const cases: [number, [number, number]][] = [
      [0, [0, 0]], [40, [30, 50]], [-40, [-50, -30]], [12, [-3, 25]], [0.05, [0.049, 0.052]],
      // The point lies outside its rounded bounds: the writer widens the interval.
      [0.2, [-0.1, 0.1]],
    ];
    for (const [logit, [lo, hi]] of cases) {
      const { canon } = synergyCanon(reportOf([row('Burn', 'Vault', 'ok', logit, [lo * E, hi * E])]), SOURCE);
      const p = canon.pairs[0];
      expect(Number.isFinite(p.estimate)).toBe(true);
      expect(p.estimate).toBeGreaterThanOrEqual(-0.5);
      expect(p.estimate).toBeLessThanOrEqual(0.5);
      expect(p.interval[0]).toBeLessThanOrEqual(p.estimate);
      expect(p.estimate).toBeLessThanOrEqual(p.interval[1]);
      expect(p.interval[0]).toBeGreaterThanOrEqual(-1);
      expect(p.interval[1]).toBeLessThanOrEqual(1);
    }
  });

  it('computes sigma(logit) - 0.5 and passes the game count', () => {
    const { canon } = synergyCanon(reportOf([row('Burn', 'Vault', 'ok', 0.4, [-20, 90], 321)]), SOURCE);
    expect(canon.pairs[0].estimate).toBeCloseTo(sig(0.4) - 0.5, 6);
    expect(canon.pairs[0].interval[1]).toBeCloseTo(sig(90 / E) - 0.5, 6);
    expect(canon.pairs[0].n).toBe(321);
    expect(Number.isInteger(canon.pairs[0].n)).toBe(true);
  });

  it('is free of the key order of a pair and writes the keys in code-unit order', () => {
    const one = synergyCanon(reportOf([row('Vault', 'Burn', 'ok')]), SOURCE).canon.pairs;
    const two = synergyCanon(reportOf([row('Burn', 'Vault', 'ok')]), SOURCE).canon.pairs;
    expect(one).toEqual(two);
    expect([one[0].a, one[0].b]).toEqual(['Burn', 'Vault']);
    expect(Object.keys(one[0])).toEqual(['a', 'b', 'flag', 'estimate', 'interval', 'n']);
  });
});

describe('synergy canon: names and source', () => {
  it('strips a prefix from a name', () => {
    expect(bareName('Spirit:Mercy')).toBe('Mercy');
    expect(bareName('card:Freeze')).toBe('Freeze');
    expect(bareName('Freeze')).toBe('Freeze');
    expect(bareName('Spirit:')).toBeNull();
    expect(bareName('Spirit:HolyLight|Firewall')).toBeNull();
    expect(bareName('')).toBeNull();
    const { canon } = synergyCanon(reportOf([row('Spirit:Mercy', 'card:Freeze', 'ok')]), SOURCE);
    expect(canon.pairs.map(p => [p.a, p.b])).toEqual([['Freeze', 'Mercy']]);
  });

  it('skips a pair whose name cannot map, whose keys are equal, or that appears twice', () => {
    const { canon, skipped } = synergyCanon(reportOf([
      row('Spirit:', 'Burn', 'ok'),
      row('Flame:Strike', 'Strike', 'ok'),
      row('Flame:Strike', 'Burn', 'ok'),
      row('Strike', 'Burn', 'ok'),
      row('Control', 'Vault', 'ok'),
    ]), SOURCE);
    expect(canon.pairs.map(p => [p.a, p.b])).toEqual([['Control', 'Vault']]);
    expect(skipped.map(s => s.reason)).toEqual(['name', 'same-key', 'duplicate', 'duplicate']);
  });

  it('writes the source with label only, or with commit and sourceId', () => {
    const sha = 'a'.repeat(40), id = 'kd-source-v1:' + 'b'.repeat(64);
    expect(Object.keys(synergyCanon(reportOf([]), SOURCE).canon.source)).toEqual(['label']);
    expect(synergyCanon(reportOf([]), { label: 'x', commit: sha, sourceId: id }).canon.source).toEqual({ label: 'x', commit: sha, sourceId: id });
    expect(() => synergyCanon(reportOf([]), { label: 'a/b' })).toThrow('path separator');
    expect(() => synergyCanon(reportOf([]), { label: '' })).toThrow('label');
    expect(() => synergyCanon(reportOf([]), { label: 'x', commit: 'abc' })).toThrow('40 hex');
    expect(() => synergyCanon(reportOf([]), { label: 'x', sourceId: 'nope' })).toThrow('kd-source-v1');
  });
});

describe('synergy canon: a planted fit end to end', () => {
  it('converts a fitted report into a valid object', () => {
    const fs = FAIR_BAND.slice(0, 6) as string[], key = (a: string, b: string): string => (a < b ? `${a}+${b}` : `${b}+${a}`);
    const rng = mulberry32(777), rng0 = mulberry32(4242);
    const r: Record<string, number> = {}, S: Record<string, number> = {};
    fs.forEach((f, i) => { r[f] = pawn(0.2 + 0.1 * i); });
    fs.forEach((a, i) => fs.slice(i + 1).forEach(b => { S[key(a, b)] = pawn(rng0() * 0.6 - 0.3); }));
    S[key(fs[0], fs[1])] = pawn(2.5);
    S[key(fs[2], fs[3])] = pawn(-2.0);
    const u = (F: readonly string[]): number => F.reduce((s, f, i) => s + r[f] + F.slice(i + 1).reduce((t, g) => t + S[key(f, g)], 0), 0);
    const sample = (p: number): number => { const d = Math.min(0.3, 2 * Math.min(p, 1 - p)), x = rng(); return x < p - d / 2 ? 1 : x < p + d / 2 ? 0.5 : 0; };
    const arms = [...fs.map(f => [f]), ...fs.flatMap((a, i) => fs.slice(i + 1).map(b => [a, b]))];
    const games: SynergyGame[] = [];
    for (const arm of arms) for (let p = 0; p < 300; p++) {
      const cluster = `x|${arm.join('+')}|${p}`;
      for (const white of [true, false]) {
        const [w, b] = white ? [arm, []] : [[], arm];
        games.push({ white: w, black: b, result: sample(sig(u(w) - u(b) + 0.1)), cluster });
      }
    }
    const o: SynergyOptions = { identify: 'singletons', eloPerPawn: 64, scaleError: 0.25 };
    const report = synergyReport(fitSynergy(games, o), o);
    const { canon, skipped } = synergyCanon(report, { label: 'planted' });
    expect(skipped).toEqual([]);
    expect(canon.pairs).toHaveLength(15);
    for (const p of canon.pairs) {
      expect(fs).toContain(p.a);
      expect(fs).toContain(p.b);
      expect(p.a < p.b).toBe(true);
      expect(p.interval[0]).toBeLessThanOrEqual(p.estimate);
      expect(p.estimate).toBeLessThanOrEqual(p.interval[1]);
      expect(Math.abs(p.estimate)).toBeLessThan(0.5);
      expect(p.n).toBe(report.pairs.find(q => q.a === p.a && q.b === p.b)!.games);
    }
    const at = (a: string, b: string) => canon.pairs.find(p => p.a === (a < b ? a : b) && p.b === (a < b ? b : a))!;
    expect(at(fs[0], fs[1]).estimate).toBeGreaterThan(0.1);
    expect(['synergy', 'neutral']).toContain(at(fs[0], fs[1]).flag);
    expect(at(fs[2], fs[3]).estimate).toBeLessThan(-0.1);
    expect(['anti-synergy', 'neutral']).toContain(at(fs[2], fs[3]).flag);
    // The written file round-trips as JSON with the three top-level keys.
    expect(Object.keys(JSON.parse(JSON.stringify(canon)))).toEqual(['schema', 'source', 'pairs']);
  });
});
