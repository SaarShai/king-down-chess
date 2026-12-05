import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../sim/rng';
import {
  armPentanomials, bandSprt, llrNormalized, mleTValue, NELO_DIVIDED_BY_NT, pentanomialOf, regularize, resultsToPdf,
  sprtBounds, SprtTracker, sprtVerdict, validateSprt, type Pentanomial, type SprtConfig,
} from './pentanomial-sprt';
import type { LabRecord } from './types';

/**
 * Real Fishtest runs (Stockfish commit messages 96b1f64e, 39a2bc72, cc5e425c, 5bdfd3e1, 54845c3e,
 * 7f531dcd, eb0403f1, 3e8fde75): shown LLR, nElo bounds, Total, W, L, D, pentanomial, and the value of
 * a pure-Python port of LLRcalc.py at full precision.
 */
const VECTORS: [string, number, [number, number], number, number, number, number, Pentanomial, number][] = [
  ['96b1 STC', 2.93, [0, 2], 27264, 6932, 6644, 13688, [30, 3016, 7250, 3308, 28], 2.9287643731151274],
  ['96b1 LTC', 2.95, [0.5, 2.5], 37152, 9529, 9223, 18400, [2, 3688, 10892, 3990, 4], 2.9456801207898353],
  ['39a2 STC', 2.93, [0, 2], 185600, 47360, 46877, 91363, [170, 18974, 54042, 19431, 183], 2.9278498127014707],
  ['cc5e STC', 2.94, [0, 2], 212384, 53092, 52543, 106749, [181, 24447, 56384, 25002, 178], 2.9376360792221816],
  ['cc5e LTC', 2.94, [0.5, 2.5], 136572, 34478, 33976, 68118, [9, 13927, 39911, 14431, 8], 2.9400445765356498],
  ['5bdf STC', 2.92, [-1.75, 0.25], 84448, 21550, 21390, 41508, [86, 9765, 22369, 9911, 93], 2.9236638809511937],
  ['5bdf LTC', 2.94, [-1.75, 0.25], 62508, 16106, 15935, 30467, [10, 6330, 18400, 6507, 7], 2.943105760326778],
  ['5484 STC', 2.95, [-1.75, 0.25], 179392, 45430, 45369, 88593, [191, 20576, 48100, 20639, 190], 2.948570541826564],
  ['5484 LTC', 2.94, [-1.75, 0.25], 44268, 11498, 11309, 21461, [6, 4452, 13027, 4645, 4], 2.944760938947761],
  ['7f53 STC', 2.93, [0, 2], 144480, 36923, 36469, 71088, [136, 16594, 38347, 17006, 157], 2.9335414756367317],
  ['7f53 LTC', 2.94, [0.5, 2.5], 106170, 27592, 27148, 51430, [24, 10819, 30953, 11267, 22], 2.942098360308537],
  ['eb04 STC', 2.97, [0, 2], 176448, 45283, 44782, 86383, [188, 20149, 47041, 20666, 180], 2.9676795469977257],
  ['eb04 LTC', 2.94, [0.5, 2.5], 457380, 118524, 117389, 221467, [78, 46838, 133710, 47999, 65], 2.938449906148401],
  ['3e8f STC', 2.97, [-1.75, 0.25], 69440, 17719, 17540, 34181, [65, 7962, 18495, 8125, 73], 2.9678597797009134],
  ['3e8f LTC', 2.94, [-1.75, 0.25], 137244, 35348, 35250, 66646, [25, 14199, 40072, 14305, 21], 2.9393196143186766],
];

const moments = (pdf: readonly [number, number][]): [number, number] => {
  const mu = pdf.reduce((s, [a, p]) => s + a * p, 0);
  return [mu, pdf.reduce((s, [a, p]) => s + p * (a - mu) ** 2, 0)];
};

describe('pentanomial LLR (Fishtest LLRcalc port)', () => {
  it.each(VECTORS)('%s matches the shown LLR and the reference port', (_n, shown, [e0, e1], total, w, l, d, ptnml, py) => {
    const sum = ptnml.reduce((a, b) => a + b, 0);
    expect(total).toBe(2 * sum);
    expect(total).toBe(w + l + d);
    expect(w + d / 2).toBeCloseTo(ptnml.reduce((s, n, i) => s + i * n / 2, 0), 9);
    const llr = llrNormalized(e0, e1, ptnml);
    expect(Math.abs(llr - shown)).toBeLessThan(0.005);
    expect(Math.abs(llr - py)).toBeLessThan(1e-6);
  });

  it('matches the reference port with zero cells and on the trinomial path', () => {
    const cases: [[number, number], number[], number][] = [
      [[0, 20], [0, 30, 100, 45, 0], 1.2886031475156172],
      [[0, 2], [0, 0, 5, 0, 0], -0.00017047651747998158],
      [[-10, 10], [1, 0, 3, 0, 2], 0.1151247264729489],
      [[0, 2], [6644, 13688, 6932], 1.8977015762875828],
      [[-5, 15], [100, 250, 130], 2.0979425655153485],
      [[-10, 30], [0, 20, 7], 1.511627318984438],
    ];
    for (const [[e0, e1], c, py] of cases) expect(Math.abs(llrNormalized(e0, e1, c) - py)).toBeLessThan(1e-6);
    expect(regularize([0, 3, 0])).toEqual([1e-3, 3, 1e-3]);
    const { n, pdf } = resultsToPdf([0, 30, 100, 45, 0]);
    expect(n).toBeCloseTo(175.002, 12);
    expect(pdf.map(([a]) => a)).toEqual([0, 0.25, 0.5, 0.75, 1]);
  });

  it('gives MLE pdfs with the exact t-value, zero LLR on equal bounds and antisymmetry', () => {
    const rng = mulberry32(20261204);
    for (let k = 0; k < 40; k++) {
      const c: number[] = Array.from({ length: 5 }, () => Math.floor(rng() * 60) * (rng() < 0.15 ? 0 : 1));
      if (c.reduce((a, b) => a + b, 0) === 0) c[2] = 1;
      const { pdf } = resultsToPdf(c);
      for (const s of [-0.2, -0.05, 0, 0.03, 0.12, 0.25]) {
        const mle = mleTValue(pdf, 0.5, s);
        expect(mle.every(([, p]) => p > 0)).toBe(true);
        expect(Math.abs(mle.reduce((a, [, p]) => a + p, 0) - 1)).toBeLessThan(1e-9);
        const [mu, v] = moments(mle);
        expect(Math.abs((mu - 0.5) / Math.sqrt(v) - s)).toBeLessThan(1e-9);
      }
      const e = rng() * 10 - 5;
      expect(llrNormalized(e, e, c)).toBeCloseTo(0, 12);
      expect(llrNormalized(-3, 7, c)).toBeCloseTo(-llrNormalized(7, -3, c), 10);
    }
  });

  it('rejects bad input', () => {
    expect(() => llrNormalized(0, 2, [1, 2, 3, 4])).toThrow(/3 or 5/);
    expect(() => llrNormalized(0, 2, [1, -1, 3])).toThrow(/>= 0/);
    expect(() => llrNormalized(0, 2, [1, NaN, 3])).toThrow(/>= 0/);
    expect(() => llrNormalized(0, 2, [0, 0, 0, 0, 0])).toThrow(/at least one/);
    expect(() => validateSprt({ elo0: 2, elo1: 0, alpha: 0.05, beta: 0.05 })).toThrow(/elo0 < elo1/);
    expect(() => validateSprt({ elo0: 0, elo1: 2, alpha: 0.5, beta: 0.05 })).toThrow(/alpha/);
    expect(() => validateSprt({ elo0: 0, elo1: 2, alpha: 0.05, beta: 0 })).toThrow(/beta/);
    expect(() => pentanomialOf([0.25])).toThrow(/pair points/);
  });

  it('rejects bounds at which the MLE fails on every count vector', () => {
    const lim = 2 / 3 * NELO_DIVIDED_BY_NT; // 231.62 nElo
    const c: Pentanomial = [3, 10, 20, 12, 5];
    // Just below the limit the first MLE step still brackets; just above, the secular equation never does.
    expect(Number.isFinite(llrNormalized(0, lim - 0.01, c))).toBe(true);
    expect(() => llrNormalized(0, lim + 0.01, c)).toThrow(/secular/);
    expect(() => llrNormalized(-(lim + 0.01), 0, c)).toThrow(/secular/);
    for (const [e0, e1] of [[0, lim], [0, 300], [-lim, 0], [-1000, 0]]) {
      expect(() => validateSprt({ elo0: e0, elo1: e1, alpha: 0.05, beta: 0.05 })).toThrow(/inside/);
      expect(() => new SprtTracker({ elo0: e0, elo1: e1, alpha: 0.05, beta: 0.05 })).toThrow(/inside/);
    }
    expect(validateSprt({ elo0: -231, elo1: 231, alpha: 0.05, beta: 0.05 }).elo1).toBe(231);
  });
});

describe('SPRT verdicts and the overshoot tracker', () => {
  const cfg: SprtConfig = { elo0: 0, elo1: 40, alpha: 0.05, beta: 0.05 };
  const llr = (c: Pentanomial): number => llrNormalized(cfg.elo0, cfg.elo1, c);

  it('uses the Wald bounds and gives NaN estimates with no pair', () => {
    const b = sprtBounds(0.05, 0.05);
    expect(b.upper).toBeCloseTo(Math.log(19), 14);
    expect(b.lower).toBeCloseTo(-Math.log(19), 14);
    const s = sprtVerdict([0, 0, 0, 0, 0], cfg);
    expect(s).toMatchObject({ pairs: 0, llr: 0, verdict: 'INCONCLUSIVE' });
    expect(Number.isNaN(s.nElo) && Number.isNaN(s.nEloLo) && Number.isNaN(s.nEloHi)).toBe(true);
    const v = sprtVerdict(VECTORS[0][7], { elo0: 0, elo1: 2, alpha: 0.05, beta: 0.05 });
    expect(v.verdict).toBe('INCONCLUSIVE');
    expect(v.nEloLo).toBeLessThan(v.nElo);
    expect(v.nEloHi).toBeGreaterThan(v.nElo);
  });

  it('keeps the overshoot record like update_SPRT', () => {
    // LLRs at [0, 40] (reference port): 0.149, -0.026, -0.201, -0.052, 0.097, 0.246.
    const cs: Pentanomial[] = [[0, 0, 0, 0, 1], [1, 0, 0, 0, 1], [2, 0, 0, 0, 1], [2, 0, 0, 0, 2], [2, 0, 0, 0, 3], [2, 0, 0, 0, 4]];
    const [l1, l2, l3, l4, l5, l6] = cs.map(llr);
    expect(l1).toBeGreaterThan(0); expect(l2).toBeLessThan(0); expect(l3).toBeLessThan(l2);
    expect(l4).toBeGreaterThan(l3); expect(l5).toBeLessThan(l1); expect(l6).toBeGreaterThan(l1);
    const t = new SprtTracker(cfg);
    t.update(cs[0]);
    expect(t.overshoot).toMatchObject({ lastUpdate: 1, ref0: 0, m0: 0, sq0: 0, ref1: l1, m1: l1, sq1: l1 * l1 });
    t.update(cs[1]);
    expect(t.overshoot).toMatchObject({ lastUpdate: 2, ref0: l2, m0: l2, sq0: l2 * l2, ref1: l1, m1: l1 });
    t.update(cs[2]);
    const d = l3 - l2;
    expect(t.overshoot!.m0).toBeCloseTo(l2 + d, 14);
    expect(t.overshoot!.sq0).toBeCloseTo(l2 * l2 + d * d, 14);
    expect(t.overshoot!.ref0).toBe(l3);
    const mid = t.overshoot!;
    t.update(cs[3]); t.update(cs[4]);
    expect(t.overshoot).toEqual({ ...mid, lastUpdate: 5 });
    const s = t.update(cs[5]);
    const o = t.overshoot!;
    expect(o.ref1).toBe(l6);
    expect(o.m1).toBeCloseTo(l6, 14);
    expect(o.sq1).toBeCloseTo(l1 * l1 + (l6 - l1) ** 2, 14);
    expect(s.o0).toBeCloseTo(-o.sq0 / o.m0 / 2, 14);
    expect(s.o1).toBeCloseTo(o.sq1 / o.m1 / 2, 14);
    expect(s.o0).toBeGreaterThan(0);
    expect(s.o1).toBeGreaterThan(0);
    t.update(cs[5]);
    expect(t.overshoot).toEqual(o);
  });

  it('drops the overshoot on an illegal batch or lost samples and resets refs on a skipped update', () => {
    const a = new SprtTracker(cfg, 2);
    a.update([0, 1, 0, 1, 0]);
    expect(a.overshoot).not.toBeNull();
    a.update([0, 1, 1, 1, 0]);
    expect(a.overshoot).toBeNull();
    expect(a.illegalUpdate).toBe(3);
    const b = new SprtTracker(cfg);
    b.update([0, 0, 1, 0, 0]); b.update([0, 0, 1, 1, 0]); b.update([0, 0, 1, 0, 0]);
    expect(b.overshoot).toBeNull();
    expect(b.lostSamples).toBe(1);
    expect(b.state!.o0).toBe(0);
    const c = new SprtTracker(cfg);
    c.update([0, 0, 0, 0, 1]);
    const before = c.overshoot!;
    c.update([0, 1, 2, 0, 1]);
    const l4 = llr([0, 1, 2, 0, 1]);
    expect(c.overshoot).toEqual({ ...before, lastUpdate: 4, skippedUpdates: 2, ref0: l4, ref1: l4 });
  });

  it('equals the stateless verdict with an empty overshoot record and keeps its verdict', () => {
    for (const [, , [e0, e1], , , , , p] of VECTORS.slice(0, 4)) {
      const c: SprtConfig = { elo0: e0, elo1: e1, alpha: 0.05, beta: 0.05 };
      const t = new SprtTracker(c);
      const s = t.update(p);
      expect(t.overshoot).toMatchObject({ m0: 0, m1: 0 });
      expect(s).toEqual(sprtVerdict(p, c));
    }
    const t = new SprtTracker(cfg);
    const pass = t.update([0, 0, 0, 10, 60]);
    expect(pass.verdict).toBe('H1_PASS');
    expect(t.update([60, 10, 0, 10, 60])).toBe(pass);
  });

  it('skips an update whose MLE fails inside the valid bounds and tries again at the next one', () => {
    // Rare MLE failures inside the limit (with an empty cell): [0, 150] on [20, 30, 0, 22, 0].
    const c: SprtConfig = { elo0: 0, elo1: 150, alpha: 0.05, beta: 0.05 };
    const bad: Pentanomial = [20, 30, 0, 22, 0];
    expect(() => llrNormalized(c.elo0, c.elo1, bad)).toThrow(/did not converge/);
    expect(() => sprtVerdict(bad, c)).toThrow(/did not converge/);
    const t = new SprtTracker(c);
    const first = t.update([0, 1, 1, 1, 0]);
    expect(first.verdict).toBe('INCONCLUSIVE');
    expect(first.error).toBeUndefined();
    const s = t.update(bad);
    expect(s).toMatchObject({ pairs: 72, verdict: 'INCONCLUSIVE', counts: bad });
    expect(Number.isNaN(s.llr)).toBe(true);
    expect(s.error).toMatch(/did not converge/);
    expect(t.state).toBe(s);
    expect(t.overshoot!.lastUpdate).toBe(3);
    const next = t.update([20, 30, 1, 22, 10]);
    expect(next.error).toBeUndefined();
    expect(next).toMatchObject({ pairs: 83, verdict: 'H0_FAIL' });
    expect(next.llr).toBeCloseTo(-24.951209406669378, 6); // Python port of the reference
    expect(t.overshoot).toMatchObject({ lastUpdate: 83, skippedUpdates: 81 });
  });
});

describe('armPentanomials and bandSprt', () => {
  const rec = (arm: string, pairId: number, pair: number, subjectWhite: boolean, subjectScore: number): LabRecord => ({
    mode: 'pairs55', arm, gameId: 0, pairId, pair, subjectWhite, white: 'a', black: 'b', seed: 1, backRank: 'RNBQKBNR',
    kings: ['none', 'none'], hands: [[], []], evaluators: ['linear', 'linear'], result: 0.5, subjectScore, reason: 'adjudicatedDraw',
    plies: 1, turns: 1, ms: 1, lead: { killerMove: 0, leadChange: 0, uncertaintyLate: 0, permanence: 0, drama: 0, decisionCost: [0, 0], decisionAsymmetry: 0 },
    cardPlays: [], moves: [], src: 'x', specKey: 'y',
  } as LabRecord);

  it('keeps complete colour-swapped pairs in schedule order', () => {
    const recs = [
      rec('A', 7, 2, true, 1), rec('A', 7, 2, false, 1),
      rec('A', 3, 0, false, 0), rec('A', 3, 0, true, 0.5),
      rec('A', 5, 1, true, 0.5), rec('A', 5, 1, false, 1),
      rec('A', 9, 3, true, 1),
      rec('A', 11, 4, true, 1), rec('A', 11, 4, true, 1),
      rec('M', 1, 0, true, 1), rec('M', 1, 0, true, 0), rec('M', 1, 0, true, 0.5),
    ];
    const m = armPentanomials(recs);
    expect([...m.keys()]).toEqual(['A']);
    expect(m.get('A')).toEqual({ counts: [0, 1, 0, 1, 1], points: [0.5, 1.5, 2] });
    // The same pairId in another mode is another pair.
    const other = recs.slice(0, 2).map(r => ({ ...r, mode: 'cards4' }) as LabRecord);
    expect(armPentanomials([...recs, ...other]).get('A')!.points).toEqual([0.5, 1.5, 2, 2]);
  });

  it('throws on a merge error instead of dropping the pairs', () => {
    const run = [rec('A', 0, 0, true, 1), rec('A', 0, 0, false, 0), rec('A', 1, 1, true, 1), rec('A', 1, 1, false, 1)];
    expect(armPentanomials(run).get('A')!.counts).toEqual([0, 0, 1, 0, 1]);
    expect(() => armPentanomials([...run, ...run])).toThrow(/arm A pairId 0 .*4 rows/);
    expect(() => armPentanomials([rec('B', 4, 0, false, 1), rec('B', 4, 0, false, 0)])).toThrow(/arm B pairId 4 .*2 rows/);
    expect(() => armPentanomials([rec('B', 4, 0, true, 1), rec('B', 4, 0, false, 0), rec('B', 4, 0, true, 1)])).toThrow(/arm B pairId 4 .*3 rows/);
  });

  it('separates balanced, overpowered and underpowered counts', () => {
    expect(bandSprt([20, 400, 1200, 400, 20], 20, 0.05, 0.05).verdict).toBe('BALANCED');
    const over = bandSprt([10, 150, 600, 400, 80], 20, 0.05, 0.05);
    expect(over.verdict).toBe('OVERPOWERED');
    expect(over.over.verdict).toBe('H1_PASS');
    expect(bandSprt([80, 400, 600, 150, 10], 20, 0.05, 0.05).verdict).toBe('UNDERPOWERED');
    expect(bandSprt([0, 1, 2, 1, 0], 20, 0.05, 0.05).verdict).toBe('INCONCLUSIVE');
  });
});

/**
 * Proof bar. The scenario is fixed before any result: SPRT [0, 40] nElo (a 40 nElo step keeps the fixed-N
 * budget near 400 pairs, so 400 replications per point stay inside the time budget; the ASN ratio does not
 * depend on the step size in the small-step limit), alpha = beta = 0.05, a tracker update after every pair,
 * a cap of 5 * N_fixed pairs (a capped run is INCONCLUSIVE at full cost). Type I = H1_PASS rate at elo0;
 * type II = H0_FAIL rate at elo1; the Monte Carlo standard error uses the nominal alpha and beta.
 */
describe('proof bar: SPRT speedup against fixed N', () => {
  const E0 = 0, E1 = 40, ALPHA = 0.05, BETA = 0.05, REPS = 400, FIXED_REPS = 2000;
  const Z95 = 1.6448536269514722; // z_{0.95}: alpha = beta = 0.05
  const tPair = (nelo: number): number => nelo * Math.SQRT2 / NELO_DIVIDED_BY_NT;
  const BASE = [0.02, 0.18, 0.6, 0.18, 0.02];

  /** Exponential tilt of BASE with the exact per-pair t-value of `nelo`. */
  function tilted(nelo: number): number[] {
    const at = (th: number): number[] => { const w = BASE.map((b, i) => b * Math.exp(th * i)); const z = w.reduce((a, b) => a + b, 0); return w.map(x => x / z); };
    const t = (p: number[]): number => { const [mu, v] = moments(p.map((q, i) => [i / 4, q])); return (mu - 0.5) / Math.sqrt(v); };
    let lo = -5, hi = 5;
    for (let i = 0; i < 200; i++) { const mid = (lo + hi) / 2; if (t(at(mid)) < tPair(nelo)) lo = mid; else hi = mid; }
    const p = at((lo + hi) / 2);
    expect(Math.abs(t(p) - tPair(nelo))).toBeLessThan(1e-12);
    return p;
  }
  const sampler = (p: number[], rng: () => number) => { const cum = p.map((_, i) => p.slice(0, i + 1).reduce((a, b) => a + b, 0)); return (): number => { const u = rng(); let i = 0; while (i < 4 && u >= cum[i]) i++; return i; }; };

  const N_FIXED = Math.ceil(((Z95 + Z95) / (tPair(E1) - tPair(E0))) ** 2);
  const CAP = 5 * N_FIXED;

  function runSprt(nelo: number, seed: number): { asn: number; h1: number; h0: number; capped: number } {
    const rng = mulberry32(seed), draw = sampler(tilted(nelo), rng);
    let total = 0, h1 = 0, h0 = 0, capped = 0;
    for (let r = 0; r < REPS; r++) {
      const t = new SprtTracker({ elo0: E0, elo1: E1, alpha: ALPHA, beta: BETA });
      const c: Pentanomial = [0, 0, 0, 0, 0];
      let n = 0, v = 'INCONCLUSIVE';
      while (n < CAP && v === 'INCONCLUSIVE') { c[draw()]++; n++; v = t.update(c).verdict; }
      total += n;
      if (v === 'H1_PASS') h1++; else if (v === 'H0_FAIL') h0++; else capped++;
    }
    return { asn: total / REPS, h1: h1 / REPS, h0: h0 / REPS, capped };
  }

  function runFixed(nelo: number, seed: number): number {
    const rng = mulberry32(seed), draw = sampler(tilted(nelo), rng), mid = (tPair(E0) + tPair(E1)) / 2;
    let h1 = 0;
    for (let r = 0; r < FIXED_REPS; r++) {
      let s = 0, s2 = 0;
      for (let i = 0; i < N_FIXED; i++) { const x = draw() / 4; s += x; s2 += x * x; }
      const mu = s / N_FIXED, sd = Math.sqrt(s2 / N_FIXED - mu * mu);
      if ((mu - 0.5) / sd > mid) h1++;
    }
    return h1 / FIXED_REPS;
  }

  it('estimates the nElo of a tilted distribution', () => {
    for (const target of [-40, 0, 20, 60]) {
      const c = tilted(target).map(p => Math.round(p * 1e7)) as Pentanomial;
      const s = sprtVerdict(c, { elo0: E0, elo1: E1, alpha: ALPHA, beta: BETA });
      expect(Math.abs(s.nElo - target)).toBeLessThan(0.01);
      expect(s.nEloLo).toBeLessThan(target);
      expect(s.nEloHi).toBeGreaterThan(target);
    }
  });

  it('stops at least 1.8x sooner at elo0 and elo1 with error rates near alpha and beta', () => {
    const se = (p: number): number => Math.sqrt(p * (1 - p) / REPS);
    const fixedI = runFixed(E0, 101), fixedII = 1 - runFixed(E1, 102);
    const at0 = runSprt(E0, 1), at1 = runSprt(E1, 2);
    const below = runSprt(E0 - (E1 - E0), 3), above = runSprt(E1 + (E1 - E0), 4), mid = runSprt((E0 + E1) / 2, 5);
    // Measured (seeds as above): N_FIXED 409, CAP 2045, 0 capped runs; ASN 200.8 at elo0, 213.2 at elo1,
    // 78.2 at -40, 79.4 at +80, 323.0 at 20; speedup 2.04 / 1.92 / 5.23 / 5.15; type I 0.035, type II 0.060;
    // fixed-N comparator type I 0.052, type II 0.0465.
    const report = { speed0: N_FIXED / at0.asn, speed1: N_FIXED / at1.asn, speedBelow: N_FIXED / below.asn, speedAbove: N_FIXED / above.asn };
    expect(Math.abs(fixedI - ALPHA)).toBeLessThan(0.02);
    expect(Math.abs(fixedII - BETA)).toBeLessThan(0.02);
    expect(report.speed0).toBeGreaterThanOrEqual(1.8);
    expect(report.speed1).toBeGreaterThanOrEqual(1.8);
    expect(at0.h1).toBeLessThanOrEqual(ALPHA + 3 * se(ALPHA));
    expect(at1.h0).toBeLessThanOrEqual(BETA + 3 * se(BETA));
    expect(report.speedBelow).toBeGreaterThanOrEqual(2.5);
    expect(report.speedAbove).toBeGreaterThanOrEqual(2.5);
    expect(Number.isFinite(mid.asn)).toBe(true);
  }, 120_000);
});
