import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../sim/rng';
import { DEFAULT_BAND } from './adaptive-matchmaker';
import { coevolve, confirmFinalists, duelArmId, holdDuel, raceArmId, robustJudge, type CoevOptions, type CoevResult, type DuelConfig } from './coevolution';
import { fixedSampleOptimizer, type JudgeView, type PairRequest, type PairSampler } from './multi-fidelity';

/* ------------------------------------------------------------ test sampler */

/** Draw share of one game. The two games of a pair are independent. */
const DRAW = 0.2;
const game = (u: number, m: number): number => (u < m - DRAW / 2 ? 1 : u < m + DRAW / 2 ? 0.5 : 0);

function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15;
  return h >>> 0;
}

/**
 * A planted co-evolution landscape. Race arm `<design>|<persona>|<hold>` has mean
 * base(design, persona) + s(design, hold) - s(design, live hold). Duel arm `duel|<design>|<A>|<B>` has
 * mean 0.5 + t(design, B) - t(design, A): the score of hold B against hold A, where t is `duelStrength`
 * when given and else s. Each pair score is a pure keyed function of (seed, arm, fidelity, pair).
 */
interface Landscape {
  base: Record<string, Record<string, number>>; strength?: Record<string, Record<string, number>>; live: string;
  /** Hold strength as the duel sees it (default: `strength`). A flat value plants a duel miss. */
  duelStrength?: Record<string, Record<string, number>>;
}
function coevSampler(seed: number, L: Landscape, log?: PairRequest[]): PairSampler {
  const s = (d: string, h: string): number => L.strength?.[d]?.[h] ?? 0;
  const t = (d: string, h: string): number => (L.duelStrength ? L.duelStrength[d]?.[h] ?? 0 : s(d, h));
  const meanOf = (arm: string): number => {
    const p = arm.split('|');
    if (p[0] === 'duel') return 0.5 + t(p[1], p[3]) - t(p[1], p[2]);
    const b = L.base[p[0]]?.[p[1]];
    if (b === undefined) throw new Error(`no planted mean for ${arm}`);
    return b + s(p[0], p[2]) - s(p[0], L.live);
  };
  // The landscape and seed stay fixed. Each pair still starts its own stream.
  const byArm = new Map<string, { fidelity: string; hash: number; mean: number }>();
  return batch => batch.map(r => {
    log?.push(r);
    let arm = byArm.get(r.arm);
    if (!arm || arm.fidelity !== r.fidelity) {
      arm = { fidelity: r.fidelity, hash: hashString(`${seed}#${r.arm}#${r.fidelity}`), mean: meanOf(r.arm) };
      byArm.set(r.arm, arm);
    }
    const rng = mulberry32((arm.hash ^ Math.imul(r.pair + 1, 0x9e3779b1)) >>> 0);
    rng();
    return (game(rng(), arm.mean) + game(rng(), arm.mean)) / 2;
  });
}

const se = (p: number, n: number): number => Math.sqrt((p * (1 - p)) / n);
const DUEL: DuelConfig = { elo0: 0, elo1: 40, alpha: 0.05, beta: 0.05, batch: 8, capPairs: 800 };
const RACE = { fidelity: 'full', band: DEFAULT_BAND, alpha: 0.05, floor: 20, batch: 10, capPairs: 1200 };

/* ----------------------------------------------------------- counter-play */

const PERSONAS = ['baseline', 'tempo', 'fortress', 'greedy-hold'];
const row = (b: number, t: number, f: number, g: number): Record<string, number> => ({ baseline: b, tempo: t, fortress: f, 'greedy-hold': g });
/**
 * D0 (live) is fair against the baseline bot and loses to tempo. D1 is the planted robust design. D2 is
 * inside the band against every persona but nearer the edges. D3 breaks against the baseline bot. The
 * mutation pool adds D4 (breaks against greedy-hold) and D5 (inside the band, worst case 0.03).
 */
const COUNTER: Landscape = {
  live: 'h1',
  base: {
    D0: row(0.50, 0.38, 0.50, 0.50), D1: row(0.515, 0.50, 0.49, 0.505), D2: row(0.525, 0.535, 0.50, 0.465), D3: row(0.62, 0.50, 0.50, 0.50),
    D4: row(0.50, 0.50, 0.50, 0.62), D5: row(0.53, 0.47, 0.53, 0.47),
  },
};

it('keeps the original draws at race and holdout offsets', async () => {
  const rows = [0, 17, 100_000].flatMap(pair => ['quick', 'full'].map(fidelity => ({
    arm: 'D0|tempo|h0', stage: pair === 100_000 ? 'holdout' : 'race', pair, fidelity,
  })));
  expect(await coevSampler(1, COUNTER)(rows)).toEqual([0.5, 0.75, 0.25, 0.5, 0.75, 0]);
});

it('scores a pair the same alone, repeated and after a change of arm or fidelity', async () => {
  const requests = Array.from({ length: 48 }, (_, i) => ({
    arm: ['D0|tempo|h0', 'D0|tempo|h0', 'D3|baseline|h1', 'duel|D1|h1|h2'][i % 4],
    pair: i >>> 1, fidelity: i % 3 ? 'full' : 'quick', stage: i % 4 === 3 ? 'duel' : 'race',
  }));
  for (const seed of [0, 1, 0xffffffff]) {
    const log: PairRequest[] = [], sample = coevSampler(seed, COUNTER, log);
    const stream = [...requests, ...requests.slice().reverse().map(r => ({ ...r, stage: 'holdout' }))];
    const single = await Promise.all(stream.map(r => coevSampler(seed, COUNTER)([r])));
    expect([...await sample(stream.slice(0, 17)), ...await sample(stream.slice(17))]).toEqual(single.flat());
    expect(single.slice(requests.length)).toEqual(single.slice(0, requests.length).reverse());
    expect(log).toEqual(stream);
  }
});

const NON_ROBUST = new Set(['D0', 'D3', 'D4']);
const POOL = ['D4', 'D5'];

const counterOptions = (seed: number): CoevOptions<string> => ({
  designs: ['D0', 'D1', 'D2', 'D3'], designKey: d => d, personas: PERSONAS, holds: ['h0', 'h1', 'h2'], liveHold: 1,
  mutateDesign: (_parents, _rng, seen) => POOL.filter(d => !seen.has(d)),
  generations: 2, population: 4, band: DEFAULT_BAND, alpha: 0.05, race: RACE, duel: DUEL, seed,
});

describe('coevolve: counter-play and static overfit', () => {
  it('never makes a counter-played design a finalist; the robust design leads; the static optimizer overfits', async () => {
    const SEEDS = Array.from({ length: 30 }, (_, i) => i + 1);
    let robustFirst = 0, staticPicksNonRobust = 0, nonRobustFinalists = 0;
    for (const seed of SEEDS) {
      const sampler = coevSampler(seed, COUNTER);
      const r = await coevolve(counterOptions(seed), sampler);
      expect(r.designs.map(d => d.key).sort()).toEqual(['D0', 'D1', 'D2', 'D3', 'D4', 'D5']);
      for (const k of r.finalists) if (NON_ROBUST.has(k)) nonRobustFinalists++;
      if (r.finalists[0] === 'D1') robustFirst++;
      const ids = Object.keys(COUNTER.base).map(d => raceArmId(d, 'baseline', 'h1'));
      const fixed = await fixedSampleOptimizer(ids, { fidelity: 'full', pairsPerArm: RACE.capPairs, top: 1, holdoutPairs: 400, band: DEFAULT_BAND, pairOffset: 0, holdoutOffset: 100_000 }, coevSampler(seed, COUNTER));
      const pick = fixed.stages[0].survivors[0].split('|')[0];
      if (NON_ROBUST.has(pick)) staticPicksNonRobust++;
    }
    const n = SEEDS.length;
    console.log(`COEV counter-play seeds=${n} robustFirstRate=${(robustFirst / n).toFixed(3)} nonRobustFinalists=${nonRobustFinalists} staticNonRobustPickRate=${(staticPicksNonRobust / n).toFixed(3)}`);
    expect(nonRobustFinalists).toBe(0);
    expect(robustFirst / n).toBeGreaterThanOrEqual(0.9);
    expect(staticPicksNonRobust / n).toBeGreaterThan(0.5);
  }, 60_000);

  it('confirms a finalist only when every arm passes for its role, with the level split over the finalists only', async () => {
    let confirmedD1 = 0, confirmedD2 = 0;
    const HOLDS = ['h0', 'h1', 'h2'];
    for (const seed of [101, 102, 103]) {
      const log: PairRequest[] = [];
      const sampler = coevSampler(seed, COUNTER, log);
      const r = await coevolve(counterOptions(seed), sampler);
      expect(r.holds).toEqual(HOLDS);
      await expect(confirmFinalists(r, { capPairs: 100, pairOffset: 10 }, sampler)).rejects.toThrow(/below the race cap/);
      await expect(confirmFinalists(r, { capPairs: 100, pairOffset: 5000, band: { lo: 0.4, hi: 0.6 } }, sampler)).rejects.toThrow(/wider/);
      await expect(confirmFinalists(r, { capPairs: 100, pairOffset: 5000, neighbourPersonas: ['nobody'] }, sampler)).rejects.toThrow(/not a persona of the run/);
      await expect(confirmFinalists(r, { capPairs: 100, pairOffset: 5000, neighbourPersonas: [] }, sampler)).rejects.toThrow(/names no persona/);
      await expect(confirmFinalists(r, { capPairs: 100, pairOffset: 5000, sdFloor: 0 }, sampler)).rejects.toThrow(/below the minimum/);
      const c = await confirmFinalists(r, { capPairs: 3000, pairOffset: 10_000 }, sampler);
      const D = r.finalists.length;
      expect(D).toBeGreaterThan(0);
      expect(c.designsSharingLevel).toBe(D);
      expect(c.neighbourPersonas).toEqual(['baseline']);
      expect(c.armLevel).toBeCloseTo(1 - 0.05 / D, 12);
      for (const row of c.stage.rows!) expect(row.level).toBeCloseTo(1 - 0.05 / D, 12);
      expect(c.designs.map(d => d.key)).toEqual(r.finalists);
      let arms = 0;
      for (const d of c.designs) {
        const at = HOLDS.indexOf(d.bestHold), nbs = HOLDS.filter((_, i) => Math.abs(i - at) === 1);
        expect(d.rows.filter(x => x.role === 'persona').map(x => x.id)).toEqual(PERSONAS.map(p => raceArmId(d.key, p, d.bestHold)));
        expect(d.rows.filter(x => x.role === 'neighbour').map(x => x.id)).toEqual(nbs.map(h => raceArmId(d.key, 'baseline', h)));
        for (const x of d.rows) {
          expect(x.pairs).toBe(3000);
          const want = x.role === 'persona'
            ? (x.verdict === 'IN_BAND' ? 'pass' : x.verdict === 'OUT_OF_BAND' ? 'fail' : 'open')
            : (x.hi <= DEFAULT_BAND.hi ? 'pass' : x.lo > DEFAULT_BAND.hi ? 'fail' : 'open');
          expect(x.outcome).toBe(want);
        }
        const verdict = d.rows.some(x => x.outcome === 'fail') ? 'refuted' : d.rows.every(x => x.outcome === 'pass') ? 'confirmed-robust' : 'unresolved';
        expect(d.verdict).toBe(verdict);
        expect(d.confirmed).toBe(verdict === 'confirmed-robust');
        arms += d.rows.length;
      }
      expect(c.stage.rows!.length).toBe(arms);
      expect([...c.confirmed, ...c.refuted, ...c.unresolved].sort()).toEqual([...r.finalists].sort());
      for (const k of c.confirmed) expect(NON_ROBUST.has(k)).toBe(false);
      if (c.confirmed.includes('D1')) confirmedD1++;
      if (c.confirmed.includes('D2')) confirmedD2++;
      const keys = new Set<string>();
      for (const q of log) {
        const key = `${q.arm}|${q.fidelity}|${q.pair}`;
        expect(keys.has(key)).toBe(false);
        keys.add(key);
      }
    }
    // D2 is inside the band against every persona; its confirm rate is a power figure, not a rule.
    console.log(`COEV confirm seeds=3 confirmedD1=${confirmedD1} confirmedD2=${confirmedD2}`);
    expect(confirmedD1).toBeGreaterThanOrEqual(2);
  }, 60_000);

  it('never confirms a near-edge counter-played design that the race cannot flag (tempo 0.555)', async () => {
    const L: Landscape = { live: 'h1', base: { N: { baseline: 0.5, tempo: 0.555, fortress: 0.5 }, R: { baseline: 0.505, tempo: 0.5, fortress: 0.495 } } };
    const SEEDS = Array.from({ length: 30 }, (_, i) => 200 + i);
    let nFinalist = 0, nConfirmed = 0, rConfirmed = 0;
    for (const seed of SEEDS) {
      const sampler = coevSampler(seed, L);
      const r = await coevolve({
        designs: ['N', 'R'], designKey: d => d, personas: ['baseline', 'tempo', 'fortress'], holds: ['h0', 'h1', 'h2'], liveHold: 1,
        generations: 1, population: 2, band: DEFAULT_BAND, alpha: 0.05, race: RACE, duel: DUEL, seed,
      }, sampler);
      if (r.finalists.includes('N')) nFinalist++;
      const c = await confirmFinalists(r, { capPairs: 3000, pairOffset: 10_000 }, sampler);
      if (c.confirmed.includes('N')) nConfirmed++;
      if (c.confirmed.includes('R')) rConfirmed++;
    }
    const n = SEEDS.length;
    console.log(`COEV near-edge seeds=${n} nearEdgeFinalistRate=${(nFinalist / n).toFixed(3)} nearEdgeConfirmed=${nConfirmed} robustConfirmRate=${(rConfirmed / n).toFixed(3)}`);
    expect(nFinalist).toBeGreaterThan(0);
    expect(nConfirmed).toBe(0);
  }, 60_000);
});

/* ------------------------------------------------- robust claim at the hold */

describe('confirmFinalists: the claim at the climbed hold', () => {
  const HOLDS = ['h0', 'h1', 'h2'], SEEDS = Array.from({ length: 300 }, (_, i) => 7000 + i);
  const run = async (L: Landscape, seed: number, capPairs: number) => {
    const sampler = coevSampler(seed, L);
    const r = await coevolve({
      designs: ['R'], designKey: d => d, personas: ['baseline', 'tempo'], holds: HOLDS, liveHold: 1,
      generations: 1, population: 1, band: DEFAULT_BAND, alpha: 0.05, race: RACE, duel: DUEL, seed,
    }, sampler);
    return { r, c: await confirmFinalists(r, { capPairs, pairOffset: 10_000 }, sampler) };
  };

  it('rarely confirms a design that is in band at the climbed hold and out of band (0.555) at the next hold', async () => {
    // Race and held-out arms: 0.48 at h0, 0.51 at h1, 0.555 at h2. The duels see h1 and h2 as equal (a planted
    // duel miss) and h0 as weaker, so the climb stays at h1 in nearly every seed.
    const L: Landscape = {
      live: 'h1', base: { R: { baseline: 0.51, tempo: 0.51 } },
      strength: { R: { h0: -0.03, h1: 0, h2: 0.045 } }, duelStrength: { R: { h0: -0.03, h1: 0, h2: 0 } },
    };
    let confirmed = 0, personaOnly = 0, stayed = 0;
    for (const seed of SEEDS) {
      const { r, c } = await run(L, seed, 2000);
      if (r.designs[0].bestHold === 'h1') stayed++;
      const d = c.designs.find(x => x.key === 'R');
      if (!d) continue;
      if (d.confirmed) confirmed++;
      if (d.rows.filter(x => x.role === 'persona').every(x => x.verdict === 'IN_BAND')) personaOnly++;
    }
    const n = SEEDS.length;
    console.log(`COEV climbed-hold out-at-neighbour seeds=${n} heldOutPairs=2000 climbStayedAtH1=${(stayed / n).toFixed(3)} `
      + `confirmRate=${(confirmed / n).toFixed(3)} personaArmsOnlyConfirmRate=${(personaOnly / n).toFixed(3)}`);
    expect(personaOnly / n).toBeGreaterThan(0.5);
    expect(confirmed / n).toBeLessThanOrEqual(0.05);
  }, 120_000);

  it('confirms a design that is in band at all three holds in most seeds (3000 held-out pairs)', async () => {
    const L: Landscape = { live: 'h1', base: { R: { baseline: 0.505, tempo: 0.505 } }, strength: { R: { h0: -0.005, h1: 0, h2: 0.005 } } };
    let confirmed = 0;
    for (const seed of SEEDS) if ((await run(L, seed, 3000)).c.confirmed.includes('R')) confirmed++;
    const n = SEEDS.length;
    console.log(`COEV robust-at-all-holds seeds=${n} heldOutPairs=3000 confirmRate=${(confirmed / n).toFixed(3)}`);
    expect(confirmed / n).toBeGreaterThan(0.5);
  }, 120_000);

  it('keeps the family error of one call within 1 - level when one arm of each design sits just above the band', async () => {
    // Three finalists at hold h1, each with one bad arm at 0.5405: E1 at neighbour h2, E2 at persona p1, E3 at neighbour h0.
    // Every design is non-robust, so any confirmation is false. Level 0.8 makes the rate measurable. At 3000 pairs
    // every good arm passes nearly always, so the rate shows the error of the bad arms alone: about
    // 3 x (one-sided tail of each arm interval), below (1 - level) / 2 because the sd floor is above the true sd.
    const L: Landscape = {
      live: 'h1', base: { E1: { p0: 0.5, p1: 0.5 }, E2: { p0: 0.5, p1: 0.5405 }, E3: { p0: 0.5, p1: 0.5 } },
      strength: { E1: { h2: 0.0405 }, E3: { h0: 0.0405 } },
    };
    const LEVEL = 0.8, RUNS = 300, BAD_ARMS = new Set([raceArmId('E1', 'p0', 'h2'), raceArmId('E2', 'p1', 'h1'), raceArmId('E3', 'p0', 'h0')]);
    const result = {
      designs: ['E1', 'E2', 'E3'].map(key => ({ key, bestHold: 'h1' })), personas: [{ id: 'p0' }, { id: 'p1' }], finalists: ['E1', 'E2', 'E3'],
      band: DEFAULT_BAND, raceCapPairs: 0, fidelity: 'full', holds: HOLDS,
    } as unknown as CoevResult<string>;
    let bad = 0, goodArmMisses = 0;
    for (let s = 1; s <= RUNS; s++) {
      const c = await confirmFinalists(result, { capPairs: 3000, pairOffset: 0, level: LEVEL }, coevSampler(9000 + s, L));
      expect(c.stage.rows!.length).toBe(12);
      expect(c.armLevel).toBeCloseTo(1 - (1 - LEVEL) / 3, 12);
      if (c.confirmed.length) bad++;
      for (const d of c.designs) for (const x of d.rows) if (!BAD_ARMS.has(x.id) && x.outcome !== 'pass') goodArmMisses++;
    }
    const rate = bad / RUNS;
    console.log(`COEV confirm-level designs=3 level=${LEVEL} runs=${RUNS} heldOutPairs=3000 falseConfirmRate=${rate.toFixed(3)} bound=${(1 - LEVEL).toFixed(3)} goodArmMisses=${goodArmMisses}`);
    expect(rate).toBeLessThanOrEqual(1 - LEVEL);
  }, 60_000);
});

/* --------------------------------------------------------------- holds */

describe('coevolve: hold honesty and the duel', () => {
  it('reads the verdict at the strongest hold and never takes a weaker hold that is nearer 0.5', async () => {
    const L: Landscape = {
      live: 'h1',
      base: { H: { baseline: 0.53, tempo: 0.53 }, E: { baseline: 0.53, tempo: 0.53 } },
      strength: { H: { h0: -0.03, h1: 0, h2: 0.08 }, E: { h0: -0.03, h1: 0, h2: 0 } },
    };
    const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);
    let strongFound = 0;
    for (const seed of SEEDS) {
      const sampler = coevSampler(seed, L);
      const r = await coevolve({
        designs: ['H', 'E'], designKey: d => d, personas: ['baseline', 'tempo'], holds: ['h0', 'h1', 'h2'], liveHold: 1,
        generations: 1, population: 2, band: DEFAULT_BAND, alpha: 0.05, race: RACE, duel: DUEL, seed,
      }, sampler);
      const H = r.designs.find(d => d.key === 'H')!, E = r.designs.find(d => d.key === 'E')!;
      for (const d of [H, E]) {
        expect(d.bestHold).not.toBe('h0');
        for (const a of d.arms) expect(a.adversary.hold).toBe(d.bestHold);
      }
      if (H.bestHold === 'h2') {
        strongFound++;
        expect(H.verdict).toBe('flagged');
        expect(H.arms.some(a => a.state === 'flagged-high')).toBe(true);
      }
      expect(H.duels[0]).toMatchObject({ holdA: 'h1', holdB: 'h2', arm: duelArmId('H', 'h1', 'h2') });
    }
    console.log(`COEV holds seeds=${SEEDS.length} strongHoldFound=${strongFound}`);
    expect(strongFound / SEEDS.length).toBeGreaterThanOrEqual(0.9);
  }, 60_000);

  it('runs the duel as a batched pentanomial SPRT on the score of hold B', async () => {
    const L: Landscape = { live: 'a', base: {}, strength: { X: { a: 0, b: 0.1, c: -0.1 } } };
    const log: PairRequest[] = [];
    const sampler = coevSampler(4, L, log);
    const win = await holdDuel({ design: 'X', holdA: 'a', holdB: 'b', fidelity: 'full', duel: DUEL }, sampler);
    expect(win.verdict).toBe('H1_PASS');
    expect(win.bWins).toBe(true);
    expect(win.pairs % DUEL.batch).toBe(0);
    expect(win.counts.reduce((x, y) => x + y, 0)).toBe(win.pairs);
    const lose = await holdDuel({ design: 'X', holdA: 'a', holdB: 'c', fidelity: 'full', duel: DUEL }, sampler);
    expect(lose.verdict).toBe('H0_FAIL');
    expect(lose.bWins).toBe(false);
    const winPairs = log.filter(q => q.arm === win.arm).map(q => q.pair);
    expect(winPairs).toEqual(Array.from({ length: win.pairs }, (_, i) => i));
    await expect(holdDuel({ design: 'X', holdA: 'a', holdB: 'b', fidelity: 'full', duel: { ...DUEL, capPairs: 801 } }, sampler)).rejects.toThrow(/multiple of batch/);
    await expect(holdDuel({ design: 'X', holdA: 'a', holdB: 'b', fidelity: 'full', duel: { ...DUEL, elo1: 300 } }, sampler)).rejects.toThrow();
  }, 30_000);
});

/* ------------------------------------------------------------ mechanics */

describe('coevolve: loop mechanics', () => {
  it('drops the other open arms of a flagged design', () => {
    const v = (id: string, state: JudgeView['state'], dropped = false): JudgeView => ({ id, state, retired: false, pairs: 30, mean: 0.5, lo: 0, hi: 1, dropped, capped: false });
    const out = robustJudge()([v('A|p|h', 'flagged-low'), v('A|q|h', 'undecided'), v('A|r|h', 'cleared'), v('B|p|h', 'undecided'), v('A|s|h', 'undecided', true)], 1);
    expect(out.drop).toEqual([{ id: 'A|q|h', reason: 'design-flagged' }]);
  });

  it('keeps every persona, races a new persona against the survivors only, and ends when nothing is new', async () => {
    const L: Landscape = { live: 'h', base: { A: { p: 0.5, q: 0.5, n: 0.52 }, B: { p: 0.5, q: 0.3, n: 0.5 }, C: { p: 0.49, q: 0.51, n: 0.5 } } };
    const log: PairRequest[] = [];
    const sampler = coevSampler(9, L, log);
    const opts: CoevOptions<string> = {
      designs: ['A', 'B', 'C'], designKey: d => d, personas: ['p', 'q'], holds: ['h'], liveHold: 0,
      mutatePersona: parent => (parent === 'n' ? null : 'n'),
      generations: 5, population: 3, band: DEFAULT_BAND, alpha: 0.05, race: { ...RACE, capPairs: 300 }, duel: DUEL, seed: 9,
    };
    const r = await coevolve(opts, sampler);
    expect(r.personas.map(p => p.id)).toEqual(['p', 'q', 'n']);
    expect(r.personas[2].generation).toBe(1);
    expect(['p', 'q']).toContain(r.personas[2].parent);
    expect(r.generations.length).toBe(2);
    expect(r.stopReason).toBe('no-new-design-or-persona');
    expect(r.alphaPerGeneration).toBeCloseTo(0.01, 12);
    expect(r.holds).toEqual(['h']);
    const B = r.designs.find(d => d.key === 'B')!;
    expect(B.verdict).toBe('flagged');
    expect(B.arms.some(a => a.adversary.persona === 'n')).toBe(false);
    expect(r.generations[1].race!.arms.map(a => a.id).sort()).toEqual([raceArmId('A', 'n', 'h'), raceArmId('C', 'n', 'h')]);
    for (const k of ['A', 'C']) expect(r.designs.find(d => d.key === k)!.arms.map(a => a.adversary.persona).sort()).toEqual(['n', 'p', 'q']);
    expect(r.designs.every(d => d.duels.length === 0)).toBe(true);
    const keys = new Set<string>();
    for (const q of log) { const key = `${q.arm}|${q.pair}`; expect(keys.has(key)).toBe(false); keys.add(key); }
    expect(r.pairs).toBe(log.length);
    expect(r.games).toBe(2 * log.length);
    const again = await coevolve(opts, coevSampler(9, L));
    expect(again).toEqual(r);
  }, 30_000);

  it('refuses ids with "|", a race band or alpha that differs, and duplicate keys', async () => {
    const base = counterOptions(1), s: PairSampler = () => [];
    await expect(coevolve({ ...base, personas: ['a|b'] }, s)).rejects.toThrow(/contains/);
    await expect(coevolve({ ...base, race: { ...RACE, band: { lo: 0.4, hi: 0.6 } } }, s)).rejects.toThrow(/race.band/);
    await expect(coevolve({ ...base, race: { ...RACE, alpha: 0.1 } }, s)).rejects.toThrow(/race.alpha/);
    await expect(coevolve({ ...base, designs: ['D0', 'D0'] }, s)).rejects.toThrow(/not unique/);
  });

  it('splits alpha over the generations and over the arms of each race, as the race stages themselves record', async () => {
    const G = 5, ALPHA = 0.05;
    const L: Landscape = { live: 'h', base: { A: { p: 0.5, q: 0.5, n1: 0.5, n2: 0.5, n3: 0.5, n4: 0.5 }, B: { p: 0.5, q: 0.5, n1: 0.5, n2: 0.5, n3: 0.5, n4: 0.5 } } };
    let k = 0;
    const r = await coevolve({
      designs: ['A', 'B'], designKey: d => d, personas: ['p', 'q'], holds: ['h'], liveHold: 0,
      mutatePersona: () => `n${++k}`,
      generations: G, population: 2, band: DEFAULT_BAND, alpha: ALPHA, race: { ...RACE, alpha: ALPHA, capPairs: 60 }, duel: DUEL, seed: 3,
    }, coevSampler(3, L));
    expect(r.generations.length).toBe(G);
    for (const g of r.generations) {
      const race = g.race!;
      expect(race.alpha).toBeCloseTo(ALPHA / G, 15);
      expect(race.alphaPerArm).toBeCloseTo(ALPHA / (G * race.arms.length), 15);
      expect(race.arms.length).toBe(g.generation === 0 ? 4 : 2);
    }
  });

  it('a null grid on the band edges gives a false flag rate within alpha + 2 SE (alpha 0.5, 100 seeds)', async () => {
    const ALPHA = 0.5, RUNS = 100;
    const edge = (i: number): number => (i % 2 ? 0.54 : 0.46);
    const designs = ['E0', 'E1', 'E2'], personas = ['p0', 'p1', 'p2', 'p3'];
    const base: Record<string, Record<string, number>> = {};
    designs.forEach((d, i) => { base[d] = {}; personas.forEach((p, j) => { base[d][p] = edge(i + j); }); });
    let bad = 0;
    for (let seed = 1; seed <= RUNS; seed++) {
      const sampler = coevSampler(5000 + seed, { live: 'h', base });
      const r = await coevolve({
        designs, designKey: d => d, personas: personas.slice(0, 3), holds: ['h'], liveHold: 0,
        mutatePersona: parent => (parent === 'p3' ? null : 'p3'),
        generations: 2, population: 3, band: DEFAULT_BAND, alpha: ALPHA, race: { ...RACE, alpha: ALPHA, capPairs: 2000 }, duel: DUEL, seed,
      }, sampler);
      for (const g of r.generations) if (g.race) expect(g.race.alpha).toBeCloseTo(ALPHA / 2, 15);
      if (r.designs.some(d => d.arms.some(a => a.state === 'flagged-high' || a.state === 'flagged-low'))) bad++;
    }
    const rate = bad / RUNS;
    console.log(`NULL coevolve arms=12 alpha=${ALPHA} runs=${RUNS} falseFlagRate=${rate.toFixed(3)} bound=${(ALPHA + 2 * se(ALPHA, RUNS)).toFixed(3)}`);
    expect(rate).toBeLessThanOrEqual(ALPHA + 2 * se(ALPHA, RUNS));
  }, 60_000);
});

