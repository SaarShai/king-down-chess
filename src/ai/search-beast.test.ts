import { afterEach, expect, it } from 'vitest';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { Worker } from 'node:worker_threads';
import { Game } from '../game';
import { compactBeastCaptures, makeMove, withBeastChainCache, type Move, type Position } from '../rules/engine';
import { POWERS_BALANCED, setRules } from '../rules/rules';
import { fromFen, toFen, toLan } from '../rules/setup';
import { positionKey } from '../rules/position-key';
import { resetSearchState, search, searchLegal, searchSuccessors, setEvaluator } from './search';

// Pilot game 225, block 37, residual mirror. The first 12 actions precede the slow decision.
const bestLan = 'Sa6xb6xb7xa7xb8xc7xd7xd8xe8xf8xe7xf6xf7';
const prefix = [
  'b2-b3', 'Ng8-f6', 'Ng1-f3', 'b7-b6', 'Sa1-b2', 'Sa8-b7', 'Sb2-c3', 'Sb7-c6',
  'Sc3-c4', 'Ac8-b7', 'Sc4-a6!X', 'Sc6-b4!X',
];

function witness() {
  const game = new Game('SOABBRNK', {
    ...POWERS_BALANCED,
    beastChainMax: 0,
    bishopsOppositeColours: true,
    kings: [{ king: 'Spirit', power: 'Mercy' }, { king: 'Spirit', power: 'Mercy' }],
    hands: [['Salvation', 'SkyLift', 'Burn', 'Mimic'], ['Salvation', 'SkyLift', 'Burn', 'Mimic']],
  });
  expect(game.playLan(prefix)).toBe(prefix.length);
  setRules(game.rules);
  expect(toFen(game.pos)).toBe('1o1bbr1k/papppppp/Sp3n2/8/1s6/1P3N2/P1PPPPPP/1OABBR1K w - - 8 7 u8.8/l');
  const history = [...game.history.map(entry => positionKey(entry.pos)), positionKey(game.pos)];
  return { pos: game.pos, history, rules: game.rules, legal: game.legal };
}

function outcomes(pos: Position, moves: Move[]) {
  return [...new Set(moves.map(move => JSON.stringify(makeMove(pos, move))))].sort();
}

afterEach(() => { resetSearchState(); setRules(); setEvaluator('linear'); });

// Run the cold workers before this process builds the exhaustive successor sets.
it.runIf(process.env.KINGDOWN_ENGINE_BENCH === '1')('finishes the cold production-worker decision within one second', async () => {
  const { pos, history, rules } = witness();
  const { build } = await import('vite');
  const bundle = await build({
    configFile: false, publicDir: false, logLevel: 'silent',
    build: { write: false, minify: true, rolldownOptions: { input: resolve('src/ai/worker.ts'), output: { format: 'iife' } } },
  });
  if (!('output' in bundle)) throw new Error('Missing search worker build');
  const code = bundle.output.find(file => file.type === 'chunk')?.code;
  if (!code) throw new Error('Missing search worker code');
  const milliseconds: number[] = [];
  // Use the web worker entry. Start the clock when its message arrives, after boot.
  for (let run = 0; run < 5; run++) {
    const worker = new Worker(`
      const { parentPort } = require('node:worker_threads');
      let start = 0;
      globalThis.self = { postMessage: value => parentPort.postMessage({ value, ms: performance.now() - start }) };
      ${code}
      parentPort.on('message', data => { start = performance.now(); self.onmessage({data}); });
    `, { eval: true });
    try {
      const options = { signal: AbortSignal.timeout(12_000) };
      const [ready] = await once(worker, 'message', options);
      expect(ready.value.ready).toBe(true);
      const decision = once(worker, 'message', options);
      worker.postMessage({ id: 1, pos, rules, opts: { maxDepth: 3, history } });
      const [{ value, ms }] = await decision;
      // Restoring passive Mercy NNUE inputs in combined mode and forward Beast targets shifts the pinned depth-3 score from 274 to 276.
      expect(value).toMatchObject({ depth: 3, incomplete: false, score: 276 });
      expect(toLan(pos, value.move)).toBe(bestLan);
      milliseconds.push(ms);
    } finally { await worker.terminate(); }
  }
  console.info({ milliseconds });
  expect(milliseconds.sort((a, b) => a - b)[2]).toBeLessThan(1000);
}, 45_000);

it('keeps the exact legal successor population at game 225 ply 12', () => {
  const { pos, legal } = witness();
  expect(legal).toHaveLength(7485);
  expect(searchLegal(pos)).toEqual(legal);
  const wanted = outcomes(pos, legal);
  const compact = searchSuccessors(pos);
  expect(wanted).toHaveLength(1781);
  expect(compact).toHaveLength(1781);
  expect(outcomes(pos, compact)).toEqual(wanted);
});

it('completes the registered full depth-3 decision in game 225', () => {
  const { pos, history } = witness();
  setEvaluator('residual');
  const result = search(pos, { maxDepth: 3, history });
  expect(result.incomplete).toBe(false);
  expect(result.depth).toBe(3);
  // Restoring passive Mercy NNUE inputs in combined mode and forward Beast targets shifts the pinned depth-3 score
  // from 274 to 276 (and lowers depth-1 alpha by 10 cp on Black's forward Beast threat, visiting ~426k nodes instead of ~368k).
  expect(result.score).toBe(276);
  expect(result.move && toLan(pos, result.move)).toBe(bestLan);
  expect(result.nodes).toBeLessThan(450_000);
}, 180_000);

it('uses the capture directions of the active rules in a cached graph', () => {
  const { board } = fromFen('4k3/8/8/2ppp3/3S4/8/8/4K3 w - - 0 1');
  withBeastChainCache(() => {
    for (const beastCapture of ['adjacent', 'diagonal', 'diagForward'] as const) {
      for (const beastCaptureForward of [true, false]) {
        setRules({ ...POWERS_BALANCED, beastCapture, beastCaptureForward });
        const expected = withBeastChainCache(() => compactBeastCaptures(board, 27));
        expect(compactBeastCaptures(board, 27)).toEqual(expected);
      }
    }
  });
});

it('reuses the ordered graph only when the reachable capture geometry matches', () => {
  const board = fromFen('4k3/8/8/8/2pp4/2S5/8/4K3 w - - 0 1').board;
  const farVictim = fromFen('4k3/7q/8/8/2pp4/2S5/8/4K3 w - - 0 1').board;
  const newTypes = fromFen('4k3/8/8/8/2pq4/2S5/8/4K3 w - - 0 1').board;
  const kingVictim = fromFen('8/8/8/8/2pk4/2S5/8/4K3 w - - 0 1').board;
  setRules(POWERS_BALANCED);

  withBeastChainCache(() => {
    const graph = compactBeastCaptures(board, 18);
    expect(graph).toHaveLength(4);
    expect(compactBeastCaptures(farVictim, 18)).toBe(graph);
    expect(compactBeastCaptures(newTypes, 18)).toBe(graph);
    expect(compactBeastCaptures(kingVictim, 18)).toHaveLength(2);
    setRules({ ...POWERS_BALANCED, beastCaptureForward: false });
    expect(compactBeastCaptures(board, 18)).toHaveLength(2);
  });
});

it('keeps the complete successor set with borrowed chains, marks and capital protection', () => {
  setRules({ ...POWERS_BALANCED, hands: [['Control', 'Rage'], []], capitalSanctuary: true });
  const pos = fromFen('4k3/8/8/8/2ppp3/2ppp3/1NS5/4K3 w - - 0 1 me3bi');
  const full = searchLegal(pos), compact = searchSuccessors(pos);
  expect(full.some(move => move.power === 'control' && move.captures.length > 1)).toBe(true);
  expect(compact.length).toBeLessThan(full.length);
  expect(outcomes(pos, compact)).toEqual(outcomes(pos, full));
});

it('keeps all successors with more than 32 potential victims', () => {
  const pos = fromFen('4k1Ps/6PP/8/8/PPPPPPPP/PPPPPPPP/PPPPPPPP/PPPPKPPP b - - 0 1');
  const full = searchLegal(pos), compact = searchSuccessors(pos);
  expect(compact.length).toBeLessThan(full.length);
  expect(compact.some(move => move.captures.length === 3)).toBe(true);
  expect(outcomes(pos, compact)).toEqual(outcomes(pos, full));
});

it.each([
  ['4k3/8/3pppp1/3pprp1/2Sppnp1/8/8/4K3 w - - 0 1', false],
  ['4k3/8/3pppp1/3pprp1/2Sppnp1/8/8/4K3 w - - 0 1', true],
  ['4k3/P7/3pppp1/3pprp1/2Sppnp1/8/8/4K3 w - - 0 1', false],
  ['4k3/8/8/2sPPNP1/3PPQP1/3PPPP1/8/4K3 b - - 0 1', false],
] as const)('matches a full root scan at %s with repetition %s', (fen, repeated) => {
  setRules({ ...POWERS_BALANCED, beastChainMax: 0 });
  setEvaluator('residual');
  const pos = fromFen(fen), moves = searchSuccessors(pos);
  expect(moves.length).toBeGreaterThan(128);
  const history = repeated ? [positionKey(makeMove(pos, moves.find(m => m.captures.length === 8)!))] : [];
  const full = search(pos, { maxDepth: 2, history, rootMoves: moves });
  resetSearchState();
  const fast = search(pos, { maxDepth: 2, history });
  expect(fast.incomplete).toBe(false);
  expect([fast.score, fast.depth, toLan(pos, fast.move!)]).toEqual([full.score, full.depth, toLan(pos, full.move!)]);
});

it('finishes depth three within the work bound for 24 registered capture paths', () => {
  const { pos, history, legal } = witness();
  setEvaluator('residual');
  const best = legal.find(move => toLan(pos, move) === bestLan)!;
  const rootMoves = [best, ...legal.filter(move => move !== best && move.captures.length === 12).slice(0, 23)];
  expect(outcomes(pos, rootMoves)).toHaveLength(7);
  const result = search(pos, { maxDepth: 3, history, rootMoves });
  expect(result).toMatchObject({ move: best, depth: 3, score: 276, incomplete: false });
  // Use charged work so CPU load cannot change the result of this check.
  expect(result.nodes).toBeLessThan(10_000);
});
