import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterAll, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => { process.env.KING_DOWN_RESULTS_DIR = `${process.env.TMPDIR ?? '/tmp'}/kingdown-lab-seq-test-${process.pid}`; });

import { digest, sourceId } from '../../sim/identity';
import { mulberry32 } from '../../sim/rng';
import { LabError, parseBand, parseSprt, REGISTERED_STOPPING } from './campaign';
import { LAB_ROOT, schedule } from './contexts';
import { adaptiveReportStates, main, OFF_CENTRE_MODES, planSequentialRound, SequentialPlanner, sequentialFor, type RoundPlan, type Sequential } from './index';
import { AdaptiveMatchmaker, DEFAULT_BAND, nextRoundJobs, replayStates, type ReplayedArm } from './adaptive-matchmaker';
import { pentanomialOf, sprtBounds, SprtTracker, type SprtConfig } from './pentanomial-sprt';
import { readRun, runFiles } from './runners';
import { certification, renderAdaptiveStates, renderReport, summarize } from './stats';
import { LAB_MODES, type LabJob, type LabMode, type LabRecord, type ModeOptions } from './types';

const dir = mkdtempSync(join(tmpdir(), 'lab-seq-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const sha = (s: string): string => createHash('sha256').update(s).digest('hex');

/** A synthetic record, as in stats.test.ts. */
function rec(over: Partial<LabRecord>): LabRecord {
  return {
    mode: 'pairs55', arm: 'card:Freeze+Strike', gameId: 0, pairId: 0, pair: 0, subjectWhite: true,
    white: 'card:Freeze+Strike', black: 'none', seed: 1, backRank: 'RNBQKBNR', kings: ['none', 'none'],
    hands: [['Freeze', 'Strike'], []], evaluators: ['linear', 'linear'], result: 0.5, subjectScore: 0.5,
    reason: 'adjudicatedDraw', plies: 80, turns: 40, ms: 1,
    lead: { killerMove: 0.2, leadChange: 0.1, uncertaintyLate: 0.6, permanence: 0.9, drama: 0.3, decisionCost: [4, 6], decisionAsymmetry: 2 },
    cardPlays: [], moves: [], src: 'abc123', specKey: 'def456', ...over,
  };
}

/** Two arms of twelve colour-swapped pairs with mixed results (the recorded baseline fixture). */
function fixture(): LabRecord[] {
  const scores = [1, 0.5, 0, 1, 1, 0.5, 0.5, 0, 1, 1, 0.5, 1];
  const out: LabRecord[] = [];
  for (const [a, armId] of ['card:Freeze+Strike', 'card:Burn+Vault'].entries()) {
    const hand = armId.slice(5).split('+') as LabRecord['hands'][0];
    scores.forEach((s, p) => {
      const ss = a ? 1 - s : s;
      for (const white of [true, false]) {
        const other = p % 3 === 0 ? 0.5 : ss, mine = white ? ss : other;
        out.push(rec({
          arm: armId, gameId: out.length, pairId: p * 2 + a, pair: p, subjectWhite: white, white: white ? armId : 'none', black: white ? 'none' : armId,
          subjectScore: mine, result: (white ? ss : 1 - other) as LabRecord['result'], hands: white ? [hand, []] : [[], hand],
          cardPlays: p % 2 ? [{ side: white ? 0 : 1, card: hand[0], ply: 7 + p }] : [],
        }));
      }
    });
  }
  return out;
}

describe('fixed-N behaviour stays byte-identical', () => {
  // Recorded before any edit. specKey carries the source hash, so the digests leave it out.
  const recorded: Record<LabMode, string> = {
    'hold-cal': '587af369089b66722ee522043960be524627677a4e869662a795332ad96443a1',
    cards4: '14a9e07fa43c9431dd05a350d9909b182115a506efb1a383447f950ba64c5ab7',
    pairs55: '3b7ab67620e5dc8e2a2475d17723f5b1b7f6e90c50f4fa5f597251c077e6138d',
    'powers-x-cards': '77541c37e38357909f428f68fad9f482d0477e4238dc059bd309814d9af3abcd',
    'eval-parity': '3dc42cc675fa0f16fd209b2b3bc6944bafb48b81bbba16b26d5227e60cd1184d',
  };

  it('keeps the schedule of each mode', () => {
    for (const mode of LAB_MODES) {
      const o: ModeOptions = { mode, pairs: 2, seed: 7, search: { depth: 1 }, maxPlies: 40, openingRandomPlies: 0, multiPv: true, endProfile: 'throughput' };
      expect(digest(schedule(o).map(j => ({ ...j, specKey: null }))), mode).toBe(recorded[mode]);
    }
  });

  it('keeps the summaries, the report and the certification without SPRT options', () => {
    const recs = fixture();
    const sums = summarize(recs);
    expect(digest(sums)).toBe('7076ddb83bee12137d7f6030d4b3121ce4c978512aab8475d6b28f39682373a0');
    expect(sha(renderReport(sums))).toBe('0f9ed17b245aa817a9ab6645adc394f5321165cbd08eab8c4d811cf987df077c');
    expect(digest(certification(sums, '2026-12-04T00:00:00Z'))).toBe('4b74547323f70575b3352ab84e91f747c27a3bf40f4b346815c9e398079a932b');
    expect(digest(summarize(recs, {}))).toBe(digest(sums));
    for (const s of sums) { expect('sprt' in s).toBe(false); for (const a of s.arms) expect('sprt' in a).toBe(false); }
  });

  it('keeps the study header of a fixed run', async () => {
    const out = join(dir, 'fixed');
    expect(await main(['run', '--mode', 'cards4', '--pairs', '1', '--limit', '1', '--workers', '1', '--depth', '1',
      '--opening-plies', '0', '--max-plies', '1', '--out', out, '--id', 'base'], () => {})).toBe(0);
    const header = JSON.parse(readFileSync(runFiles(out, 'base').header, 'utf8'));
    const options = { endProfile: 'throughput', maxPlies: 1, mode: 'cards4', multiPv: true, openingRandomPlies: 0, pairs: 1, search: { depth: 1 }, seed: 2026 };
    expect(header).toEqual({ arms: 3, id: 'base', limit: 1, options, scheduled: 6, schema: 'king-down/lab2-study/2', shardCount: 1,
      src: sourceId(LAB_ROOT), scheduleDigest: digest(schedule(options as ModeOptions)) });
  }, 20000);

  it('refuses the sequential flags in registered commands', async () => {
    const manifest = join(dir, 'none.json');
    for (const extra of [['--sprt', '0,5'], ['--adaptive'], ['--batch', '4'], ['--sprt-alpha', '0.1'], ['--band', '0.63,0.9']]) {
      const log: string[] = [];
      expect(await main(['run', '--manifest', manifest, '--machine', 'm1', ...extra], s => log.push(s))).toBe(2);
      expect(log.join('\n')).toMatch(/Invalid or repeated option/);
    }
    expect(REGISTERED_STOPPING).toBe('registered-fixed-holdout');
  });
});

describe('SPRT flags', () => {
  it('parses the bounds and refuses bad input', () => {
    expect(parseSprt('0,5')).toEqual({ elo0: 0, elo1: 5, alpha: 0.05, beta: 0.05 });
    expect(parseSprt('-1.5, 2.5', '0.1', '0.2')).toEqual({ elo0: -1.5, elo1: 2.5, alpha: 0.1, beta: 0.2 });
    expect(parseSprt('-231,231')).toEqual({ elo0: -231, elo1: 231, alpha: 0.05, beta: 0.05 });
    for (const [spec, a, b] of [['5,0'], ['0,0'], ['0'], ['0,5,6'], ['x,5'], ['0,Infinity'], ['0,5', '0'], ['0,5', '0.5'], ['0,5', '0.05', '-1'], ['0,5', 'NaN'], ['0,300'], ['-232,0'], ['-231.7,231']]) {
      expect(() => parseSprt(spec, a, b), spec + a + b).toThrow(LabError);
    }
  });

  it('refuses sequential flags that do not fit, before it writes output', async () => {
    const out = join(dir, 'refused'), base = ['run', '--mode', 'cards4', '--pairs', '4', '--depth', '1', '--out', out];
    for (const extra of [
      ['--sprt', '0,5', '--adaptive'], ['--sprt', '0,5', '--shard', '0/2'], ['--adaptive', '--limit', '2'], ['--sprt', '0,5', '--limit', '2'],
      ['--sprt-alpha', '0.1'], ['--batch', '2'], ['--sprt', '5,0'], ['--sprt', '0,5', '--sprt-beta', '0.6'], ['--adaptive=1'],
      ['--sprt', '0,5', '--batch', '0'],
    ]) expect(await main([...base, ...extra], () => {}), extra.join(' ')).toBe(2);
    expect(existsSync(out)).toBe(false);
    const o: ModeOptions = { mode: 'hold-cal', pairs: 4, seed: 1, search: { depth: 1 }, maxPlies: 40, openingRandomPlies: 0, multiPv: true, cards: ['Sacrifice'], shares: [0.5] };
    expect(() => sequentialFor(o, 'sprt', 2, parseSprt('0,5'))).toThrow(/not a mirror/);
  });
});

/** Rows for every scheduled job of the played arms; `points(arm, pair)` gives the subject's pair points. */
function rowsFor(jobs: readonly LabJob[], points: (arm: string, pair: number) => number): LabRecord[] {
  const split: Record<number, [number, number]> = { 0: [0, 0], 0.5: [0.5, 0], 1: [1, 0], 1.5: [1, 0.5], 2: [1, 1] };
  return jobs.map(j => {
    const [w, b] = split[points(j.arm, j.pair)];
    const s = (j.subjectWhite ? w : b) as LabRecord['result'];
    return rec({ mode: j.mode, arm: j.arm, gameId: j.gameId, pairId: j.pairId, pair: j.pair, subjectWhite: j.subjectWhite,
      white: j.white, black: j.black, subjectScore: s, result: (j.subjectWhite ? s : 1 - s) as LabRecord['result'] });
  });
}

/** Run the stepper to the end on synthetic rows. */
function drive(seq: Sequential, jobs: readonly LabJob[], rows: readonly LabRecord[]): RoundPlan[] {
  const p = new SequentialPlanner(seq, jobs), plans: RoundPlan[] = [];
  for (;;) {
    const plan = p.next();
    plans.push(plan);
    if (plan.done) return plans;
    p.complete(rows);
  }
}

const shuffle = <T>(xs: readonly T[], seed: number): T[] => {
  const rng = mulberry32(seed), a = [...xs];
  for (let i = a.length - 1; i > 0; i--) { const k = Math.floor(rng() * (i + 1)); [a[i], a[k]] = [a[k], a[i]]; }
  return a;
};

describe('the SPRT round planner', () => {
  const cfg: SprtConfig = { elo0: 0, elo1: 100, alpha: 0.1, beta: 0.1 };
  const o: ModeOptions = { mode: 'pairs55', pairs: 11, seed: 3, search: { depth: 1 }, maxPlies: 40, openingRandomPlies: 0, multiPv: true, cards: ['Freeze', 'Strike', 'Burn'] };
  const jobs = schedule(o);
  const pattern: Record<string, (p: number) => number> = {
    'card:Freeze+Strike': p => [2, 2, 1, 2, 1.5, 2][p % 6],
    'card:Freeze+Burn': p => [0, 0, 1, 0, 0.5, 0][p % 6],
    'card:Strike+Burn': p => [1, 1.5, 0.5, 1, 2, 0, 1, 1.5, 0.5, 1, 1, 1][p % 12],
  };
  const rows = rowsFor(jobs, (arm, p) => pattern[arm](p));
  const seq = sequentialFor(o, 'sprt', 2, cfg);
  const plans = drive(seq, jobs, rows);

  it('stops each arm at its verdict and plays only whole batches of whole pairs', () => {
    expect(seq).toEqual({ kind: 'sprt', config: cfg, batch: 2, rounds: 6, playedArms: Object.keys(pattern) });
    const last = plans.at(-1)!;
    expect(last.done).toBe(true);
    expect(last.reason).toMatch(/no arm is active/);
    const by = Object.fromEntries(last.arms.map(a => [a.id, a]));
    expect(by['card:Freeze+Strike']).toMatchObject({ pairs: 8, state: 'H1_PASS' });
    expect(by['card:Freeze+Burn']).toMatchObject({ pairs: 6, state: 'H0_FAIL' });
    expect(by['card:Strike+Burn']).toMatchObject({ pairs: 11, total: 11, state: 'INCONCLUSIVE' });
    for (const plan of plans.slice(0, -1)) {
      const per = new Map<string, number>();
      for (const j of plan.jobs) per.set(j.arm, (per.get(j.arm) ?? 0) + 1);
      for (const [arm, games] of per) expect(games, `${arm} round ${plan.round}`).toBe(2 * Math.min(2, 11 - 2 * plan.round));
      expect(plan.jobs.map(j => j.gameId)).toEqual([...plan.jobs].sort((a, b) => a.gameId - b.gameId).map(j => j.gameId));
    }
    expect(plans.map(p => p.jobs.length / 2)).toEqual([6, 6, 6, 4, 2, 1, 0]);
  });

  it('replays the Fishtest tracker with the batch as its batch size, and drops the overshoot on the last part batch', () => {
    const last = plans.at(-1)!;
    for (const a of last.arms) {
      const pts = Array.from({ length: a.pairs }, (_, p) => pattern[a.id](p));
      const t = new SprtTracker(cfg, 2);
      for (let n = 2; n < pts.length + 2; n += 2) t.update(pentanomialOf(pts.slice(0, Math.min(n, pts.length))));
      expect(a.sprt).toEqual(t.state);
    }
    const odd = last.arms.find(a => a.id === 'card:Strike+Burn')!.sprt!;
    expect(odd).toMatchObject({ o0: 0, o1: 0, lower: sprtBounds(0.1, 0.1).lower });
    const even = last.arms.find(a => a.id === 'card:Freeze+Burn')!.sprt!;
    expect(even.o0).toBeGreaterThan(0);
  });

  it('gives the report the same verdicts as the run', () => {
    const played = new Set(plans.flatMap(p => p.jobs.map(j => j.gameId)));
    const sums = summarize(rows.filter(r => played.has(r.gameId)), { sprt: cfg, batch: 2 });
    const want = Object.fromEntries(plans.at(-1)!.arms.map(a => [a.id, a.sprt]));
    for (const a of sums[0].arms) expect(a.sprt, a.arm).toEqual(want[a.arm]);
    const md = renderReport(sums);
    expect(md).toContain('Pentanomial SPRT on normalized Elo');
    expect(md).toContain('| Arm | Pairs | Ptnml | LLR | Bounds | nElo (95%) | Verdict |');
    expect(md).toMatch(/\| card:Freeze\+Burn \| 6 \| .* \| H0_FAIL \|/);
  });

  it('plans each round from the earlier rounds only, whatever the row order', () => {
    for (const plan of plans) {
      const a = planSequentialRound(seq, jobs, shuffle(rows, plan.round + 1), plan.round);
      expect(a.jobs.map(j => j.gameId)).toEqual(plan.jobs.map(j => j.gameId));
      expect(a.done).toBe(plan.done);
    }
    const early = new Set(plans.slice(0, 2).flatMap(p => p.jobs.map(j => j.gameId)));
    expect(planSequentialRound(seq, jobs, rows.filter(r => early.has(r.gameId)), 2).jobs).toEqual(plans[2].jobs);
    expect(() => planSequentialRound(seq, jobs, rows.filter(r => early.has(r.gameId)), 3)).toThrow(/lacks game/);
  });

  it('refuses a gameId that appears twice with different content, in either order', () => {
    const win = rowsFor(jobs, () => 2), loss = rowsFor(jobs, () => 0);
    for (const both of [[...win, ...loss], [...loss, ...win]]) {
      expect(() => planSequentialRound(seq, jobs, both, 3)).toThrow(LabError);
      expect(() => planSequentialRound(seq, jobs, both, 3)).toThrow(/appears twice with different content/);
    }
    expect(planSequentialRound(seq, jobs, [...rows, ...rows], 3).jobs).toEqual(plans[3].jobs);
  });

  it('plays on after an MLE error, and a report of the failing counts shows the error', () => {
    // [20, 30, 0, 22, 0] at [0, 150] makes the MLE fail (pentanomial-sprt.test.ts); one batch of 72 pairs gives it.
    // The next batch gives [20, 30, 72, 22, 0]: LLR -54.86 in the Python port of the reference, so H0_FAIL.
    const c: ModeOptions = { mode: 'cards4', pairs: 144, seed: 3, search: { depth: 1 }, maxPlies: 40, openingRandomPlies: 0, multiPv: true };
    const bad: SprtConfig = { elo0: 0, elo1: 150, alpha: 0.05, beta: 0.05 };
    const cj = schedule(c), s = sequentialFor(c, 'sprt', 72, bad);
    const cr = rowsFor(cj, (_, p) => p < 20 ? 0 : p < 50 ? 0.5 : p < 72 ? 1.5 : 1);
    const all = drive(s, cj, cr);
    expect(all.map(p => p.jobs.length / 2)).toEqual([72, 72, 0]);
    const mid = all[1].arms[0];
    expect(mid.sprt!.counts).toEqual([20, 30, 0, 22, 0]);
    expect(mid.sprt!.error).toMatch(/did not converge/);
    expect(Number.isNaN(mid.sprt!.llr)).toBe(true);
    const arm = all.at(-1)!.arms[0];
    expect(arm).toMatchObject({ id: 'four-vs-empty', pairs: 144, total: 144 });
    expect(arm.sprt).toMatchObject({ counts: [20, 30, 72, 22, 0], verdict: 'H0_FAIL' });
    expect(arm.sprt!.error).toBeUndefined();
    expect(arm.sprt!.llr).toBeCloseTo(-54.8631009725421, 6);
    const first = new Set(all[0].jobs.map(j => j.gameId));
    const sums = summarize(cr.filter(r => first.has(r.gameId)), { sprt: bad, batch: 72 });
    const got = sums[0].arms.find(a => a.arm === 'four-vs-empty')!.sprt;
    expect(got).toEqual(mid.sprt);
    expect(renderReport(sums)).toMatch(/\| four-vs-empty \| 72 \| 20, 30, 0, 22, 0 \| n\/a \| .* \| INCONCLUSIVE \(MLE error: .*did not converge.*\) \|/);
  });

  it('turns merged or duplicate rows in a report into a LabError', () => {
    const played = new Set(plans.flatMap(p => p.jobs.map(j => j.gameId)));
    const mine = rows.filter(r => played.has(r.gameId));
    expect(() => summarize([...mine, ...mine], { sprt: cfg, batch: 2 })).toThrow(LabError);
    expect(() => summarize([...mine, ...mine], { sprt: cfg, batch: 2 })).toThrow(/SPRT of arm .*not one colour-swapped pair/);
  });

  it('never plays a mirror arm', () => {
    const c: ModeOptions = { mode: 'cards4', pairs: 6, seed: 3, search: { depth: 1 }, maxPlies: 40, openingRandomPlies: 0, multiPv: true };
    const cj = schedule(c), s = sequentialFor(c, 'sprt', 4, cfg);
    expect(s.playedArms).toEqual(['four-vs-empty']);
    const all = drive(s, cj, rowsFor(cj, () => 1));
    expect(new Set(all.flatMap(p => p.jobs.map(j => j.arm)))).toEqual(new Set(['four-vs-empty']));
    expect(all.map(p => p.jobs.length)).toEqual([8, 4, 0]);
  });
});

describe('the adaptive round planner', () => {
  const o: ModeOptions = { mode: 'pairs55', pairs: 40, seed: 11, search: { depth: 1 }, maxPlies: 40, openingRandomPlies: 0, multiPv: true, cards: ['Freeze', 'Strike', 'Burn', 'Vault'] };
  const jobs = schedule(o);
  const strong = new Set(['card:Freeze+Strike']), weak = new Set(['card:Burn+Vault']);
  const rows = rowsFor(jobs, (arm, p) => strong.has(arm) ? [2, 2, 1.5, 2][p % 4] : weak.has(arm) ? [0, 0, 0.5, 0][p % 4] : [1, 1.5, 0.5, 1][p % 4]);
  const seq = sequentialFor(o, 'adaptive', 4);
  const plans = drive(seq, jobs, rows);

  it('follows the matchmaker picks round by round', () => {
    expect(seq.rounds).toBe(6 * 40);
    // The planner protocol: picks for the open arms, cancel the picks that got no pair, retire used-up arms.
    const mm = new AdaptiveMatchmaker({ ids: seq.playedArms, seed: 11 });
    const done: LabRecord[] = [];
    const byGame = new Map(rows.map(r => [r.gameId, r]));
    const order = new Map<string, number[]>();
    for (const j of jobs.filter(x => x.subjectWhite).sort((x, y) => x.pair - y.pair || x.pairId - y.pairId)) order.set(j.arm, [...(order.get(j.arm) ?? []), j.pairId]);
    const used = new Map<string, number>();
    for (const plan of plans.slice(0, -1)) {
      const picks = mm.nextBatch(4 * mm.summary().open);
      const want = nextRoundJobs(jobs, done, picks);
      expect(plan.jobs).toEqual(want);
      const per = new Map<string, number>();
      for (let i = 0; i < want.length; i += 2) {
        expect(want[i + 1].pairId).toBe(want[i].pairId);
        per.set(want[i].arm, (per.get(want[i].arm) ?? 0) + 1);
      }
      // Independent check: each arm takes its next unplayed pairs in schedule order.
      for (const [arm, n] of per) {
        const at = used.get(arm) ?? 0;
        expect(new Set(want.filter(j => j.arm === arm).map(j => j.pairId)), arm).toEqual(new Set(order.get(arm)!.slice(at, at + n)));
        used.set(arm, at + n);
      }
      for (const id of new Set(picks)) {
        const n = picks.filter(x => x === id).length, got = per.get(id) ?? 0;
        if (got < n) mm.cancel(id, n - got);
      }
      for (let i = 0; i < want.length; i += 2) mm.observe(want[i].arm, (byGame.get(want[i].gameId)!.subjectScore + byGame.get(want[i + 1].gameId)!.subjectScore) / 2);
      for (const [arm, n] of used) if (n === 40) mm.retire(arm);
      done.push(...want.map(j => byGame.get(j.gameId)!));
    }
    const last = plans.at(-1)!;
    expect(last.done).toBe(true);
    const by = Object.fromEntries(last.arms.map(a => [a.id, a]));
    expect(by['card:Freeze+Strike'].state).toBe('flagged-high');
    expect(by['card:Burn+Vault'].state).toBe('flagged-low');
    for (const a of last.arms) expect(a.pairs).toBeLessThanOrEqual(40);
    for (const a of last.arms) expect(a.state !== 'undecided' || a.pairs === a.total, a.id).toBe(true);
  });

  it('is a pure function of the earlier rounds', () => {
    for (const plan of plans.filter((_, i) => i % 3 === 0)) {
      expect(planSequentialRound(seq, jobs, shuffle(rows, plan.round), plan.round).jobs).toEqual(plan.jobs);
    }
  });

  it('stops at the pair cap with borderline arms still undecided', () => {
    const small: ModeOptions = { ...o, pairs: 12 };
    const sj = schedule(small), s = sequentialFor(small, 'adaptive', 4);
    const all = drive(s, sj, rowsFor(sj, (_, p) => [1, 1.5, 0.5, 1][p % 4]));
    const last = all.at(-1)!;
    expect(last.reason).toMatch(/every arm is decided or has used all its pairs/);
    expect(last.arms.every(a => a.state === 'undecided' && a.pairs === 12)).toBe(true);
  });

  it('never stops while an undecided arm has an unplayed pair (mixed arms, 3 caps x 15 seeds)', () => {
    // Scenario fixed before the run (the review probe): 5 cards, 10 arms; arm 0 mean 0.75, arm 1 0.25,
    // arm 2 0.56, the rest 0.5; each game is a win, draw or loss around the mean (draw band +-0.15).
    const split: Record<number, [number, number]> = { 0: [0, 0], 0.5: [0.5, 0], 1: [1, 0], 1.5: [1, 0.5], 2: [1, 1] };
    let early = 0, runs = 0;
    for (const pairs of [20, 40, 80]) for (let seed = 1; seed <= 15; seed++) {
      const m: ModeOptions = { mode: 'pairs55', pairs, seed, search: { depth: 1 }, maxPlies: 40, openingRandomPlies: 0, multiPv: true, cards: ['Freeze', 'Strike', 'Burn', 'Vault', 'Mimic'] };
      const mj = schedule(m), arms = [...new Set(mj.map(j => j.arm))], rng = mulberry32(seed * 977);
      const mean = new Map(arms.map((a, i) => [a, i === 0 ? 0.75 : i === 1 ? 0.25 : i === 2 ? 0.56 : 0.5]));
      const pts = new Map<string, number>();
      for (const j of mj) {
        const k = j.arm + '|' + j.pair;
        if (pts.has(k)) continue;
        let v = 0;
        for (let g = 0; g < 2; g++) { const u = rng(); v += u < mean.get(j.arm)! - 0.15 ? 1 : u < mean.get(j.arm)! + 0.15 ? 0.5 : 0; }
        pts.set(k, v);
      }
      const mr = mj.map(j => {
        const [w, b] = split[pts.get(j.arm + '|' + j.pair)!], sc = (j.subjectWhite ? w : b) as LabRecord['result'];
        return rec({ mode: j.mode, arm: j.arm, gameId: j.gameId, pairId: j.pairId, pair: j.pair, subjectWhite: j.subjectWhite, subjectScore: sc, result: (j.subjectWhite ? sc : 1 - sc) as LabRecord['result'] });
      });
      const all = drive(sequentialFor(m, 'adaptive', 4), mj, mr), last = all.at(-1)!;
      runs++;
      expect(last.reason, `pairs ${pairs} seed ${seed}`).toMatch(/every arm is decided or has used all its pairs/);
      for (const a of last.arms) expect(a.state !== 'undecided' || a.pairs === a.total, `pairs ${pairs} seed ${seed} ${a.id} ${a.pairs}/${a.total}`).toBe(true);
      // Not vacuous: some arm used all its pairs while another arm played on in a later round.
      const full = all.findIndex(p => p.arms.some(a => a.pairs === a.total));
      if (full >= 0 && all.slice(full).some(p => p.jobs.length)) early++;
    }
    expect(runs).toBe(45);
    expect(early).toBeGreaterThan(0);
   }, 60000);
});

describe('a real sequential run', () => {
  const out = join(dir, 'seq');
  const args = ['run', '--mode', 'cards4', '--pairs', '4', '--batch', '2', '--sprt', '0,150', '--sprt-alpha', '0.45', '--sprt-beta', '0.45',
    '--workers', '1', '--depth', '1', '--opening-plies', '0', '--max-plies', '1', '--end-profile', 'natural', '--out', out, '--id', 'seq'];

  it('plays round files, stops early, reports the SPRT table and resumes without a new game', async () => {
    const log: string[] = [];
    expect(await main(args, s => log.push(s))).toBe(0);
    expect(log.join('\n')).toMatch(/does not play the mirror arms: four-mirror, empty-mirror/);
    expect(log.join('\n')).toMatch(/stops before round 1: no arm is active/);
    expect(existsSync(runFiles(out, 'seq', { k: 0, n: 2 }).jsonl)).toBe(true);
    expect(existsSync(runFiles(out, 'seq', { k: 1, n: 2 }).jsonl)).toBe(false);
    const header = JSON.parse(readFileSync(runFiles(out, 'seq').header, 'utf8'));
    expect(header).toMatchObject({ schema: 'king-down/lab2-study/2', scheduled: 24, shardCount: 2, limit: null,
      scheduleDigest: digest(schedule(header.options)),
      sequential: { kind: 'sprt', config: { elo0: 0, elo1: 150, alpha: 0.45, beta: 0.45 }, batch: 2, rounds: 2, playedArms: ['four-vs-empty'] } });
    const rows = readRun(out, 'seq');
    expect(rows).toHaveLength(4);
    expect(rows.every(r => r.arm === 'four-vs-empty' && r.result === 0.5)).toBe(true);

    const again: string[] = [];
    expect(await main(args, s => again.push(s))).toBe(0);
    expect(log.filter(s => /\] \d+\/\d+ /.test(s))).toHaveLength(4);
    expect(again.join('\n')).toMatch(/sprt round 0\/2: 1 active arms, 2 pairs this round[^]*stops before round 1/);
    expect(again.some(s => /\] \d+\/\d+ /.test(s))).toBe(false);
    expect(readRun(out, 'seq')).toEqual(rows);

    const report: string[] = [];
    expect(await main(['report', '--id', 'seq', '--out', out], s => report.push(s))).toBe(0);
    expect(report.join('\n')).toContain('Pentanomial SPRT on normalized Elo');
    expect(report.join('\n')).toContain('This run stopped by a sequential rule (sprt)');
    expect(report.join('\n')).toMatch(/\| four-vs-empty \| 2 \| 0, 0, 2, 0, 0 \| .* \| H0_FAIL \|/);
  }, 20000);
});

describe('the synergy command', () => {
  it('fits the matrix from records and labels the calibration', async () => {
    const rng = mulberry32(5), recs: LabRecord[] = [];
    const sides: string[][] = [['Freeze'], ['Strike'], ['Burn'], ['Freeze', 'Strike'], ['Freeze', 'Burn'], ['Strike', 'Burn']];
    for (const [a, hand] of sides.entries()) for (let p = 0; p < 40; p++) for (const white of [true, false]) {
      const s = (rng() < 0.4 ? 1 : rng() < 0.5 ? 0.5 : 0) as LabRecord['result'];
      recs.push(rec({ arm: 'card:' + hand.join('+'), gameId: recs.length, pairId: a * 40 + p, pair: p, subjectWhite: white,
        hands: (white ? [hand, []] : [[], hand]) as LabRecord['hands'], subjectScore: s, result: (white ? s : 1 - s) as LabRecord['result'] }));
    }
    const file = join(dir, 'synergy-in.jsonl'), json = join(dir, 'syn.json'), md = join(dir, 'syn.md');
    writeFileSync(file, recs.map(r => JSON.stringify(r)).join('\n') + '\n');
    const log: string[] = [];
    expect(await main(['synergy', '--in', file, '--identify', 'singletons', '--json', json, '--md', md], s => log.push(s))).toBe(0);
    const report = JSON.parse(readFileSync(json, 'utf8'));
    expect(report).toMatchObject({ schema: 'king-down/synergy-matrix/1', calibration: { eloPerPawn: 64, scaleError: 0.25 } });
    expect(report.calibration.note).toMatch(/^Card-report calibration/);
    expect(report.pairs.map((p: { a: string; b: string }) => `${p.a}+${p.b}`)).toEqual(['Burn+Freeze', 'Burn+Strike', 'Freeze+Strike']);
    expect(readFileSync(md, 'utf8')).toContain('## Synergy matrix');
    expect(log.join('\n')).toContain('Card-report calibration');
    const given: string[] = [];
    expect(await main(['synergy', '--in', file, '--identify', 'singletons', '--elo-per-pawn', '70', '--scale-error', '0.1'], s => given.push(s))).toBe(0);
    expect(given.join('\n')).toContain('Calibration from the command line');
    for (const bad of [[], ['--identify', 'none'], ['--identify', 'singletons', '--elo-per-pawn', '0'], ['--identify', 'singletons', '--scale-error', '1']]) {
      expect(await main(['synergy', '--in', file, ...bad], () => {}), bad.join(' ')).toBe(2);
    }
  });
});

describe('the --band flag (adaptive runs on off-centre grids)', () => {
  it('parses a band of the mean pair score and refuses bad input', () => {
    expect(parseBand('0.63,0.90')).toEqual({ lo: 0.63, hi: 0.9 });
    expect(parseBand(' 0.46 , 0.54 ')).toEqual({ lo: 0.46, hi: 0.54 });
    expect(parseBand('0,0.54')).toEqual({ lo: 0, hi: 0.54 });
    expect(parseBand('0.5,1')).toEqual({ lo: 0.5, hi: 1 });
    expect(Object.is(parseBand('-0,0.5').lo, 0)).toBe(true);
    for (const spec of ['0.9,0.63', '0.5,0.5', '-0.1,0.5', '0.5,1.1', '0,1', 'x,0.5', '0.5', '0.1,0.2,0.3', 'NaN,1', '0.2,Infinity', ',0.5', '0.5,', '63,90']) {
      expect(() => parseBand(spec), spec).toThrow(LabError);
    }
  });

  it('names the off-centre modes and records the band in the adaptive block only', () => {
    expect([...OFF_CENTRE_MODES].sort()).toEqual(['cards4', 'pairs55', 'powers-x-cards']);
    expect(LAB_MODES.filter(m => !OFF_CENTRE_MODES.includes(m)).sort()).toEqual(['eval-parity', 'hold-cal']);
    const o: ModeOptions = { mode: 'pairs55', pairs: 4, seed: 3, search: { depth: 1 }, maxPlies: 40, openingRandomPlies: 0, multiPv: true, cards: ['Freeze', 'Strike', 'Burn'] };
    const plain = sequentialFor(o, 'adaptive', 4), banded = sequentialFor(o, 'adaptive', 4, undefined, { lo: 0.63, hi: 0.9 });
    expect(plain.kind === 'adaptive' && plain.config.band).toEqual({ lo: DEFAULT_BAND.lo, hi: DEFAULT_BAND.hi });
    expect(banded).toEqual({ ...plain, config: { ...plain.config, band: { lo: 0.63, hi: 0.9 } } });
    expect(() => sequentialFor(o, 'sprt', 4, parseSprt('0,5'), { lo: 0.4, hi: 0.6 })).toThrow(/--band with --adaptive/);
    expect(() => sequentialFor(o, 'adaptive', 4, undefined, { lo: 0.6, hi: 0.4 })).toThrow(LabError);
  });

  it('moves the planner decisions to the given band', () => {
    // pairs55 on synthetic rows: Freeze+Strike wins every pair (pair score 1), the other two arms score 0.75.
    // The cap of 200 pairs leaves room to decide: at alpha 0.05 / 3 a constant 1.0 passes 0.9 after about 98 pairs.
    const o: ModeOptions = { mode: 'pairs55', pairs: 200, seed: 5, search: { depth: 1 }, maxPlies: 40, openingRandomPlies: 0, multiPv: true, cards: ['Freeze', 'Strike', 'Burn'] };
    const jobs = schedule(o), rows = rowsFor(jobs, arm => arm === 'card:Freeze+Strike' ? 2 : 1.5);
    const end = (band?: { lo: number; hi: number }): Record<string, [string, number]> =>
      Object.fromEntries(drive(sequentialFor(o, 'adaptive', 4, undefined, band), jobs, rows).at(-1)!.arms.map(a => [a.id, [a.state, a.pairs]]));
    const plain = end(), banded = end({ lo: 0.63, hi: 0.9 });
    expect(Object.values(plain).map(([s]) => s)).toEqual(['flagged-high', 'flagged-high', 'flagged-high']);
    expect(Object.fromEntries(Object.entries(banded).map(([id, [s]]) => [id, s]))).toEqual({
      'card:Freeze+Strike': 'flagged-high', 'card:Freeze+Burn': 'cleared', 'card:Strike+Burn': 'cleared' });
    // Decided before the cap: the band, not the end of the pairs, stopped each arm.
    for (const [id, [, pairs]] of Object.entries(banded)) expect(pairs, id).toBeLessThan(200);
  });

  it('replays the planner states for the report from the played rows', () => {
    // Six arms: pair scores 1 and 0.75 throughout, 0.667 and 0.625 near the 0.63 edge (cycles by pair, the
    // same for both games of a pair). The run is fed only the rows it plays; the replay sees those rows only.
    const o: ModeOptions = { mode: 'pairs55', pairs: 120, seed: 9, search: { depth: 1 }, maxPlies: 40, openingRandomPlies: 0, multiPv: true, cards: ['Freeze', 'Strike', 'Burn', 'Vault'] };
    const jobs = schedule(o);
    const points = (arm: string, pair: number): number =>
      arm === 'card:Freeze+Strike' ? 2 : arm === 'card:Freeze+Burn' ? 1.5 : arm === 'card:Burn+Vault' ? (pair % 3 ? 1.5 : 1) : (pair % 2 ? 1.5 : 1);
    const rows = rowsFor(jobs, points);
    for (const band of [undefined, { lo: 0.63, hi: 0.9 }]) {
      const seq = sequentialFor(o, 'adaptive', 4, undefined, band), plans = drive(seq, jobs, rows);
      if (seq.kind !== 'adaptive') throw new Error('adaptive block expected');
      const played = new Set(plans.flatMap(p => p.jobs.map(j => j.gameId)));
      const replay = replayStates(rows.filter(r => played.has(r.gameId)), { ids: seq.playedArms, ...seq.config });
      const end = plans.at(-1)!;
      expect(end.done).toBe(true);
      // With the band, the arms end in more than one state, so the comparison is not trivial.
      if (band) expect(new Set(replay.map(a => a.state)).size).toBeGreaterThan(1);
      expect(replay.map(a => [a.id, a.state, a.pairs]), JSON.stringify(band)).toEqual(end.arms.map(a => [a.id, a.state, a.pairs]));
      for (const a of replay) {
        if (a.state === 'undecided') expect(a.decidedAt, a.id).toBeNull();
        else expect(a.decidedAt! >= 1 && a.decidedAt! <= a.pairs, a.id).toBe(true);
      }
    }
  });

  it('renders the state table: flagged, then undecided, then cleared; the cap and empty arms are marked', () => {
    const arm = (id: string, state: ReplayedArm['state'], pairs: number, mean: number, decidedAt: number | null): ReplayedArm =>
      ({ id, state, pairs, mean, lo: pairs ? mean - 0.1 : 0, hi: pairs ? mean + 0.1 : 1, decidedAt });
    const md = renderAdaptiveStates([
      arm('c2', 'cleared', 150, 0.8, 140), arm('u1', 'undecided', 300, 0.65, null), arm('c1', 'cleared', 160, 0.7, 155),
      arm('h1', 'flagged-high', 90, 0.97, 80), arm('u2', 'undecided', 40, 0.85, null), arm('e|x', 'undecided', 0, NaN, null),
    ], { band: { lo: 0.63, hi: 0.9 }, alpha: 0.05, cap: 300 });
    const rows = md.split('\n').filter(l => l.startsWith('| ') && !l.startsWith('| Arm |'));
    expect(rows.map(l => l.split(' | ')[0].slice(2))).toEqual(['h1', 'e\\|x', 'u1', 'u2', 'c1', 'c2']);
    expect(md).toContain('| u1 | undecided (cap reached) | 300 | n/a | 0.650 | 0.550 to 0.750 |');
    expect(md).toContain('| u2 | undecided | 40 | n/a | 0.850 | 0.750 to 0.950 |');
    expect(md).toContain('| e\\|x | undecided | 0 | n/a | n/a | n/a |');
    expect(md).toContain('| h1 | flagged-high | 90 | 80 | 0.970 | 0.870 to 1.070 |');
    expect(md).toContain("alpha 0.05/6. By the Bonferroni bound, the chance that any arm's sequence ever misses its true mean is at most 0.05.");
    expect(md).toContain('States: 2 cleared, 3 undecided, 1 flagged high, 0 flagged low.');
    expect(md).toContain('| Arm | State | Pairs | Pairs at decision | Mean pair score | Confidence sequence |');
    expect(md).not.toContain('has not finished');
    expect(renderAdaptiveStates([], { band: { lo: 0.63, hi: 0.9 }, alpha: 0.05, cap: 300, unfinished: 7 }))
      .toContain('The run has not finished: round 7 is not complete on disk, so the table shows the states after the complete rounds only.');
  });

  it('replays the planner for the report and stops at the first round that is not complete', () => {
    const o: ModeOptions = { mode: 'pairs55', pairs: 120, seed: 9, search: { depth: 1 }, maxPlies: 40, openingRandomPlies: 0, multiPv: true, cards: ['Freeze', 'Strike', 'Burn', 'Vault'] };
    const jobs = schedule(o), rows = rowsFor(jobs, (arm, pair) => (arm === 'card:Freeze+Strike' ? 2 : arm === 'card:Freeze+Burn' ? 1.5 : pair % 2 ? 1.5 : 1));
    const seq = sequentialFor(o, 'adaptive', 4, undefined, { lo: 0.63, hi: 0.9 }), plans = drive(seq, jobs, rows);
    const view = (p: RoundPlan): [string, string, number][] => p.arms.map(a => [a.id, a.state, a.pairs]);
    const playedBy = (k: number): Set<number> => new Set(plans.slice(0, k).flatMap(p => p.jobs.map(j => j.gameId)));

    // Finished: every played row is on disk; extra rows of unplayed games change nothing.
    const done = adaptiveReportStates(seq, jobs, rows);
    expect([done.finished, done.round]).toEqual([true, plans.at(-1)!.round]);
    expect(done.arms.map(a => [a.id, a.state, a.pairs])).toEqual(view(plans.at(-1)!));
    const played = playedBy(plans.length);
    expect(adaptiveReportStates(seq, jobs, rows.filter(r => played.has(r.gameId)))).toEqual(done);

    // Not finished: the rows of rounds 0 to k - 1, and one whole pair of round k. That pair is complete on
    // disk, but the planner never observed it, so the table leaves it out.
    const k = 3, before = playedBy(k), extra = plans[k].jobs.slice(0, 2);
    expect(plans[k].done).toBe(false);
    expect(extra[0].pairId).toBe(extra[1].pairId);
    const part = adaptiveReportStates(seq, jobs, rows.filter(r => before.has(r.gameId) || extra.some(j => j.gameId === r.gameId)));
    expect([part.finished, part.round]).toEqual([false, k]);
    expect(part.arms.map(a => [a.id, a.state, a.pairs])).toEqual(view(plans[k]));
    expect(part.arms.reduce((n, a) => n + a.pairs, 0)).toBe(before.size / 2);

    expect(() => adaptiveReportStates(sequentialFor(o, 'sprt', 4, parseSprt('0,5')), jobs, rows)).toThrow(LabError);
  });

  it('refuses --band outside an adaptive run, a bad band, and an off-centre adaptive run without one, before it writes output', async () => {
    const out = join(dir, 'band-refused');
    const base = (mode: LabMode): string[] => ['run', '--mode', mode, '--pairs', '2', '--depth', '1', '--out', out];
    const cases: [LabMode, string[], RegExp][] = [
      ['pairs55', ['--band', '0.63,0.9'], /--band with --adaptive/],
      ['hold-cal', ['--band', '0.4,0.6'], /--band with --adaptive/],
      ['pairs55', ['--sprt', '0,5', '--band', '0.63,0.9'], /--band with --adaptive/],
      ['pairs55', ['--adaptive', '--band', '0.9,0.63'], /0 <= lo < hi <= 1/],
      ['pairs55', ['--adaptive', '--band', '0,1'], /clears every arm/],
      ['pairs55', ['--adaptive', '--band', '0.63'], /Use --band lo,hi/],
      ['pairs55', ['--adaptive', '--band', '0.6,0.9', '--band', '0.6,0.9'], /Invalid or repeated option/],
      ...OFF_CENTRE_MODES.map((m): [LabMode, string[], RegExp] => [m, ['--adaptive'], new RegExp(`adaptive ${m} run needs --band`)]),
    ];
    for (const [mode, extra, msg] of cases) {
      const log: string[] = [];
      expect(await main([...base(mode), ...extra], s => log.push(s)), `${mode} ${extra.join(' ')}`).toBe(2);
      expect(log.join('\n'), `${mode} ${extra.join(' ')}`).toMatch(msg);
    }
    expect(existsSync(out)).toBe(false);
  });

  it('keeps a centred adaptive run without --band: the default band and the plain run id', async () => {
    const out = join(dir, 'centred-run');
    const args = ['run', '--mode', 'hold-cal', '--cards', 'Sacrifice', '--shares', '1', '--pairs', '2', '--batch', '1', '--adaptive',
      '--workers', '1', '--depth', '1', '--opening-plies', '0', '--max-plies', '1', '--end-profile', 'natural', '--out', out];
    expect(await main(args, () => {})).toBe(0);
    const id = 'lab2-hold-cal-s2026-d1-adaptive';
    const header = JSON.parse(readFileSync(runFiles(out, id).header, 'utf8'));
    expect(header.sequential).toEqual({ kind: 'adaptive', batch: 1, rounds: 2, playedArms: ['Sacrifice~s1'],
      config: { seed: 2026, band: { lo: 0.46, hi: 0.54 }, floor: 10, alpha: 0.05, policy: 'adaptive', posterior: 'normal' } });
    expect(readRun(out, id)).toHaveLength(4);
  }, 30000);

  it('plays an adaptive pairs55 run with --band, records the band, names the run after it and reports it', async () => {
    const out = join(dir, 'band-run');
    const args = ['run', '--mode', 'pairs55', '--cards', 'Freeze,Strike', '--pairs', '2', '--batch', '1', '--adaptive', '--band', '0.63,0.9',
      '--workers', '1', '--depth', '1', '--opening-plies', '0', '--max-plies', '1', '--end-profile', 'natural', '--out', out];
    const log: string[] = [];
    expect(await main(args, s => log.push(s))).toBe(0);
    const id = 'lab2-pairs55-s2026-d1-adaptive-b0.63-0.9';
    const header = JSON.parse(readFileSync(runFiles(out, id).header, 'utf8'));
    expect(header.sequential).toEqual({ kind: 'adaptive', batch: 1, rounds: 2, playedArms: ['card:Freeze+Strike'],
      config: { seed: 2026, band: { lo: 0.63, hi: 0.9 }, floor: 10, alpha: 0.05, policy: 'adaptive', posterior: 'normal' } });
    expect(readRun(out, id)).toHaveLength(4);
    expect(log.join('\n')).toMatch(/adaptive stops before round 2/);

    const again: string[] = [];
    expect(await main(args, s => again.push(s))).toBe(0);
    expect(again.some(s => /\] \d+\/\d+ /.test(s))).toBe(false);
    // The header records the band, so the same run id with another band is refused.
    const other: string[] = [];
    expect(await main([...args.map(x => (x === '0.63,0.9' ? '0.6,0.9' : x)), '--id', id], s => other.push(s))).toBe(2);
    expect(other.join('\n')).toMatch(/Header holds another run/);

    const report: string[] = [];
    expect(await main(['report', '--id', id, '--out', out], s => report.push(s))).toBe(0);
    const md = report.join('\n');
    expect(md).toContain('This run stopped by a sequential rule (adaptive)');
    expect(md).toContain('Use the matchmaker states below (band 0.63-0.9 of the mean pair score) for decisions');
    expect(md).toContain('An undecided arm can show a score interval inside the band.');
    // The state table names each played arm; two pairs cannot decide, so the arm is undecided at its cap.
    expect(md).toContain('### Adaptive matchmaker states');
    expect(md).toContain('States: 0 cleared, 1 undecided, 0 flagged high, 0 flagged low.');
    expect(md).toMatch(/\| card:Freeze\+Strike \| undecided \(cap reached\) \| 2 \| n\/a \| \d\.\d{3} \| \d\.\d{3} to \d\.\d{3} \|/);
    expect(md.indexOf('### Adaptive matchmaker states')).toBeGreaterThan(md.indexOf('This run stopped by a sequential rule'));
  }, 30000);
});
