/** Play product Gauntlet starts. Measure direct tiers and full runs separately. */
import { digest } from '../src/sim/identity';
import { spawn } from 'node:child_process';
import { appendFileSync, createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applyDraft, battleOutcome, buildBattleGame, createPracticeRun, draftFor, pickStarter, resolveBattle, runRng,
  startersOf, BATTLES, MAX_HEARTS, type DraftOption, type GauntletRunState,
} from '../src/gauntlet';
import { toFen } from '../src/rules/setup';
import { battleSalt } from '../src/ai/bot-policy';
import { CHOOSER, GRADER, chooseBot, gradeReplay, rareEvents, resourceOpportunities, studyRegistration, type StudyBudget } from '../src/sim/study-decision';
import { addRates, comeback, coverage, lossStats, naturalEnd, pairedIntervals, rate, safetyStats, strictOrder, wilson } from '../src/sim/feel-study-report';
export { wilson } from '../src/sim/feel-study-report';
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
  return { game, rules: game.rules, startFen, encounter, startDigest: digest([startFen, game.rules, encounter]) };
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

type Budget = StudyBudget & { gradeNodes: number; maxPlies: number; scope?: 'direct' };
function playBattle(run: GauntletRunState, budget: Budget) {
  const { game, ...start } = battleStart(run);
  const battle = battleSalt(run.mode, run.seed, run.battleIndex);
  const decisions: { by: 0 | 1; chooser: Omit<ReturnType<typeof chooseBot>, 'move'> }[] = [];
  const ceiling = budget.scope === 'direct' ? 1200 : budget.maxPlies;
  let initialCap: { ply: number; digest: string } | undefined;
  while (game.status === 'playing' && game.history.length < ceiling) {
    const by = game.pos.turn;
    const salt = [JSON.stringify(battle), 'study/gauntlet', by];
    const { move, ...chooser } = chooseBot(game, by === 0 ? 'club' : start.encounter.skill, budget, salt, 'browser',
      by === 1 ? start.encounter.archetype : undefined);
    decisions.push({ by, chooser });
    game.play(move);
    if (game.status === 'playing' && budget.scope === 'direct' && game.history.length === budget.maxPlies) {
      initialCap = { ply: budget.maxPlies, digest: digest(game.history.map(h => h.lan)) };
    }
  }
  const grades = gradeReplay(game, budget.gradeNodes, budget.thinkMs !== undefined);
  return { ...start, tier: run.battleIndex + 1, hearts: run.hearts, result: battleOutcome(game), rulesStatus: game.status,
    reason: game.status === 'playing' ? 'plyCap' : game.status, plies: game.history.length,
    lans: game.history.map(h => h.lan), initialCap, finalFen: toFen(game.pos), decisions: decisions.map((d, i) => ({ ...d, grade: grades[i] })) };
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

export interface Plan extends Budget {
  machine: string; workers: number; perTier: number; survival: number; seed: number; tiers: number[]; policy: Policy;
}
function jobs(plan: Plan) {
  const whole = (n: number) => Number.isSafeInteger(n) && n >= 0;
  if (![plan.perTier, plan.survival, plan.seed, plan.maxPlies, plan.nodes ?? plan.thinkMs ?? 0, plan.gradeNodes].every(whole) ||
      !plan.perTier || !(plan.nodes ?? plan.thinkMs) || !plan.gradeNodes ||
      (plan.nodes !== undefined && plan.thinkMs !== undefined) ||
      (plan.scope !== undefined && (plan.scope !== 'direct' || plan.survival !== 0 || plan.perTier !== 40 ||
        plan.tiers.length !== BATTLES || plan.policy !== 'piece-first' || plan.thinkMs !== 2500 || plan.gradeNodes !== 4096 || plan.maxPlies !== 400)) || !plan.tiers.length || new Set(plan.tiers).size !== plan.tiers.length ||
      (plan.scope === 'direct' && plan.tiers.some((tier, i) => tier !== i + 1)) ||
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

type Direct = ReturnType<typeof playBattle> & Pick<ReturnType<typeof directStart>, 'policy' | 'starter' | 'choices'> & { seed: string };
type GameRow = { identity: string; id: number; direct: Direct } | { identity: string; id: number; survival: ReturnType<typeof playSurvival> };

function playJobs(plan: Plan, worker: number, file: string, identity: string) {
  writeFileSync(file, '', { flag: 'wx' });
  for (const [id, job] of jobs(plan).jobs.entries()) {
    if (id % plan.workers !== worker) continue;
    if (job.tier === null) {
      appendFileSync(file, JSON.stringify({ id, identity, survival: playSurvival(job.seed, plan.policy, plan) }) + '\n');
    } else {
      const start = directStart(job.seed, job.tier, plan.policy);
      const direct = { seed: job.seed, policy: start.policy, starter: start.starter, choices: start.choices, ...playBattle(start.run, plan) };
      appendFileSync(file, JSON.stringify({ id, identity, direct }) + '\n');
    }
  }
}

export function summarize(direct: Direct[], survivalRuns: ReturnType<typeof playSurvival>[], plan: Plan) {
  const issues: string[] = [];
  const natural = (game: Direct) => naturalEnd(game.rulesStatus, game.reason) &&
    (game.rulesStatus === 'checkmate' ? game.result === 'win' || game.result === 'loss' : game.result === 'draw');
  const expected = new Set(Array.from({ length: plan.perTier }, (_, i) =>
    plan.tiers.map(tier => `d-${plan.seed}-${i}/${tier}`)).flat());
  for (const game of direct) {
    if (!expected.delete(`${game.seed}/${game.tier}`)) issues.push('Foreign or duplicate direct start');
    const start = directStart(game.seed, game.tier, plan.policy);
    if (game.startDigest !== start.startDigest || game.policy !== start.policy || game.starter !== start.starter ||
      digest(game.choices) !== digest(start.choices)) issues.push('Direct start does not agree with the product draft');
  }
  if (expected.size) issues.push('The registered direct starts are incomplete');
  const comebackRows = direct.filter(natural).map(g => {
    const winner = g.result === 'draw' ? null : g.result === 'win' ? 0 : 1;
    return { seed: g.seed, tier: g.tier, sides: comeback(g.decisions, winner), consecutive: comeback(g.decisions, winner, 2) };
  });
  const comebackRate = addRates(comebackRows.flatMap(row => row.sides));
  const tiers = plan.tiers.map(tier => {
    const games = direct.filter(g => g.tier === tier), resolved = games.filter(natural);
    const wins = resolved.filter(g => g.result === 'win').length, draws = resolved.filter(g => g.result === 'draw').length;
    const losses = resolved.length - wins - draws, capped = games.length - resolved.length;
    const sides = ([0, 1] as const).map(by => {
      const moves = games.map(g => ({ block: g.seed, moves: g.decisions.filter(d => d.by === by)
        .map(d => ({ ...d, tier: by === 0 ? 'club' as const : g.encounter.skill })) }));
      const decisions = moves.flatMap(g => g.moves);
      const possible = games.map(g => resourceOpportunities(g.rules, by));
      const opportunities = { spend: possible.some(row => row.spend), pass: possible.some(row => row.pass) };
      const rare = safetyStats(moves, opportunities);
      if (!decisions.length || decisions.some(d => !d.grade.complete)) issues.push(`Tier ${tier}, side ${by} has incomplete grades`);
      if (rareEvents.some(k => rare[k].status === 'INCOMPLETE')) issues.push(`Tier ${tier}, side ${by} has a missing safety denominator`);
      return { by, rare, decisions: decisions.length, coverage: coverage(decisions), ...lossStats(decisions),
        structuralEvidence: opportunities.spend && opportunities.pass ? null : [...new Map(games.map(g => {
          const evidence = { hand: g.rules.hands[by], king: g.rules.kings[by], pile: g.rules.piles[by], markFree: g.rules.markFree };
          return [digest(evidence), evidence];
        })).values()],
        comeback: addRates(comebackRows.filter(row => row.tier === tier).map(row => row.sides[by])) };
    });
    if (capped || !resolved.length) issues.push(`Tier ${tier} has incomplete natural outcomes`);
    const reached = survivalRuns.filter(r => r.games.some(g => g.tier === tier)).map(r => r.id);
    const name = (g: Direct) => g.tier === 5 ? g.encounter.bossKing?.power ?? g.encounter.title : g.encounter.title;
    const flavours = [...new Set(games.map(name))].map(title => {
      const rows = games.filter(g => name(g) === title);
      const wins = rows.filter(g => natural(g) && g.result === 'win').length, total = rows.filter(natural).length;
      return { title, starts: rows.length, wins, total, interval: wilson(wins, total),
        coverage: coverage(rows.flatMap(g => g.decisions.filter(d => d.by === 1).map(d => ({ ...d, tier: g.encounter.skill })))),
        opportunities: safetyStats(rows.map(g => ({ block: g.seed, moves: g.decisions.filter(d => d.by === 1) }))) };
    });
    return { tier, starts: games.length, wins, draws, losses, capped, winRate: rate({ hits: wins, total: resolved.length }),
      winRateBounds: games.length ? [wins / games.length, (wins + capped) / games.length] : null,
      winInterval: resolved.length ? wilson(wins, resolved.length) : null,
      meanPlies: games.length ? games.reduce((n, g) => n + g.plies, 0) / games.length : null,
      sides, flavours, reached };
  });
  if (plan.scope !== 'direct' && (survivalRuns.length !== plan.survival || !survivalRuns.length ||
    survivalRuns.some(r => r.status === 'censored'))) issues.push('The full-run survival cohort is incomplete');
  if (plan.scope === 'direct' && survivalRuns.length) issues.push('Direct scope contains survival runs');
  if (plan.scope === 'direct' && !comebackRate.total) issues.push('No exposed comeback sides');
  if (plan.scope === 'direct' && plan.seed === 62417) {
    const expected = [[18, 22], [17, 23], [12, 13, 15], [19, 21], [17, 23]];
    for (const t of tiers) {
      const counts = t.flavours.map(f => f.starts).sort((a, b) => a - b);
      if (digest(counts) !== digest(expected[t.tier - 1])) issues.push(`Tier ${t.tier} has incorrect encounter exposure`);
    }
  }
  const blocks = Array.from({ length: plan.perTier }, (_, i) => {
    const seed = `d-${plan.seed}-${i}`, games = direct.filter(g => g.seed === seed && natural(g));
    return {
      wins: plan.tiers.map(tier => {
        const game = games.find(g => g.tier === tier);
        return { hits: Number(game?.result === 'win'), total: Number(!!game) };
      }),
      losses: plan.tiers.map(tier => lossStats(games.filter(g => g.tier === tier).flatMap(g => g.decisions.filter(d => d.by === 0))).cp),
      comeback: addRates(comebackRows.filter(g => g.seed === seed).flatMap(g => g.sides)),
    };
  });
  const winDifference = pairedIntervals(blocks.map(b => b.wins), plan.tiers.slice(1).map((_, i) => [i, i + 1]));
  const acplDifference = pairedIntervals(blocks.map(b => b.losses), plan.tiers.slice(1).map((_, i) => [i + 1, i]));
  const comebackInterval = pairedIntervals(blocks.map(b => [b.comeback, { hits: 0, total: 1 }]), [[0, 1]]);
  const population = winDifference.intervals.every(i => i !== null && i[0] > 0) &&
    comebackInterval.intervals.every(i => i !== null && i[0] >= 0.15);
  const [one, two, , , five] = tiers;
  const curve = plan.scope === 'direct' && strictOrder(tiers.map(t => t.winRate), -1) && one.wins >= 34 && one.wins <= 38 &&
    two.wins < 35 && five.wins >= 10 && five.wins <= 16;
  const random = direct.flatMap(g => g.decisions.filter(d => d.chooser.random));
  const randomCardBurns = random.filter(d => d.grade.spend?.kind === 'card').length;
  const safety = tiers.some(t => t.sides.some(s => rareEvents.some(k => s.rare[k].events))) || random.length > 0;
  const failed = plan.scope === 'direct' && (!curve || safety || (rate(comebackRate) ?? 0) < 0.15);
  const code = issues.length ? 3 : failed ? 1 : 0;
  return { code, status: code === 3 ? 'INCOMPLETE' : plan.scope === 'direct' ? 'OBSERVED' : 'COLLECTED',
    controls: { draft: 'product', chooser: CHOOSER, grading: 'independent', grader: GRADER, machine: plan.machine, nodes: plan.nodes, thinkMs: plan.thinkMs,
      directStarts: tiers.map(t => t.starts), survival: tiers.map(t => t.reached.length) },
    tiers, issues, curve, randomPicks: random.length, randomCardBurns, comeback: comebackRate, comebackInterval, winDifference, acplDifference, population,
    consecutiveDeficit: addRates(comebackRows.flatMap(row => row.consecutive)) };
}

async function main() {
  const argv = process.argv.slice(2);
  const arg = (flag: string) => argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined;
  const num = (flag: string, fallback: number) => Number(arg(flag) ?? fallback);
  if (argv.includes('--think-ms') && argv.includes('--nodes')) throw new Error('Choose one thinking budget');
  const scope = arg('--scope') as Plan['scope'];
  const plan: Plan = {
    scope, machine: arg('--machine') ?? 'local', workers: num('--workers', 1),
    ...(argv.includes('--think-ms') ? { thinkMs: num('--think-ms', NaN) } : { nodes: num('--nodes', 5000) }), gradeNodes: num('--grade-nodes', 400),
    maxPlies: num('--max-plies', 200), perTier: num('--games-per-tier', 2), survival: num('--survival', scope === 'direct' ? 0 : 1), seed: num('--seed', 1),
    tiers: (arg('--tiers') ?? '1,2,3,4,5').split(',').map(Number), policy: (arg('--policy') ?? 'piece-first') as Policy,
  };
  const schedule = jobs(plan), preflight = { host: schedule.host, count: schedule.count };
  const registration = { plan, preflight, policy: studyRegistration(), actionCeiling: plan.scope === 'direct' ? 1200 : plan.maxPlies,
    schedule: schedule.jobs.map(job => {
      if (job.tier === null) return job;
      const { run: _run, ...start } = directStart(job.seed, job.tier, plan.policy);
      return { ...job, ...start };
    }) };
  const json = arg('--json'), dir = arg('--records') ?? (json ? json + '.records' : undefined);
  const identity = digest(registration), manifest = { ...registration, identity };
  const shard = arg('--child');
  if (shard !== undefined) {
    const index = Number(shard);
    if (!dir || !Number.isInteger(index) || index < 0 || index >= plan.workers ||
        digest(JSON.parse(readFileSync(resolve(dir, 'plan.json'), 'utf8'))) !== digest(manifest)) throw new Error('Unknown Gauntlet study shard');
    playJobs(plan, index, resolve(dir, `shard-${index}.jsonl`), identity);
    return;
  }
  const records = dir ?? resolve('sim/out', `gauntlet-${identity.slice(0, 16)}`);
  mkdirSync(records, { recursive: true });
  writeFileSync(resolve(records, 'plan.json'), JSON.stringify(manifest) + '\n', { flag: 'wx' });
  const runs = await Promise.allSettled(Array.from({ length: plan.workers }, (_, worker) => new Promise<void>((done, fail) => {
    const child = spawn(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url), ...argv,
      ...(dir ? [] : ['--records', records]), '--child', String(worker)], { stdio: 'inherit' });
    child.on('error', fail);
    child.on('close', code => code === 0 ? done() : fail(new Error(`Gauntlet study shard ${worker} stopped with code ${code}`)));
  })));
  const direct: Direct[] = [], survival: ReturnType<typeof playSurvival>[] = [], seen = new Set<number>();
  const issues = runs.flatMap(child => child.status === 'rejected' ? [String(child.reason)] : []);
  for (let worker = 0; worker < plan.workers; worker++) {
    const path = resolve(records, `shard-${worker}.jsonl`);
    if (!existsSync(path)) continue;
    const lines = createInterface({ input: createReadStream(path), crlfDelay: Infinity });
    for await (const line of lines) {
      let row: GameRow;
      try { row = JSON.parse(line) as GameRow; }
      catch { issues.push('Invalid Gauntlet record'); continue; }
      if (!row || typeof row !== 'object') { issues.push('Invalid Gauntlet record'); continue; }
      const expected = schedule.jobs[row.id], game = 'direct' in row ? row.direct : row.survival;
      if (row.identity !== identity || !expected || row.id % plan.workers !== worker || seen.has(row.id) || game?.seed !== expected.seed ||
          ('direct' in row ? row.direct.tier !== expected.tier : expected.tier !== null)) {
        issues.push('Foreign or duplicate Gauntlet record');
        continue;
      }
      seen.add(row.id);
      if ('direct' in row) {
        for (const d of row.direct.decisions) d.grade.alternatives = [];
        direct.push(row.direct);
      } else {
        for (const g of row.survival.games) for (const d of g.decisions) d.grade.alternatives = [];
        survival.push(row.survival);
      }
    }
  }
  if (seen.size !== schedule.jobs.length) issues.push('Missing Gauntlet records');
  const report = { ...summarize(direct, survival, plan), plan, preflight, records };
  if (issues.length) {
    report.issues.push(...issues);
    report.code = 3;
    report.status = 'INCOMPLETE';
  }
  if (json) {
    const payload = plan.scope === 'direct' ? report : { ...report, direct, survivalRuns: survival };
    mkdirSync(dirname(json), { recursive: true });
    writeFileSync(json, JSON.stringify(payload, null, 2) + '\n', { flag: 'wx' });
  }
  console.log(JSON.stringify(report));
  process.exitCode = report.code;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main().catch(error => { console.error((error as Error).message); process.exitCode = 2; });
}
