import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../sim/rng';
import type { LabRecord } from './types';
import {
  fitSynergy, gamesFromRecords, renderSynergyMarkdown, synergyReport, STATUS_ORDER,
  type SynergyFit, type SynergyGame, type SynergyOptions,
} from './synergy-matrix';

const E = 400 / Math.LN10;
const sig = (z: number): number => 1 / (1 + Math.exp(-z));
const key = (a: string, b: string): string => (a < b ? `${a}+${b}` : `${b}+${a}`);
/** Logit of a worth in pawns at 64 Elo per pawn. */
const pawn = (x: number): number => (x * 64) / E;

interface Truth { r: Record<string, number>; S: Record<string, number>; h: number }
const u = (t: Truth, F: readonly string[]): number => {
  let s = 0;
  for (let i = 0; i < F.length; i++) {
    s += t.r[F[i]] ?? 0;
    for (let j = i + 1; j < F.length; j++) s += t.S[key(F[i], F[j])] ?? 0;
  }
  return s;
};
interface ArmSpec { id: string; subject: string[]; reference: string[] }

/** Colour-swapped pairs per arm. `score` turns the expected White score into a result. */
function play(arms: readonly ArmSpec[], pairs: number, t: Truth, score: (p: number, cluster: string, subjectWhite: boolean) => number): SynergyGame[] {
  const out: SynergyGame[] = [];
  for (const a of arms) {
    for (let p = 0; p < pairs; p++) {
      const cluster = `x|${a.id}|${p}`;
      for (const subjectWhite of [true, false]) {
        const [white, black] = subjectWhite ? [a.subject, a.reference] : [a.reference, a.subject];
        out.push({ white, black, result: score(sig(u(t, white) - u(t, black) + t.h), cluster, subjectWhite), cluster });
      }
    }
  }
  return out;
}
const expected = (arms: readonly ArmSpec[], t: Truth, pairs = 4): SynergyGame[] => play(arms, pairs, t, p => p);

const singles = (fs: readonly string[]): ArmSpec[] => fs.map(f => ({ id: f, subject: [f], reference: [] }));
const pairArms = (fs: readonly string[]): ArmSpec[] => fs.flatMap((a, i) => fs.slice(i + 1).map(b => ({ id: `${a}+${b}`, subject: [a, b], reference: [] })));
const S = (fit: SynergyFit, a: string, b: string): number => fit.pairs.find(p => key(p.a, p.b) === key(a, b))!.s;
const R = (fit: SynergyFit, id: string): number => fit.items.find(i => i.id === id)!.strength;

const EXACT: SynergyOptions = { identify: 'singletons', eloPerPawn: 64, scaleError: 0.25, ridge: 1e-9, prior: 1e4 };
const CARDS = ['Freeze', 'Strike', 'Flight', 'Sacrifice', 'Salvation', 'Firewall', 'Burn', 'Control', 'Mimic', 'Vault', 'SkyLift'];

function planted(fs: readonly string[], seed: number, spread = 1): Truth {
  const rng = mulberry32(seed), t: Truth = { r: {}, S: {}, h: 0.12 };
  for (const f of fs) t.r[f] = (rng() - 0.3) * 0.8;
  fs.forEach((a, i) => fs.slice(i + 1).forEach(b => { t.S[key(a, b)] = (rng() * 2 - 1) * spread; }));
  return t;
}

/** Closed-form row-sum-zero split of h_ij = r_i + r_j + S_ij on a complete graph (n >= 3). */
function projection(fs: readonly string[], h: (a: string, b: string) => number): { r: Record<string, number>; S: Record<string, number> } {
  const n = fs.length, row: Record<string, number> = {};
  let total = 0;
  fs.forEach((a, i) => fs.slice(i + 1).forEach(b => { const v = h(a, b); row[a] = (row[a] ?? 0) + v; row[b] = (row[b] ?? 0) + v; total += v; }));
  const Rsum = total / (n - 1), r: Record<string, number> = {}, Sx: Record<string, number> = {};
  for (const f of fs) r[f] = (row[f] - Rsum) / (n - 2);
  fs.forEach((a, i) => fs.slice(i + 1).forEach(b => { Sx[key(a, b)] = h(a, b) - r[a] - r[b]; }));
  return { r, S: Sx };
}

describe('synergy matrix: exact recovery on expected-score data', () => {
  it('singleton and pair arms recover every planted S under singletons', () => {
    const fs = CARDS.slice(0, 6), t = planted(fs, 11, 1.2);
    const fit = fitSynergy(expected([...singles(fs), ...pairArms(fs)], t), EXACT);
    expect(fit.converged).toBe(true);
    let worst = 0;
    for (const [i, a] of fs.entries()) for (const b of fs.slice(i + 1)) worst = Math.max(worst, Math.abs(S(fit, a, b) - t.S[key(a, b)]));
    for (const f of fs) worst = Math.max(worst, Math.abs(R(fit, f) - t.r[f]));
    worst = Math.max(worst, Math.abs(fit.white - t.h));
    expect(worst).toBeLessThan(1e-6);
    expect(fit.pairs.every(p => p.identified && p.designShare > 0.99)).toBe(true);
  });

  it('row-sum-zero refuses data that measures singles', () => {
    const fs = CARDS.slice(0, 5), t = planted(fs, 13, 1), o: SynergyOptions = { ...EXACT, identify: 'row-sum-zero' };
    expect(() => fitSynergy(expected([...singles(fs), ...pairArms(fs)], t), o)).toThrow("use identify 'singletons'");
    // One singleton arm is enough: it measures r_i, so sum_j S_ij is no longer free.
    expect(() => fitSynergy(expected([...singles(['Freeze']), ...pairArms(fs)], t), o)).toThrow("use identify 'singletons'");
    // Powers x cards with power-only arms: the power rows are measured.
    const powers = ['Spirit:HolyLight', 'Shadow:Darkness'], cards = CARDS.slice(0, 3);
    const pc: ArmSpec[] = [...powers.flatMap(p => cards.map(c => ({ id: `${p}|${c}`, subject: [p, c], reference: [c] }))), ...powers.map(p => ({ id: p, subject: [p], reference: [] }))];
    expect(() => fitSynergy(expected(pc, { r: {}, S: {}, h: 0 }), o)).toThrow("use identify 'singletons'");
    // Pair arms alone (5 and 11 cards) are accepted.
    expect(fitSynergy(expected(pairArms(fs), t), o).constraints).toBe(5);
    expect(fitSynergy(expected(pairArms(CARDS), planted(CARDS, 17, 0.5), 1), o).constraints).toBe(11);
  });

  it('pair arms alone recover a row-sum-zero S, and the row-sum-zero projection of any other S', () => {
    const fs = CARDS.slice(0, 7), arms = pairArms(fs), o: SynergyOptions = { ...EXACT, identify: 'row-sum-zero' };
    // (i) A planted S with zero row sums comes back exactly.
    const raw = planted(fs, 23, 1);
    const zero = projection(fs, (a, b) => raw.S[key(a, b)]);
    const t: Truth = { r: raw.r, S: zero.S, h: -0.07 };
    const fit = fitSynergy(expected(arms, t), o);
    expect(fit.converged).toBe(true);
    expect(fit.constraints).toBe(7);
    for (const [i, a] of fs.entries()) for (const b of fs.slice(i + 1)) expect(Math.abs(S(fit, a, b) - t.S[key(a, b)])).toBeLessThan(1e-6);
    for (const f of fs) expect(Math.abs(R(fit, f) - t.r[f])).toBeLessThan(1e-6);
    // (ii) Any S comes back as its projection, which keeps h_ij = r_i + r_j + S_ij.
    const any = planted(fs, 29, 1.5);
    const fit2 = fitSynergy(expected(arms, any), o);
    const h = (a: string, b: string): number => any.r[a] + any.r[b] + any.S[key(a, b)];
    const proj = projection(fs, h);
    for (const [i, a] of fs.entries()) {
      let rowSum = 0;
      for (const b of fs) if (b !== a) rowSum += S(fit2, a, b);
      expect(Math.abs(rowSum)).toBeLessThan(1e-6);
      expect(Math.abs(R(fit2, a) - proj.r[a])).toBeLessThan(1e-6);
      for (const b of fs.slice(i + 1)) {
        expect(Math.abs(S(fit2, a, b) - proj.S[key(a, b)])).toBeLessThan(1e-6);
        expect(Math.abs(R(fit2, a) + R(fit2, b) + S(fit2, a, b) - h(a, b))).toBeLessThan(1e-6);
      }
    }
    expect(Math.abs(fit2.white - any.h)).toBeLessThan(1e-6);
  });

  it('powers x cards with power-only arms recovers S_pc under singletons', () => {
    const powers = ['Spirit:HolyLight', 'Shadow:Darkness', 'Mud:March'], cards = CARDS.slice(0, 4);
    const rng = mulberry32(31), t: Truth = { r: {}, S: {}, h: 0.1 };
    for (const f of [...powers, ...cards]) t.r[f] = rng() * 0.6 - 0.1;
    for (const p of powers) for (const c of cards) t.S[key(p, c)] = rng() * 2 - 1;
    const arms: ArmSpec[] = [
      ...powers.flatMap(p => cards.map(c => ({ id: `${p}|${c}`, subject: [p, c], reference: [c] }))),
      ...powers.map(p => ({ id: `${p}|none`, subject: [p], reference: [] })),
    ];
    const fit = fitSynergy(expected(arms, t), EXACT);
    expect(fit.converged).toBe(true);
    // A card is on both sides of each game: it cancels and has no estimate.
    expect(fit.items.map(i => i.id)).toEqual([...powers].sort());
    for (const p of powers) {
      expect(Math.abs(R(fit, p) - t.r[p])).toBeLessThan(1e-6);
      for (const c of cards) expect(Math.abs(S(fit, p, c) - t.S[key(p, c)])).toBeLessThan(1e-6);
    }
  });
});

/** Win, draw or loss with expected score p and a draw rate of up to `draw`. */
const sample = (rng: () => number, p: number, draw: number): number => {
  const d = Math.min(draw, 2 * Math.min(p, 1 - p)), x = rng();
  return x < p - d / 2 ? 1 : x < p + d / 2 ? 0.5 : 0;
};

describe('synergy matrix: noisy recovery and flags', () => {
  // Scenario fixed before the first run: 6 cards, singleton and pair arms vs an empty side, 800 pairs
  // per arm, draw rate 0.3, h = 0.1. Single worths 0.2 to 0.7 pawns. Freeze+Strike +2.5 pawns,
  // Flight+Sacrifice -2.0 pawns, the other 13 pairs uniform in [-0.3, 0.3] pawns.
  // Prediction: S = pair arm minus two singleton arms, so the model SE is about
  // sqrt(3 / (0.25 x 1600)) = 0.087 logit = 15 Elo. With 64 Elo per pawn and 25% scale error,
  // 'broken' needs the Elo lower bound above 1.5 x 64 x 1.25 = 120 Elo; the plant is 160 Elo, so the
  // expected lower bound (about 131) clears it by under 1 SE: broken or suspect. 'dead' needs the upper
  // bound below -1.0 x 64 x 1.25 = -80 Elo; the plant is -128, expected upper bound about -99: dead
  // or suspect-anti. The test asserts these families and reports the statuses.
  const fs = CARDS.slice(0, 6);
  const t: Truth = { r: {}, S: {}, h: 0.1 };
  const rng0 = mulberry32(4242);
  fs.forEach((f, i) => { t.r[f] = pawn(0.2 + 0.1 * i); });
  fs.forEach((a, i) => fs.slice(i + 1).forEach(b => { t.S[key(a, b)] = pawn(rng0() * 0.6 - 0.3); }));
  t.S[key('Freeze', 'Strike')] = pawn(2.5);
  t.S[key('Flight', 'Sacrifice')] = pawn(-2.0);
  const rng = mulberry32(777);
  const games = play([...singles(fs), ...pairArms(fs)], 800, t, p => sample(rng, p, 0.3));
  const o: SynergyOptions = { identify: 'singletons', eloPerPawn: 64, scaleError: 0.25 };
  const fit = fitSynergy(games, o);
  const report = synergyReport(fit, o, { source: 'synthetic noisy scenario' });

  it('estimates fall within 4 SE of the planted values', () => {
    expect(fit.converged).toBe(true);
    const z: number[] = [];
    for (const p of fit.pairs) z.push(Math.abs(p.s - t.S[key(p.a, p.b)]) / Math.max(p.se, p.robustSe));
    for (const i of fit.items) z.push(Math.abs(i.strength - t.r[i.id]) / Math.max(i.se, i.robustSe));
    z.push(Math.abs(fit.white - t.h) / Math.max(fit.whiteSe, fit.whiteRobustSe));
    expect(Math.max(...z)).toBeLessThan(4);
    expect(fit.pairs.every(p => p.identified)).toBe(true);
  });

  it('flags the planted broken and dead pairs and no null pair', () => {
    const st = (a: string, b: string): string => report.pairs.find(p => key(p.a, p.b) === key(a, b))!.status;
    expect(['broken-superadditive', 'suspect-superadditive']).toContain(st('Freeze', 'Strike'));
    expect(['dead-anti-synergy', 'suspect-anti-synergy']).toContain(st('Flight', 'Sacrifice'));
    const nulls = report.pairs.filter(p => key(p.a, p.b) !== key('Freeze', 'Strike') && key(p.a, p.b) !== key('Flight', 'Sacrifice'));
    expect(nulls).toHaveLength(13);
    for (const p of nulls) expect(['broken-superadditive', 'dead-anti-synergy']).not.toContain(p.status);
    // The Elo interval of the broken pair excludes 0: the interaction is real at any scale.
    expect(report.pairs.find(p => key(p.a, p.b) === key('Freeze', 'Strike'))!.eloLo!).toBeGreaterThan(0);
  });
});

describe('synergy matrix: identification', () => {
  it('pair arms alone under singletons: no S is identified and none is flagged', () => {
    const t = planted(CARDS, 41, 0.3);
    t.S[key('Freeze', 'Strike')] = pawn(3);
    t.S[key('Burn', 'Vault')] = pawn(-3);
    const o: SynergyOptions = { identify: 'singletons', eloPerPawn: 64, scaleError: 0.25 };
    const games = expected(pairArms(CARDS), t, 50);
    const fit = fitSynergy(games, o);
    expect(fit.pairs).toHaveLength(55);
    expect(fit.pairs.every(p => !p.identified)).toBe(true);
    const rep = synergyReport(fit, o);
    expect(rep.pairs.every(p => p.status === 'not-identified')).toBe(true);
    expect(rep.counts['broken-superadditive'] + rep.counts['dead-anti-synergy']).toBe(0);
    expect(Math.max(...fit.pairs.map(p => p.designShare))).toBeLessThan(1e-3);
    // Few games: the data share of an unmeasured S grows, but the design share stays near 0.
    const few = fitSynergy(expected(pairArms(CARDS), t, 2), o);
    expect(few.pairs.every(p => !p.identified && p.designShare < 1e-3)).toBe(true);
    // The same games under row-sum-zero identify every S.
    expect(fitSynergy(games, { ...o, identify: 'row-sum-zero' }).pairs.every(p => p.identified)).toBe(true);
  });
});

describe('synergy matrix: robust SE', () => {
  it('is finite, and at least the model SE when the games of a pair share a subject effect', () => {
    // Draw-free games; each colour-swapped pair shares an army effect N(0, 1) logit for the subject.
    const fs = CARDS.slice(0, 4), t = planted(fs, 53, 0.3), rng = mulberry32(99), effect = new Map<string, number>();
    const normal = (): number => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
    const games = play([...singles(fs), ...pairArms(fs)], 400, t, (p, cluster, subjectWhite) => {
      if (!effect.has(cluster)) effect.set(cluster, normal());
      const z = Math.log(p / (1 - p)) + (subjectWhite ? 1 : -1) * effect.get(cluster)!;
      return rng() < sig(z) ? 1 : 0;
    });
    const fit = fitSynergy(games, { identify: 'singletons', eloPerPawn: 64, scaleError: 0.25 });
    const ratios = fit.pairs.map(p => p.robustSe / p.se);
    for (const p of fit.pairs) expect(Number.isFinite(p.robustSe) && p.robustSe > 0).toBe(true);
    expect(Math.min(...ratios)).toBeGreaterThan(0.9);
    expect(ratios.reduce((a, b) => a + b, 0) / ratios.length).toBeGreaterThan(1);
  });
});

describe('synergy matrix: report', () => {
  const o: SynergyOptions = { identify: 'singletons', eloPerPawn: 64, scaleError: 0.25 };
  const at = (pawns: number): number => pawn(pawns);
  const pair = (a: string, b: string, s: number, se: number, identified = true): SynergyFit['pairs'][number] =>
    ({ a, b, s, se, robustSe: se * 0.9, games: 400, identified, dataShare: identified ? 0.99 : 0.01, designShare: identified ? 1 : 0 });
  const fit: SynergyFit = {
    items: [{ id: 'Zed|Card', strength: at(0.5), se: 0.05, robustSe: 0.04, games: 800 }, { id: 'Alpha', strength: at(-0.2), se: 0.05, robustSe: 0.06, games: 800 }],
    pairs: [
      pair('Spirit:HolyLight|x', 'Firewall', at(1.0), 0.05),
      pair('A', 'Z', at(-3), 0.03),
      pair('A', 'B', at(4), 0.03),
      pair('C', 'D', at(1.8), 0.2),
      pair('C', 'E', at(-1.3), 0.2),
      pair('D', 'E', at(5), 0.01, false),
    ],
    white: 0.1, whiteSe: 0.02, whiteRobustSe: 0.02, iterations: 5, converged: true, identify: 'singletons', games: 1000, clusters: 500, constraints: 0,
  };

  it('is deterministic, sorted and escapes pipes', () => {
    const r1 = synergyReport(fit, o, { source: 's' }), r2 = synergyReport({ ...fit, pairs: [...fit.pairs].reverse(), items: [...fit.items].reverse() }, o, { source: 's' });
    expect(JSON.stringify(r1)).toBe(JSON.stringify(r2));
    expect(r1.schema).toBe('king-down/synergy-matrix/1');
    expect(r1.items.map(i => i.id)).toEqual(['Alpha', 'Zed|Card']);
    expect(r1.pairs.map(p => `${p.a}/${p.b}`)).toEqual(['A/B', 'A/Z', 'C/D', 'C/E', 'D/E', 'Spirit:HolyLight|x/Firewall']);
    expect(renderSynergyMarkdown(r1)).toBe(renderSynergyMarkdown(r2));
    const md = renderSynergyMarkdown(r1);
    expect(md).toContain('Spirit:HolyLight\\|x + Firewall');
    expect(md).toContain('| Zed\\|Card |');
    expect(md).not.toMatch(/[^\\]\|x \+/);
    expect(JSON.stringify(r1)).not.toMatch(/\d{4}-\d{2}-\d{2}T/);
  });

  it('escapes backslashes before pipes and removes line breaks', () => {
    const odd: SynergyFit = { ...fit, items: [{ id: 'Cr\rLf', strength: 0, se: 0.05, robustSe: 0.05, games: 8 }], pairs: [pair('X\\|Y', 'Line\nBreak', at(0.1), 0.05)] };
    const md = renderSynergyMarkdown(synergyReport(odd, o));
    expect(md).toContain('| X\\\\\\|Y + Line Break |');
    expect(md).toContain('| Cr Lf |');
    // Every line of each table starts and ends with a pipe; a row has no extra cell.
    for (const block of md.split('\n\n').filter(b => b.startsWith('|'))) {
      const lines = block.trimEnd().split('\n'), cols = lines[0].split(/(?<!\\)\|/).length;
      for (const l of lines) {
        expect(l.startsWith('|') && l.endsWith('|')).toBe(true);
        expect(l.replace(/\\\\/g, '').split(/(?<!\\)\|/).length).toBe(cols);
      }
    }
  });

  it('orders statuses and flags on intervals', () => {
    const r = synergyReport(fit, o);
    const st = Object.fromEntries(r.pairs.map(p => [`${p.a}/${p.b}`, p.status]));
    expect(st).toEqual({
      'A/B': 'broken-superadditive', 'A/Z': 'dead-anti-synergy', 'C/D': 'suspect-superadditive',
      'C/E': 'suspect-anti-synergy', 'D/E': 'not-identified', 'Spirit:HolyLight|x/Firewall': 'ok',
    });
    const md = renderSynergyMarkdown(r);
    const flagged = md.slice(md.indexOf('### Flagged pairs'), md.indexOf('### All pairs'));
    const order = ['broken-superadditive', 'dead-anti-synergy', 'suspect-superadditive', 'suspect-anti-synergy'].map(s => flagged.indexOf(`| ${s} |`));
    expect(order.every(i => i > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(flagged).not.toContain('not-identified');
    expect(STATUS_ORDER[0]).toBe('broken-superadditive');
    // Scale error widens the pawn interval: 1.8 pawns with a 0.2 logit SE is only a suspect.
    const cd = r.pairs.find(p => p.a === 'C' && p.b === 'D')!;
    expect(cd.pawnsLo!).toBeLessThan(cd.eloLo! / 64);
  });
});

describe('synergy matrix: games from lab records', () => {
  const rec = (x: Partial<LabRecord>): LabRecord => ({ kings: ['none', 'none'], hands: [[], []], evaluators: ['linear', 'linear'], result: 0.5, ...x }) as LabRecord;
  it('reads pairs55 and powers-x-cards records', () => {
    const recs = [
      rec({ mode: 'pairs55', arm: 'card:Freeze+Strike', pairId: 7, subjectWhite: true, hands: [['Strike', 'Freeze'], []], result: 1 }),
      rec({ mode: 'pairs55', arm: 'card:Freeze+Strike', pairId: 7, subjectWhite: false, hands: [[], ['Freeze', 'Strike']], result: 0.5 }),
      rec({ mode: 'powers-x-cards', arm: 'Spirit:HolyLight|Freeze', pairId: 3, subjectWhite: true, kings: ['Spirit:HolyLight', 'none'], hands: [['Freeze'], ['Freeze']], result: 0 }),
      rec({ mode: 'powers-x-cards', arm: 'Spirit:HolyLight|Freeze', pairId: 3, subjectWhite: false, kings: ['none', 'Spirit:HolyLight'], hands: [['Freeze'], ['Freeze']], result: 1 }),
    ];
    expect(gamesFromRecords(recs)).toEqual([
      { white: ['Freeze', 'Strike'], black: [], result: 1, cluster: 'pairs55|card:Freeze+Strike|7' },
      { white: [], black: ['Freeze', 'Strike'], result: 0.5, cluster: 'pairs55|card:Freeze+Strike|7' },
      { white: ['Freeze', 'Spirit:HolyLight'], black: ['Freeze'], result: 0, cluster: 'powers-x-cards|Spirit:HolyLight|Freeze|3' },
      { white: ['Freeze'], black: ['Freeze', 'Spirit:HolyLight'], result: 1, cluster: 'powers-x-cards|Spirit:HolyLight|Freeze|3' },
    ]);
    const fit = fitSynergy(gamesFromRecords(recs), { identify: 'singletons', eloPerPawn: 64, scaleError: 0.25 });
    expect(fit.items.map(i => i.id)).toEqual(['Freeze', 'Spirit:HolyLight', 'Strike']);
    expect(fit.pairs.map(p => `${p.a}+${p.b}`)).toEqual(['Freeze+Spirit:HolyLight', 'Freeze+Strike']);
    expect(fit.clusters).toBe(2);
    const four = rec({ mode: 'cards4', arm: 'four-vs-empty', pairId: 1, subjectWhite: true, hands: [['Burn', 'Freeze', 'Strike', 'Vault'], []], evaluators: ['residual', 'residual'] });
    expect(gamesFromRecords([four])[0].white).toEqual(['Burn', 'Freeze', 'Strike', 'Vault']);
  });

  it('refuses hold-cal, eval-parity and mixed-evaluator records', () => {
    const ok = rec({ mode: 'pairs55', arm: 'card:Freeze+Strike', pairId: 1, subjectWhite: true, hands: [['Freeze', 'Strike'], []] });
    expect(() => gamesFromRecords([ok, rec({ mode: 'hold-cal', arm: 'hold', pairId: 2, hands: [['Freeze'], ['Freeze']] })])).toThrow(/mode hold-cal/);
    expect(() => gamesFromRecords([rec({ mode: 'eval-parity', arm: 'residual-mirror', pairId: 3, evaluators: ['residual', 'residual'] })])).toThrow(/mode eval-parity/);
    expect(() => gamesFromRecords([rec({ ...ok, evaluators: ['residual', 'linear'] })])).toThrow(/different evaluators/);
  });
});
