import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { useBrowserNet } from '../src/ai/browser-net';
import * as evaluation from '../src/ai/eval';
import { HIDDEN } from '../src/ai/nnue/net';
import { net2CtxOf, nnue2Refresh } from '../src/ai/nnue/net-v2';
import { newNet3Out, nnue3Out } from '../src/ai/nnue/net-v3';
import { resetSearchState, search } from '../src/ai/search';
import { legalMoves, makeMove, perft, setRules, type Position } from '../src/rules/engine';
import { positionKey, repetitionIdentity } from '../src/rules/position-key';
import { CLASSIC_CHESS, fromFen, startPosition, toLan } from '../src/rules/setup';
import { TIMING_ROOTS } from '../src/sim/feel-timing-roots';

// A copy of this runner can measure a revision from before linear frames existed.
const { evalBoardAcc, syncAutoTables } = evaluation;
const four = [0, 12, 25, 39];
// Four from each of the fairy, card, forcing and ending groups, including the four reference roots.
const sixteen = [0, 3, 6, 9, 12, 15, 18, 21, 24, 25, 30, 33, 36, 39, 42, 45];
const searchOptions = { maxDepth: 3, nodeBudget: 12000, cardTakes: true };
function position(index: number): Position {
  const root = TIMING_ROOTS[index];
  setRules(root.rules);
  return 'army' in root ? startPosition(root.army) : fromFen(root.fen);
}
function searchBatch(roots: number[]) {
  let ms = 0, nodes = 0, charged = 0;
  const receipts = roots.map(root => {
    const pos = position(root);
    const start = performance.now();
    resetSearchState();
    const result = search(pos, searchOptions);
    ms += performance.now() - start;
    nodes += result.nodes;
    charged += result.charged!;
    return { root, move: result.move && toLan(pos, result.move), score: result.score, depth: result.depth,
      nodes: result.nodes, charged: result.charged!, cut: !!result.incomplete };
  });
  return { ms, nodes, charged, nps: nodes * 1000 / ms, receipts };
}

function measure(count: number, run: (i: number) => number) {
  let checksum = 0;
  const start = performance.now();
  for (let i = 0; i < count; i++) checksum = (checksum + run(i)) | 0;
  return { ms: performance.now() - start, count, checksum };
}

function sample() {
  const small = searchBatch(four), full = searchBatch(sixteen);
  assert.deepEqual(small.receipts, four.map(root => full.receipts.find(row => row.root === root)));
  setRules({ classicChess: true });
  const orthodox = startPosition(CLASSIC_CHESS);
  const perft3 = measure(4, () => perft(orthodox, 3));
  assert.equal(perft3.checksum, 4 * 8902);
  const ep = [
    fromFen('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 12'),
    fromFen('k3r3/8/8/3pP3/8/8/8/4K3 w - d6 0 12'),
    fromFen('4k3/8/8/2PpP3/8/8/8/4K3 w - d6 0 12'),
    orthodox,
  ];
  const key = measure(16384, i => positionKey(ep[i & 3]));
  const identity = measure(8192, i => repetitionIdentity(ep[i & 3]).length);
  const legal: ReturnType<typeof measure>[] = [], leaf: ReturnType<typeof measure>[] = [], fromParent: ReturnType<typeof measure>[] = [];
  for (const root of [-1, 0, 24, 12]) {
    const pos = root === -1 ? orthodox : position(root);
    syncAutoTables();
    const children = [pos, ...legalMoves(pos).slice(0, 15).map(m => makeMove(pos, m))];
    legal.push(measure(512, i => legalMoves(children[i % children.length]).length));
    const leaves = children.map(p => {
      const ctx = net2CtxOf(p), acc = new Int32Array(2 * HIDDEN), out = newNet3Out();
      nnue2Refresh(p.board, acc, ctx);
      nnue3Out(ctx, out);
      const changes: number[] = [];
      for (let sq = 0; sq < 64; sq++) if (pos.board[sq] !== p.board[sq]) changes.push(sq);
      return { p, ctx, acc, out, frame: evaluation.initLinearFrame?.(p.board), changes };
    });
    const readLeaf = (i: number) => {
      const { p, ctx, acc, out, frame } = leaves[i % leaves.length];
      return evalBoardAcc(p.board, p.turn, ctx.power[0], ctx.power[1], acc, out, frame);
    };
    leaf.push(measure(16384, readLeaf));
    const parent = leaves[0].frame;
    if (parent) {
      const child = evaluation.newLinearFrame();
      // Include the linear update on each edge. Both revisions start with prepared neural inputs.
      fromParent.push(measure(16384, i => {
        const { p, ctx, acc, out, changes } = leaves[i % leaves.length];
        evaluation.copyLinearFrame(child, parent);
        for (const sq of changes) evaluation.changeLinearSquare(child, sq, pos.board[sq], p.board[sq]);
        evaluation.finishLinearMove(p.board, child);
        return evalBoardAcc(p.board, p.turn, ctx.power[0], ctx.power[1], acc, out, child);
      }));
    } else {
      assert.equal(typeof evaluation.initLinearFrame, 'undefined', 'unexpected fallback on the benchmark roots');
      fromParent.push(measure(16384, readLeaf));
    }
  }
  assert.deepEqual(fromParent.map(m => m.checksum), leaf.map(m => m.checksum));
  const rate = (m: ReturnType<typeof measure>[]) => m.reduce((n, x) => n + x.count, 0) * 1000 / m.reduce((n, x) => n + x.ms, 0);
  const metrics = { fourMs: small.ms, fourNps: small.nps, sixteenMs: full.ms, sixteenNps: full.nps,
    legalPerSec: rate(legal), perft3Ms: perft3.ms / perft3.count, keyPerSec: rate([key]), identityPerSec: rate([identity]), leafPerSec: rate(leaf), leafFromParentPerSec: rate(fromParent) };
  return { metrics, work: { four: [small.nodes, small.charged], sixteen: [full.nodes, full.charged],
    perft3: perft3.checksum / perft3.count, legal: legal.map(x => x.checksum), leaf: leaf.map(x => x.checksum),
    key: key.checksum, identity: identity.checksum }, receipts: full.receipts };
}

function countOption(name: string, fallback: number) {
  const arg = process.argv.slice(2).find(a => a.startsWith('--' + name + '='));
  const n = arg ? Number(arg.split('=')[1]) : fallback;
  assert(Number.isSafeInteger(n) && n >= (name === 'warmup' ? 0 : 1));
  return n;
}
assert.equal(useBrowserNet(), 3);
const warmup = countOption('warmup', 3), runs = countOption('runs', 10);
for (let i = 0; i < warmup; i++) sample();
const samples = Array.from({length: runs}, sample);
const { work, receipts } = samples[0];
for (const s of samples) { assert.deepEqual(s.work, work); assert.deepEqual(s.receipts, receipts); }
const metrics = Object.fromEntries(Object.keys(samples[0].metrics).map(k => {
  const values = samples.map(s => s.metrics[k as keyof typeof s.metrics]).sort((a,b) => a-b);
  return [k, { median: (values[values.length >> 1] + values[(values.length - 1) >> 1]) / 2, min: values[0], max: values[values.length - 1] }];
}));
// The baseline fixes the node charges, cuts, moves, scores, perft and evaluation checksums.
const receipt = createHash('sha256').update(JSON.stringify({work, receipts})).digest('hex');
assert.equal(receipt, 'a8b6ae654e1a279ee71e4889b5f6f0a562a84c9a5cbc0cc1f6d5f610409870d4');
const table = Object.entries(metrics).map(([metric, stats]) => ({
  metric,
  median: Number(stats.median.toFixed(2)),
  min: Number(stats.min.toFixed(2)),
  max: Number(stats.max.toFixed(2)),
}));
console.table(table);
console.table([{ roots: 4, visited: work.four[0], charged: work.four[1] },
  { roots: 16, visited: work.sixteen[0], charged: work.sixteen[1] }]);
console.table(receipts);
console.log(JSON.stringify({ node: process.version, arch: process.arch, warmup, runs, receipt, searchOptions, four, sixteen, metrics, work, receipts, samples: samples.map(s => s.metrics) }));
