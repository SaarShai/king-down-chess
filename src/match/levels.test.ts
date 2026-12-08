import { afterEach, expect, it, vi } from 'vitest';
import { Worker } from 'node:worker_threads';
import { once } from 'node:events';
import type { MatchSetup, MatchSnapshot, ChooseMoveOptions } from './index';

// Each test starts a worker that loads the engine through tsx and runs real search; the strong cap test alone takes about 3 s
// on an idle Mac. A busy Mac (other test runs, browser checks) needs more: the 60 s limit of docs/lessons/agents-and-tools.md.
vi.setConfig({ testTimeout: 60_000 });
const workers: Worker[] = [];
afterEach(async () => { await Promise.all(workers.splice(0).map(w => w.terminate())); });

// Control only the worker's clock and random source. All engine and search code runs unchanged.
async function controlled(setup: MatchSetup, random = [0.99], step = 0) {
  const clock = new Int32Array(new SharedArrayBuffer(4));
  const spawn = (entry: string) => new Worker(`
    const { workerData } = require('node:worker_threads');
    const clock = new Int32Array(workerData.clock);
    performance.now = () => Atomics.add(clock, 0, workerData.step);
    let index = 0;
    Math.random = () => workerData.random[index++ % workerData.random.length];
    import('tsx/esm/api').then(({ register }) => {
      register();
      return import(workerData.entry);
    });
  `, { eval: true, workerData: { entry: new URL(entry, import.meta.url).href, clock: clock.buffer, step, random } });
  const worker = spawn('./worker.ts');
  workers.push(worker);
  let helper: Worker | undefined;
  let id = 0;
  async function call<T>(op: string, input?: unknown, target = worker): Promise<T> {
    const response = once(target, 'message', { signal: AbortSignal.timeout(50_000) });
    target.postMessage({ id: ++id, op, input });
    const [reply] = await response;
    if (reply.error) throw new Error(reply.error);
    return reply.value;
  }
  await call('create', setup);
  return {
    snapshot: () => call<MatchSnapshot>('snapshot'),
    chooseMove: async (options: ChooseMoveOptions) => {
      const context = await call<unknown>('chooseMove', options);
      expect(context).toMatchObject({ kind: 'runtime-search' });
      if (!helper) { helper = spawn('./search-worker.ts'); workers.push(helper); }
      return call<string>('search', context, helper);
    },
    apply: async (lan: string) => {
      const { revision } = await call<MatchSnapshot>('snapshot');
      return call<MatchSnapshot>('apply', { id: `level-${revision}`, expectedRevision: revision, lan });
    },
    elapsed: () => Atomics.load(clock, 0) - step,
  };
}

const levels = [
  { level: 'beginner', cap: 700 },
  { level: 'casual', cap: 800 },
  { level: 'club', cap: 800 },
  { level: 'strong', cap: 2500 },
] as const;
const timeSetup = { fen: 'ragklmso/8/8/8/8/8/8/RAGKLMSO w - - 0 1', kings: 'Spirit:Mercy,Shadow:Darkness', hand: ['Freeze', 'Strike', 'Burn', 'Rally'] } satisfies MatchSetup;

it.each(levels)('$level uses its $cap ms cap in the worker search', async ({ level, cap }) => {
  // The search reads the clock each 128 nodes: 1 ms a read keeps an iteration running when the cap comes.
  const m = await controlled(timeSetup, [0.99], 1);
  const before = await m.snapshot();
  expect(before.legal).toContain(await m.chooseMove({ level, maxTimeMs: 5000 }));
  expect(m.elapsed()).toBeLessThanOrEqual(cap + 1);
  expect(await m.snapshot()).toEqual(before);
});

it.each(levels)('$level lets the caller shorten its time cap', async ({ level }) => {
  const m = await controlled(timeSetup, [0.99], 10);
  expect((await m.snapshot()).legal).toContain(await m.chooseMove({ level, maxTimeMs: 200 }));
  expect(m.elapsed()).toBeLessThanOrEqual(210);
});

it.each(levels)('$level uses the same legal result for different global random streams', async ({ level }) => {
  const setup = { fen: '7k/8/8/8/4p3/8/3P4/6K1 w - - 0 20' };
  const a = await controlled(setup, [0]), b = await controlled(setup, [0.99]);
  const opts = { level, maxDepth: 1 };
  const first = await a.chooseMove(opts);
  expect((await a.snapshot()).legal).toContain(first);
  expect(await b.chooseMove(opts)).toBe(first);
});

it('uses a loaded position’s actual ply for the Strong opening window', async () => {
  const m = await controlled({ fen: '7k/8/8/8/4p3/8/3P4/6K1 w - - 0 20' });
  expect((await m.snapshot()).ply).toBe(38);
  expect(await m.chooseMove({ level: 'strong', maxDepth: 1 })).toBe('Kg1-f2');
});

it.each(levels)('$level keeps the winning capture even on a zero random roll', async ({ level }) => {
  const m = await controlled({ fen: '7k/8/8/8/8/8/q7/R5K1 w - - 0 1' }, [0]);
  expect(await m.chooseMove({ level, maxDepth: 1 })).toBe('Ra1xa2');
});
