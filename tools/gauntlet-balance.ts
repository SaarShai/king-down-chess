/**
 * Solo Gauntlet balance check (docs/specs/solo-gauntlet/balance-report.md).
 *
 * A representative player at the `club` skill plays each of the five tiers against that tier's boss
 * at the boss's skill, with the adopted Q6 residual net on both sides. The player is White. It
 * prints, per tier: wins, draws, losses, the Wilson 95% interval of the win rate, mean plies and
 * the mean material difference at the end (player minus boss, pawns = 1).
 *
 *   npx tsx tools/gauntlet-balance.ts [--games-per-tier 4] [--think-ms 120] [--seed 1]
 *     [--tiers 1,2,3,4,5] [--max-plies 200] [--workers 1] [--json <file>] [--from-engine]
 *
 * This Mac: at most 20 games and 2 workers (AGENTS.md, "Runs and compute"). The deep sweep runs on the M1.
 *
 * Assumption: no engine draft exists yet, so the player's army per tier is the fixed table
 * `PLAYER_TIERS` below (hand 1, 2, 3, 4, 4 fair-band cards, and two piece upgrades). `--from-engine`
 * reads the encounter table from `src/gauntlet/index.ts` when that module exists.
 *
 * `--seed` fixes the player's king, the dealt cards, the Tier 5 king and the blunders. It cannot fix
 * the games: `searchOwned` refuses an `rng`, so the temperature band draws from `Math.random`, and
 * the search stops on the clock.
 */
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Game } from '../src/game';
import { K, colorOf, typeOf, type Move } from '../src/rules/engine';
import { POWERS_BALANCED, parseKing, setRules, type CardName, type KingChoice, type Rules } from '../src/rules/rules';
import { fromFen } from '../src/rules/setup';
import { VALUES, setEvaluator } from '../src/ai/eval';
import { searchOwned } from '../src/ai/search';
import { skillPlan, type SkillName } from '../src/ai/skill';
import { mulberry32 } from '../src/sim/rng';

/** The fair-band pool, in deal order (frozen contract). */
export const FAIR_BAND: readonly CardName[] = ['Freeze', 'Strike', 'Flight', 'Sacrifice', 'Salvation', 'Firewall', 'Burn', 'Control', 'Mimic', 'Vault', 'SkyLift'];
/** The always-on kings a player may hold under `POWERS_BALANCED`. */
export const PLAYER_KINGS = ['Spirit:HolyLight', 'Spirit:Mercy', 'Shadow:DeathTouch', 'Shadow:Darkness', 'Mud:March'];

interface Boss { id: string; back: string; kings: string[]; hand: CardName[] }
interface Tier { tier: number; label: string; skill: SkillName; bosses: Boss[] }

/** The frozen 10-archetype, 5-tier table. Tier 5 alternates its two Shadow powers. */
const TABLE: Tier[] = [
  { tier: 1, label: 'Outpost', skill: 'beginner', bosses: [
    { id: 'border-patrol', back: 'RNBAKBNR', kings: ['none'], hand: [] },
    { id: 'iron-vanguard', back: 'RNBGKBNR', kings: ['none'], hand: [] }] },
  { tier: 2, label: 'Vanguard', skill: 'casual', bosses: [
    { id: 'archer-volley', back: 'RNBAKANR', kings: ['none'], hand: ['Flight'] },
    { id: 'ogre-phalanx', back: 'RNBOKBNR', kings: ['none'], hand: ['Control'] }] },
  { tier: 3, label: 'Champion', skill: 'casual', bosses: [
    { id: 'frost-warden', back: 'RNBGKBNR', kings: ['Frost:Freeze'], hand: [] },
    { id: 'flame-champion', back: 'RNBOKLNR', kings: ['Flame:Strike'], hand: [] },
    { id: 'sky-raider', back: 'RNBAKSNR', kings: ['Stratus:Flight'], hand: [] }] },
  { tier: 4, label: 'Warden', skill: 'club', bosses: [
    { id: 'spirit-bastion', back: 'RNBGKMLR', kings: ['Spirit:HolyLight'], hand: ['Firewall', 'Salvation'] },
    { id: 'mud-juggernaut', back: 'ROBMKGLR', kings: ['Mud:March'], hand: ['Burn', 'Vault'] }] },
  { tier: 5, label: 'Sovereign', skill: 'strong', bosses: [
    { id: 'shadow-sovereign', back: 'RNBGKSLR', kings: ['Shadow:DeathTouch', 'Shadow:Darkness'], hand: ['Freeze', 'Strike', 'Sacrifice'] }] },
];

/**
 * Assumption: the player's army when it reaches each tier. One draft pick per cleared battle; the
 * table gives the hand a new card at each of Battles 2 to 4 and two piece upgrades (a bishop to an
 * archer before Battle 3, a knight to a paladin before Battle 5), as a mixed draft would.
 */
const PLAYER_TIERS: { back: string; cards: number }[] = [
  { back: 'RNBGKBNR', cards: 1 },
  { back: 'RNBGKBNR', cards: 2 },
  { back: 'RNBGKANR', cards: 3 },
  { back: 'RNBGKANR', cards: 4 },
  { back: 'RLBGKANR', cards: 4 },
];

/** The draft invariants that a back rank alone shows (spec, "Spoils Draft"). Null when it passes. */
export function backRankFault(back: string): string | null {
  if (!/^[A-Z]{8}$/.test(back) || back.split('K').length !== 2) return 'not 8 letters with one K';
  const k = back.indexOf('K'), g = [...back].flatMap((p, i) => (p === 'G' ? [i] : []));
  if (g.length > 1) return 'more than one guard';
  if (g.length === 1 && Math.abs(g[0] - k) !== 1) return 'the guard is not next to the king';
  if (back.split('S').length > 2) return 'more than one beast';
  const b = [...back].flatMap((p, i) => (p === 'B' ? [i] : []));
  if (b.length === 2 && (b[0] + b[1]) % 2 === 0) return 'the bishops share a colour';
  return null;
}

/** A hand of `n` different fair-band cards; no Vault without a rook, bishop or queen. */
function dealHand(n: number, back: string, rng: () => number): CardName[] {
  const pool = FAIR_BAND.filter(c => c !== 'Vault' || /[RBQ]/.test(back));
  const hand: CardName[] = [];
  while (hand.length < n) {
    const c = pool[Math.floor(rng() * pool.length)];
    if (!hand.includes(c)) hand.push(c);
  }
  return hand;
}

interface Job {
  tier: number; label: string; skill: SkillName; boss: string; bossBack: string; bossKing: string; bossHand: CardName[];
  playerBack: string; playerKing: string; playerHand: CardName[]; seed: number;
}
interface Outcome extends Job { result: 'win' | 'draw' | 'loss'; reason: string; plies: number; material: number; ms: number; lans: string[] }

export function makeJobs(table: Tier[], perTier: number, seed: number, tiers: number[]): Job[] {
  const rng = mulberry32(seed);
  const jobs: Job[] = [];
  for (const t of table) {
    if (!tiers.includes(t.tier)) continue;
    const me = PLAYER_TIERS[t.tier - 1];
    for (let i = 0; i < perTier; i++) {
      const boss = t.bosses[i % t.bosses.length];
      jobs.push({
        tier: t.tier, label: t.label, skill: t.skill, boss: boss.id, bossBack: boss.back,
        bossKing: boss.kings[Math.floor(i / t.bosses.length) % boss.kings.length], bossHand: boss.hand,
        playerBack: me.back, playerKing: PLAYER_KINGS[Math.floor(rng() * PLAYER_KINGS.length)],
        playerHand: dealHand(me.cards, me.back, rng), seed: Math.floor(rng() * 2 ** 31),
      });
    }
  }
  return jobs;
}

/** Material from White's side, pawns 1, kings not counted. */
function material(board: Uint8Array): number {
  let m = 0;
  for (const p of board) if (p && typeOf(p) !== K) m += (colorOf(p) === 0 ? 1 : -1) * VALUES[typeOf(p)] / 100;
  return m;
}

export function gameRules(job: Job): Partial<Rules> {
  const kings: [KingChoice | null, KingChoice | null] = [parseKing(job.playerKing), parseKing(job.bossKing)];
  return { ...POWERS_BALANCED, kings, hands: [job.playerHand, job.bossHand] };
}

export function playJob(job: Job, thinkMs: number, maxPlies: number): Outcome {
  const t0 = performance.now();
  const rules = gameRules(job);
  setRules(rules); // throws on an illegal king and hand mix, as the product does
  setRules();
  const game = new Game(job.playerBack, rules);
  game.load(game.context.fromFen(`${job.bossBack.toLowerCase()}/pppppppp/8/8/8/8/PPPPPPPP/${job.playerBack} w - - 0 1`));
  const rng = mulberry32(job.seed);
  let reason = '';
  while (game.status === 'playing') {
    if (game.history.length >= maxPlies) { reason = 'plyCap'; break; }
    const side = game.pos.turn, skill: SkillName = side === 0 ? 'club' : job.skill;
    const { blunder, ...plan } = skillPlan(skill, game.history.length, thinkMs);
    const legal = game.legal;
    let move: Move | undefined;
    if (blunder > 0 && rng() < blunder) {
      // A blunder is one of the pieces' own moves, never a card or a power (as src/sim/game.ts).
      const own = legal.filter(m => !m.power && !m.pass);
      move = (own.length ? own : legal)[Math.floor(rng() * (own.length || legal.length))];
    } else {
      const history = [...game.history.map(h => game.context.positionKey(h.pos)), game.context.positionKey(game.pos)];
      const found = searchOwned(game.identity, game.rules, game.pos, { ...plan, history }).move;
      const lan = found && game.context.toLan(game.pos, found);
      move = legal.find(m => game.context.toLan(game.pos, m) === lan) ?? legal[0];
    }
    if (!move) break;
    game.play(move);
  }
  reason ||= game.status;
  // `status` names the result; the side to move at checkmate is the loser.
  const result: Outcome['result'] = game.status === 'checkmate' ? (game.pos.turn === 0 ? 'loss' : 'win') : 'draw';
  return { ...job, result, reason, plies: game.history.length, material: material(game.pos.board), ms: Math.round(performance.now() - t0), lans: game.history.map(h => h.lan) };
}

/** Wilson score interval, 95%. */
export function wilson(k: number, n: number, z = 1.96): [number, number] {
  if (!n) return [0, 1];
  const p = k / n, d = 1 + z * z / n, c = (p + z * z / (2 * n)) / d, h = (z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}

/** A ply-cap draw with this material lead (pawns) or more leans to one side; it still counts as a draw. */
const LEAN = 3;

export function summary(outcomes: Outcome[]): string {
  const pct = (x: number): string => `${(100 * x).toFixed(0)}%`;
  const lines = ['| Tier | Boss skill | Games | W | D | L | Win rate | Wilson 95% | Mean plies | Mean material (pawns) | Ply caps (lean +/-) |',
    '|---|---|---|---|---|---|---|---|---|---|---|'];
  for (const t of [...new Set(outcomes.map(o => o.tier))].sort()) {
    const g = outcomes.filter(o => o.tier === t), n = g.length;
    const w = g.filter(o => o.result === 'win').length, d = g.filter(o => o.result === 'draw').length, l = n - w - d;
    const [lo, hi] = wilson(w, n);
    const mean = (f: (o: Outcome) => number): number => g.reduce((a, o) => a + f(o), 0) / n;
    const m = mean(o => o.material), caps = g.filter(o => o.reason === 'plyCap');
    lines.push(`| ${t} ${g[0].label} | ${g[0].skill} | ${n} | ${w} | ${d} | ${l} | ${pct(w / n)} | ${pct(lo)} to ${pct(hi)} | ${mean(o => o.plies).toFixed(0)} | ${m >= 0 ? '+' : ''}${m.toFixed(1)} | ${caps.length} (${caps.filter(o => o.material >= LEAN).length}/${caps.filter(o => o.material <= -LEAN).length}) |`);
  }
  return lines.join('\n');
}

/** `--from-engine`: the merged engine's encounter table, if the module exists and exports one. */
async function engineTable(): Promise<Tier[] | null> {
  const url = pathToFileURL(`${process.cwd()}/src/gauntlet/index.ts`).href;
  let mod: Record<string, unknown>;
  try { mod = await import(url); } catch (e) {
    console.warn(`--from-engine: src/gauntlet/index.ts does not load (${(e as Error).message.split('\n')[0]}); the frozen table plays`);
    return null;
  }
  const list = Object.values(mod).find((v): v is Record<string, unknown>[] => Array.isArray(v) && v.length >= 10 && v.every(x => x && typeof x === 'object' && 'bossBack' in x));
  if (!list) { console.warn('--from-engine: no export holds the encounter table (objects with bossBack); the frozen table plays'); return null; }
  const tiers: Tier[] = TABLE.map(t => ({ ...t, bosses: [] }));
  // `index` and `battleIndex` count from 0. `tier` counts from 1, or from 0 when an entry has tier 0 (src/gauntlet/encounters.ts).
  const tierBase = list.some(e => e.tier != null && Number(e.tier) === 0) ? 0 : 1;
  for (const e of list) {
    const index = e.index != null ? Number(e.index) : e.tier != null ? Number(e.tier) - tierBase : Number(e.battleIndex), tier = tiers[index];
    if (!tier) { console.warn(`--from-engine: encounter ${String(e.archetype ?? e.id)} has no tier`); continue; }
    const king = (e.bossKings ?? e.bossKing) as KingChoice | KingChoice[] | null;
    const kings = (Array.isArray(king) ? king : [king]).map(k => (k ? `${k.king}:${k.power}` : 'none'));
    tier.bosses.push({ id: String(e.archetype ?? e.id), back: String(e.bossBack), kings, hand: [...(e.bossHand as CardName[] ?? [])] });
    if (typeof e.skill === 'string') tier.skill = e.skill as SkillName;
  }
  // The engine keeps each tier's skill in `TIERS` (0-based), not on the encounters.
  if (Array.isArray(mod.TIERS)) (mod.TIERS as { skill?: unknown }[]).forEach((t, i) => { if (tiers[i] && typeof t?.skill === 'string') tiers[i].skill = t.skill as SkillName; });
  const differ = JSON.stringify(tiers) !== JSON.stringify(TABLE);
  console.warn(`--from-engine: ${list.length} encounters read; ${differ ? 'they DIFFER from the frozen table' : 'they match the frozen table'}`);
  if (differ) for (const [i, t] of tiers.entries()) if (JSON.stringify(t) !== JSON.stringify(TABLE[i])) console.warn(`  tier ${t.tier}: engine ${JSON.stringify(t.bosses)} vs frozen ${JSON.stringify(TABLE[i].bosses)}`);
  return tiers.every(t => t.bosses.length) ? tiers : null;
}

/** Runs jobs in `workers` child processes; each child prints one JSON line per game. */
function runChildren(jobs: Job[], workers: number, thinkMs: number, maxPlies: number): Promise<Outcome[]> {
  const self = fileURLToPath(import.meta.url), out: Outcome[] = [];
  const shards = Array.from({ length: workers }, (_, w) => jobs.filter((_, i) => i % workers === w)).filter(s => s.length);
  return Promise.all(shards.map(shard => new Promise<void>((done, fail) => {
    const child = spawn(process.execPath, [...process.execArgv, self, '--child', String(thinkMs), String(maxPlies)], { stdio: ['pipe', 'pipe', 'inherit'] });
    let buf = '';
    child.stdout.on('data', (b: Buffer) => {
      buf += b;
      for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        if (!line.startsWith('{')) continue;
        const o = JSON.parse(line) as Outcome;
        out.push(o);
        console.log(`tier ${o.tier} ${o.boss} (${o.bossKing}) vs ${o.playerKing} [${o.playerHand.join(' ')}]: ${o.result} by ${o.reason}, ${o.plies} plies, ${o.material >= 0 ? '+' : ''}${o.material.toFixed(1)}, ${(o.ms / 1000).toFixed(0)} s`);
      }
    });
    child.on('exit', code => (code ? fail(new Error(`a worker stopped with code ${code}`)) : done()));
    child.stdin.end(JSON.stringify(shard));
  }))).then(() => out);
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const flag = (name: string, fallback: string): string => { const i = argv.indexOf(name); return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback; };
  setEvaluator('residual');
  if (argv[0] === '--child') {
    let input = '';
    for await (const b of process.stdin) input += b;
    for (const job of JSON.parse(input) as Job[]) console.log(JSON.stringify(playJob(job, Number(argv[1]), Number(argv[2]))));
    return;
  }
  const perTier = Number(flag('--games-per-tier', '4')), thinkMs = Number(flag('--think-ms', '120'));
  const seed = Number(flag('--seed', '1')), maxPlies = Number(flag('--max-plies', '200')), workers = Math.max(1, Number(flag('--workers', '1')));
  const tiers = flag('--tiers', '1,2,3,4,5').split(',').map(Number);
  const table = (argv.includes('--from-engine') && await engineTable()) || TABLE;
  for (const back of [...table.flatMap(t => t.bosses.map(b => b.back)), ...PLAYER_TIERS.map(p => p.back)]) {
    const fault = backRankFault(back);
    if (fault) throw new Error(`back rank ${back}: ${fault}`);
    fromFen(`${back.toLowerCase()}/pppppppp/8/8/8/8/PPPPPPPP/${back} w - - 0 1`);
  }
  const jobs = makeJobs(table, perTier, seed, tiers);
  console.log(`${jobs.length} games, ${thinkMs} ms a move, ${workers} worker(s), seed ${seed}, ply cap ${maxPlies}`);
  const t0 = performance.now();
  const outcomes = (await runChildren(jobs, workers, thinkMs, maxPlies)).sort((a, b) => a.tier - b.tier);
  console.log(`\n${summary(outcomes)}\n\n${((performance.now() - t0) / 1000).toFixed(0)} s in all`);
  const json = flag('--json', '');
  if (json) writeFileSync(json, JSON.stringify({ perTier, thinkMs, seed, maxPlies, outcomes }, null, 1));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
