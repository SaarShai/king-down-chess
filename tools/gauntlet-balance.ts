/** Play product Gauntlet starts. Measure direct tiers and full runs separately. */
import { digest } from '../src/sim/identity';
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applyDraft, battleOutcome, buildBattleGame, createPracticeRun, draftFor, pickStarter, resolveBattle, runRng,
  startersOf, BATTLES, MAX_HEARTS, type DraftOption, type GauntletRunState,
} from '../src/gauntlet';
import { CHOOSER, GRADER, chooseBot, gradeDecision, rareEvents } from '../src/sim/study-decision';
import { studyHost } from '../src/sim/study-host';

const policies = ['card-first', 'piece-first'] as const;
type Policy = typeof policies[number];
type DraftChoice = { tier: number; offers: string[]; selected: string };

function start(seed: string) {
  const run = createPracticeRun(seed);
  const rng = runRng(run.mode, seed, 'study-starter-v1');
  const starter = Math.floor(rng() * startersOf(run).length);
  return { run: pickStarter(run, starter), starter };
}

function draft(run: GauntletRunState, policy: Policy) {
  const offers = draftFor(run);
  if (run.status !== 'drafting' || digest(offers) !== digest(run.pendingDraft)) throw new Error('Product draft does not match the run');
  const kind: DraftOption['kind'] = policy === 'card-first' ? 'card' : 'piece';
  const option = offers.find(o => o.kind === kind) ?? offers[0];
  if (!option) throw new Error('The product draft has no choice');
  return {
    run: applyDraft(run, option.id),
    receipt: { tier: run.battleIndex + 1, offers: offers.map(o => o.id), selected: option.id },
  };
}

function battleStart(run: GauntletRunState) {
  const { game, startFen } = buildBattleGame(run);
  if (startFen !== run.activeStartFen) throw new Error('Product battle starts differ');
  const encounter = run.battles[run.battleIndex];
  return { game, startFen, encounter, startDigest: digest([startFen, game.rules, encounter]) };
}

export function directStart(seed: string, tier: number, policy: Policy) {
  if (!Number.isInteger(tier) || tier < 1 || tier > BATTLES || !policies.includes(policy)) throw new Error('Invalid direct tier or draft policy');
  let { run, starter } = start(seed);
  const choices: DraftChoice[] = [];
  while (run.battleIndex + 1 < tier) {
    const next = draft(resolveBattle(run, 'win'), policy);
    choices.push(next.receipt);
    run = next.run;
  }
  const { game: _game, ...receipt } = battleStart(run);
  return { run, starter, policy, choices, ...receipt };
}

type Budget = { nodes: number; gradeNodes: number; maxPlies: number };
function playBattle(run: GauntletRunState, budget: Budget) {
  const { game, ...start } = battleStart(run);
  const rng = runRng(run.mode, run.seed, 'study-bot-v1', run.battleIndex, run.hearts);
  const decisions: { side: 0 | 1; chooser: Omit<ReturnType<typeof chooseBot>, 'move'>; grade: ReturnType<typeof gradeDecision> }[] = [];
  while (game.status === 'playing' && game.history.length < budget.maxPlies) {
    const side = game.pos.turn;
    const { move, ...chooser } = chooseBot(game, side === 0 ? 'club' : start.encounter.skill, budget.nodes, rng);
    decisions.push({ side, chooser, grade: gradeDecision(game, move, budget.gradeNodes) });
    game.play(move);
  }
  return { ...start, tier: run.battleIndex + 1, hearts: run.hearts, result: battleOutcome(game), rulesStatus: game.status,
    reason: game.status === 'playing' ? 'plyCap' : game.status, plies: game.history.length, lans: game.history.map(h => h.lan), decisions };
}

export function playSurvival(seed: string, policy: Policy, budget: Budget) {
  let { run, starter } = start(seed);
  const choices: DraftChoice[] = [], games: ReturnType<typeof playBattle>[] = [];
  while (run.status === 'playing') {
    const played = playBattle(run, budget);
    games.push(played);
    if (played.result === null) break;
    run = resolveBattle(run, played.result, played.plies);
    if (run.status === 'drafting') {
      const next = draft(run, policy);
      run = next.run;
      choices.push(next.receipt);
    }
  }
  return { id: run.id, seed, policy, starter, status: run.status === 'playing' ? 'censored' : run.status, choices, games };
}

interface Plan extends Budget {
  machine: string; workers: number; perTier: number; survival: number; seed: number; tiers: number[]; policy: Policy;
}
function jobs(plan: Plan) {
  const whole = (n: number) => Number.isSafeInteger(n) && n >= 0;
  if (![plan.perTier, plan.survival, plan.seed, plan.maxPlies, plan.nodes, plan.gradeNodes].every(whole) ||
      !plan.perTier || !plan.nodes || !plan.gradeNodes || !plan.tiers.length || new Set(plan.tiers).size !== plan.tiers.length ||
      !plan.tiers.every(t => Number.isInteger(t) && t >= 1 && t <= BATTLES) || !policies.includes(plan.policy)) {
    throw new Error('Invalid Gauntlet study options');
  }
  const count = plan.perTier * plan.tiers.length + plan.survival * (BATTLES + MAX_HEARTS - 1);
  const host = studyHost(plan.machine, count, plan.workers);
  return { host, count, jobs: [
    ...Array.from({ length: plan.perTier }, (_, i) => plan.tiers.map(tier => ({ tier, seed: `d-${plan.seed}-${i}` }))).flat(),
    ...Array.from({ length: plan.survival }, (_, i) => ({ tier: null, seed: `s-${plan.seed}-${i}` })),
  ] };
}
export const gauntletPreflight = (plan: Plan) => {
  const { host, count } = jobs(plan);
  return { host, count };
};

function playJobs(plan: Plan, worker: number) {
  const schedule = jobs(plan);
  type Direct = ReturnType<typeof playBattle> & Pick<ReturnType<typeof directStart>, 'policy' | 'starter' | 'choices'> & { seed: string };
  const direct: Direct[] = [];
  const survival: ReturnType<typeof playSurvival>[] = [];
  for (const [i, job] of schedule.jobs.entries()) {
    if (i % plan.workers !== worker) continue;
    if (job.tier === null) survival.push(playSurvival(job.seed, plan.policy, plan));
    else {
      const start = directStart(job.seed, job.tier, plan.policy);
      direct.push({ seed: job.seed, policy: start.policy, starter: start.starter, choices: start.choices, ...playBattle(start.run, plan) });
    }
  }
  return { direct, survival };
}

/** Wilson score interval, 95%. */
export function wilson(k: number, n: number, z = 1.96): [number, number] {
  if (!n) return [0, 1];
  const p = k / n, d = 1 + z * z / n, c = (p + z * z / (2 * n)) / d, h = (z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}

function summarize(shards: ReturnType<typeof playJobs>[], plan: Plan) {
  const direct = shards.flatMap(s => s.direct), survivalRuns = shards.flatMap(s => s.survival);
  const issues: string[] = [];
  const tiers = Array.from({ length: BATTLES }, (_, i) => {
    const tier = i + 1, games = direct.filter(g => g.tier === tier);
    const wins = games.filter(g => g.result === 'win').length, draws = games.filter(g => g.result === 'draw').length;
    const losses = games.filter(g => g.result === 'loss').length, capped = games.length - wins - draws - losses;
    const decisions = games.flatMap(g => g.decisions.filter(d => d.side === 1));
    const graded = decisions.filter(d => d.grade.complete).length;
    const rare = Object.fromEntries(rareEvents.map(key => [key, decisions.reduce((a, d) => ({
      opportunities: a.opportunities + d.grade.rare[key].opportunities, events: a.events + d.grade.rare[key].events,
    }), { opportunities: 0, events: 0 })]));
    if (!games.length || !(wins + draws + losses) || capped) issues.push(`Tier ${tier} has incomplete natural outcomes`);
    if (!graded || graded !== decisions.length || decisions.some(d => d.chooser.depth === 0)) issues.push(`Tier ${tier} has incomplete decision grades`);
    for (const key of rareEvents) if (!rare[key].opportunities) issues.push(`Tier ${tier} has no ${key} opportunities`);
    const reached = survivalRuns.filter(r => r.games.some(g => g.tier === tier)).map(r => r.id);
    return { tier, starts: games.length, wins, draws, losses, capped, winRateBounds: games.length ? [wins / games.length, (wins + capped) / games.length] : null,
      winInterval: games.length && !capped ? wilson(wins, games.length, 2.576) : null,
      meanPlies: games.length ? games.reduce((n, g) => n + g.plies, 0) / games.length : null,
      decisions: decisions.length, graded, rare, reached };
  });
  if (survivalRuns.length !== plan.survival || !survivalRuns.length || survivalRuns.some(r => r.status === 'censored')) issues.push('The full-run survival cohort is incomplete');
  return { code: issues.length ? 3 : 0, status: issues.length ? 'INCOMPLETE' : 'COLLECTED',
    controls: { draft: 'product', chooser: CHOOSER, grading: 'independent', grader: GRADER, machine: plan.machine, nodes: plan.nodes,
      directStarts: tiers.map(t => t.starts), survival: tiers.map(t => t.reached.length) },
    tiers, issues, direct, survivalRuns };
}

async function main() {
  const argv = process.argv.slice(2);
  const arg = (flag: string) => argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined;
  const num = (flag: string, fallback: number) => Number(arg(flag) ?? fallback);
  if (argv.includes('--think-ms')) throw new Error('Register a node budget with --nodes');
  const plan: Plan = {
    machine: arg('--machine') ?? 'local', workers: num('--workers', 1), nodes: num('--nodes', 5000), gradeNodes: num('--grade-nodes', 400),
    maxPlies: num('--max-plies', 200), perTier: num('--games-per-tier', 2), survival: num('--survival', 1), seed: num('--seed', 1),
    tiers: (arg('--tiers') ?? '1,2,3,4,5').split(',').map(Number), policy: (arg('--policy') ?? 'piece-first') as Policy,
  };
  const preflight = gauntletPreflight(plan);
  const shard = arg('--child');
  if (shard !== undefined) {
    const index = Number(shard);
    if (!Number.isInteger(index) || index < 0 || index >= plan.workers) throw new Error('Unknown Gauntlet study shard');
    console.log(JSON.stringify(playJobs(plan, index)));
    return;
  }
  const shards = plan.workers === 1 ? [playJobs(plan, 0)] : await Promise.all(
    Array.from({ length: plan.workers }, (_, worker) => new Promise<ReturnType<typeof playJobs>>((done, fail) => {
      const child = spawn(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url), ...argv, '--child', String(worker)], { stdio: ['ignore', 'pipe', 'inherit'] });
      const chunks: Buffer[] = [];
      child.stdout.on('data', (b: Buffer) => chunks.push(b));
      child.on('error', fail);
      child.on('close', code => {
        try {
          if (code) throw new Error(`Gauntlet study shard ${worker} stopped with code ${code}`);
          done(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch (e) { fail(e); }
      });
    })),
  );
  const report = { ...summarize(shards, plan), plan, preflight };
  const json = arg('--json');
  if (json) writeFileSync(json, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  const { direct: _direct, survivalRuns: _survival, ...summary } = report;
  console.log(JSON.stringify(summary));
  process.exitCode = report.code;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main().catch(error => { console.error((error as Error).message); process.exitCode = 2; });
}
