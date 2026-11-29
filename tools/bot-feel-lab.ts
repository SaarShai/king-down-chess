/**
 * Bot feel lab: play the four levels against each other with the move choice of src/ai/feel.ts,
 * and on every ply also ask what the old choice (uniform band plus a uniform legal `blunder`,
 * src/ai/skill.ts) would have played on the same position. Card mode: each pair deals both sides
 * the same hand from the 11 fair-band cards, under POWERS_BALANCED and kings with no power.
 *
 *   npx tsx tools/bot-feel-lab.ts --games 20 --workers 2 --out <dir>
 *   npx tsx tools/bot-feel-lab.ts --report <dir>            (read the shards again, print the report)
 *   ... --resume                                             (keep the finished games of an ended run)
 *
 * No clock: each search has a fixed depth (`FeelProfile.labDepth`), so a run replays exactly.
 * Root scores come from a shortlist (the search's best, the best quiet moves and the best card
 * moves by a one-ply screen, and any pass); each shortlist move gets its own full-window search,
 * so every score is exact. This Mac: at most 20 games and 2 workers (AGENTS.md); `--m1` lifts that.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Game } from '../src/game';
import { WHITE, makeMove, type Move, type Position } from '../src/rules/engine';
import { POWERS_BALANCED, RULES, setRules, type CardName, type Rules } from '../src/rules/rules';
import { randomBackRank, toLan } from '../src/rules/setup';
import { positionKey } from '../src/rules/position-key';
import { evaluate } from '../src/ai/eval';
import { resetSearchState, search } from '../src/ai/search';
import { skillPlan, type SkillName } from '../src/ai/skill';
import { FEEL_PROFILES, classifyMoveDrop, feelSelect, type MoveDrop, type ScoredCandidate } from '../src/ai/feel';
import { leadMetrics } from '../src/sim/metrics';
import type { GameRecord } from '../src/sim/game';
import { mulberry32 } from '../src/sim/rng';
import { resultsRoot } from './lib/results-root.mjs';

export const FAIR_CARDS: readonly CardName[] = ['Freeze', 'Strike', 'Flight', 'Sacrifice', 'Salvation', 'Firewall', 'Burn', 'Control', 'Mimic', 'Vault', 'SkyLift'];
const TIERS: SkillName[] = ['beginner', 'casual', 'club', 'strong'];
/** Adjacent levels only: each pair must show the higher level ahead. */
const PAIRINGS: [SkillName, SkillName][] = [['beginner', 'casual'], ['casual', 'club'], ['club', 'strong']];
const BINS = [25, 75, 150, 300] as const;
const BIN_NAMES = ['0-25', '25-75', '75-150', '150-300', '300+'];
/** A loss counts at most this in the mean, so one mate score cannot fill it. */
const LOSS_CAP = 1000;

interface Args { games: number; workers: number; seed: number; quiet: number; cardMoves: number; cards: number; maxPlies: number; powerPlies: number; out: string; m1: boolean; shard?: [number, number]; report?: string }

function parseArgs(argv: string[]): Args {
  const get = (k: string): string | undefined => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : undefined; };
  const num = (k: string, d: number): number => { const v = get(k); return v === undefined ? d : Number(v); };
  const shard = get('shard')?.split('/').map(Number) as [number, number] | undefined;
  const a: Args = {
    games: num('games', 20), workers: num('workers', 2), seed: num('seed', 4242), quiet: num('quiet', 6), cardMoves: num('card-moves', 3),
    cards: num('cards', 6), maxPlies: num('max-plies', 120), powerPlies: num('power-plies', 1),
    out: get('out') ?? `${resultsRoot()}/bot-feel-lab`, m1: argv.includes('--m1'), shard, report: get('report'),
  };
  if (!a.m1 && (a.games > 20 || a.workers > 2)) throw new Error('this Mac runs at most 20 games and 2 workers (AGENTS.md); pass --m1 on the M1');
  if (a.cards > 8) throw new Error('a hand holds at most 8 cards');
  return a;
}

interface Job { gameId: number; pairId: number; white: SkillName; black: SkillName; seed: number; hand: CardName[] }

function jobs(a: Args): Job[] {
  return Array.from({ length: a.games }, (_, gameId) => {
    const pairId = gameId >> 1, [lo, hi] = PAIRINGS[pairId % PAIRINGS.length];
    const seed = (a.seed + pairId * 7919) >>> 0;
    // The pair's hand: the 11 cards in a seeded order, the first `cards` of them; both sides hold it.
    const deck = [...FAIR_CARDS], rng = mulberry32(seed ^ 0x5bd1e995);
    for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
    const swap = (gameId & 1) === 1;
    return { gameId, pairId, white: swap ? hi : lo, black: swap ? lo : hi, seed, hand: deck.slice(0, a.cards) };
  });
}

/** What one ply records. Losses are in cp from the mover's point of view. */
interface PlyOut {
  tier: SkillName; by: 0 | 1; ply: number; legal: number; shortlist: number;
  /** The chosen move's score, white's point of view. */
  cp: number;
  loss: number; drop: MoveDrop; reason: string; card?: string;
  /** The old choice on the same position: its loss and what it would have done. */
  old: { loss: number; burn: boolean; pass: boolean; hang: boolean; random: boolean };
}
interface GameOut { gameId: number; pairId: number; white: SkillName; black: SkillName; hand: CardName[]; result: 1 | 0.5 | 0; reason: string; plies: number; ms: number; moves: PlyOut[] }

const spends = (m: Move): boolean => m.power !== undefined || m.via !== undefined;

function playOne(a: Args, job: Job): GameOut {
  const t0 = performance.now();
  const rules: Partial<Rules> = { ...POWERS_BALANCED, kings: [null, null], hands: [job.hand, job.hand] };
  setRules(rules);
  const army = randomBackRank(mulberry32(job.seed));
  const game = new Game(army, RULES);
  resetSearchState();
  const feelRng = mulberry32(job.seed ^ 0x1234567), oldRng = mulberry32(job.seed ^ 0x7654321);
  const keys: number[] = [], moves: PlyOut[] = [];
  let streak = 0, sign = 0, result: 1 | 0.5 | 0 = 0.5, reason = '';
  while (game.status === 'playing') {
    if (moves.length >= a.maxPlies) { reason = 'plyCap'; break; }
    const pos = game.pos, legal = game.legal, c = pos.turn, ply = moves.length;
    const tier = c === WHITE ? job.white : job.black, p = FEEL_PROFILES[tier];
    keys.push(positionKey(pos));
    const opts = { maxDepth: p.labDepth, powerPlies: a.powerPlies, history: keys };
    const lanOf = (m: Move): string => toLan(pos, m);
    const byLan = new Map(legal.map(m => [lanOf(m), m]));
    const exact = (m: Move): number => search(pos, { ...opts, rootMoves: [m] }).score;

    // Shortlist: the search's best, then by a one-ply static screen the best quiet and card moves.
    const full = search(pos, opts);
    const short = new Map<string, Move>();
    const fullLan = full.move ? lanOf(full.move) : '';
    if (byLan.has(fullLan)) short.set(fullLan, byLan.get(fullLan)!);
    const screen = legal.map(m => { const n: Position = makeMove(pos, m); return { m, s: n.turn === c ? evaluate(n) : -evaluate(n) }; }).sort((x, y) => y.s - x.s);
    let q = 0;
    for (const { m } of screen) if (!spends(m) && !m.pass && q < a.quiet && !short.has(lanOf(m))) { short.set(lanOf(m), m); q++; }
    const groups = new Set<string>();
    for (const { m } of screen) {
      if (!spends(m) || groups.size >= a.cardMoves) continue;
      const g = m.power ?? m.via ?? '';
      if (groups.has(g)) continue; // the best target of each card
      groups.add(g); short.set(lanOf(m), m);
    }
    for (const m of legal) if (m.pass) short.set(lanOf(m), m);
    const cands: ScoredCandidate<Move>[] = [...short.values()].map(m => ({
      move: m, score: exact(m), bound: 'exact', spends: spends(m), pass: !!m.pass, group: m.power ? `card:${m.power}` : undefined,
    }));
    const best = Math.max(...cands.map(x => x.score));
    const choice = feelSelect(cands, p, feelRng, ply);
    const chosen = choice.candidate;

    // The old choice on the same shortlist: a uniform pick within the band, or a uniform legal move.
    const plan = skillPlan(tier, ply);
    const r1 = oldRng(), r2 = oldRng();
    let old: { move: Move; score: number; spends: boolean; pass: boolean }, random = false;
    if (plan.blunder > 0 && r1 < plan.blunder) {
      const m = legal[Math.floor(r2 * legal.length)];
      const hit = cands.find(x => x.move === m);
      old = { move: m, score: hit ? hit.score : exact(m), spends: spends(m), pass: !!m.pass };
      random = true;
    } else {
      const band = cands.filter(x => x.score >= best - (plan.temperature ?? 0));
      const o = band[Math.min(band.length - 1, Math.floor(r2 * band.length))];
      old = { move: o.move, score: o.score, spends: !!o.spends, pass: !!o.pass };
    }
    const oldLoss = best - old.score;
    const oldDrop = classifyMoveDrop(best, old.score, { spends: old.spends, pass: old.pass, cardMargin: p.cardMargin });

    moves.push({
      tier, by: c as 0 | 1, ply, legal: legal.length, shortlist: cands.length,
      cp: c === WHITE ? chosen.score : -chosen.score,
      loss: choice.loss, drop: classifyMoveDrop(best, chosen.score, { spends: chosen.spends, pass: chosen.pass, cardMargin: p.cardMargin }), reason: choice.reason,
      ...(chosen.spends ? { card: chosen.move.power ?? chosen.move.via } : {}),
      old: { loss: oldLoss, burn: oldDrop === 'cardWaste' && old.spends, pass: old.pass && oldLoss > 0, hang: oldDrop === 'mateHang', random },
    });
    game.play(chosen.move);
    // Resign on a lasting verdict: six plies in a row at 1,000 cp or more for one side.
    const w = c === WHITE ? chosen.score : -chosen.score;
    const sg = w >= 1000 ? 1 : w <= -1000 ? -1 : 0;
    streak = sg !== 0 && sg === sign ? streak + 1 : sg ? 1 : 0;
    sign = sg;
    if (streak >= 6) { result = sg > 0 ? 1 : 0; reason = 'adjudicatedResign'; break; }
  }
  if (!reason) {
    reason = game.status;
    if (game.status === 'checkmate') result = game.pos.turn === WHITE ? 0 : 1;
  }
  setRules();
  return { gameId: job.gameId, pairId: job.pairId, white: job.white, black: job.black, hand: job.hand, result, reason, plies: moves.length, ms: Math.round(performance.now() - t0), moves };
}

// ---------------------------------------------------------------------------------------------
// Report

const mean = (xs: number[]): number => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : NaN);
const median = (xs: number[]): number => { const s = [...xs].sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN; };
const binOf = (loss: number): number => { const i = BINS.findIndex(b => loss < b); return i < 0 ? BINS.length : i; };
const f1 = (x: number): string => (Number.isFinite(x) ? x.toFixed(1) : '-');
const f3 = (x: number): string => (Number.isFinite(x) ? x.toFixed(3) : '-');
const pct = (n: number, d: number): string => (d ? `${(100 * n / d).toFixed(1)}%` : '-');

export function report(games: GameOut[]): { text: string; summary: Record<string, unknown> } {
  const lines: string[] = [];
  const tiers = TIERS.map(tier => {
    const ms = games.flatMap(g => g.moves.filter(m => m.tier === tier));
    const hist = [0, 0, 0, 0, 0], oldHist = [0, 0, 0, 0, 0];
    for (const m of ms) { hist[binOf(m.loss)]++; oldHist[binOf(m.old.loss)]++; }
    const cards = ms.filter(m => m.card);
    return {
      tier, label: FEEL_PROFILES[tier].label, plies: ms.length,
      acpl: mean(ms.map(m => Math.min(LOSS_CAP, m.loss))), oldAcpl: mean(ms.map(m => Math.min(LOSS_CAP, m.old.loss))),
      hist, oldHist,
      burns: ms.filter(m => m.drop === 'cardWaste' && m.card).length, passWastes: ms.filter(m => m.drop === 'cardWaste' && !m.card).length,
      hangs: ms.filter(m => m.drop === 'mateHang').length,
      oldBurns: ms.filter(m => m.old.burn).length, oldPasses: ms.filter(m => m.old.pass).length, oldHangs: ms.filter(m => m.old.hang).length,
      oldRandom: ms.filter(m => m.old.random).length,
      slips: ms.filter(m => m.reason === 'slip').length,
      cardPlays: cards.length, cardMedianPly: median(cards.map(m => m.ply)),
    };
  });
  const pairs = PAIRINGS.map(([lo, hi]) => {
    const gs = games.filter(g => (g.white === lo && g.black === hi) || (g.white === hi && g.black === lo));
    const score = gs.reduce((s, g) => s + (g.white === hi ? g.result : 1 - g.result), 0);
    return { lo, hi, games: gs.length, hiScore: gs.length ? score / gs.length : NaN };
  });
  const leads = games.map(g => leadMetrics({ moves: g.moves.map(m => ({ cp: m.cp, by: m.by, legal: m.legal })), result: g.result, plies: g.plies } as unknown as GameRecord, {}));
  const firstCard = games.flatMap(g => [0, 1].map(side => g.moves.find(m => m.by === side && m.card)?.ply).filter((x): x is number => x !== undefined));
  const played = tiers.filter(t => t.plies > 0);
  const acplDown = played.every((t, i) => i === 0 || t.acpl < played[i - 1].acpl);
  const pairsUp = pairs.every(p => !(p.games > 0) || p.hiScore >= 0.5);

  lines.push(`games ${games.length}, plies ${games.reduce((s, g) => s + g.plies, 0)}, ends: ${Object.entries(games.reduce<Record<string, number>>((o, g) => ({ ...o, [g.reason]: (o[g.reason] ?? 0) + 1 }), {})).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  lines.push('', '| level | plies | ACPL new | ACPL old | ' + BIN_NAMES.map(b => `${b} cp`).join(' | ') + ' | slips | card burns new | card burns old | pass wastes new / old | mate hangs new / old | card plays | card median ply |');
  lines.push('|' + '---|'.repeat(13));
  for (const t of tiers) {
    lines.push(`| ${t.tier} (${t.label}) | ${t.plies} | ${f1(t.acpl)} | ${f1(t.oldAcpl)} | ${t.hist.map(h => `${h} (${pct(h, t.plies)})`).join(' | ')} | ${t.slips} | ${t.burns} | ${t.oldBurns} (${pct(t.oldBurns, t.plies)}) | ${t.passWastes} / ${t.oldPasses} | ${t.hangs} / ${t.oldHangs} | ${t.cardPlays} | ${f1(t.cardMedianPly)} |`);
  }
  lines.push('', 'Old choice, same positions: eval-drop histogram ' + BIN_NAMES.join(' / ') + ' cp');
  for (const t of tiers) lines.push(`- ${t.tier}: ${t.oldHist.join(' / ')} (uniform legal picks: ${t.oldRandom})`);
  lines.push('', '| pairing | games | higher level score |', '|---|---|---|');
  for (const p of pairs) lines.push(`| ${p.hi} against ${p.lo} | ${p.games} | ${f3(p.hiScore)} |`);
  lines.push('', `Browne (mean over games): drama ${f3(mean(leads.map(l => l.drama)))}, uncertaintyLate ${f3(mean(leads.map(l => l.uncertaintyLate)))}, leadChange ${f3(mean(leads.map(l => l.leadChange)))}`);
  lines.push(`First card play per side: median ply ${f1(median(firstCard))} (${firstCard.length} of ${2 * games.length} sides played a card)`);
  lines.push(`Monotonic ACPL (beginner > casual > club > strong, levels that played): ${acplDown ? 'yes' : 'NO'}. Higher level scores 0.5 or more in each pairing: ${pairsUp ? 'yes' : 'NO'}.`);
  return {
    text: lines.join('\n'),
    summary: {
      games: games.length, tiers, pairs, firstCardMedianPly: median(firstCard),
      browne: { drama: mean(leads.map(l => l.drama)), uncertaintyLate: mean(leads.map(l => l.uncertaintyLate)), leadChange: mean(leads.map(l => l.leadChange)) },
      monotonicAcpl: acplDown, pairsUp,
    },
  };
}

function readShards(dir: string): GameOut[] {
  return readdirSync(dir).filter(f => /^shard-\d+\.jsonl$/.test(f)).flatMap(f => readFileSync(`${dir}/${f}`, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l) as GameOut))
    .sort((x, y) => x.gameId - y.gameId);
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const a = parseArgs(argv);
  if (a.report) { console.log(report(readShards(a.report)).text); return; }
  if (a.shard) {
    const [i, n] = a.shard;
    const done = new Set(readShards(a.out).map(g => g.gameId));
    for (const job of jobs(a).filter(j => j.gameId % n === i && !done.has(j.gameId))) {
      const g = playOne(a, job);
      appendFileSync(`${a.out}/shard-${i}.jsonl`, JSON.stringify(g) + '\n');
      console.log(`[shard ${i}] game ${g.gameId} ${g.white} vs ${g.black}: ${g.result} ${g.reason}, ${g.plies} plies, ${(g.ms / 1000).toFixed(0)} s`);
    }
    return;
  }
  mkdirSync(a.out, { recursive: true });
  // `--resume` keeps the games already played: no clock, so a game replays the same.
  if (!argv.includes('--resume')) for (const f of readdirSync(a.out)) if (/^shard-\d+\.jsonl$/.test(f)) rmSync(`${a.out}/${f}`);
  const t0 = performance.now();
  const self = fileURLToPath(import.meta.url);
  const pass = argv.filter((_, k) => !['--shard', '--out'].includes(argv[k]) && !['--shard', '--out'].includes(argv[k - 1]));
  await Promise.all(Array.from({ length: a.workers }, (_, i) => new Promise<void>((done, fail) => {
    const child = spawn(process.execPath, [...process.execArgv, self, ...pass, '--out', a.out, '--shard', `${i}/${a.workers}`], { stdio: 'inherit' });
    child.on('exit', code => (code === 0 ? done() : fail(new Error(`shard ${i} ended with code ${code}`))));
  })));
  const games = readShards(a.out);
  const { text, summary } = report(games);
  writeFileSync(`${a.out}/summary.json`, JSON.stringify({ args: { ...a, shard: undefined }, seconds: Math.round((performance.now() - t0) / 1000), ...summary }, null, 2) + '\n');
  writeFileSync(`${a.out}/report.md`, text + '\n');
  console.log(text);
  console.log(`\n${Math.round((performance.now() - t0) / 1000)} s; ${a.out}/report.md`);
}

if (process.argv[1] && existsSync(process.argv[1]) && fileURLToPath(import.meta.url) === process.argv[1]) await main();
