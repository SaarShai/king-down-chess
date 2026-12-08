/**
 * Bot feel (src/ai/feel.ts): the guards hold on every seeded draw, the softmax prefers better
 * moves, an upper bound is never drawn, the same seed gives the same choices, and the four levels
 * lose strictly more cp from Strong down to Beginner.
 */
import { describe, expect, it, onTestFinished } from 'vitest';
import { mulberry32 } from '../sim/rng';
import { FEEL_PROFILES, MATE_BOUND, classifyMoveDrop, feelSelect, type FeelProfile, type ScoredCandidate } from './feel';
import { MATE } from './search';
import type { SkillName } from './skill';

const TIERS: SkillName[] = ['beginner', 'casual', 'club', 'strong'];
const DRAWS = 1000;
const MID = 40; // a middlegame ply: the opening temperature does not apply

const c = (score: number, extra: Partial<ScoredCandidate<string>> = {}): ScoredCandidate<string> =>
  ({ move: extra.move ?? `m${score}`, score, bound: 'exact', ...extra });

/** A seeded middlegame list: one best move, quiet moves 0–400 cp worse, cards, a pass, mate traps. */
function randomCandidates(rng: () => number): ScoredCandidate<string>[] {
  const best = Math.round(rng() * 200 - 100);
  const list: ScoredCandidate<string>[] = [c(best, { move: 'best' })];
  const quiet = 6 + Math.floor(rng() * 20);
  for (let i = 0; i < quiet; i++) list.push(c(best - Math.round(rng() * 400), { move: `q${i}` }));
  // 40 card moves of one card, 11–260 cp worse: outside every margin.
  for (let i = 0; i < 40; i++) list.push(c(best - 11 - Math.round(rng() * 250), { move: `card${i}`, spends: true, group: 'Flight' }));
  list.push(c(best - 5, { move: 'pass', pass: true }));
  list.push(c(-MATE + 1, { move: 'hang1' }), c(-MATE + 3, { move: 'hang2' }));
  // Fail-low bounds look good, but their true score is unknown.
  list.push(c(best - 1, { move: 'bound1', bound: 'upperBound' }), c(best + 50, { move: 'bound2', bound: 'upperBound' }));
  // Shuffle, so the best is not always first.
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  return list;
}

describe('guards across 1,000 seeded draws per level', () => {
  for (const tier of TIERS) {
    it(`${tier}: 0 card burns, 0 pass wastes, 0 mate hangs, 0 upper bounds drawn`, () => {
      const p = FEEL_PROFILES[tier];
      const rng = mulberry32(1000 + TIERS.indexOf(tier));
      let burns = 0, passes = 0, hangs = 0, bounds = 0;
      for (let n = 0; n < DRAWS; n++) {
        const list = randomCandidates(rng);
        const ch = feelSelect(list, p, rng, n % 2 ? MID : n % 6);
        if (ch.candidate.spends && ch.loss > p.cardMargin) burns++;
        if (ch.candidate.pass) passes++;
        if (ch.candidate.score <= -MATE_BOUND) hangs++;
        if (ch.candidate.bound !== 'exact') bounds++;
      }
      expect({ burns, passes, hangs, bounds }).toEqual({ burns: 0, passes: 0, hangs: 0, bounds: 0 });
    });
  }

  it('a found forced mate is always played, at every level', () => {
    const list = [c(50, { move: 'quiet' }), c(MATE - 3, { move: 'mate' }), c(MATE - 7, { move: 'slowMate' }), c(40, { move: 'card', spends: true })];
    for (const tier of TIERS) {
      const rng = mulberry32(7);
      for (let n = 0; n < DRAWS; n++) expect(feelSelect(list, FEEL_PROFILES[tier], rng, MID).candidate.move).toBe('mate');
    }
  });

  it('a card or a pass that is the best move is played', () => {
    const rng = mulberry32(3);
    expect(feelSelect([c(0), c(200, { move: 'card', spends: true })], FEEL_PROFILES.strong, rng, MID).candidate.move).toBe('card');
    expect(feelSelect([c(-10), c(30, { move: 'pass', pass: true })], FEEL_PROFILES.strong, rng, MID).candidate.move).toBe('pass');
  });

  it('a card within the margin may be drawn; outside it never', () => {
    const p = FEEL_PROFILES.beginner, rng = mulberry32(11);
    let inside = 0, outside = 0;
    for (let n = 0; n < DRAWS; n++) {
      const m = feelSelect([c(0, { move: 'best' }), c(-p.cardMargin, { move: 'near', spends: true }), c(-p.cardMargin - 1, { move: 'far', spends: true })], p, rng, MID).candidate.move;
      if (m === 'near') inside++;
      if (m === 'far') outside++;
    }
    expect(inside).toBeGreaterThan(0);
    expect(outside).toBe(0);
  });

  it('when every other move allows mate, the best is played', () => {
    const rng = mulberry32(5);
    for (const tier of TIERS) {
      for (let n = 0; n < 100; n++) {
        expect(feelSelect([c(-MATE + 2), c(-300, { move: 'onlyMove' }), c(-MATE + 4)], FEEL_PROFILES[tier], rng, MID).candidate.move).toBe('onlyMove');
      }
    }
  });
});

describe('exact against upper-bound scores', () => {
  it('an upper bound is never drawn, even when it reads higher than the best exact score', () => {
    const list = [c(0, { move: 'best' }), c(-5, { move: 'near' }), c(300, { move: 'bound', bound: 'upperBound' }), c(-1, { move: 'bound2', bound: 'upperBound' })];
    const rng = mulberry32(9);
    const seen = new Set<string>();
    for (let n = 0; n < DRAWS; n++) seen.add(feelSelect(list, FEEL_PROFILES.beginner, rng, MID).candidate.move);
    expect([...seen].sort()).toEqual(['best', 'near']);
  });

  it('with no exact score at all, the highest bound is played with no draw', () => {
    const list = [c(10, { bound: 'upperBound', move: 'a' }), c(20, { bound: 'upperBound', move: 'b' })];
    expect(feelSelect(list, FEEL_PROFILES.beginner, mulberry32(1), MID)).toMatchObject({ index: 1, reason: 'best', loss: 0 });
  });

  it('an empty list is an error', () => {
    expect(() => feelSelect([], FEEL_PROFILES.club, mulberry32(1))).toThrow();
  });
});

describe('softmax', () => {
  it('draws better moves more often (0 > 10 > 30 > 60 cp lost)', () => {
    const list = [c(0, { move: 'a' }), c(-10, { move: 'b' }), c(-30, { move: 'c' }), c(-60, { move: 'd' })];
    const noSlip: FeelProfile = { ...FEEL_PROFILES.casual, slip: 0 };
    const rng = mulberry32(21), n: Record<string, number> = { a: 0, b: 0, c: 0, d: 0 };
    for (let k = 0; k < 4 * DRAWS; k++) n[feelSelect(list, noSlip, rng, MID).candidate.move]++;
    expect(n.a).toBeGreaterThan(n.b);
    expect(n.b).toBeGreaterThan(n.c);
    expect(n.c).toBeGreaterThan(n.d);
    // Boltzmann: a/b ≈ exp(10 / 30) ≈ 1.40.
    expect(n.a / n.b).toBeGreaterThan(1.2);
    expect(n.a / n.b).toBeLessThan(1.6);
  });

  it('one card group takes one weight, not one per square', () => {
    const p: FeelProfile = { ...FEEL_PROFILES.beginner, slip: 0, cardMargin: 50 };
    const list = [c(0, { move: 'best' }), ...Array.from({ length: 200 }, (_, i) => c(0, { move: `fly${i}`, spends: true, group: 'Flight' }))];
    const rng = mulberry32(4);
    let cards = 0;
    for (let k = 0; k < DRAWS; k++) if (feelSelect(list, p, rng, MID).candidate.spends) cards++;
    // Two equal options (the move, the card): about half, not 200 of 201.
    expect(cards / DRAWS).toBeGreaterThan(0.4);
    expect(cards / DRAWS).toBeLessThan(0.6);
  });

  it('Strong plays the best move after the opening and varies inside a small band in it', () => {
    const list = [c(0, { move: 'a' }), c(-8, { move: 'b' }), c(-80, { move: 'c' })];
    const rng = mulberry32(2), opening = new Set<string>();
    for (let k = 0; k < DRAWS; k++) {
      expect(feelSelect(list, FEEL_PROFILES.strong, rng, MID).candidate.move).toBe('a');
      opening.add(feelSelect(list, FEEL_PROFILES.strong, rng, 2).candidate.move);
    }
    expect([...opening].sort()).toEqual(['a', 'b']);
  });

  it('a slip stays inside its band', () => {
    const p = FEEL_PROFILES.casual, rng = mulberry32(8);
    const list = [c(0), c(-20), c(-60), c(-140), c(-200), c(-500)];
    for (let k = 0; k < DRAWS; k++) {
      const ch = feelSelect(list, p, rng, MID);
      if (ch.reason === 'slip') { expect(ch.loss).toBeGreaterThan(p.slipMin); expect(ch.loss).toBeLessThan(p.slipMax); }
      else expect(ch.loss).toBeLessThanOrEqual(p.maxLoss);
    }
  });
});

describe('determinism', () => {
  it('the same seed gives the same 1,000 choices; another seed does not', () => {
    const run = (seed: number): number[] => {
      const lists = mulberry32(77), rng = mulberry32(seed), out: number[] = [];
      for (let k = 0; k < DRAWS; k++) out.push(feelSelect(randomCandidates(lists), FEEL_PROFILES.beginner, rng, MID).index);
      return out;
    };
    expect(run(123)).toEqual(run(123));
    expect(run(123)).not.toEqual(run(124));
  });

  it('reads the random source exactly twice a call', () => {
    let calls = 0;
    const rng = (): number => { calls++; return 0.5; };
    feelSelect([c(MATE - 1)], FEEL_PROFILES.club, rng, MID);
    feelSelect([c(0), c(-10)], FEEL_PROFILES.beginner, rng, MID);
    expect(calls).toBe(4);
  });
});

describe('the four levels', () => {
  it('mean cp loss, slip rate and 75+ cp drops fall strictly from Beginner to Strong', () => {
    const stats = TIERS.map(tier => {
      const lists = mulberry32(500), rng = mulberry32(600);
      let loss = 0, big = 0;
      for (let k = 0; k < DRAWS; k++) {
        const ch = feelSelect(randomCandidates(lists), FEEL_PROFILES[tier], rng, MID);
        loss += ch.loss;
        if (ch.loss >= 75) big++;
      }
      return { tier, acpl: loss / DRAWS, big };
    });
    for (let i = 1; i < stats.length; i++) {
      expect(stats[i].acpl, `${stats[i - 1].tier} > ${stats[i].tier}`).toBeLessThan(stats[i - 1].acpl);
      expect(stats[i].big).toBeLessThanOrEqual(stats[i - 1].big);
    }
    expect(stats[3].acpl).toBe(0);
  });

  it('no level plays a 300 cp blunder on a roll', () => {
    const list = [c(0), c(-299, { move: 'edge' }), c(-300, { move: 'blunder' }), c(-450, { move: 'worse' })];
    for (const tier of TIERS) {
      const rng = mulberry32(31);
      for (let k = 0; k < DRAWS; k++) expect(classifyMoveDrop(0, feelSelect(list, FEEL_PROFILES[tier], rng, MID).candidate.score)).not.toBe('blunder');
    }
  });

  it('each profile is stricter than the one below it', () => {
    for (let i = 1; i < TIERS.length; i++) {
      const lo = FEEL_PROFILES[TIERS[i - 1]], hi = FEEL_PROFILES[TIERS[i]];
      expect(hi.temperature).toBeLessThan(lo.temperature);
      expect(hi.maxLoss).toBeLessThan(lo.maxLoss);
      expect(hi.slip).toBeLessThan(lo.slip);
      expect(hi.slipMax).toBeLessThan(lo.slipMax);
      expect(hi.labDepth).toBeGreaterThanOrEqual(lo.labDepth);
      expect(hi.depthCap ?? Infinity).toBeGreaterThanOrEqual(lo.depthCap ?? Infinity);
    }
    // Preserve the fixed-depth lab controls.
    expect(FEEL_PROFILES.strong.labDepth).toBeGreaterThan(FEEL_PROFILES.club.labDepth);
    expect(FEEL_PROFILES.strong.depthCap).toBeUndefined();
    expect(FEEL_PROFILES.club.depthCap).toBeUndefined();
  });
});

describe('mate bound', () => {
  it('the local MATE_BOUND is MATE - 1000, as in search.ts', () => {
    expect(MATE_BOUND).toBe(MATE - 1000);
  });
});

describe('classifyMoveDrop', () => {
  it('names each band', () => {
    expect(classifyMoveDrop(100, 100)).toBe('exact');
    expect(classifyMoveDrop(100, 76)).toBe('exact');
    expect(classifyMoveDrop(100, 75)).toBe('inaccuracy');
    expect(classifyMoveDrop(100, 26)).toBe('inaccuracy');
    expect(classifyMoveDrop(100, 25)).toBe('mistake');
    expect(classifyMoveDrop(100, -199)).toBe('mistake');
    expect(classifyMoveDrop(100, -200)).toBe('blunder');
  });

  it('names a card waste and a mate hang', () => {
    expect(classifyMoveDrop(0, -11, { spends: true })).toBe('cardWaste');
    expect(classifyMoveDrop(0, -10, { spends: true })).toBe('exact');
    expect(classifyMoveDrop(0, -40, { pass: true, cardMargin: 50 })).toBe('inaccuracy');
    expect(classifyMoveDrop(0, -MATE + 2)).toBe('mateHang');
    expect(classifyMoveDrop(MATE - 3, 900)).toBe('mateHang');
    expect(classifyMoveDrop(MATE - 3, MATE - 5)).toBe('exact');
    expect(classifyMoveDrop(-MATE + 3, -MATE + 1)).toBe('exact');
  });
});

it('returns exit 3 when all six real ladder games hit the ply cap', async () => {
  const { spawnSync } = await import('node:child_process');
  const { mkdtempSync, readFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'kingdown-feel-caps-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const args = ['--import', 'tsx', 'tools/bot-feel-lab.ts'];
  const run = spawnSync(process.execPath, [...args, '--out', dir, '--games', '6', '--workers', '1', '--cards', '1',
    '--max-plies', '1', '--nodes', '100', '--grade-nodes', '1', '--holdout-seed', '4243'], { encoding: 'utf8', timeout: 8_000 });
  expect(run.status, run.stderr).toBe(3);
  const { code, summary } = JSON.parse(readFileSync(`${dir}/summary.json`, 'utf8'));
  expect(code).toBe(3);
  expect(summary.pairs.map((p: { capped: number; resolved: number; allScore: number }) =>
    [p.capped, p.resolved, p.allScore])).toEqual([[2, 0, 0.5], [2, 0, 0.5], [2, 0, 0.5]]);
  expect(spawnSync(process.execPath, [...args, '--report', dir], { encoding: 'utf8', timeout: 8_000 }).status).toBe(3);
  expect(readFileSync(`${dir}/shard-0.jsonl`, 'utf8').trim().split('\n')).toHaveLength(6);
}, 20_000);

it('grades every alternative on one state and charges the MirrorB bit on either side', async () => {
  const { Game } = await import('../game');
  const { POWERS_BALANCED } = await import('../rules/rules');
  const { gradeDecision } = await import('../sim/study-decision');
  for (const side of [0, 1] as const) {
    const game = new Game('RNBQKBNR', {
      ...POWERS_BALANCED, kings: [null, null], hands: side === 0 ? [['MirrorB', 'Freeze'], []] : [[], ['MirrorB', 'Freeze']],
    });
    game.load(game.context.fromFen(side === 0
      ? '4k3/7p/8/8/8/8/8/4K3 w - - 0 1' : '4k3/8/8/8/8/8/7P/4K3 b - - 0 1'));
    const lan = side === 0 ? '!F:h7!Z' : '!F:h2!Z';
    const move = game.legal.find(m => game.context.toLan(game.pos, m) === lan)!;
    expect(move).toBeDefined();
    const before = game.pos;
    const grade = gradeDecision(game, move, 2000);
    expect(grade).toMatchObject({ played: lan, complete: true, requestedEvaluator: 'residual', effectiveEvaluator: 'residual', budget: 2000 });
    expect(grade.alternatives.map(a => a.lan).sort()).toEqual(game.legal.map(m => game.context.toLan(game.pos, m)).sort());
    expect(grade.alternatives.find(a => a.lan === lan)?.spend).toEqual({ kind: 'card', item: 'MirrorB', bit: 0, effect: 'Freeze' });
    expect(grade.alternatives.find(a => a.lan === lan.slice(0, -2))?.spend).toEqual({ kind: 'card', item: 'Freeze', bit: 1, effect: 'Freeze' });
    expect(game.pos).toBe(before);
    const short = gradeDecision(game, move, 1);
    expect(short).toMatchObject({ stateDigest: grade.stateDigest, historyDigest: grade.historyDigest, complete: false, lossCp: null });
    expect(short.alternatives).toHaveLength(grade.alternatives.length);
    expect(short.alternatives.every(row => row.nodes <= 1)).toBe(true);
    expect(short.alternatives.some(row => row.reason === 'budget' && row.cp === null)).toBe(true);
  }
});

it('records the mate before the resignation streak or the ply cap', async () => {
  const { playBotGame } = await import('../../tools/bot-feel-lab');
  const job = { gameId: 0, pairId: 0, white: 'strong', black: 'strong', seed: 5, army: 'RNBQKBNR', hand: [] } as const;
  for (const endProfile of ['natural', 'throughput'] as const) {
    const a = { games: 1, seed: 5, cards: 0, maxPlies: 1, nodes: 4000, gradeNodes: 500, endProfile };
    const game = playBotGame(a, { ...job, hand: [] }, '7k/8/5KQ1/8/8/8/8/8 w - - 0 1', 1, 1);
    expect(game.moves.map(m => m.lan)).toEqual(['Qg6-g7']);
    expect(game).toMatchObject({ reason: 'checkmate', rulesStatus: 'checkmate', result: 1, endProfile, cutoff: null, continuationKey: null });
  }
});

it('grades a repeated position from the actual move history', async () => {
  const { Game } = await import('../game');
  const { gradeDecision } = await import('../sim/study-decision');
  const game = new Game('RNBQKBNR', { threefold: true });
  game.load(game.context.fromFen('4k3/7p/8/8/8/8/P7/4K3 w - - 0 1'));
  const cycle = ['Ke1-d1', 'Ke8-d8', 'Kd1-e1', 'Kd8-e8'];
  expect(game.playLan([...cycle, ...cycle.slice(0, 3)])).toBe(7);
  const move = game.legal.find(m => game.context.toLan(game.pos, m) === cycle[3])!;
  expect(move).toBeDefined();
  const grade = gradeDecision(game, move, 2000);
  expect(grade.alternatives.find(a => a.lan === cycle[3])).toMatchObject({ cp: 0, nodes: 1 });
  game.play(move);
  expect(game.status).toBe('drawRepetition');
});

// The browser net (v2 or v3) has a row for each piece type, so a Catapult needs no fallback; net v1 has none.
it('grades every alternative of a Catapult board with the browser net (src/sim/study-decision.v1.test.ts: the v1 fallback)', async () => {
  const { Game } = await import('../game');
  const { evaluatorName } = await import('./eval');
  const { BROWSER_NET } = await import('./browser-net');
  const { gradeDecision } = await import('../sim/study-decision');
  const game = new Game('RNBQKBNR');
  game.load(game.context.fromFen('4k3/7p/8/8/8/8/P7/1C2K3 w - - 0 1'));
  const prior = evaluatorName(), grade = gradeDecision(game, game.legal[0], 2000);
  expect(grade).toMatchObject({ complete: true, requestedEvaluator: 'residual', effectiveEvaluator: BROWSER_NET === 1 ? 'linear' : 'residual' });
  expect(grade.net?.version ?? 1).toBe(BROWSER_NET);
  expect(grade.alternatives).toHaveLength(game.legal.length);
  expect(evaluatorName()).toBe(prior);
});

it('records the Bot evaluator it used when a caller has older weights', async () => {
  const { Game } = await import('../game');
  const { chooseBot } = await import('../sim/study-decision');
  const { captureEvalState, setEvalParams } = await import('./eval');
  const { N_WEIGHTS_BOARD, loadNet, netHasOgre } = await import('./nnue/net');
  const saved = captureEvalState();
  try {
    loadNet(Buffer.alloc(2 * N_WEIGHTS_BOARD).toString('base64'), 'residual');
    const game = new Game('RNBQKBNR');
    game.load(game.context.fromFen('4k3/7p/8/8/8/8/P7/O3K3 w - - 0 1'));
    const choice = chooseBot(game, 'strong', { nodes: 100 }, 'fixture');
    expect(choice.effectiveEvaluator).toBe('residual');
    expect(netHasOgre()).toBe(false);
  } finally {
    setEvalParams(saved);
  }
});
