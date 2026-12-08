/**
 * The micro-calibrator: planted values come back from synthetic data, the pull holds the prior,
 * and the self-play sample is well formed and leaves the rules and the evaluation as it found them.
 * Fixed seeds and a fixed depth; the file runs in a few seconds.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { K, N, O, P, T } from '../rules/engine';
import { RULES, setRules } from '../rules/rules';
import { definePiece, rulesWithPiece } from '../rules/registry';
import { evalParams, evaluatorName, setEvaluator, setPieceValues } from './eval';
import { resetSearchState } from './search';
import { MAX_GAMES, TUNED_K, calibrate, refinePriors, sampleSelfPlay, type Sample } from './auto-priors-calibrate';
import { dayZeroValues } from './auto-priors';
import { mulberry32 } from '../sim/rng';

const C_PAWN = TUNED_K * Math.LN10 / 4; // logit per pawn of material

/** Samples drawn from the model itself, with known values; `rest` stays small so p does not saturate. */
function planted(n: number, seed: number, truth: Record<string, number>, span = 1): Sample[] {
  const rng = mulberry32(seed), pick = (k: number): number => Math.floor(rng() * (2 * k + 1)) - k;
  const out: Sample[] = [];
  for (let i = 0; i < n; i++) {
    const diff = new Int8Array(16);
    diff[O] = pick(span); diff[T] = pick(span); diff[N] = pick(span); diff[P] = pick(2);
    const rest = Math.round((rng() * 2 - 1) * 150);
    const x = truth.O * diff[O] + truth.T * diff[T] + truth.N * diff[N] + 100 * diff[P] + rest;
    const p = 1 / (1 + Math.exp(-TUNED_K * Math.LN10 / 400 * x));
    out.push({ diff, rest, result: rng() < p ? 1 : 0 });
  }
  return out;
}

const PRIOR = { P: 100, N: 316, O: 300, T: 400 };

describe('calibrate', () => {
  it('recovers two planted values from a wrong prior, and the loss falls', () => {
    // 8,000 samples: the standard error is near 8 cp a letter, so 35 cp is about four of them.
    const samples = planted(8000, 7, { O: 500, T: 250, N: 316 });
    const r = calibrate(samples, { prior: PRIOR, fit: 'OT', lambda: 1e-6 });
    expect(r.n).toBe(8000);
    expect(Math.abs(r.values.O - 500)).toBeLessThanOrEqual(35);
    expect(Math.abs(r.values.T - 250)).toBeLessThanOrEqual(35);
    expect(r.loss1).toBeLessThan(r.loss0);
    expect(r.moved.O.prior).toBe(300);
    expect(r.moved.O.delta).toBe(r.values.O - 300);
  });

  it('keeps the fixed letters and the pawn, and gives equal output twice', () => {
    const samples = planted(2000, 11, { O: 450, T: 300, N: 280 });
    const a = calibrate(samples, { prior: { ...PRIOR, P: 90 }, fit: 'O' }), b = calibrate(samples, { prior: { ...PRIOR, P: 90 }, fit: 'O' });
    expect(a).toEqual(b);
    expect(a.values.P).toBe(100);
    expect(a.values.N).toBe(316);
    expect(a.values.T).toBe(400);
    expect(Object.keys(a.moved)).toEqual(['O']);
    expect(() => calibrate(samples, { prior: PRIOR, fit: 'PO' })).toThrow(/pawn/);
    expect(() => calibrate(samples, { prior: PRIOR, fit: 'K' })).toThrow();
    expect(() => calibrate(samples, { prior: { P: 100, O: 300, T: 400 }, fit: 'O' })).toThrow(/"N"/);
  });

  it('holds the prior under a huge pull and with no samples', () => {
    const samples = planted(4000, 3, { O: 600, T: 150, N: 316 });
    expect(calibrate(samples, { prior: PRIOR, fit: 'OT', lambda: 1e9 }).values).toEqual(PRIOR);
    const none = calibrate([], { prior: PRIOR, fit: 'OT' });
    expect(none.values).toEqual(PRIOR);
    expect(none.n).toBe(0);
    expect(none.loss1).toBe(0);
  });

  it('stays near the prior with 20 samples and a moderate pull', () => {
    // At the optimum the pull balances the data gradient, so |v - prior| <= 100 x C x max|diff| / (2 lambda) cp.
    const lambda = 1, span = 2, bound = Math.ceil(100 * C_PAWN * span / (2 * lambda)) + 1; // 48 cp, with rounding
    const r = calibrate(planted(20, 5, { O: 900, T: 50, N: 316 }, span), { prior: PRIOR, fit: 'OT', lambda });
    expect(Math.abs(r.moved.O.delta)).toBeLessThanOrEqual(bound);
    expect(Math.abs(r.moved.T.delta)).toBeLessThanOrEqual(bound);
  });
});

describe('sampleSelfPlay', () => {
  afterEach(() => { setRules(); setPieceValues(); setEvaluator('linear'); resetSearchState(); });
  // A new piece in one descriptor: a wazir that plays in slot T.
  const wazir = definePiece({ id: 'test-calibrate-wazir', name: 'Wazir', atoms: { squares: [{ x: 1, y: 0, mark: 'both' }, { x: -1, y: 0, mark: 'both' }, { x: 0, y: 1, mark: 'both' }, { x: 0, y: -1, mark: 'both' }], lines: [], rules: [] } });

  it('gives well-formed samples and leaves the rules and the evaluation as it found them', () => {
    setPieceValues({ O: 333 });
    setEvaluator('residual'); // the games force the linear one; this one must come back
    const rules = { ...RULES }, evaluator = evaluatorName(), params = evalParams();
    const { samples, report } = sampleSelfPlay({ games: 2, depth: 1, seed: 3, maxPlies: 30, perGame: 6, rules: rulesWithPiece(wazir, { threefold: false }), backRank: 'RNBTKONR', values: { O: 500, T: 250 } });
    expect({ ...RULES }).toEqual(rules);
    expect(evaluator).toBe('residual');
    expect(evaluatorName()).toBe('residual');
    expect(evalParams()).toEqual(params);
    expect(report.games).toBe(2);
    expect(report.results.white + report.results.draw + report.results.black).toBe(2);
    expect(report.kept).toBe(samples.length);
    expect(samples.length).toBeGreaterThan(0);
    expect(samples.length).toBeLessThanOrEqual(12);
    expect(samples.some(s => s.diff[T] !== 0 || s.rest !== 0)).toBe(true);
    for (const s of samples) {
      expect([0, 0.5, 1]).toContain(s.result);
      expect(Number.isFinite(s.rest)).toBe(true);
      expect(s.diff[K]).toBe(0);
      expect(Math.abs(s.diff[P])).toBeLessThanOrEqual(8);
      let white = 0, black = 0;
      for (let t = 1; t < 16; t++) { if (s.diff[t] > 0) white += s.diff[t]; else black -= s.diff[t]; }
      expect(white).toBeLessThanOrEqual(15);
      expect(black).toBeLessThanOrEqual(15);
    }
  });

  it('refuses more games than the machine allows', () => {
    expect(() => sampleSelfPlay({ games: MAX_GAMES + 1 })).toThrow(/games/);
  });
});

describe('refinePriors', () => {
  afterEach(() => { setRules(); setPieceValues(); setEvaluator('linear'); resetSearchState(); });

  it('takes the prior and the games from the live rules when no rules are given', () => {
    const quick = { games: 2, depth: 1, seed: 3, maxPlies: 30, perGame: 6, epochs: 20 };
    const explicit = refinePriors({ ...quick, rules: { ogreStep2: true } });
    let live!: ReturnType<typeof refinePriors>;
    setRules({ ogreStep2: true });
    try { live = refinePriors(quick); } finally { setRules(); }
    // Equal reports from one seed: the games ran under the same rules as the explicit run.
    expect(live.report).toEqual(explicit.report);
    expect(live.before).toEqual(explicit.before);
    expect(live.before.O).toBe(Math.round(dayZeroValues({ ogreStep2: true }).O));
    expect(live.before.O).not.toBe(Math.round(dayZeroValues({}).O)); // the rule moves the prior, so the check has teeth
  });
});
