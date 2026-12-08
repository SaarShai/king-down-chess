/**
 * Skill ladder of the Play page's Bot Brain levels (Friendly < Focused < Fierce) in the four product modes, with
 * the perception mistake shape (docs/specs/perception-skill-dial/spec.md).
 *
 *   npx tsx tools/skill-ladder.ts --out <dir> [--pairs 4] [--modes pieces,powers,cards,both] [--seed 9100]
 *     [--nodes 5000] [--grade-nodes 400] [--max-plies 160] [--workers 2]
 *   npx tsx tools/skill-ladder.ts --report <dir>
 *
 * Each block is one product start (army, kings, shared hand) drawn with the Play page's own config. Each block plays
 * the two adjacent pairings (Friendly-Focused, Focused-Fierce) with both colour orders. The chooser is the product
 * policy (`chooseBot`, browser evaluator); the grader is the independent turn grader (`gradeReplay`).
 * Every game checks its identity: the rules equal the Play page's rules for its mode (and hold every
 * `POWERS_BALANCED` reading when the mode has powers or cards), and each decision ran on the browser evaluator.
 * A game stops at checkmate or another rules end, at a resign (1,000 cp for 6 plies, the lab's throughput end) or at
 * the ply cap. Intervals are 95% block-bootstrap intervals (`pairedIntervals`, Bonferroni over the family).
 */
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Game } from '../src/game';
import { PRODUCT_EVALUATORS, evaluatorName, setEvaluator } from '../src/ai/eval';
import { FEEL_PROFILES } from '../src/ai/feel';
import { moveMotif } from '../src/ai/perception';
import type { SkillName } from '../src/ai/skill';
import { gameConfig, type GameMode } from '../src/rules/game-config';
import { POWERS_BALANCED, type Rules } from '../src/rules/rules';
import { mulberry32 } from '../src/sim/rng';
import { digest, sourceId } from '../src/sim/identity';
import { CHOOSER, GRADER, chooseBot, gradeDecision, rareEvents, type DecisionGrade } from '../src/sim/study-decision';
import { pairedIntervals, wilson, type Rate } from '../src/sim/feel-study-report';

const PLAY = gameConfig('play');
const MODES: readonly GameMode[] = ['pieces', 'powers', 'cards', 'both'];
const PAIRINGS = [['beginner', 'casual'], ['casual', 'club']] as const;
const TIERS: readonly SkillName[] = ['beginner', 'casual', 'club'];
const EVALUATOR = PRODUCT_EVALUATORS.browser;

interface Options { limit?: number; pairs: number; modes: GameMode[]; seed: number; nodes?: number; thinkMs?: number; gradeNodes: number; maxPlies: number }
interface Job { gameId: number; mode: GameMode; block: number; pairing: number; white: SkillName; black: SkillName; army: string; rules: Partial<Rules> }
interface Ply {
  tier: SkillName; by: 0 | 1; lan: string; principal: string | null; reason: string; evaluator: string;
  principalMotif: string | null; hidden: number; traps: number; trapPlayed: boolean; chooserLoss: number | null;
  lossCp: number | null; spend: string | null; graded: boolean; complete: boolean | null; rare: Record<string, number>;
}
interface Out extends Job { result: number; end: string; plies: number; rulesDigest: string; productRules: boolean; moves: Ply[] }

export function jobs(o: Options): Job[] {
  const out: Job[] = [];
  let gameId = 0;
  for (const mode of o.modes) for (let block = 0; block < o.pairs; block++) {
    const rng = mulberry32((o.seed + MODES.indexOf(mode) * 104729 + block * 7919) >>> 0);
    const army = PLAY.drawArmy(rng);
    const choices = PLAY.kingChoices(mode);
    const pickKing = () => choices.length ? choices[Math.floor(rng() * choices.length)] : null;
    const kings: Rules['kings'] = [pickKing(), pickKing()];
    const hand = PLAY.hasCards(mode) ? PLAY.dealHand(PLAY.canon.fairBand, { kings }, rng) : [];
    const rules = PLAY.rules(mode, kings, [hand, hand]);
    PAIRINGS.forEach(([lo, hi], pairing) => {
      for (const swap of [false, true]) out.push({ gameId: gameId++, mode, block, pairing, white: swap ? hi : lo, black: swap ? lo : hi, army, rules });
    });
  }
  return o.limit ? out.slice(0, o.limit) : out;
}

/** The rules of the game equal the Play page's rules for its mode; a mode with powers or cards holds POWERS_BALANCED. */
function productRules(game: Game, job: Job): boolean {
  const want = new Game(job.army, PLAY.rules(job.mode, job.rules.kings!, job.rules.hands!)).rules;
  if (digest(game.rules) !== digest(want)) return false;
  if (job.mode === 'pieces') return true;
  return Object.entries(POWERS_BALANCED).every(([k, v]) => digest([game.rules[k as keyof Rules]]) === digest([v]));
}

export function play(o: Options, job: Job): Out {
  const game = new Game(job.army, job.rules);
  const ok = productRules(game, job);
  const moves: Omit<Ply, 'lossCp' | 'spend' | 'rare' | 'graded' | 'complete'>[] = [];
  let streak = 0, sign = 0, result = 0.5, end = 'plyCap';
  while (game.status === 'playing' && moves.length < o.maxPlies) {
    const side = game.pos.turn, tier = side === 0 ? job.white : job.black;
    const { move, ...c } = chooseBot(game, tier, o.thinkMs ? { thinkMs: o.thinkMs } : { nodes: o.nodes ?? 5000 }, ['skill-ladder', o.seed, job.mode, job.block, job.pairing, side ^ (job.gameId & 1)], 'browser');
    const principal = c.principal ? game.legal.find(m => game.context.toLan(game.pos, m) === c.principal) : undefined;
    const p = c.perception;
    const lan = game.context.toLan(game.pos, move);
    const rowAt = c.rows.findIndex(r => r.lan === lan);
    moves.push({
      tier, by: side, lan, principal: c.principal, reason: c.reason, evaluator: c.effectiveEvaluator,
      principalMotif: principal ? moveMotif(game.pos, principal, !!principal.power) ?? null : null,
      hidden: p?.filter(x => x.hidden).length ?? 0, traps: p?.filter(x => x.trap).length ?? 0,
      trapPlayed: !!(p && rowAt >= 0 && p[rowAt]?.trap),
      chooserLoss: lan === c.principal ? 0 : rowAt >= 0 && c.principalScore !== null ? c.principalScore - c.rows[rowAt].score : null,
    });
    game.play(move);
    if (game.status !== 'playing') break;
    const cp = (c.score ?? 0) * (side === 0 ? 1 : -1), next = cp >= 1000 ? 1 : cp <= -1000 ? -1 : 0;
    streak = next && next === sign ? streak + 1 : Math.abs(next);
    sign = next;
    if (streak >= 6) { result = sign > 0 ? 1 : 0; end = 'adjudicatedResign'; break; }
  }
  if (game.status !== 'playing') { end = game.status; result = game.status === 'checkmate' ? (game.pos.turn === 0 ? 0 : 1) : 0.5; }
  // Grade each decision that spends a card or a power, or passes: only these can burn or waste a resource.
  const replay = new Game(job.army, job.rules), grades: (DecisionGrade | null)[] = [];
  for (const { lan } of game.history) {
    const legal = replay.legal.filter(m => replay.context.toLan(replay.pos, m) === lan);
    if (legal.length !== 1) throw new Error('The recorded decision cannot replay');
    grades.push(legal[0].power || legal[0].pass ? gradeDecision(replay, legal[0], o.gradeNodes) : null);
    replay.play(legal[0]);
  }
  return { ...job, result, end, plies: moves.length, rulesDigest: digest(game.rules), productRules: ok,
    moves: moves.map((m, i) => ({ ...m, lossCp: grades[i]?.lossCp ?? null, spend: grades[i]?.spend?.kind ?? null, graded: !!grades[i],
      complete: grades[i]?.complete ?? null,
      rare: grades[i] ? Object.fromEntries(rareEvents.map(k => [k, grades[i]!.rare[k].events])) : {} })) };
}

const fmt = (x: number) => Math.round(x * 1000) / 1000;
const ci = (iv: number[] | null) => iv ? `[${fmt(iv[0])}, ${fmt(iv[1])}]` : 'n/a';

export function report(games: Out[], o: Options) {
  const issues: string[] = [];
  if (games.some(g => !g.productRules)) issues.push('A game does not use the Play page rules of its mode');
  const evals = new Map<string, number>();
  for (const g of games) for (const m of g.moves) evals.set(m.evaluator, (evals.get(m.evaluator) ?? 0) + 1);
  const ladder = o.modes.map(mode => {
    const rows = games.filter(g => g.mode === mode);
    const blocks = [...new Set(rows.map(g => g.block))].map(b => PAIRINGS.map((_, pairing) => {
      const gs = rows.filter(g => g.block === b && g.pairing === pairing);
      // Score of the higher level: 1 for its win, 0.5 for a draw or a capped game.
      return { hits: gs.reduce((s, g) => s + (g.white === PAIRINGS[pairing][1] ? g.result : 1 - g.result), 0), total: gs.length } as Rate;
    }).concat([{ hits: 0.5, total: 1 }]));
    const iv = pairedIntervals(blocks, [[0, 2], [1, 2]]).intervals;
    return { mode, games: rows.length, ends: Object.fromEntries([...new Set(rows.map(g => g.end))].map(e => [e, rows.filter(g => g.end === e).length])),
      pairs: PAIRINGS.map(([lo, hi], i) => {
        const gs = rows.filter(g => g.pairing === i), pts = gs.reduce((s, g) => s + (g.white === hi ? g.result : 1 - g.result), 0);
        return { lo, hi, games: gs.length, score: gs.length ? pts / gs.length : null, scoreMinusHalf: iv[i], clearsZero: !!iv[i] && iv[i]![0] > 0 };
      }) };
  });
  const decisions = games.flatMap(g => g.moves.map(m => ({ ...m, block: `${g.mode}/${g.block}` })));
  const tiers = TIERS.map(tier => {
    const ms = decisions.filter(m => m.tier === tier), loss = ms.flatMap(m => m.lossCp == null ? [] : [Math.min(1000, m.lossCp)]);
    const miss = (motif: boolean) => ms.filter(m => m.principal && (m.principalMotif !== null) === motif);
    const rate = (xs: typeof ms): Rate => ({ hits: xs.filter(m => m.lan !== m.principal).length, total: xs.length });
    const motifRows = miss(true), plainRows = miss(false);
    const blockIds = [...new Set(ms.map(m => m.block))];
    const gap = pairedIntervals(blockIds.map(b => [rate(motifRows.filter(m => m.block === b)), rate(plainRows.filter(m => m.block === b))]), [[0, 1]]).intervals[0];
    const m = rate(motifRows), p = rate(plainRows);
    return { tier, decisions: ms.length, acpl: loss.length ? loss.reduce((a, b) => a + b, 0) / loss.length : null,
      motifMiss: { ...m, rate: m.total ? m.hits / m.total : null, wilson: wilson(m.hits, m.total) },
      plainMiss: { ...p, rate: p.total ? p.hits / p.total : null, wilson: wilson(p.hits, p.total) },
      missGap: gap, missGapClearsZero: !!gap && gap[0] > 0,
      blindSpotChoices: ms.filter(x => x.reason === 'blindSpot').length, trapsPlayed: ms.filter(x => x.trapPlayed).length,
      reasons: Object.fromEntries([...new Set(ms.map(x => x.reason))].map(r => [r, ms.filter(x => x.reason === r).length])),
      cardPlays: ms.filter(x => x.spend === 'card').length, powerPlays: ms.filter(x => x.spend === 'power').length,
      graded: ms.filter(x => x.graded).length, gradedIncomplete: ms.filter(x => x.graded && x.complete === false).length,
      rare: Object.fromEntries(rareEvents.map(k => [k, ms.reduce((s, x) => s + (x.rare[k] ?? 0), 0)])) };
  });
  const burns = tiers.reduce((s, t) => s + t.rare.burns, 0);
  // A burn that the chooser makes: a card play that is not the search's best and loses more than the card margin
  // (10 cp) by the chooser's own exact scores, or one with no exact score. The grader's burns of the best move are a
  // search-versus-grader gap that exists with or without perception (compare the control arm).
  const chooserBurns = decisions.filter(m => m.spend === 'card' && m.lan !== m.principal && (m.chooserLoss === null || m.chooserLoss > FEEL_PROFILES[m.tier].cardMargin));
  const graderBurnsOfBest = decisions.filter(m => m.spend === 'card' && m.lan === m.principal && m.rare.burns).length;
  const cardDecisions = decisions.filter(m => m.spend === 'card' && m.complete).length;
  const monotonic = ladder.every(l => l.pairs.every(p => p.clearsZero));
  return { schema: 'king-down/skill-ladder/1', chooser: CHOOSER, grader: GRADER, source: sourceId(), evaluator: EVALUATOR,
    evaluatorsSeen: Object.fromEntries(evals), options: o, games: games.length, ladder, tiers,
    cardBurns: { chooserBurns: chooserBurns.length, cardPlays: decisions.filter(m => m.spend === 'card').length,
      chooserUpper95: decisions.some(m => m.spend === 'card') ? 1 - Math.pow(0.05, 1 / decisions.filter(m => m.spend === 'card').length) : null,
      graderFlagged: burns, graderFlaggedOfBest: graderBurnsOfBest, gradedCompleteCardPlays: cardDecisions },
    monotonic, issues, text: ladder.map(l => `${l.mode}: ` + l.pairs.map(p => `${p.hi}>${p.lo} score ${p.score === null ? 'n/a' : fmt(p.score)} (score-0.5 ${ci(p.scoreMinusHalf)}, clears zero: ${p.clearsZero ? 'yes' : 'no'})`).join('; ')) };
}

function readOut(dir: string, identity: string): Out[] {
  const out: Out[] = [];
  for (const f of ['shard-0', 'shard-1', 'shard-2', 'shard-3', 'shard-4', 'shard-5', 'shard-6', 'shard-7', 'shard-8', 'shard-9', 'shard-10', 'shard-11', 'shard-12', 'shard-13', 'shard-14', 'shard-15']) {
    const p = resolve(dir, f + '.jsonl');
    if (!existsSync(p)) continue;
    for (const line of readFileSync(p, 'utf8').split('\n')) if (line) {
      const row = JSON.parse(line) as { identity: string; game: Out };
      if (row.identity !== identity) throw new Error('A shard holds a game of another plan');
      out.push(row.game);
    }
  }
  return out.sort((a, b) => a.gameId - b.gameId);
}

async function main() {
  const argv = process.argv.slice(2), arg = (f: string) => argv.includes(f) ? argv[argv.indexOf(f) + 1] : undefined;
  const num = (f: string, d: number) => Number(arg(f) ?? d);
  const dir = resolve((arg('--report') ?? arg('--out') ?? '').split(',')[0]);
  if (!arg('--report') && !arg('--out')) throw new Error('Set --out or --report');
  setEvaluator(EVALUATOR);
  if (evaluatorName() !== EVALUATOR) throw new Error('The product evaluator is not set');
  if (arg('--report')) {
    // One report over several run folders of one design (for example, one folder for each mode).
    const dirs = arg('--report')!.split(',').map(d => resolve(d)), games: Out[] = [];
    let options: Options | undefined;
    for (const d of dirs) {
      const plan = JSON.parse(readFileSync(resolve(d, 'plan.json'), 'utf8'));
      const { modes, ...rest } = plan.options as Options;
      if (options && digest({ ...options, modes: [] }) !== digest({ ...rest, modes: [] })) throw new Error('The run folders differ in design');
      options = { ...rest, modes: [...(options?.modes ?? []), ...modes] };
      if (plan.chooser !== CHOOSER) throw new Error('A run folder has another chooser');
      games.push(...readOut(d, plan.identity));
    }
    const r = report(games, options!);
    writeFileSync(resolve(dir, 'summary.json'), JSON.stringify(r, null, 2) + '\n');
    console.log(JSON.stringify(r));
    return;
  }
  const options: Options = { ...(arg('--limit') ? { limit: num('--limit', 1) } : {}), pairs: num('--pairs', 4), modes: (arg('--modes') ?? MODES.join(',')).split(',') as GameMode[], seed: num('--seed', 9100),
    ...(arg('--think-ms') ? { thinkMs: num('--think-ms', 2500) } : { nodes: num('--nodes', 5000) }), gradeNodes: num('--grade-nodes', 400), maxPlies: num('--max-plies', 160) };
  if (options.modes.some(m => !MODES.includes(m)) || !(options.pairs > 0)) throw new Error('Invalid ladder options');
  const workers = num('--workers', 2);
  const registration = { options, workers, chooser: CHOOSER, source: sourceId(), profiles: FEEL_PROFILES, evaluator: EVALUATOR, schedule: jobs(options).map(j => digest(j)) };
  const plan = { ...registration, identity: digest(registration) };
  const shard = arg('--shard');
  if (shard !== undefined) {
    const index = Number(shard), file = resolve(dir, `shard-${index}.jsonl`);
    const done = new Set(existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => (JSON.parse(l) as { game: Out }).game.gameId) : []);
    for (const job of jobs(options)) if (job.gameId % workers === index && !done.has(job.gameId)) {
      appendFileSync(file, JSON.stringify({ identity: plan.identity, game: play(options, job) }) + '\n');
    }
    return;
  }
  mkdirSync(dir, { recursive: true });
  const planFile = resolve(dir, 'plan.json');
  if (existsSync(planFile)) { if (JSON.parse(readFileSync(planFile, 'utf8')).identity !== plan.identity) throw new Error('The plan changed'); }
  else writeFileSync(planFile, JSON.stringify(plan));
  if (argv.includes('--dry-run')) { console.log(JSON.stringify({ identity: plan.identity, games: jobs(options).length, evaluator: evaluatorName(), source: plan.source })); return; }
  await Promise.all(Array.from({ length: workers }, (_, index) => new Promise<void>((done, fail) => {
    const child = spawn(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url), ...argv, '--shard', String(index)], { stdio: 'inherit' });
    child.on('error', fail);
    child.on('exit', code => code === 0 ? done() : fail(new Error(`shard ${index} stopped with code ${code}`)));
  })));
  const r = report(readOut(dir, plan.identity), options);
  writeFileSync(resolve(dir, 'summary.json'), JSON.stringify(r, null, 2) + '\n');
  console.log(JSON.stringify(r));
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main().catch(error => { console.error((error as Error).message); process.exitCode = 2; });
}
