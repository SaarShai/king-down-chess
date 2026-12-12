import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isMainThread, parentPort, workerData } from 'node:worker_threads';
import { setEvaluator } from '../src/ai/eval';
import { Game } from '../src/game';
import { S, typeOf } from '../src/rules/engine';
import { RULES } from '../src/rules/rules';
import { playGame } from '../src/sim/game';
import { mulberry32 } from '../src/sim/rng';
import { assertSimulationBudget } from '../src/sim/run';
import { parseFlags } from '../src/sim/spec';
import { tFromZ } from '../src/sim/tournament';
import { tsWorker } from '../src/sim/ts-worker';
import { choices, drawDeal, play } from './beast-cap-deal';

function deal(seed: number, pairId: number) {
  const rng = mulberry32((seed * 1_000_003 + pairId * 7919) >>> 0);
  const { pair, hand } = drawDeal(rng, 'random');
  const army = play.drawArmy(rng);
  const opening = () => Math.floor(rng() * 2 ** 32);
  const first = opening();
  const second = pair[0].power === pair[1].power ? opening() : first;
  return { pair, hand, army, openings: [first, second] };
}

interface Run { depth: number; seed: number; starts: number }

function runStart(run: Run, pairId: number) {
  const draw = deal(run.seed, pairId);
  const { pair: [a, b], hand, army, openings } = draw;
  const games = (beastChainMax: 0 | 3) => openings.map((seed, leg) => {
    const rec = playGame({
      id: 'beast-cap-field', seed: run.seed, games: 1, ruleBase: 'product',
      rules: { kings: leg ? [b, a] : [a, b], hands: [hand, hand], beastChainMax },
      ai: { depth: run.depth }, openingRandomPlies: 4, endProfile: 'natural', maxPlies: 600,
    }, {
      gameId: 2 * pairId + leg, pairId, colourSwapped: !!leg, configId: army,
      seed, backRankWhite: army, backRankBlack: army,
    });
    assert(RULES.beastChains && RULES.beastChainMax === beastChainMax);
    assert.equal(rec.plies, rec.moves.length);
    assert(rec.reason !== 'plyCap' || rec.plies === 600);
    assert(rec.moves.slice(rec.openingPlies).every(m => m.effectiveEvaluator === 'linear'));
    const moves = rec.moves.map(m => m.lan);
    const beast = rec.events.beastChains.flat();
    const borrowed = moves.filter(m => m.endsWith('!O')).map(m => m.split('x').length - 1).filter(n => n >= 2);
    assert(!beastChainMax || [...beast, ...borrowed].every(n => n <= beastChainMax));
    return { reason: rec.reason, score: rec.reason === 'plyCap' ? null : rec.result,
      nodes: rec.moves.reduce((s, m) => s + (m.nodes ?? 0), 0), moves, beast, borrowed };
  });
  return { run, pairId, ...draw, live: games(0), cap: games(3) };
}

function simulate(run: Run, workers: number) {
  assertSimulationBudget(run.starts * 4, workers);
  let next = 0;
  for (let i = 0; i < Math.min(workers, run.starts); i++) {
    const worker = tsWorker(new URL(import.meta.url), { workerData: run });
    worker.on('message', row => {
      console.log(JSON.stringify(row));
      if (next < run.starts) worker.postMessage(next++);
      else worker.postMessage(null);
    });
    worker.postMessage(next++);
  }
}

type Row = ReturnType<typeof runStart>;
type Result = Row['live'][number];

function verify({ pair, hand, army, openings, live, cap, run, pairId }: Row) {
  assert.deepEqual({ pair, hand, army, openings }, deal(run.seed, pairId));
  for (const [games, beastChainMax] of [[live, 0], [cap, 3]] as const) {
    assert.equal(games.length, 2);
    for (const [leg, record] of games.entries()) {
      const rules = play.rules('both', [pair[leg], pair[leg ^ 1]], [hand, hand]);
      const game = new Game(army, { ...rules, beastChainMax });
      assert.equal(game.playLan(record.moves), record.moves.length);
      assert.equal(game.status, record.reason === 'plyCap' ? 'playing' : record.reason);
      assert.equal(record.score, game.status === 'playing' ? null : game.status === 'checkmate' ? game.pos.turn : 0.5);
      const beast: number[] = [], borrowed: number[] = [];
      for (const { pos, move } of game.history) {
        const n = move.captures.length;
        assert(!beastChainMax || n <= beastChainMax);
        if (n && typeOf(pos.board[move.from]) === S) beast.push(n);
        else if (n >= 2 && move.power === 'control') borrowed.push(n);
      }
      assert.deepEqual(beast.sort(), record.beast.slice().sort());
      assert.deepEqual(borrowed, record.borrowed);
    }
  }
}

const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

function compare(rows: Row[], measure: (g: Result, leg: number, r: Row) => number | null) {
  const pairs = rows.map(r => r.live.flatMap((g, leg) => {
    const a = measure(g, leg, r), b = measure(r.cap[leg], leg, r);
    return a === null || b === null ? [] : [{ a, b }];
  })).filter(group => group.length);
  if (!pairs.length) return null;
  const starts = pairs.length, n = sum(pairs.map(p => p.length));
  const live = sum(pairs.flat().map(x => x.a)) / n, cap = sum(pairs.flat().map(x => x.b)) / n;
  const delta = cap - live;
  const width = (metric: (x: { a: number; b: number }) => number, centre: number) => {
    const ss = sum(pairs.map(p => sum(p.map(x => metric(x) - centre)) ** 2));
    if (starts < 2 || ss < 1e-15) return null;
    return tFromZ(1.96, starts - 1) * Math.sqrt(starts * ss / (starts - 1)) / n;
  };
  return { starts, n, live, cap, delta, live95: width(x => x.a, live), cap95: width(x => x.b, cap),
    paired95: width(x => x.b - x.a, delta) };
}

function tally(xs: (string | number)[]) {
  const counts: Record<string, number> = {};
  for (const x of xs) counts[x] = (counts[x] ?? 0) + 1;
  return counts;
}

function totals(games: Result[]) {
  const captures = games.flatMap(g => g.beast);
  return {
    games: games.length, endings: tally(games.map(g => g.reason)), whiteWins: games.filter(g => g.score === 1).length,
    blackWins: games.filter(g => g.score === 0).length, plies: sum(games.map(g => g.moves.length)), nodes: sum(games.map(g => g.nodes)),
    captureMoves: captures.length, lengths: tally(captures), borrowedChains: tally(games.flatMap(g => g.borrowed)),
    chains: captures.filter(n => n >= 2).length, chainGames: games.filter(g => g.beast.some(n => n >= 2)).length,
    overThreeGames: games.filter(g => g.beast.some(n => n > 3)).length,
  };
}

function report(file: string) {
  const rows: Row[] = readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  rows.sort((a, b) => a.pairId - b.pairId);
  const run = rows[0].run;
  assert.equal(run.starts, rows.length);
  rows.forEach((r, i) => {
    assert.deepEqual(r.run, run);
    assert.equal(r.pairId, i);
    verify(r);
  });
  const nonMirrors = rows.filter(r => r.pair[0].power !== r.pair[1].power);
  const live = rows.flatMap(r => r.live), cap = rows.flatMap(r => r.cap);
  return {
    run, beastStarts: rows.filter(r => r.army.includes('S')).length, mirrors: rows.length - nonMirrors.length,
    changedLines: live.filter((g, i) => g.moves.join(' ') !== cap[i].moves.join(' ')).length,
    changedScores: live.filter((g, i) => g.score !== cap[i].score).length,
    live: totals(live), cap: totals(cap),
    decisive: compare(rows, g => +(g.reason === 'checkmate')),
    draws: compare(rows, g => +(g.score === 0.5)),
    capped: compare(rows, g => +(g.score === null)),
    white: compare(rows, g => g.score),
    plies: compare(rows, g => g.moves.length),
    captureMoves: compare(rows, g => g.beast.length),
    chains: compare(rows, g => g.beast.filter(n => n >= 2).length),
    chainGames: compare(rows, g => +g.beast.some(n => n >= 2)),
    overThreeGames: compare(rows, g => +g.beast.some(n => n > 3)),
    powerVsOthers: Object.fromEntries(choices.map(({ power }) => {
      const mine = nonMirrors.filter(r => r.pair.some(c => c.power === power));
      return [power, compare(mine, (g, leg, r) => g.score === null || r.pair[leg].power === power ? g.score : 1 - g.score)];
    })),
  };
}

function main() {
  const args = parseFlags(process.argv.slice(2));
  if (typeof args.report === 'string') {
    console.log(JSON.stringify(report(args.report), null, 2));
    return;
  }
  const depth = Number(args.depth), seed = Number(args.seed), starts = Number(args.starts), workers = Number(args.workers ?? 4);
  assert((depth === 3 || depth === 4) && [seed, starts, workers].every(x => Number.isSafeInteger(x) && x > 0),
    'tsx sim/beast-cap-field.ts --depth 3 --seed 126 --starts 320 [--workers 4] > field.jsonl | --report field.jsonl');
  simulate({ depth, seed, starts }, workers);
}

if (isMainThread) main();
else {
  setEvaluator('linear');
  parentPort!.on('message', (id: number | null) => {
    if (id === null) parentPort!.close();
    else parentPort!.postMessage(runStart(workerData, id));
  });
}
