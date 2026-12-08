import { expect, it } from 'vitest';
import { jobs, playBotGame, report, type BotOptions } from '../../tools/bot-feel-lab';
import { addRates, comeback, coverage, passesChoiceCoverage, strictOrder } from './feel-study-report';
import { GRADER, rareEvents, type DecisionGrade } from './study-decision';

const grade = (best: number | null, lossCp = 0): DecisionGrade => ({
  ...GRADER, fen: '', stateDigest: '', historyDigest: '', played: 'e2-e4', spend: null,
  requestedEvaluator: 'residual', effectiveEvaluator: 'residual', evaluatorDigest: '', net: null,
  budget: 4096, complete: best !== null, best, lossCp, alternatives: [], forcedMateLoss: false,
  rare: Object.fromEntries(rareEvents.map(key => [key, { events: 0, opportunities: 1 }])) as DecisionGrade['rare'],
});

it('counts exposed sides from the full trajectory, including a held turn and a draw', () => {
  const games = [
    comeback([{ by: 1, grade: grade(500) }, { by: 1, grade: grade(-400) }], 0),
    comeback([{ by: 0, grade: grade(300) }], null),
    comeback([{ by: 0, grade: grade(null) }], 0),
    comeback([{ by: 0, grade: grade(100) }], 1),
  ];
  expect(games[0]).toEqual([{ hits: 1, total: 1 }, { hits: 0, total: 1 }]);
  expect(addRates(games.flat())).toEqual({ hits: 1, total: 3 });
  expect(comeback([{ by: 1, grade: grade(500) }, { by: 1, grade: grade(305) }], 0, 2)[0]).toEqual({ hits: 1, total: 1 });
  expect(comeback([{ by: 1, grade: grade(500) }, { by: 1, grade: grade(null) }, { by: 1, grade: grade(305) }], 0, 2)[0]).toEqual({ hits: 0, total: 0 });
});

const options: BotOptions = {
  schedule: 'p1', seed: 60011, holdoutSeed: 90421, games: 600, maxPlies: 400, cards: 4, thinkMs: 2500, gradeNodes: 4096, endProfile: 'natural',
};

function registeredRows() {
  return jobs(options).map(job => {
    const starter = playBotGame({ ...options, schedule: undefined, maxPlies: 0 }, job);
    const firstWins = job.block! < [3, 9, 6, 27, 12][job.pairing!];
    const winner = (job.focal! ^ Number(!firstWins)) as 0 | 1;
    const moves: typeof starter.moves = ([0, 1] as const).map(by => {
      const tier = by ? job.black : job.white;
      const chooser: typeof starter.moves[number]['chooser'] = {
        depth: 2, reason: 'best', attempted: 0, rows: [], random: false, nodes: 200, budget: undefined, timeMs: 700, maxDepth: 2,
        incomplete: false, effectiveEvaluator: 'residual', requestedEvaluator: 'residual', net: null, archetype: undefined, king: null, ply: by,
        score: 0, principalScore: 0, seed: 0, salt: 'test', principal: 'e2-e4', proposed: null,
        coreNodes: 200, rescoreNodes: 0, safetyNodes: 0, safety: undefined, perception: null,
      };
      const loss = { beginner: 60, casual: 40, club: 20, strong: 0 }[tier];
      return { by, tier, lan: 'e2-e4', chooser, grade: grade(by === winner ? -400 : 400, loss) };
    });
    return { ...starter, result: 1 - winner, moves, reason: 'checkmate', rulesStatus: 'checkmate', cutoff: null };
  });
}

it('freezes one ordered start and mirrors both seats across the five pairs and two surfaces', () => {
  const rows = jobs(options);
  expect(rows).toHaveLength(600);
  for (let block = 0; block < 30; block++) {
    const starts = rows.filter(row => row.block === block);
    expect(starts).toHaveLength(20);
    expect(new Set(starts.map(row => JSON.stringify([row.seed, row.army, row.hand]))).size).toBe(1);
    expect(starts[0].seed).toBe((90421 + 7919 * block) >>> 0);
    for (let i = 0; i < starts.length; i += 2) {
      expect([starts[i].white, starts[i].black]).toEqual([starts[i + 1].black, starts[i + 1].white]);
      expect(starts[i].focal).toBe(0);
      expect(starts[i + 1].focal).toBe(1);
    }
  }
});

it('rejects a missing mirror, a cap recorded as a draw, a missing safety denominator and a single event', () => {
  const rows = registeredRows();
  expect(report(rows, options).code).toBe(0);
  expect(report(rows.slice(1), options).code).toBe(3);
  expect(report([{ ...rows[0], result: 0.5, reason: 'plyCap', rulesStatus: 'playing' }, ...rows.slice(1)], options).code).toBe(3);
  const selected = rows[0].moves[0].grade.rare.avoidableBurns;
  selected.events = 1;
  expect(report(rows, options).code).toBe(1);
  selected.events = 0;
  for (const row of rows) for (const move of row.moves) {
    if (move.tier === 'beginner') move.grade.rare.avoidableBurns.opportunities = 0;
  }
  expect(report(rows, options).code).toBe(3);
}, 20_000);

it('uses strict monotonic comparisons for both curves and ACPL', () => {
  expect(strictOrder([0.2, 0.3, 0.5, 0.6], 1)).toBe(true);
  expect(strictOrder([0.2, 0.3, 0.3, 0.6], 1)).toBe(false);
  expect(strictOrder([90, 70, 35, 35, 30], -1)).toBe(false);
  expect(strictOrder([36, 34, 25, 16, 16], -1)).toBe(false);
  expect(strictOrder([36, 34, 25, 16, 12], -1)).toBe(true);
});

it('counts only exact eligible groups and enforces the cold-oracle floors', () => {
  const rows = [
    { lan: 'Ng1-f3', score: 0, bound: 'exact' },
    { lan: '!F:b8', score: -40, bound: 'exact', spends: true, group: 'card/0/0' },
    { lan: 'Nb1~b5', score: -112, bound: 'exact', spends: true, group: 'card/0/1' },
  ] as const;
  type Chooser = Parameters<typeof coverage>[0][number]['chooser'];
  const chooser: Chooser = { depth: 2, attempted: 3, incomplete: false, ply: 0, proposed: null, rows, reason: 'principalOnly' };
  const count = (patch: Partial<Chooser>) =>
    coverage([{ tier: 'beginner', chooser: { ...chooser, ...patch } }]).withChoice;
  const close = { ...rows[1], score: -10 };
  expect(count({})).toBe(0);
  expect(count({ reason: 'best' })).toBe(0);
  expect(count({ rows: [rows[0], close] })).toBe(0);
  expect(count({ reason: 'best', rows: [{ ...rows[0], group: close.group }, close] })).toBe(0);
  expect(count({ reason: 'safetyFallback', proposed: close.lan, rows: [rows[0], close] })).toBe(0);
  expect(count({ reason: 'best', rows: [rows[0], close] })).toBe(1);
  for (const tier of ['beginner', 'casual'] as const) {
    expect(passesChoiceCoverage(tier, { hits: 80, total: 100 })).toBe(true);
    expect(passesChoiceCoverage(tier, { hits: 79, total: 100 })).toBe(false);
  }
  expect(passesChoiceCoverage('club', { hits: 50, total: 100 })).toBe(true);
  expect(passesChoiceCoverage('club', { hits: 49, total: 100 })).toBe(false);
  expect(passesChoiceCoverage('club', { hits: 0, total: 0 })).toBe(false);
});
