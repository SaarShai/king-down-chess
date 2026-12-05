// The Ogre table match: the linear evaluation with the Day-0 tables against the same evaluation with zero tables for
// O, C, V and T (the evaluation before the registry), as colour-swapped pairs on armies that hold an Ogre.
//   tsx tools/ogre-table-match.ts prepare --id <id> --pairs <n> [--depth 3] [--seed 1] [--test day0] [--control zero] [--ends natural]
//   KING_DOWN_RESULTS_DIR="$PWD/sim/out" tsx src/sim/run.ts --spec sim/out/<id>.spec.json --workers 2
//   tsx tools/ogre-table-match.ts report --id <id> [--margin 20]
// Arms: day0 (the shipped evaluation), zero (zero tables), weak (day0 with every piece worth 100: the sign check, it
// must lose). White of the first game of a pair plays --test; the second game swaps the arms. A changed flag needs a new
// id: prepare refuses an id that has games. --ends natural turns the adjudication off. The report gives a verdict only
// with --margin and with every prepared pair played; its order is worse, better, not worse, undecided.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { shippedEvalParams, type EvalParams } from '../src/ai/eval';
import { POOL, randomBackRank } from '../src/rules/setup';
import { mulberry32 } from '../src/sim/rng';
import type { GameRecord } from '../src/sim/game';
import type { RunSpec } from '../src/sim/spec';

type Arm = 'day0' | 'zero' | 'weak';
const ARMS: readonly Arm[] = ['day0', 'zero', 'weak'];
const OUT = resolve('sim/out');

const [command, ...rest] = process.argv.slice(2);
const flags: Record<string, string> = {};
for (let i = 0; i < rest.length; i += 2) flags[rest[i].replace(/^--/, '')] = rest[i + 1] ?? '';
const fail = (text: string): never => { console.error(text); process.exit(2); };
const id = flags.id || fail('--id is required');
const int = (name: string, fallback: number): number => {
  const n = flags[name] === undefined ? fallback : Number(flags[name]);
  return Number.isInteger(n) && n >= 0 ? n : fail(`--${name} wants a whole number`);
};
const armOf = (name: string, fallback: Arm): Arm => {
  const a = (flags[name] ?? fallback) as Arm;
  return ARMS.includes(a) ? a : fail(`--${name} wants one of ${ARMS.join(', ')}`);
};

function params(arm: Arm): EvalParams {
  const p = shippedEvalParams();
  delete p.net; // a linear arm reads no net
  p.evaluator = 'linear';
  if (arm === 'zero') p.auto = { pst: Object.fromEntries([...'OCVT'].map(l => [l, new Array<number>(64).fill(0)])) };
  if (arm === 'weak') p.values = Object.fromEntries(Object.keys(p.values).map(l => [l, l === 'K' ? 0 : 100]));
  return p;
}

function prepare(): void {
  const pairs = int('pairs', 10), depth = int('depth', 3), seed = int('seed', 1);
  const arms = { test: armOf('test', 'day0'), control: armOf('control', 'zero') };
  const ends = flags.ends ?? 'adjudicated';
  if (ends !== 'adjudicated' && ends !== 'natural') fail('--ends wants adjudicated or natural');
  // The run reads the arm files for each game, so new files under a played id would mix two matches.
  if (existsSync(`${OUT}/${id}.jsonl`)) fail(`${id} has games in ${OUT}/${id}.jsonl; use a new id`);
  const rng = mulberry32(seed), ranks = new Set<string>();
  while (ranks.size < pairs) {
    const rank = randomBackRank(rng, POOL);
    if (rank.includes('O')) ranks.add(rank);
  }
  mkdirSync(OUT, { recursive: true });
  const file = (side: 'test' | 'control'): string => `${OUT}/${id}.${side}.json`;
  for (const side of ['test', 'control'] as const) writeFileSync(file(side), JSON.stringify(params(arms[side])) + '\n');
  const spec: RunSpec = {
    id, games: 2 * pairs, seed, ai: { depth }, pairs: true, backRanks: [...ranks],
    evalParams: { white: file('test'), black: file('control') },
    ...(ends === 'natural' ? { adjudicate: false as const } : {}),
  };
  writeFileSync(`${OUT}/${id}.spec.json`, JSON.stringify(spec, null, 2) + '\n');
  writeFileSync(`${OUT}/${id}.arms.json`, JSON.stringify(arms) + '\n');
  console.log(`${id}: ${pairs} pairs at depth ${depth}, seed ${seed}, ${ends} ends; test ${arms.test}, control ${arms.control} -> ${OUT}/${id}.spec.json`);
}

// The 97.5% point of Student's t (Cornish-Fisher): a pair mean of few pairs needs it.
const t975 = (nu: number): number => {
  const z = 1.959964;
  return z + (z ** 3 + z) / (4 * nu) + (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * nu * nu);
};
const elo = (score: number): number => -400 * Math.log10(1 / Math.min(0.999, Math.max(0.001, score)) - 1);

function report(): void {
  const arms = JSON.parse(readFileSync(`${OUT}/${id}.arms.json`, 'utf8')) as { test: Arm; control: Arm };
  const planned = (JSON.parse(readFileSync(`${OUT}/${id}.spec.json`, 'utf8')) as RunSpec).games / 2;
  const games = readFileSync(`${OUT}/${id}.jsonl`, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line) as GameRecord);
  const byPair = new Map<number, { first?: GameRecord; second?: GameRecord }>();
  for (const g of games) {
    const pair = byPair.get(g.pairId) ?? {};
    if (g.colourSwapped ? pair.second : pair.first) fail(`pair ${g.pairId} has two games of one colour order`);
    if (g.colourSwapped) pair.second = g; else pair.first = g;
    byPair.set(g.pairId, pair);
  }
  const scores: number[] = [], wdl = [0, 0, 0], penta = [0, 0, 0, 0, 0], reasons: Record<string, number> = {};
  let same = 0, divergeSum = 0, notLinear = 0, searched = 0, plies = 0, noOgre = 0;
  for (const { first, second } of byPair.values()) {
    if (!first || !second) continue;
    // White of the first game and Black of the second game play the test arm.
    const mine = [first.result, 1 - second.result];
    for (const r of mine) wdl[r === 1 ? 0 : r === 0.5 ? 1 : 2]++;
    const score = (mine[0] + mine[1]) / 2;
    scores.push(score);
    penta[score * 4]++;
    const a = first.moves.map(m => m.lan), b = second.moves.map(m => m.lan);
    let d = 0;
    while (d < a.length && d < b.length && a[d] === b[d]) d++;
    if (d === a.length && d === b.length) same++; else divergeSum += d + 1;
    for (const g of [first, second]) {
      plies += g.plies;
      reasons[g.reason] = (reasons[g.reason] ?? 0) + 1;
      if (!g.backRankWhite.includes('O') || !g.backRankBlack.includes('O')) noOgre++;
      for (const m of g.moves) if (m.requestedEvaluator !== undefined) { searched++; if (m.requestedEvaluator !== 'linear' || m.effectiveEvaluator !== 'linear') notLinear++; }
    }
  }
  const n = scores.length;
  if (n < 2) fail(`${id}: ${n} complete pairs; the report needs 2`);
  const mean = scores.reduce((s, x) => s + x, 0) / n;
  const sd = Math.sqrt(scores.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1)), se = sd / Math.sqrt(n), half = t975(n - 1) * se;
  const f = (x: number, digits = 4): string => x.toFixed(digits);
  console.log(`${id}: test ${arms.test} against control ${arms.control}; ${games.length} games, ${n} of ${planned} pairs complete${n < planned ? ' (PARTIAL: no verdict)' : ''}`);
  console.log(`test arm by game: ${wdl[0]} wins, ${wdl[1]} draws, ${wdl[2]} losses`);
  console.log(`pair scores 0, 0.25, 0.5, 0.75, 1: ${penta.join(', ')}`);
  console.log(`test score ${f(mean)}, pair sd ${f(sd)}, se ${f(se)}, 95% interval ${f(mean - half)} to ${f(mean + half)}`);
  console.log(`Elo ${f(elo(mean), 1)}, 95% interval ${f(elo(mean - half), 1)} to ${f(elo(mean + half), 1)}`);
  if (flags.margin !== undefined && n === planned) {
    const margin = Number(flags.margin), low = elo(mean - half), high = elo(mean + half);
    const verdict = high < 0 ? 'worse' : low > 0 ? 'better' : low > -margin ? `not worse by ${margin} Elo` : 'undecided';
    console.log(`verdict: ${verdict} (interval ${f(low, 1)} to ${f(high, 1)} Elo)`);
  }
  console.log(`pairs with two equal games: ${same}; mean first different ply of the others: ${n > same ? f(divergeSum / (n - same), 1) : '-'}`);
  console.log(`searched plies ${searched}, not linear ${notLinear}; games with no Ogre ${noOgre}; mean plies ${f(plies / (2 * n), 1)}`);
  console.log(`ends: ${Object.entries(reasons).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k} ${v}`).join(', ')}`);
}

if (command === 'prepare') prepare();
else if (command === 'report') report();
else fail('usage: tsx tools/ogre-table-match.ts prepare|report --id <id> …');
