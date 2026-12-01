/** Play and grade the web Bot on paired held-out starts. Use --out or --report. */
import { digest } from '../src/sim/identity';
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Cutoff } from '../src/sim/game';
import type { EndProfile } from '../src/sim/spec';
import { Game } from '../src/game';
import { GameRules } from '../src/game-rules';
import { DEAL_CARDS } from '../src/gauntlet/cards';
import { POWERS_BALANCED, type CardName } from '../src/rules/rules';
import { drawProductBackRank, toFen } from '../src/rules/setup';
import { mulberry32 } from '../src/sim/rng';
import type { SkillName } from '../src/ai/skill';
import { CHOOSER, GRADER, chooseBot, gradeDecision, rareEvents, type DecisionGrade } from '../src/sim/study-decision';
import { studyHost } from '../src/sim/study-host';

export const FAIR_CARDS = DEAL_CARDS;
const TIERS = ['beginner', 'casual', 'club', 'strong'] as const;
const PAIRINGS = [[TIERS[0], TIERS[1]], [TIERS[1], TIERS[2]], [TIERS[2], TIERS[3]]] as const;
export interface BotOptions {
  games: number; seed: number; cards: number; maxPlies: number; nodes: number; gradeNodes: number;
  endProfile?: EndProfile; holdoutSeed?: number; continuationKey?: string;
}
interface Job {
  gameId: number; pairId: number; white: SkillName; black: SkillName; seed: number; army: string; hand: CardName[];
}
interface Ply {
  tier: SkillName; by: 0 | 1; lan: string;
  chooser: Omit<ReturnType<typeof chooseBot>, 'move'>; grade: DecisionGrade;
}
interface GameOut extends Job {
  endProfile: EndProfile; cutoff: Cutoff | null; continuationKey: string | null;
  startFen: string; startDigest: string; result: number; reason: string; rulesStatus: string; moves: Ply[];
}

function validate(a: BotOptions) {
  const whole = (n: number) => Number.isSafeInteger(n) && n >= 0;
  if (![a.games, a.nodes, a.gradeNodes].every(n => whole(n) && n > 0)
      || !whole(a.seed) || !whole(a.cards) || a.cards > 8 || !whole(a.maxPlies)
      || (a.holdoutSeed !== undefined && (!whole(a.holdoutSeed) || a.holdoutSeed === a.seed))
      || (a.continuationKey !== undefined && !a.continuationKey.trim())
      || (a.endProfile !== undefined && !['throughput', 'natural'].includes(a.endProfile))) throw new Error('Invalid Bot study options');
}
function jobs(a: BotOptions): Job[] {
  const context = new GameRules(POWERS_BALANCED);
  return Array.from({ length: a.games }, (_, gameId) => {
    const pairId = gameId >> 1, [lo, hi] = PAIRINGS[pairId % PAIRINGS.length];
    const seed = ((a.holdoutSeed ?? a.seed) + pairId * 7919) >>> 0;
    const deck = [...FAIR_CARDS], rng = mulberry32(seed ^ 0x5bd1e995);
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    const swap = gameId % 2 === 1, rank = drawProductBackRank(mulberry32(seed), undefined, context.rules);
    return { gameId, pairId, white: swap ? hi : lo, black: swap ? lo : hi, seed,
      army: swap ? [...rank].reverse().join('') : rank, hand: deck.slice(0, a.cards) };
  });
}

export function playBotGame(a: BotOptions, job: Job, startFen?: string, resignCp = 1000, resignPlies = 6): GameOut {
  const game = new Game(job.army, { ...POWERS_BALANCED, hands: [job.hand, job.hand], kings: [null, null] });
  if (startFen) game.load(game.context.fromFen(startFen));
  const fen = toFen(game.pos), startDigest = digest([fen, game.rules, job.seed]);
  const rng = [mulberry32(job.seed ^ 0x1234567), mulberry32(job.seed ^ 0x7654321)];
  if (job.gameId % 2) rng.reverse();
  const moves: Ply[] = [];
  const endProfile = a.endProfile ?? 'natural', continuationKey = a.continuationKey ?? null;
  let cutoff: Cutoff | null = null, result = 0.5;
  let streak = 0, sign = 0;
  while (game.status === 'playing' && moves.length < a.maxPlies) {
    const side = game.pos.turn, tier = side === 0 ? job.white : job.black;
    const { move, ...chooser } = chooseBot(game, tier, a.nodes, rng[side]);
    moves.push({ tier, by: side, lan: game.context.toLan(game.pos, move), chooser, grade: gradeDecision(game, move, a.gradeNodes) });
    game.play(move);
    if (game.status !== 'playing') break;
    if (cutoff || (endProfile === 'natural' && !continuationKey)) continue;
    const cp = (chooser.score ?? 0) * (side === 0 ? 1 : -1);
    const next = cp >= resignCp ? 1 : cp <= -resignCp ? -1 : 0;
    streak = next && next === sign ? streak + 1 : Math.abs(next);
    sign = next;
    if (streak >= resignPlies) {
      cutoff = { result: sign > 0 ? 1 : 0, reason: 'adjudicatedResign', ply: moves.length };
      if (endProfile === 'throughput') { result = cutoff.result; break; }
    }
  }
  if (game.status === 'checkmate') result = game.pos.turn === 0 ? 0 : 1;
  const reason = game.status === 'playing' ? (endProfile === 'throughput' && cutoff ? cutoff.reason : 'plyCap') : game.status;
  if (reason === 'plyCap' && !cutoff) cutoff = { reason, result: 0.5, ply: moves.length };
  return { ...job, startFen: fen, startDigest, result, reason, rulesStatus: game.status, moves, endProfile, cutoff, continuationKey };
}

export function report(games: GameOut[], options?: BotOptions) {
  const terminal = ['checkmate', 'stalemate', 'draw50', 'drawMaterial', 'drawRepetition'];
  const resolvedOutcome = (g: GameOut) => terminal.includes(g.rulesStatus) && g.reason === g.rulesStatus;
  const ends = new Map<string, number>();
  for (const game of games) ends.set(game.reason, (ends.get(game.reason) ?? 0) + 1);
  const pairs = PAIRINGS.map(([lo, hi]) => {
    const rows = games.filter(g => [g.white, g.black].includes(lo) && [g.white, g.black].includes(hi));
    const resolved = rows.filter(resolvedOutcome);
    const sum = (gs: GameOut[]) => gs.reduce((total, g) => total + (g.white === hi ? g.result : 1 - g.result), 0);
    const score = (gs: GameOut[]) => gs.length ? sum(gs) / gs.length : null;
    const paired = resolved.filter(g => resolved.some(h => h.pairId === g.pairId && h.white === g.black && h.black === g.white));
    const censored = rows.length - resolved.length;
    return { lo, hi, games: rows.length, resolved: resolved.length, capped: rows.filter(g => g.reason === 'plyCap').length,
      adjudicated: rows.filter(g => g.reason === 'adjudicatedResign').length,
      allScore: score(rows), resolvedScore: score(resolved), resolvedBlocks: paired.length / 2, hiScore: score(paired),
      scoreBounds: rows.length ? [sum(resolved) / rows.length, (sum(resolved) + censored) / rows.length] : null };
  });
  const tiers = TIERS.map(tier => {
    const moves = games.flatMap(g => g.moves.filter(m => m.tier === tier));
    const losses = moves.flatMap(m => m.grade?.lossCp == null ? [] : [Math.min(m.grade.lossCp, 1000)]);
    return { tier, plies: moves.length, completedSearches: moves.filter(m => m.chooser?.depth > 0).length,
      graded: moves.filter(m => m.grade?.complete).length, cpGrades: losses.length,
      acpl: losses.length ? losses.reduce((sum, n) => sum + n, 0) / losses.length : null,
      rare: Object.fromEntries(rareEvents.map(key => [key, moves.reduce((r, m) => ({
        opportunities: r.opportunities + (m.grade?.rare[key].opportunities ?? 0),
        events: r.events + (m.grade?.rare[key].events ?? 0),
      }), { opportunities: 0, events: 0 })])) as DecisionGrade['rare'] };
  });
  const issues: string[] = [];
  if (!options || options.holdoutSeed === undefined || options.endProfile === 'throughput') issues.push('A separate held-out seed and natural end profile are required');
  const expected = options ? jobs(options) : [];
  const seen = new Set(games.map(g => g.gameId));
  if (seen.size !== games.length || expected.length !== games.length || expected.length % 2 !== 0 ||
    expected.some(job => !games.some(g => g.gameId === job.gameId && Object.entries(job).every(([k, v]) => digest([v]) === digest([g[k as keyof Job]]))))) {
    issues.push('The paired game schedule is incomplete');
  }
  if (games.some(g => !resolvedOutcome(g) && (g.rulesStatus !== 'playing' || !['plyCap', 'adjudicatedResign'].includes(g.reason)))) {
    issues.push('A game end does not agree with its rules status');
  }
  for (const p of pairs) {
    if (!p.resolved) issues.push(`${p.lo}/${p.hi} has zero resolved outcomes`);
    else if (!p.resolvedBlocks) issues.push(`${p.lo}/${p.hi} has no complete pair of natural outcomes`);
  }
  for (const t of tiers) {
    if (!t.cpGrades || t.graded !== t.plies || t.completedSearches !== t.plies) issues.push(`${t.tier} has incomplete decision evidence`);
    for (const key of rareEvents) if (!t.rare[key].opportunities) issues.push(`${t.tier} has no ${key} opportunities`);
  }
  const monotonicAcpl = tiers.every((t, i) => t.acpl !== null && (i === 0 || t.acpl < (tiers[i - 1].acpl ?? -Infinity)));
  const pairsUp = pairs.every(p => p.hiScore !== null && p.hiScore >= 0.5);
  // Collection and promotion have separate evidence requirements.
  const code = issues.length ? 3 : !monotonicAcpl || !pairsUp || tiers.some(t => rareEvents.some(k => t.rare[k].events)) ? 1 : 0;
  const summary = { status: issues.length ? 'INCOMPLETE' : 'OBSERVED', chooser: CHOOSER, grading: 'independent', grader: GRADER, profile: options?.endProfile ?? 'natural',
    games: games.length, ends: Object.fromEntries(ends), tiers, pairs, monotonicAcpl, pairsUp, issues };
  return { code, summary };
}

function readShard(dir: string, index: number, options: BotOptions): GameOut[] {
  const file = resolve(dir, `shard-${index}.jsonl`);
  if (!existsSync(file)) return [];
  const identity = digest(options);
  return readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => {
    const row = JSON.parse(line);
    if (row.identity !== identity || !row.game) throw new Error('Foreign Bot study shard');
    return row.game as GameOut;
  });
}
function collect(dir: string, options: BotOptions, workers: number) {
  return Array.from({ length: workers }, (_, i) => readShard(dir, i, options)).flat().sort((a, b) => a.gameId - b.gameId);
}
async function main() {
  const argv = process.argv.slice(2);
  const arg = (flag: string) => argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined;
  const num = (flag: string, fallback: number) => Number(arg(flag) ?? fallback);
  const dir = arg('--report') ?? arg('--out');
  if (!dir) throw new Error('Set --out or --report to a study directory');
  const manifest = resolve(dir, 'plan.json');
  if (arg('--report')) {
    if (!existsSync(manifest)) { console.log(JSON.stringify({ code: 3, issues: ['Missing Bot study plan'] })); process.exitCode = 3; return; }
    const plan = JSON.parse(readFileSync(manifest, 'utf8')) as { options: BotOptions; workers: number };
    validate(plan.options);
    const run = report(collect(dir, plan.options, plan.workers), plan.options);
    console.log(JSON.stringify(run));
    process.exitCode = run.code;
    return;
  }
  const options: BotOptions = { games: num('--games', 20), seed: num('--seed', 4242), cards: num('--cards', 4),
    maxPlies: num('--max-plies', 120), nodes: num('--nodes', 5000), gradeNodes: num('--grade-nodes', 400),
    ...(arg('--holdout-seed') !== undefined && { holdoutSeed: num('--holdout-seed', 0) }),
    continuationKey: arg('--continuation-key'),
    endProfile: (arg('--end-profile') ?? 'natural') as BotOptions['endProfile'] };
  validate(options);
  const workers = num('--workers', 2), machine = arg('--machine') ?? (argv.includes('--m1') ? 'm1' : 'local');
  const host = studyHost(machine, options.games, workers);
  const shard = arg('--shard'), plan = { options, workers, host };
  if (shard !== undefined) {
    const index = Number(shard);
    if (!Number.isSafeInteger(index) || index < 0 || index >= workers || digest(JSON.parse(readFileSync(manifest, 'utf8'))) !== digest(plan)) {
      throw new Error('Unknown Bot study shard');
    }
    const scheduled = jobs(options).filter(j => j.gameId % workers === index);
    const done = new Set(readShard(dir, index, options).map(g => g.gameId));
    const file = resolve(dir, `shard-${index}.jsonl`), identity = digest(options);
    for (const job of scheduled) if (!done.has(job.gameId)) {
      appendFileSync(file, JSON.stringify({ identity, game: playBotGame(options, job) }) + '\n');
    }
    return;
  }
  if (argv.includes('--resume')) {
    if (digest(JSON.parse(readFileSync(manifest, 'utf8'))) !== digest(plan)) throw new Error('The Bot study plan changed');
  } else {
    mkdirSync(dir, { recursive: true });
    writeFileSync(manifest, JSON.stringify(plan), { flag: 'wx' });
  }
  await Promise.all(Array.from({ length: workers }, (_, index) => new Promise<void>((done, fail) => {
    const child = spawn(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url), ...argv, '--shard', String(index)], { stdio: 'inherit' });
    child.on('error', fail);
    child.on('exit', code => code === 0 ? done() : fail(new Error(`Bot study shard ${index} stopped with code ${code}`)));
  })));
  const run = report(collect(dir, options, workers), options);
  writeFileSync(resolve(dir, 'summary.json'), JSON.stringify(run, null, 2) + '\n');
  console.log(JSON.stringify(run));
  process.exitCode = run.code;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main().catch(error => { console.error((error as Error).message); process.exitCode = 2; });
}
