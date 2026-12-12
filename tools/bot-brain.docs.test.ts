import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import doc from '../docs/gameplay/bot-brain.json';
import * as browserNet from '../src/ai/browser-net';
import { activeNetB64, captureEvalState, effectiveEvaluator, evaluatorName, netVersion, setEvalParams, setEvaluator, shippedEvalParams } from '../src/ai/eval';
import { NET2_B64, NET2_KIND } from '../src/ai/nnue/weights-v2';
import { warmCoachSearch } from '../src/ai/what-if-coach';
import { evaluatorTables, schedule } from '../src/balance/lab2/contexts';
import { Engine, Game } from '../src/game';
import { C } from '../src/rules/engine';
import { digest } from '../src/sim/identity';
import { chooseBot } from '../src/sim/study-decision';

const parentPort = vi.hoisted(() => ({ on: vi.fn() }));
vi.mock('node:worker_threads', async importOriginal => ({ ...await importOriginal<object>(), parentPort }));

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const hash = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');
const netId = () => `v${netVersion()}` as const;
const loaded = () => {
  const blob = activeNetB64();
  expect(blob, netId()).not.toBeNull();
  return { base64Sha256: hash(blob!), kind: captureEvalState().net?.kind };
};
const brain = () => ({ evaluator: evaluatorName(), weights: evaluatorName() === 'linear' ? null : netId() });
const game = () => {
  const g = new Game('RNBQKBNR');
  g.load(g.context.fromFen('4k3/7p/8/8/8/8/P7/4K3 w - - 0 1'));
  return g;
};
const unsupported = { board: new Uint8Array(64) };
unsupported.board[0] = C;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setEvalParams();
});

it('pins the blobs read by the loaders, with public training evidence', () => {
  expect(doc.schema).toBe(1);
  expect(Object.keys(doc.weights).sort()).toEqual(['v1', 'v2', 'v3']);
  const load = {
    v1: () => setEvalParams(),
    v2: () => setEvalParams({ ...shippedEvalParams(), evaluator: 'residual', net: { b64: NET2_B64, kind: NET2_KIND } }),
    v3: () => browserNet.useBrowserNet(),
  };
  for (const id of ['v1', 'v2', 'v3'] as const) {
    load[id]();
    const record = doc.weights[id];
    expect(netId()).toBe(id);
    expect(record, id).toMatchObject(loaded());
    expect(read(record.source).includes(activeNetB64()!), record.source).toBe(true);
    expect(record.adoptedCommit).toMatch(/^[a-f0-9]{40}$/);
    for (const file of record.evidence) expect(read(file), file).toContain(record.run);
  }
  const receipt = JSON.parse(read('sim/nnue-powers/c-lr1.train.json'));
  expect(receipt.model).toMatchObject({ kind: doc.weights.v1.kind, sha256: doc.weights.v1.base64Sha256 });
  for (const { base64Sha256, evidence } of [doc.weights.v2, doc.weights.v3]) {
    expect(read(evidence[0])).toContain(`${base64Sha256.slice(0, 8)}…${base64Sha256.slice(-4)}`);
  }
  for (const surface of Object.values(doc.surfaces)) for (const file of surface.entry) expect(read(file), file).not.toBe('');
});

it('routes the web worker and inline search through the browser loader and checks the iOS build bridge', async () => {
  const worker = { postMessage: vi.fn() };
  vi.stubGlobal('self', worker);
  await import('../src/ai/worker');
  expect(worker.postMessage).toHaveBeenCalledWith({ ready: true });
  expect(doc.surfaces.web).toMatchObject(brain());
  expect(doc.weights[netId()]).toMatchObject(loaded());

  setEvalParams();
  vi.stubGlobal('Worker', undefined);
  const engine = new Engine();
  try {
    await engine.think(game(), { maxDepth: 1, nodeBudget: 50 });
    expect(doc.surfaces.web).toMatchObject(brain());
    expect(doc.surfaces.ios).toMatchObject(brain());
    expect(doc.weights[netId()]).toMatchObject(loaded());
  } finally {
    engine.dispose();
  }
  expect(read('src/game.ts')).toMatch(/new Worker\(new URL\('\.\/ai\/worker\.ts', import\.meta\.url\)/);
  expect(read('tools/ios-sync.sh')).toMatch(/^npm run build$[\s\S]*^npx cap sync ios$/m);
  expect(JSON.parse(read('capacitor.config.json')).webDir).toBe('dist');
});

it('checks the coach and actual browser fallback, including the v1 board fallback', () => {
  const load = browserNet.useBrowserNet;
  const spy = vi.spyOn(browserNet, 'useBrowserNet').mockImplementation(() => {
    const version = load();
    expect(doc.surfaces.coach).toMatchObject(brain());
    return version;
  });
  warmCoachSearch();
  expect(spy).toHaveBeenCalledOnce();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const version = load('invalid-v3');
  for (const surface of ['web', 'ios', 'coach'] as const) {
    expect(doc.surfaces[surface].fallback).toBe(`v${version}`);
    expect(doc.surfaces[surface].evaluator).toBe(evaluatorName());
  }
  expect(doc.weights[netId()]).toMatchObject(loaded());
  expect(effectiveEvaluator(game().pos)).toBe(evaluatorName());
  expect(effectiveEvaluator(unsupported)).toBe('linear');
});

it('routes plugin Bot turns through the linear Match worker without using a net', async () => {
  setEvaluator('residual');
  await import('../src/match/search-worker');
  expect(parentPort.on).toHaveBeenCalledWith('message', expect.any(Function));
  for (const surface of ['plugin', 'match'] as const) {
    expect(doc.surfaces[surface]).toMatchObject({ ...brain(), fallback: null });
  }
  expect(netId()).toBe('v1');
  expect(doc.weights.v1).toMatchObject(loaded());
  expect(read('src/plugin/server.ts')).toMatch(/register\('kingdown_computer'.*play\(args, \{ type: 'computer' \}\)/);
  expect(read('src/plugin/service.ts')).toMatch(/return this\.games\.command\(actor, gameId, input,/);
  expect(read('src/match/service.ts')).toMatch(/lans === 'computer' \? \[await match\.chooseMove\(/);
  expect(read('src/match/index.ts')).toMatch(/new NodeWorker\(new URL\('\.\/search-worker\.mjs', import\.meta\.url\)\).*tsWorker\(new URL\('\.\/search-worker\.ts'/);
  expect(read('tools/plugin-runtime-build.mjs')).toContain("'src/match/search-worker.ts'");
});

it('checks the Lab default and its opt-in residual arm without playing a game', () => {
  const options = { pairs: 1, seed: 1, search: { depth: 1 }, maxPlies: 2, openingRandomPlies: 0, multiPv: false };
  const [normal] = schedule({ ...options, mode: 'cards4' });
  setEvalParams(evaluatorTables(normal.evaluators[0]));
  expect(doc.surfaces.lab).toMatchObject({ ...brain(), fallback: null });
  const [comparison] = schedule({ ...options, mode: 'eval-parity' });
  setEvalParams(evaluatorTables(comparison.evaluators[0]));
  expect(doc.surfaces.labResidualArm).toMatchObject({ ...brain(), fallback: effectiveEvaluator(unsupported) });
  expect(doc.weights[netId()]).toMatchObject(loaded());
});

it('checks the study surfaces and the browser study refusal on a loader fallback', () => {
  browserNet.useBrowserNet();
  const expected = { version: netVersion(), weightsDigest: digest(captureEvalState().net) };
  const picked = chooseBot(game(), 'club', { nodes: 200 }, 'fixture', 'browser');
  expect(picked.net).toEqual(expected);
  expect(doc.surfaces.studyBrowser).toMatchObject({ evaluator: picked.effectiveEvaluator, weights: `v${picked.net!.version}` });
  const match = chooseBot(game(), 'club', { nodes: 200 }, 'fixture', 'match');
  expect(doc.surfaces.studyMatch).toMatchObject({ evaluator: match.effectiveEvaluator, weights: match.net, fallback: null });
  const load = browserNet.useBrowserNet;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(browserNet, 'useBrowserNet').mockImplementation(() => load('invalid-v3'));
  expect(() => chooseBot(game(), 'club', { nodes: 200 }, 'fixture')).toThrow('could not load the browser net');
  expect(doc.surfaces.studyBrowser.fallback).toBe('error');
});
