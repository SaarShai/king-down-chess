import { mulberry32 } from '../../sim/rng';
import { requireLab, type Campaign, type ExitCode, type Registration } from './campaign';
import { eligiblePair, type PositionPair } from './positions';
import { agreement, pearson } from './stats';
import type { LabRecord, Stratum } from './types';

export interface GameFact {
  arm: string;
  block: number;
  stratum: Stratum;
  result: number;
  score: number;
  capped: boolean;
  exposed: number;
  comeback: number;
}

export function gameFact(r: LabRecord): GameFact {
  const white = r.gradeWhiteCp?.some(cp => cp <= -300) ?? false;
  const black = r.gradeWhiteCp?.some(cp => cp >= 300) ?? false;
  return {
    arm: r.arm, block: r.block!, stratum: r.stratum!, result: r.result, score: r.subjectScore,
    capped: r.rulesStatus === 'playing', exposed: Number(white) + Number(black),
    comeback: Number(white && r.result === 1 || black && r.result === 0),
  };
}

type Sum = [number, number];
type Observation = readonly [point: number[], low: number[], high: number[]];
type Endpoint = {
  id: string;
  scope: Stratum | 'overall';
  groups: number[][] | null;
  blocks: Map<number, Observation>;
  positions: Map<number, Observation>;
  denominator: number;
  censored: number;
  estimate: (v: number[]) => number;
};
type Cell = {
  denominator: number; independentBlocks: number; missing: number; censored: number;
  estimate: number; interval: [number, number]; censorBounds?: [number, number];
  arms: string[]; family: string; profile: 'natural'; method: string;
};

function counts(rows: readonly GameFact[], score: (r: GameFact) => number, low: number, high: number): [Sum, Sum, Sum] {
  const resolved = rows.filter(r => !r.capped);
  const total = resolved.reduce((sum, r) => sum + score(r), 0), capped = rows.length - resolved.length;
  return [[total, resolved.length], [total + capped * low, rows.length], [total + capped * high, rows.length]];
}

function average([value, n]: number[]): number { return value / n; }
function difference([a, n, b, m]: number[]): number { return a / n - b / m; }
function centeredScore([a, n]: number[]): number { return a / n - 0.5; }

function sumInPlace(sum: number[], values: readonly number[]): void {
  for (let i = 0; i < values.length; i++) sum[i] = (sum[i] ?? 0) + values[i];
}

function comeback(rows: GameFact[]): Observation {
  const point: Sum = [0, 0], low: Sum = [0, 0], high: Sum = [0, 0];
  for (const r of rows) {
    if (r.capped) {
      sumInPlace(low, [0, 2]);
      sumInPlace(high, [1, Math.max(r.exposed, 1)]);
    } else {
      const count = [r.comeback, r.exposed] as const;
      for (const x of [point, low, high]) sumInPlace(x, count);
    }
  }
  return [point, low, high];
}

function observations(c: Campaign['contrasts'][number], arms: Map<string, GameFact[]>): Observation | undefined {
  const [a, b] = c.arms.map(name => arms.get(name));
  if (!a) return;
  if (c.metricId === 'comeback') return comeback(a);
  if (c.metricId === 'drawDifference') {
    if (!b) return;
    const draw = (r: GameFact) => Number(r.result === 0.5);
    const [pa, la, ha] = counts(a, draw, 0, 1);
    const [pb, lb, hb] = counts(b, draw, 0, 1);
    return [[...pa, ...pb], [...la, ...hb], [...ha, ...lb]];
  }
  return counts(a, c.metricId === 'mirrorWhiteScore' ? r => r.result : r => r.score, 0, 1);
}

function estimate(e: Endpoint, groups: number[][][], assignment: number): number {
  // All strata keep their original weight when a resolved denominator changes.
  const values = groups.map(sums => e.estimate(sums[assignment]));
  return values.reduce((a, b) => a + b, 0) / values.length;
}

const sample = (rng: () => number, scope: readonly number[]): number[] => scope.map(() => scope[Math.floor(rng() * scope.length)]);

function summed(e: Endpoint, blocksByStratum: number[][], positions: number[]): number[][][] {
  const scopes = e.id === 'positionCorrelation' ? [positions] : blocksByStratum;
  const units = e.id === 'positionCorrelation' ? e.positions : e.blocks;
  return scopes.map(keys => {
    const merged = [[], [], []] as number[][];
    for (const key of keys) {
      const values = units.get(key);
      if (values) for (let i = 0; i < 3; i++) sumInPlace(merged[i], values[i]);
    }
    return merged;
  });
}

/** Shared, stratified, whole-block samples. Use one critical value across all scopes and cap assignments. */
function intervals(endpoints: Endpoint[], strata: number[][], bankClusters: number[], seed: number, reps: number) {
  const take = (ep: Endpoint, samples: number[][]): number[][] => ep.groups === null ? [] :
    ep.scope === 'overall' ? samples : [samples[strata.indexOf(ep.groups[0])]];
  const full = endpoints.map(e => {
    const sums = summed(e, take(e, strata), bankClusters);
    return [0, 1, 2].map(i => estimate(e, sums, i));
  });
  const rng = mulberry32(seed), bankRng = mulberry32(seed ^ 0x7645abe1);
  const draws = endpoints.map(() => Array.from({ length: 3 }, () => new Float64Array(reps)));
  for (let i = 0; i < reps; i++) {
    const game = strata.map(s => sample(rng, s));
    const bank = sample(bankRng, bankClusters);
    for (const [j, e] of endpoints.entries()) {
      const sums = summed(e, take(e, game), bank);
      for (let k = 0; k < 3; k++) draws[j][k][i] = estimate(e, sums, k);
    }
  }
  const scales = draws.map((coordinates, j) => coordinates.map((v, k) => {
    const squared = v.reduce((sum, x) => sum + (x - full[j][k]) ** 2, 0);
    return Math.sqrt(squared / reps);
  }));
  const maxima = new Float64Array(reps);
  for (const [j, coordinates] of draws.entries()) for (const [k, v] of coordinates.entries()) {
    const scale = scales[j][k];
    if (!Number.isFinite(scale) || scale <= 1e-12) continue;
    for (let i = 0; i < reps; i++) maxima[i] = Math.max(maxima[i], Math.abs(v[i] - full[j][k]) / scale);
  }
  maxima.sort();
  const critical = maxima[Math.ceil(0.95 * reps) - 1];
  return full.map(([point, low, high], j) => {
    const [p, l, h] = scales[j];
    if (![point, low, high, p, l, h, critical].every(Number.isFinite) || Math.min(p, l, h, critical) <= 1e-12) return;
    return {
      point, range: [point - critical * p, point + critical * p] as [number, number],
      censor: [Math.min(low, low - critical * l), Math.max(high, high + critical * h)] as [number, number],
    };
  });
}

export function checkInterval(lo: number, hi: number, lower: number, upper: number): ExitCode {
  if (hi < lower || lo > upper) return 1;
  return lo >= lower && hi <= upper ? 0 : 3;
}

const priority = (codes: ExitCode[]): ExitCode => codes.includes(1) ? 1 : codes.includes(3) ? 3 : 0;

export function registeredStats(m: Campaign, registration: Registration, games: readonly GameFact[], pairs: readonly PositionPair[], reps = 20000) {
  const data = new Map<number, Map<string, GameFact[]>>();
  for (const g of games) {
    const arms = data.get(g.block) ?? new Map();
    const rows = arms.get(g.arm) ?? [];
    rows.push(g);
    arms.set(g.arm, rows);
    data.set(g.block, arms);
  }
  const gameStrata = m.defaults.strata.map((_, i) => [...data.keys()].filter(b => b % m.defaults.strata.length === i));
  const clusterIds = [...new Set(pairs.map(([r]) => r.startDigest))];
  const clusterIndex = new Map(clusterIds.map((id, i) => [id, i]));
  const endpoints: Endpoint[] = [];
  for (const c of m.contrasts) {
    const correlation = c.metricId === 'positionCorrelation';
    for (const scope of ['overall' as const, ...m.defaults.strata]) {
      const e: Endpoint = {
        id: c.metricId, scope, groups: correlation ? null : scope === 'overall' ? gameStrata : [gameStrata[m.defaults.strata.indexOf(scope)]],
        blocks: new Map(), positions: new Map(), denominator: 0, censored: 0,
        estimate: correlation ? v => pearson(v[0], v[1], v[2], v[3], v[4], v[5]) :
          c.metricId === 'drawDifference' ? difference : c.metricId === 'subjectScoreMinusHalf' ? centeredScore : average,
      };
      endpoints.push(e);
      if (correlation) {
        for (const [a, b] of pairs.filter(eligiblePair)) {
          if (scope !== 'overall' && scope !== a.stratum) continue;
          const k = clusterIndex.get(a.startDigest)!;
          const x = a.whiteCp, y = b.whiteCp;
          const sums = e.positions.get(k)?.[0] ?? [];
          sumInPlace(sums, [1, x, y, x * x, y * y, x * y]);
          e.positions.set(k, [sums, sums, sums]);
          e.denominator++;
        }
        continue;
      }
      for (const block of e.groups!.flat()) {
        const arms = data.get(block)!;
        const counts = observations(c, arms);
        if (!counts) continue;
        const rows = c.arms.flatMap(name => arms.get(name)!);
        if (c.metricId === 'comeback' && counts[2][1] === 0) continue;
        e.blocks.set(block, counts);
        e.denominator += c.metricId === 'comeback' ? counts[0][1] + rows.filter(r => r.capped).length * 2 : rows.length;
        e.censored += rows.filter(r => r.capped).length;
      }
    }
  }
  const estimates = intervals(endpoints, gameStrata, clusterIds.map((_, i) => i), m.holdoutSeed, reps);
  const metrics: Record<string, Cell> = {};
  const checks = endpoints.map((e, i) => {
    const c = m.contrasts.find(c => c.metricId === e.id)!;
    const fit = estimates[i];
    const independentBlocks = e.groups === null ? e.positions.size : e.blocks.size;
    const key = e.scope === 'overall' || m.defaults.strata.length === 1 ? e.id : e.id + '/' + e.scope;
    const minimum = registration.minBlocks[key];
    let code: ExitCode = 3;
    let issue = 'Insufficient independent blocks or variation';
    if (fit) {
      const cell: Cell = {
        denominator: e.denominator, independentBlocks, missing: 0, censored: e.censored, estimate: fit.point,
        interval: fit.range, ...(e.censored && { censorBounds: fit.censor }),
        arms: c.arms, family: c.family, profile: 'natural', method: c.interval,
      };
      if (e.scope === 'overall') metrics[e.id] = cell;
      if (registration.jointPower >= 0.8 && independentBlocks >= Math.max(2, minimum)) {
        const lo = e.censored ? Math.min(fit.range[0], fit.censor[0]) : fit.range[0];
        const hi = e.censored ? Math.max(fit.range[1], fit.censor[1]) : fit.range[1];
        code = checkInterval(lo, hi, c.bounds[0] ?? -Infinity, c.bounds[1] ?? Infinity);
        if (code !== 1 && m.track === 'T1-03' && c.metricId === 'drawDifference') {
          if (fit.point > -0.06) code = 1;
          else if (hi >= 0) code = 3;
        }
        issue = code === 0 ? 'Clears registered bounds' : code === 1 ? 'Interval or required point outside the registered target' : 'Interval crosses a registered boundary';
      }
    }
    if (e.id === 'positionCorrelation' && m.positionBank?.use === 'paired pilot') {
      code = 3;
      issue = 'Position bank is a pilot';
    }
    return { id: e.id, scope: e.scope, code, issue, independentBlocks, denominator: e.denominator,
      censored: e.censored, estimate: fit?.point ?? null, interval: fit?.range ?? null, censorBounds: e.censored ? fit?.censor ?? null : null };
  });
  const capped = games.filter(g => g.capped).length;
  if (capped / games.length > 0.01) {
    checks.push({ id: 'capRate', scope: 'overall', code: 3, issue: 'Cap rate exceeds one percent', independentBlocks: data.size,
      denominator: games.length, censored: capped, estimate: capped / games.length, interval: null, censorBounds: null });
  }
  requireLab(Object.values(metrics).every(c => c.independentBlocks <= c.denominator), 'Invalid evidence denominators');
  return {
    code: priority(checks.map(c => c.code)), metrics, checks,
    positionAgreement: m.track === 'T1-02' ? Object.fromEntries([
      ['overall', agreement(pairs)],
      ...m.defaults.strata.map(s => [s, agreement(pairs.filter(([r]) => r.stratum === s))]),
    ]) : undefined,
  };
}
