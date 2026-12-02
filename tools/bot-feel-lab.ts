/** Play and grade the web Bot on paired held-out starts. Use --out or --report. */
import { digest } from '../src/sim/identity';
import { spawn } from 'node:child_process';
import { appendFileSync, createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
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
import { CHOOSER, GRADER, chooseBot, gradeReplay, rareEvents, studyRegistration, type DecisionGrade, type StudyBudget, type StudySurface } from '../src/sim/study-decision';
import { addRates, comeback, coverage, lossStats, naturalEnd, pairedIntervals, rate, safetyStats, strictOrder, wilson } from '../src/sim/feel-study-report';
import { studyHost } from '../src/sim/study-host';

export const FAIR_CARDS = DEAL_CARDS;
const TIERS = ['beginner', 'casual', 'club', 'strong'] as const;
const PAIRINGS = [[TIERS[0], TIERS[1]], [TIERS[1], TIERS[2]], [TIERS[2], TIERS[3]]] as const;
const P1_PAIRINGS = [...PAIRINGS, ['strong', 'casual'], ['casual', 'casual']] as const;
const SURFACES = ['browser', 'match'] as const;
export interface BotOptions extends StudyBudget {
  games: number; seed: number; cards: number; maxPlies: number; gradeNodes: number;
  schedule?: 'p1';
  endProfile?: EndProfile; holdoutSeed?: number; continuationKey?: string;
}
interface Job {
  block?: number; surface?: StudySurface; pairing?: number; focal?: 0 | 1;
  gameId: number; pairId: number; white: SkillName; black: SkillName; seed: number; army: string; hand: CardName[];
}
interface Ply {
  tier: SkillName; by: 0 | 1; lan: string;
  chooser: Omit<ReturnType<typeof chooseBot>, 'move'>; grade: DecisionGrade;
}
interface GameOut extends Job {
  endProfile: EndProfile; cutoff: Cutoff | null; continuationKey: string | null;
  rules: Game['rules']; startFen: string; finalFen: string; initialCap?: { ply: number; digest: string }; startDigest: string; result: number; reason: string; rulesStatus: string; moves: Ply[];
}

function validate(a: BotOptions) {
  const whole = (n: number) => Number.isSafeInteger(n) && n >= 0;
  if (![a.games, a.nodes ?? a.thinkMs ?? 0, a.gradeNodes].every(n => whole(n) && n > 0)
      || (a.nodes !== undefined && a.thinkMs !== undefined)
      || (a.schedule !== undefined && (a.schedule !== 'p1' || a.games !== 600 || a.cards !== 4 ||
          a.holdoutSeed === undefined || a.thinkMs !== 2500 || a.gradeNodes !== 4096 || a.maxPlies !== 400 || a.endProfile !== 'natural'))
      || !whole(a.seed) || !whole(a.cards) || a.cards > 8 || !whole(a.maxPlies)
      || (a.holdoutSeed !== undefined && (!whole(a.holdoutSeed) || a.holdoutSeed === a.seed))
      || (a.continuationKey !== undefined && !a.continuationKey.trim())
      || (a.endProfile !== undefined && !['throughput', 'natural'].includes(a.endProfile))) throw new Error('Invalid Bot study options');
}
export function jobs(a: BotOptions): Job[] {
  const context = new GameRules(POWERS_BALANCED);
  function setup(block: number) {
    const seed = ((a.holdoutSeed ?? a.seed) + block * 7919) >>> 0;
    const deck = [...FAIR_CARDS], rng = mulberry32(seed ^ 0x5bd1e995);
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    return { seed, army: drawProductBackRank(mulberry32(seed), undefined, context.rules), hand: deck.slice(0, a.cards) };
  }
  if (a.schedule === 'p1') {
    const starts = Array.from({ length: 30 }, (_, block) => setup(block));
    return starts.flatMap((start, block) => SURFACES.flatMap((surface, surfaceIndex) =>
      P1_PAIRINGS.flatMap(([first, second], pairing) => ([0, 1] as const).map(focal => {
        const pairId = block * 10 + surfaceIndex * 5 + pairing;
        return { ...start, block, pairing, surface, focal, pairId, gameId: 2 * pairId + focal,
          white: focal ? second : first, black: focal ? first : second };
      }))));
  }
  return Array.from({ length: a.games }, (_, gameId) => {
    const pairId = gameId >> 1, [lo, hi] = PAIRINGS[pairId % PAIRINGS.length];
    const { seed, army, hand } = setup(pairId), swap = gameId % 2 === 1;
    return { gameId, pairId, white: swap ? hi : lo, black: swap ? lo : hi, seed,
      army: swap ? [...army].reverse().join('') : army, hand };
  });
}

export function playBotGame(a: BotOptions, job: Job, startFen?: string, resignCp = 1000, resignPlies = 6): GameOut {
  const game = new Game(job.army, { ...POWERS_BALANCED, hands: [job.hand, job.hand], kings: [null, null] });
  if (startFen) game.load(game.context.fromFen(startFen));
  const fen = toFen(game.pos), startDigest = digest([fen, game.rules, job.seed]);
  const moves: Omit<Ply, 'grade'>[] = [];
  const endProfile = a.endProfile ?? 'natural', continuationKey = a.continuationKey ?? null;
  let cutoff: Cutoff | null = null, result = 0.5;
  let initialCap: GameOut['initialCap'];
  let streak = 0, sign = 0;
  while (game.status === 'playing' && moves.length < (a.schedule === 'p1' ? 1200 : a.maxPlies)) {
    const side = game.pos.turn, tier = side === 0 ? job.white : job.black;
    const role = side ^ (job.focal ?? (job.gameId % 2));
    const { move, ...chooser } = chooseBot(game, tier, a, ['study/ladder', job.seed, job.pairing ?? job.pairId, role], job.surface);
    moves.push({ tier, by: side, lan: game.context.toLan(game.pos, move), chooser });
    game.play(move);
    if (game.status !== 'playing') break;
    if (a.schedule === 'p1' && moves.length === a.maxPlies) {
      initialCap = { ply: a.maxPlies, digest: digest(game.history.map(h => h.lan)) };
    }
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
  const grades = gradeReplay(game, a.gradeNodes, a.thinkMs !== undefined);
  return { ...job, rules: game.rules, startFen: fen, finalFen: toFen(game.pos), startDigest, initialCap, result, reason, rulesStatus: game.status,
    moves: moves.map((move, i) => ({ ...move, grade: grades[i] })), endProfile, cutoff, continuationKey };
}

export function report(games: GameOut[], options?: BotOptions) {
  if (options?.schedule === 'p1') return reportP1(games, options);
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

function reportP1(games: GameOut[], options: BotOptions) {
  const issues: string[] = [], expected = jobs(options);
  const byId = new Map(games.map(game => [game.gameId, game]));
  const natural = (g: GameOut) => naturalEnd(g.rulesStatus, g.reason);
  const resolved = games.filter(natural);
  const wins = (g: GameOut, side: 0 | 1) => g.result === (side === 0 ? 1 : 0);
  if (games.length !== expected.length || byId.size !== games.length || expected.some(job => {
    const g = byId.get(job.gameId);
    if (!g) return true;
    const start = new Game(job.army, { ...POWERS_BALANCED, hands: [job.hand, job.hand], kings: [null, null] });
    return !Object.entries(job).every(([k, v]) => digest([v]) === digest([g[k as keyof Job]]))
      || g.startDigest !== digest([toFen(start.pos), start.rules, job.seed]) || digest(g.rules) !== digest(start.rules);
  })) issues.push('The paired game schedule is incomplete');
  if (resolved.length !== games.length || games.some(g => ![0, 0.5, 1].includes(g.result) ||
    (g.reason === 'checkmate') !== (g.result !== 0.5))) issues.push('The natural outcomes are incomplete');
  if (games.some(g => !g.moves.length || g.moves.some(m => !m.grade?.complete))) issues.push('The decision grades are incomplete');

  const bySurface = SURFACES.map(surface => {
    const rows = games.filter(g => g.surface === surface), live = rows.filter(natural);
    const cell = (pairing: number, gs: GameOut[] = live) => gs.filter(g => g.pairing === pairing);
    function focal(gs: GameOut[], pairing: number) {
      const matches = cell(pairing, gs);
      return {
        win: { hits: matches.filter(g => wins(g, g.focal!)).length, total: matches.length },
        draw: matches.filter(g => g.result === 0.5).length,
        ...lossStats(matches.flatMap(g => g.moves.filter(m => m.by === g.focal))),
      };
    }
    const reference = [0, 4, 1, 3];
    // Focused is the first role in pairing 1; Fierce is the second role.
    function referenceArm(gs: GameOut[], arm: number) {
      if (arm !== 2) return focal(gs, reference[arm]);
      return focal(gs.map(g => ({ ...g, focal: g.focal === undefined ? undefined : (g.focal ^ 1) as 0 | 1 })), 1);
    }
    const fixed = TIERS.map((tier, i) => {
      const data = referenceArm(live, i), total = cell(reference[i], rows).length;
      return { tier, ...data, loss: data.win.total - data.win.hits - data.draw, winRate: rate(data.win),
        interval: wilson(data.win.hits, data.win.total),
        winRateBounds: total ? [data.win.hits / total, (data.win.hits + total - data.win.total) / total] : null };
    });
    const adjacent = PAIRINGS.map(([lo, hi], pairing) => {
      const pair = cell(pairing), w = pair.filter(g => wins(g, (g.focal! ^ 1) as 0 | 1)).length;
      const d = pair.filter(g => g.result === 0.5).length;
      const total = cell(pairing, rows).length, points = w + 0.5 * d;
      return { lo, hi, wins: w, draws: d, losses: pair.length - w - d, score: rate({ hits: points, total: pair.length }),
        scoreBounds: total ? [points / total, (points + total - pair.length) / total] : null };
    });
    const blocks = Array.from({ length: 30 }, (_, block) => {
      const gs = live.filter(g => g.block === block);
      return TIERS.map((_, i) => referenceArm(gs, i));
    });
    const winsUp = strictOrder(fixed.map(t => t.winRate), 1);
    const acplDown = strictOrder(fixed.map(t => t.acpl), -1);
    const winDifference = pairedIntervals(blocks.map(block => block.map(t => t.win)), [[1, 0], [2, 1], [3, 2]]);
    const cpDifference = pairedIntervals(blocks.map(block => block.map(t => t.cp)), [[0, 1], [1, 2], [2, 3]]);
    const matchDifference = pairedIntervals(Array.from({ length: 30 }, (_, block) => [
      ...PAIRINGS.map((_, pairing) => {
        const gs = cell(pairing).filter(g => g.block === block);
        return { hits: gs.reduce((sum, g) => sum + (g.focal === 0 ? 1 - g.result : g.result), 0), total: gs.length };
      }), { hits: 0.5, total: 1 },
    ]), [[0, 3], [1, 3], [2, 3]]);
    const tiers = TIERS.map(tier => {
      const moves = rows.map(g => ({ block: g.block!, moves: g.moves.filter(m => m.tier === tier) }));
      const rare = safetyStats(moves);
      if (rareEvents.some(key => rare[key].status === 'INCOMPLETE')) issues.push(`${surface}/${tier} has a missing safety denominator`);
      return { tier, rare, decisionCount: moves.reduce((sum, row) => sum + row.moves.length, 0), coverage: coverage(moves.flatMap(r => r.moves)) };
    });
    return { surface, fixed, adjacent, winsUp, acplDown, winDifference, cpDifference, matchDifference, tiers };
  });
  const comebackRows = resolved.map(g => {
    const winner = g.result === 0.5 ? null : g.result === 1 ? 0 : 1;
    return { block: g.block, white: g.white, black: g.black,
      sides: comeback(g.moves, winner), consecutive: comeback(g.moves, winner, 2) };
  });
  const comebackRate = addRates(comebackRows.flatMap(row => row.sides));
  const comebackInterval = pairedIntervals(Array.from({ length: 30 }, (_, block) => [
    addRates(comebackRows.filter(g => g.block === block).flatMap(g => g.sides)), { hits: 0, total: 1 },
  ]), [[0, 1]]);
  const comebackSlices = TIERS.map(tier => ({ tier, byColour: ([0, 1] as const).map(side =>
    addRates(comebackRows.filter(row => (side === 0 ? row.white : row.black) === tier).map(row => row.sides[side]))) }));
  if (!comebackRate.total) issues.push('No exposed comeback sides');
  const random = games.flatMap(g => g.moves.filter(m => m.chooser.random));
  const randomCardBurns = random.filter(m => m.grade.spend?.kind === 'card').length;
  const safety = bySurface.some(s => s.tiers.some(t => rareEvents.some(k => t.rare[k].events))) || random.length > 0;
  const failed = safety || (rate(comebackRate) ?? 0) < 0.15 || bySurface.some(s =>
    !s.winsUp || !s.acplDown || s.adjacent.some(p => (p.score ?? 0) <= 0.5));
  const code = issues.length ? 3 : failed ? 1 : 0;
  const population = comebackInterval.intervals.every(i => i !== null && i[0] >= 0.15) &&
    bySurface.every(s => [...s.winDifference.intervals, ...s.cpDifference.intervals, ...s.matchDifference.intervals].every(i => i !== null && i[0] > 0));
  return { code, summary: { status: code === 3 ? 'INCOMPLETE' : 'OBSERVED', chooser: CHOOSER, games: games.length,
    surfaces: bySurface, randomPicks: random.length, randomCardBurns, comeback: comebackRate, comebackInterval, comebackSlices,
    consecutiveDeficit: addRates(comebackRows.flatMap(row => row.consecutive)), population, issues } };
}

async function readShard(dir: string, index: number, identity: string, workers: number, limit: number): Promise<{ games: GameOut[]; invalid: boolean }> {
  const file = resolve(dir, `shard-${index}.jsonl`), games: GameOut[] = [];
  if (!existsSync(file)) return { games, invalid: false };
  const lines = createInterface({ input: createReadStream(file), crlfDelay: Infinity });
  const ids = new Set<number>();
  let invalid = false;
  for await (const line of lines) {
    try {
      const { identity: key, game } = JSON.parse(line) as { identity: string; game: GameOut };
      if (key !== identity || !game || !Number.isSafeInteger(game.gameId) || game.gameId < 0 ||
          game.gameId >= limit || game.gameId % workers !== index || ids.has(game.gameId)) {
        invalid = true;
        continue;
      }
      ids.add(game.gameId);
      for (const move of game.moves) move.grade.alternatives = [];
      games.push(game);
    } catch { invalid = true; }
  }
  return { games, invalid };
}

async function collect(dir: string, identity: string, workers: number, options: BotOptions) {
  const rows = await Promise.all(Array.from({ length: workers }, (_, i) => readShard(dir, i, identity, workers, options.games)));
  const run = report(rows.flatMap(row => row.games).sort((a, b) => a.gameId - b.gameId), options);
  if (rows.some(row => row.invalid)) {
    run.code = 3;
    run.summary.status = 'INCOMPLETE';
    run.summary.issues.push('A shard has an invalid or foreign record');
  }
  return run;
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
    const { identity, ...plan } = JSON.parse(readFileSync(manifest, 'utf8')) as { options: BotOptions; workers: number; identity: string };
    validate(plan.options);
    if (identity !== digest(plan)) throw new Error('Invalid Bot study plan digest');
    const run = await collect(dir, identity, plan.workers, plan.options);
    console.log(JSON.stringify(run));
    process.exitCode = run.code;
    return;
  }
  if (argv.includes('--think-ms') && argv.includes('--nodes')) throw new Error('Choose one thinking budget');
  const options: BotOptions = { schedule: arg('--schedule') as BotOptions['schedule'], games: num('--games', 20), seed: num('--seed', 4242), cards: num('--cards', 4),
    maxPlies: num('--max-plies', 120), ...(argv.includes('--think-ms') ? { thinkMs: num('--think-ms', NaN) } : { nodes: num('--nodes', 5000) }), gradeNodes: num('--grade-nodes', 400),
    ...(arg('--holdout-seed') !== undefined && { holdoutSeed: num('--holdout-seed', 0) }),
    continuationKey: arg('--continuation-key'),
    endProfile: (arg('--end-profile') ?? 'natural') as BotOptions['endProfile'] };
  validate(options);
  const workers = num('--workers', 2), machine = arg('--machine') ?? (argv.includes('--m1') ? 'm1' : 'local');
  const host = studyHost(machine, options.games, workers);
  const registration = { options, workers, host, policy: studyRegistration(), rules: new GameRules({ ...POWERS_BALANCED, kings: [null, null] }).rules,
    schedule: jobs(options), roleSalt: 'study/ladder', actionCeiling: options.schedule === 'p1' ? 1200 : options.maxPlies };
  const identity = digest(registration), plan = { ...registration, identity };
  const shard = arg('--shard');
  if (shard !== undefined) {
    const index = Number(shard);
    if (!Number.isSafeInteger(index) || index < 0 || index >= workers || digest(JSON.parse(readFileSync(manifest, 'utf8'))) !== digest(plan)) {
      throw new Error('Unknown Bot study shard');
    }
    const scheduled = jobs(options).filter(j => j.gameId % workers === index);
    const existing = await readShard(dir, index, identity, workers, options.games);
    if (existing.invalid) throw new Error('The Bot study shard has invalid records');
    const done = new Set(existing.games.map(g => g.gameId));
    const file = resolve(dir, `shard-${index}.jsonl`);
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
  const runs = await Promise.allSettled(Array.from({ length: workers }, (_, index) => new Promise<void>((done, fail) => {
    const child = spawn(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url), ...argv, '--shard', String(index)], { stdio: 'inherit' });
    child.on('error', fail);
    child.on('exit', code => code === 0 ? done() : fail(new Error(`Bot study shard ${index} stopped with code ${code}`)));
  })));
  const run = await collect(dir, identity, workers, options);
  for (const child of runs) if (child.status === 'rejected') {
    run.code = 3;
    run.summary.status = 'INCOMPLETE';
    run.summary.issues.push(String(child.reason));
  }
  writeFileSync(resolve(dir, 'summary.json'), JSON.stringify(run, null, 2) + '\n');
  console.log(JSON.stringify(run));
  process.exitCode = run.code;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main().catch(error => { console.error((error as Error).message); process.exitCode = 2; });
}
