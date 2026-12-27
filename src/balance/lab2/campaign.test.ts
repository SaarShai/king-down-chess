import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterAll, expect, it, vi } from 'vitest';

vi.hoisted(() => { process.env.KING_DOWN_RESULTS_DIR = `${process.env.TMPDIR ?? '/tmp'}/kingdown-lab-test-${process.pid}`; });

import { POWERS_OCTOBER } from '../../rules/rules';
import { canonical, digest, sourceId } from '../../sim/identity';
import { checkHost, checkOriginalPlan, defaultsFor, registrationRoot, HOST, registeredDraw, scheduleRegistered, splitRegistered,
  validateCampaign, type Campaign, type Track } from './campaign';
import { collectGames } from './collection';
import { LAB_ROOT } from './contexts';
import { main } from './index';
import { pairPositionReadings, producePositionReadings } from './positions';
import { checkInterval, registeredStats, type GameFact } from './registered-stats';
import { evalFiles, playLabJob, readRun, runFiles } from './runners';
import { runShard } from './storage';
import { agreement } from './stats';

const dir = mkdtempSync(join(tmpdir(), 'lab-campaign-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const cards = [
  ['four-vs-empty', 'four', 'empty'], ['four-mirror', 'four', 'four'], ['empty-mirror', 'empty', 'empty'],
];
const evals = [
  ['residual-vs-linear', 'residual', 'linear'], ['residual-mirror', 'residual', 'residual'], ['linear-mirror', 'linear', 'linear'],
];
const contrast = (family: Track, metricId: string, arms: string[], bounds: [number | null, number | null], unit: string, population: string) =>
  ({ metricId, formulaVersion: 1, arms, bounds, unit, population, family, interval: 'simultaneous-block',
    stopping: 'registered-fixed-holdout', minimum: 'endpoint power plan' });
function staged(track: Track): Campaign {
  const name = track === 'T1-02' ? 't1-02-eval-parity' : 't1-03-cards4-live11';
  const sha256 = 'a'.repeat(64);
  const arms = (track === 'T1-02' ? evals : cards).map(([armId, condition, reference], i) => ({ armId, condition, reference, pairs: i ? 1 : 2 }));
  const c = (id: string, arms: string[], bounds: [number | null, number | null], unit: string, p: string) => contrast(track, id, arms, bounds, unit, p);
  return {
    schema: 'king-down/campaign/2', id: name + '-20261201', track, status: 'staged-awaiting-game-pr',
    commitSha: 'b'.repeat(40), sourceId: 'kd-source-v1:' + sha256, targetDigest: sha256, analysisDigest: sha256,
    seed: 20261201, holdoutSeed: 20270119, machine: 'm1', hostGuard: HOST, workers: 1,
    command: ['run', '--manifest', 'gameplay/campaigns/' + name + '.json', '--machine', 'm1'],
    defaults: defaultsFor(track), arms, expectedGames: 8,
    contrasts: track === 'T1-02' ? [
      c('subjectScoreMinusHalf', ['residual-vs-linear'], [-0.03, 0.03], 'score', 'color pairs'),
      c('drawDifference', ['residual-mirror','linear-mirror'], [-0.03, 0.03], 'rate difference', 'matched starts'),
      c('positionCorrelation', ['residual-mirror','linear-mirror'], [0.90, null], 'correlation', 'identical positions'),
    ] : [
      c('mirrorWhiteScore', ['four-mirror'], [0.48, 0.52], 'score', 'White starts'),
      c('drawDifference', ['four-mirror','empty-mirror'], [null, 0], 'rate difference', 'matched starts, point at most -0.06, upper strictly below zero'),
      c('comeback', ['four-mirror'], [0.15, null], 'rate', 'naturally observed exposed sides with censor bounds'),
    ],
    positionBank: track === 'T1-03' ? null : { file: 'campaigns/t1-02-position-bank.json', sha256, evaluators: ['linear','residual'], use: 'paired pilot' },
    planning: { file: 'baselines/power-plan-2026-12-01.json', sha256, status: 'PROVISIONAL_AWAITING_MATCHED_PILOT', endpoints: {} },
  };
}

it('freezes all six control arms, exact paired colors and the shared product starts', () => {
  const c = validateCampaign(staged('T1-03')), e = validateCampaign(staged('T1-02'));
  for (const m of [c, e]) {
    const jobs = scheduleRegistered(m);
    expect(jobs).toHaveLength(8);
    expect(jobs.filter(j => j.expected?.color === 'white')).toHaveLength(4);
    const draw = registeredDraw(m.holdoutSeed, 0);
    expect(new Set([...draw.army].filter(p => 'ALGMOS'.includes(p))).size).toBeGreaterThanOrEqual(2);
    for (const arm of m.arms) {
      const [w, b] = jobs.filter(j => j.arm === arm.armId && j.pair === 0);
      expect(w.backRank).toBe(draw.army);
      expect(b.backRank).toBe([...draw.army].reverse().join(''));
      expect(b.kings).toEqual([...w.kings].reverse());
      expect(b.hands).toEqual([...w.hands].reverse());
      expect(b.evaluators).toEqual([...w.evaluators].reverse());
      expect(w.specKey).toBe(b.specKey);
      expect(w.expected!.startKey).not.toBe(b.expected!.startKey);
      expect(w.stratum).toBe(m.defaults.strata[0]);
    }
    expect(jobs.filter(j => j.pair === 1).map(j => j.stratum)).toEqual(Array(2).fill(m.defaults.strata.at(-1)));
  }
  const jobs = scheduleRegistered(e);
  expect(jobs.find(j => j.pair === 0)?.hands).toEqual([[], []]);
  const combined = jobs.find(j => j.pair === 1)!;
  expect(combined.hands).toEqual([registeredDraw(e.holdoutSeed, 1).hand, registeredDraw(e.holdoutSeed, 1).hand]);
  expect(combined.kings).toEqual(registeredDraw(e.holdoutSeed, 1).alwaysOn);
});

let external: string | undefined;
try { external = registrationRoot(); }
catch (error) {
  if (!(error instanceof Error && error.message === 'Missing independent Lab 2 registration bundle')) throw error;
}

it('matches every scheduled key and several draws from the independent campaign contract', () => {
  const plans = [staged('T1-02'), staged('T1-03')];
  const program = `
    import { readFileSync } from 'node:fs';
    import { scheduledKeys, registeredDraw } from './tools/lab2-schedule-reference.ts';
    const plans = JSON.parse(readFileSync(0, 'utf8'));
    console.log(JSON.stringify(plans.map(m => ({ keys: scheduledKeys(m), draws: [0, 1, 9].map(i => registeredDraw(m.holdoutSeed, i)) }))));
  `;
  const result = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', program],
    { cwd: LAB_ROOT, encoding: 'utf8', input: JSON.stringify(plans), timeout: 15000 });
  expect(result.status, result.stderr).toBe(0);
  expect(plans.map(m => ({ keys: scheduleRegistered(m).map(j => j.expected),
    draws: [0, 1, 9].map(i => registeredDraw(m.holdoutSeed, i)) }))).toEqual(JSON.parse(result.stdout));
});

it.each(['T1-02', 'T1-03'] as const)('checks the December %s plan without making it executable', track => {
  const current = staged(track);
  const { beastChainMax, ...kept } = current.defaults.rules, rules = { ...kept, ...POWERS_OCTOBER };
  expect(beastChainMax).toBe(3);
  const original = { ...current, defaults: { ...current.defaults, rules } };
  const before = canonical(original);
  checkOriginalPlan(original);
  for (const hand of original.defaults.powerHoldSides) {
    expect(hand).not.toHaveProperty('GiftRing');
    expect(hand).not.toHaveProperty('CrashLanding');
  }
  expect(canonical(original)).toBe(before);
  expect(() => checkOriginalPlan(current)).toThrow(/Rules/);
  expect(() => checkOriginalPlan({ ...original, status: 'registered' })).toThrow(/staged/);
  expect(() => validateCampaign(original)).toThrow(/Rules/);
  expect(() => validateCampaign({ ...original, status: 'registered' })).toThrow(/Rules/);
  expect(() => checkOriginalPlan({ ...original, defaults: {
    ...original.defaults, rules: { ...rules, beastChains: !rules.beastChains },
  } })).toThrow(/Rules/);
  expect(() => checkOriginalPlan({ ...original, defaults: {
    ...original.defaults, search: { ...original.defaults.search, depth: 1 },
  } })).toThrow(/budget/);
});

it.runIf(!!external)('keeps the original private campaign plans staged', () => {
  const targets = JSON.parse(readFileSync(join(external!, 'baselines/targets.json'), 'utf8'));
  const criteria = JSON.parse(readFileSync(join(LAB_ROOT, 'docs/balance/lab2-criteria-v1.json'), 'utf8'));
  expect(targets.updated).toBe(criteria.version);
  expect(targets.campaign).toMatchObject(criteria.campaign);
  expect(Object.keys(targets.campaign).sort()).toEqual(Object.keys(criteria.campaign).sort());
  for (const file of ['t1-02-eval-parity.json', 't1-03-cards4-live11.json']) {
    const plan = JSON.parse(readFileSync(join(external!, 'campaigns', file), 'utf8'));
    checkOriginalPlan(plan);
    expect(plan.id).toBe(file.replace('.json', '-20261201'));
    expect(plan.status).toBe('staged-awaiting-game-pr');
  }
});

it('rejects a count-preserving missing mirror and a changed shard or nine-hour projection', () => {
  const m = staged('T1-03');
  const [first, mirror, empty] = m.arms;
  expect(() => validateCampaign({ ...m, arms: [{ ...first, pairs: first.pairs + empty.pairs }, mirror] })).toThrow(/control/);
  expect(() => validateCampaign({ ...m, defaults: { ...m.defaults, search: { ...m.defaults.search, timeMs: 30 } } })).toThrow(/budget/);
  const jobs = scheduleRegistered(m), keys = jobs.map(j => j.expected);
  const execution = { scheduleDigest: digest({ keys, contrasts: m.contrasts }),
    shardDigests: [0, 1].map(k => digest(keys.filter(j => j?.block === k))), throughput: { file: 'pilot.json', sha256: 'a'.repeat(64) } };
  expect(splitRegistered(m, jobs, execution, 1).shards.map(s => s.length)).toEqual([6, 2]);
  expect(() => splitRegistered(m, jobs, { ...execution, shardDigests: [...execution.shardDigests].reverse() }, 1)).toThrow(/shard keys/);
  expect(() => splitRegistered(m, jobs, execution, 6 / (9 * 3600))).toThrow(/nine-hour/);
  expect(() => checkHost('m1', { ...HOST, localHostName: 'other' })).toThrow(/execution host/i);
  expect(() => checkHost('m1', HOST)).not.toThrow();
});

function cli(args: string[]) {
  return spawnSync(process.execPath, ['--import', 'tsx', 'tools/balance-lab-2.ts', ...args],
    { cwd: LAB_ROOT, encoding: 'utf8', timeout: 20000 });
}

it('refuses staged execution, wrong host and invalid flags before writing output', async () => {
  const file = join(dir, 'stage.json'), out = join(dir, 'blocked');
  writeFileSync(file, canonical(staged('T1-03')));
  const args = ['run', '--manifest', file, '--out', out];
  expect(cli([...args, '--machine', 'laptop']).status).toBe(2);
  const approvedDesign = staged('T1-03');
  const [mixed, mirror, empty] = approvedDesign.arms;
  const changed = join(dir, 'missing-mirror.json');
  writeFileSync(changed, canonical({ ...approvedDesign, arms: [{ ...mixed, pairs: mixed.pairs + empty.pairs }, mirror] }));
  expect(cli(['run', '--manifest', changed, '--machine', 'm1', '--out', out]).status).toBe(2);
  const stagedRun = cli([...args, '--machine', 'm1']);
  expect([2, 3]).toContain(stagedRun.status);
  expect(stagedRun.stdout).toMatch(/Execution host|Staged campaign/);
  for (const flags of [[], ['--machine'], ['--machine', 'm1', '--games', '4'], ['--machine', 'm1', '--machine', 'm1']]) {
    expect(await main([...args, ...flags], () => {})).toBe(2);
  }
  for (const options of [['--pairs','0'], ['--workers','1.5'], ['--depth','2','--think-ms','80']]) {
    expect(await main(['run', '--mode', 'cards4', '--out', out, ...options], () => {})).toBe(2);
  }
  expect(existsSync(out)).toBe(false);
});

it('runs a two-worker study through the CLI and reopens the same completed shard', () => {
  const out = join(dir, 'cli-study');
  const args = ['run', '--mode', 'cards4', '--pairs', '1', '--limit', '2', '--workers', '2', '--depth', '1',
    '--opening-plies', '0', '--max-plies', '1', '--end-profile', 'natural', '--out', out, '--id', 'study'];
  const first = cli(args);
  expect(first.status, first.stderr || first.stdout).toBe(0);
  const rows = readRun(out, 'study');
  expect(rows).toHaveLength(2);
  expect(rows.every(r => r.endProfile === 'natural' && r.reason === 'plyCap')).toBe(true);
  const resume = cli(args);
  expect(resume.status, resume.stderr || resume.stdout).toBe(0);
  expect(readRun(out, 'study')).toEqual(rows);
}, 20000);

it('recovers one interrupted color and refuses torn, missing, foreign and conflicting collection rows', async () => {
  const src = sourceId(LAB_ROOT);
  const jobs = scheduleRegistered({ ...staged('T1-03'), sourceId: src }).slice(0, 2).map(j => ({ ...j, search: { depth: 1 }, maxPlies: 1 }));
  const f = runFiles(dir, 'pair'), partial = f.jsonl + '.part', files = evalFiles(dir);
  const [white, black] = jobs.map(j => playLabJob(j, files, src));
  const collect = () => collectGames([{ path: f.jsonl, partial, jobs }], src, () => {});
  await expect(collect()).rejects.toMatchObject({ code: 3 });
  writeFileSync(partial, canonical(white) + '\n');
  await expect(collect()).rejects.toMatchObject({ code: 2, message: 'Orphan color' });
  writeFileSync(partial, canonical(white) + '\n{"torn');
  await expect(collect()).rejects.toMatchObject({ code: 2, message: expect.stringMatching(/Incomplete line/) });
  let attempted = 0;
  expect(await runShard(f, { sourceId: src }, jobs, src, async (todo, write) => {
    for (const j of todo) { attempted++; write(playLabJob(j, files, src)); }
  })).toBe(1);
  expect(attempted).toBe(1);
  expect(existsSync(partial)).toBe(false);
  expect((await collect()).games).toBe(2);
  const lines = (rows: unknown[]) => rows.map(canonical).join('\n') + '\n';
  writeFileSync(f.jsonl, lines([white, black, white, black]));
  expect((await collect()).games).toBe(2);
  writeFileSync(f.jsonl, lines([white, { ...black, sourceId: 'foreign' }]));
  await expect(collect()).rejects.toMatchObject({ code: 2, message: expect.stringMatching(/Foreign/) });
  writeFileSync(f.jsonl, lines([white, black, { ...white, result: 1, subjectScore: 1 }]));
  await expect(collect()).rejects.toMatchObject({ code: 2, message: expect.stringMatching(/result/) });
  writeFileSync(f.jsonl, lines([white, white, { ...white, ms: white.ms + 1 }, black]));
  await expect(collect()).rejects.toMatchObject({ code: 2, message: expect.stringMatching(/Conflicting retry/) });
});

it('rejects a second writer while the first owns the shard', async () => {
  const src = sourceId(LAB_ROOT);
  const jobs = scheduleRegistered({ ...staged('T1-03'), sourceId: src }).slice(0, 2)
    .map(j => ({ ...j, search: { depth: 1 }, maxPlies: 1 }));
  const files = evalFiles(dir), target = runFiles(dir, 'writers'), header = { sourceId: src };
  let enter!: () => void, resume!: () => void;
  const entered = new Promise<void>(done => { enter = done; });
  const release = new Promise<void>(done => { resume = done; });
  const first = runShard(target, header, jobs, src, async (todo, write) => {
    enter();
    await release;
    for (const j of todo) write(playLabJob(j, files, src));
  });
  try {
    await entered;
    await expect(runShard(target, header, jobs, src, async () => { throw new Error('Second writer entered'); }))
      .rejects.toMatchObject({ code: 2, message: expect.stringMatching(/Another writer/) });
  } finally {
    resume();
    expect(await first).toBe(2);
  }
});

const bank = {
  schema: 'king-down/position-bank/1',
  positions: [
    { id: 'first', fen: '4k3/7p/8/8/8/8/P7/4K3 w - - 0 1', history: [], kings: ['Frost:Freeze', 'Stratus:Flight'], hands: [[], []], stratum: 'powers-only' },
    { id: 'second', fen: '4k3/7p/8/8/8/8/P7/4K3 w - - 0 1', history: ['a2-a3'], kings: ['Frost:Freeze', 'Stratus:Flight'], hands: [[], []], stratum: 'powers-only' },
    { id: 'hand', fen: '4k3/5p2/8/8/8/8/2P5/4K3 w - - 0 1', history: [], kings: ['Spirit:Mercy', 'Shadow:Darkness'],
      hands: [['Freeze', 'Burn', 'Control', 'Vault'], ['Freeze', 'Burn', 'Control', 'Vault']], stratum: 'combined' },
    { id: 'unsupported', fen: '4k3/5p2/8/8/8/8/2P5/C3K3 w - - 0 1', history: [], kings: ['Spirit:Mercy', 'Shadow:Darkness'],
      hands: [['Freeze', 'Burn', 'Control', 'Vault'], ['Freeze', 'Burn', 'Control', 'Vault']], stratum: 'combined' },
  ],
};

it('grades and checks an Ogre with the registered weights while older weights are loaded', async () => {
  const { captureEvalState, setEvalParams } = await import('../../ai/eval');
  const { N_WEIGHTS_BOARD, loadNet, netHasOgre } = await import('../../ai/nnue/net');
  const saved = captureEvalState();
  const fixture = { ...bank, positions: [bank.positions[0], { ...bank.positions[3], fen: '4k3/5p2/8/8/8/8/2P5/O3K3 w - - 0 1' }] };
  const search = { depth: 1, openingRandomPlies: 0, maxPlies: 300 };
  try {
    loadNet(Buffer.alloc(2 * N_WEIGHTS_BOARD).toString('base64'), 'residual');
    const readings = producePositionReadings(fixture, search);
    expect(netHasOgre()).toBe(false);
    const [, residual] = pairPositionReadings(fixture, readings, search)[1];
    expect(residual).toMatchObject({ effective: 'residual', fallbackLeaves: 0 });
    expect(netHasOgre()).toBe(false);
  } finally {
    setEvalParams(saved);
  }
});

it('produces paired readings through the CLI with legal LAN, history, leaf fallback and incomplete budgets', () => {
  const file = join(dir, 'bank.json'), out = join(dir, 'pairs.json'), capped = join(dir, 'pairs-capped.json');
  writeFileSync(file, JSON.stringify(bank));
  const result = cli(['positions', '--bank', file, '--out', out, '--depth', '1']);
  expect(result.status, result.stderr || result.stdout).toBe(3);
  const rows = JSON.parse(readFileSync(out, 'utf8'));
  const search = { depth: 1, openingRandomPlies: 0, maxPlies: 300 };
  const pairs = pairPositionReadings(bank, rows, search);
  expect(pairs).toHaveLength(4);
  expect(pairs[1][0].repetitionKeys).toHaveLength(2);
  expect(pairs[3][1]).toMatchObject({ requested: 'residual', effective: 'linear' });
  expect(pairs[3][1].fallbackLeaves).toBeGreaterThan(0);
  expect(pairs[3][1].effectiveDigest).toBe(pairs[3][0].effectiveDigest);
  expect(agreement(pairs).fallbacks).toBe(1);
  const constant = pairs.map(([a, b]) => [{ ...a, whiteCp: 42 }, { ...b, whiteCp: 42 }] as typeof pairs[number]);
  expect(agreement(constant).pearson).toBeNaN();
  const moved = rows.map((r: typeof rows[number]) => r.id === 'first' && r.requested === 'linear'
    ? { ...r, stateDigest: pairs[1][0].stateDigest } : r);
  expect(moved.map((r: typeof rows[number]) => r.whiteCp)).toEqual(rows.map((r: typeof rows[number]) => r.whiteCp));
  expect(() => pairPositionReadings(bank, moved, search)).toThrow(/Foreign position/);
  const cappedRun = cli(['positions', '--bank', file, '--out', capped, '--depth', '1', '--nodes', '1']);
  expect(cappedRun.status, cappedRun.stderr || cappedRun.stdout).toBe(3);
  expect(JSON.parse(readFileSync(capped, 'utf8')).every((r: { nodes: number; incomplete: boolean }) => r.nodes <= 1 && r.incomplete)).toBe(true);
}, 20000);

it.runIf(!!external)('runs the four frozen pilot positions through the real CLI as inconclusive evidence', () => {
  const file = join(external!, 'campaigns/t1-02-position-bank.json'), out = join(dir, 'frozen-pairs.json');
  const result = cli(['positions', '--bank', file, '--out', out]);
  expect(result.status, result.stderr || result.stdout).toBe(3);
  const rows = JSON.parse(readFileSync(out, 'utf8'));
  expect(rows).toHaveLength(8);
  expect(rows.every((r: { nodes: number; incomplete: boolean }) => !r.incomplete && r.nodes > 0)).toBe(true);
}, 20000);

it('fits only same-start mirror comparisons and reports unsupported intervals', () => {
  const m = staged('T1-03');
  const plan = { manifestDigest: 'fixture', minBlocks: { mirrorWhiteScore: 2, drawDifference: 2, comeback: 2 }, jointPower: 0.8,
    execution: { scheduleDigest: 'fixture', shardDigests: [], throughput: { file: 'test', sha256: 'test' } } };
  const fact = (arm: string, block: number, result: number): GameFact => ({
    arm, block, result, score: result, stratum: 'cards-only', capped: false, exposed: 1, comeback: Number(result === 1),
  });
  const rows = Array.from({ length: 40 }, (_, block) => [
    fact('four-mirror', block, block % 4 === 0 ? 0.5 : 1),
    fact('four-mirror', block, block % 3 === 0 ? 1 : 0),
    fact('empty-mirror', block, block % 2 === 0 ? 0.5 : 1),
    fact('empty-mirror', block, block % 6 === 0 ? 0 : 0.5),
  ]).flat();
  rows.push(fact('empty-mirror', 99, 0));
  const report = registeredStats(m, plan, rows, [], 500);
  expect(report.metrics.drawDifference).toMatchObject({ independentBlocks: 40, denominator: 160 });
  expect(report.metrics.drawDifference.estimate).toBeCloseTo(-0.5375);
  expect(checkInterval(0.7, 0.8, 0.48, 0.52)).toBe(1);
  expect(checkInterval(0.47, 0.51, 0.48, 0.52)).toBe(3);
});
