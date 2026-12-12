import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Engine, Game } from './game';
import { search, resetSearchState } from './ai/search';
import { setRules } from './rules/engine';
import { CLASSIC_CHESS, fromFen } from './rules/setup';

/** Stands in for a real Worker: it records what it was sent; the test sends its "ready" message or its error. */
class ReadyWorker extends EventTarget {
  static made: ReadyWorker[] = [];
  posted: unknown[] = [];
  terminated = false;
  onerror: ((event: Event) => void) | null = null;
  constructor() { super(); ReadyWorker.made.push(this); }
  postMessage(m: unknown): void { this.posted.push(m); }
  terminate(): void { this.terminated = true; }
  ready(): void { this.dispatchEvent(new MessageEvent('message', { data: { ready: true } })); }
  fail(): void { const event = new Event('error'); this.onerror?.(event); this.dispatchEvent(event); }
}

const withWorkers = async (fn: () => void | Promise<void>): Promise<void> => {
  const prev = (globalThis as Record<string, unknown>).Worker;
  (globalThis as Record<string, unknown>).Worker = ReadyWorker;
  ReadyWorker.made = [];
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try { await fn(); } finally { (globalThis as Record<string, unknown>).Worker = prev; vi.useRealTimers(); }
};

describe('Engine for the new page (decision 44)', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('the old engine (no option) still gives up the move time plus 2,500 ms after the request', () => withWorkers(() => {
    const engine = new Engine(), game = new Game(CLASSIC_CHESS);
    void engine.think(game, { timeMs: 800 });
    vi.advanceTimersByTime(800 + 2499);
    expect(ReadyWorker.made[0].terminated).toBe(false);
    vi.advanceTimersByTime(1);
    expect(ReadyWorker.made[0].terminated).toBe(true);
    expect((ReadyWorker.made[0].posted[0] as { opts: object }).opts).not.toHaveProperty('workClock');
  }));

  it('bounds a worker with no ready message from the request by the move time plus 8,000 ms', () => withWorkers(async () => {
    const engine = new Engine({ waitReady: true }), game = new Game(CLASSIC_CHESS);
    const answer = engine.think(game, { timeMs: 1 });
    const worker = ReadyWorker.made[0];
    vi.advanceTimersByTime(1 + 7999);
    expect(worker.terminated).toBe(false);
    vi.advanceTimersByTime(1); // no answer 8 s past the move time: the page thread searches
    expect(worker.terminated).toBe(true);
    expect((await answer).move).toBeTruthy();
  }));

  it('a late ready message does not extend the request deadline', () => withWorkers(async () => {
    const engine = new Engine({ waitReady: true }), game = new Game(CLASSIC_CHESS);
    const answer = engine.think(game, { timeMs: 1 });
    vi.advanceTimersByTime(7000); ReadyWorker.made[0].ready();
    vi.advanceTimersByTime(1001); expect(ReadyWorker.made[0].terminated).toBe(true);
    expect((await answer).move).toBeTruthy();
  }));

  it('starts the timer at the request when the worker was ready before it', () => withWorkers(() => {
    const engine = new Engine({ waitReady: true }), game = new Game(CLASSIC_CHESS);
    engine.prepare(game);
    ReadyWorker.made[0].ready();
    vi.advanceTimersByTime(30_000);
    void engine.think(game, { timeMs: 800 });
    vi.advanceTimersByTime(800 + 7999);
    expect(ReadyWorker.made[0].terminated).toBe(false);
    vi.advanceTimersByTime(1);
    expect(ReadyWorker.made[0].terminated).toBe(true);
  }));

  it('gives the search to the page thread at once when the worker fails before it is ready', () => withWorkers(async () => {
    const engine = new Engine({ waitReady: true }), game = new Game(CLASSIC_CHESS);
    const answer = engine.think(game, { timeMs: 1 });
    ReadyWorker.made[0].fail();
    expect(ReadyWorker.made[0].terminated).toBe(true);
    expect((await answer).move).toBeTruthy();
  }));

  it('prepare starts the worker of the game before its first search, and the search uses that worker', () => withWorkers(() => {
    const engine = new Engine({ waitReady: true }), game = new Game(CLASSIC_CHESS), next = new Game(CLASSIC_CHESS);
    engine.prepare(game);
    engine.prepare(game);
    expect(ReadyWorker.made).toHaveLength(1);
    expect(ReadyWorker.made[0].posted).toHaveLength(0);
    void engine.think(game, { timeMs: 800 });
    expect(ReadyWorker.made).toHaveLength(1);
    expect(ReadyWorker.made[0].posted).toHaveLength(1);
    engine.prepare(next); // another game: a new worker and search tables
    expect(ReadyWorker.made).toHaveLength(2);
    expect(ReadyWorker.made[0].terminated).toBe(true);
  }));

  it('option inline false: a search with no worker rejects and never runs on the page thread', () => withWorkers(async () => {
    // Each case below gives the search to the page thread in the default engine (the tests above): that search answers with a move.
    {
      const engine = new Engine({ waitReady: true, workClock: true, inline: false }), game = new Game(CLASSIC_CHESS);
      // The worker fails before it is ready: the old engine would search on the page thread at once.
      const failed = engine.think(game, { timeMs: 1 });
      ReadyWorker.made[0].fail();
      await expect(failed).rejects.toThrow(/inline/);
      // The worker misses its deadline (move time plus 8,000 ms). A new game spawns a second worker and arms that deadline.
      const late = engine.think(new Game(CLASSIC_CHESS), { timeMs: 1 });
      let state = 'pending';
      const settled = late.then(() => (state = 'resolved'), () => (state = 'rejected'));
      vi.advanceTimersByTime(1 + 7999);
      await Promise.resolve();
      expect(state).toBe('pending');
      expect(ReadyWorker.made[1].terminated).toBe(false);
      vi.advanceTimersByTime(1);
      await settled;
      expect(state).toBe('rejected');
      expect(ReadyWorker.made[1].terminated).toBe(true);
      // No worker starts at all (a sandbox).
      (globalThis as Record<string, unknown>).Worker = class { constructor() { throw new Error('no workers here'); } };
      const none = engine.think(new Game(CLASSIC_CHESS), { timeMs: 1 });
      const noneSettled = none.then(() => 'resolved', () => 'rejected');
      vi.advanceTimersByTime(30);
      expect(await noneSettled).toBe('rejected');
    }
  }));

  it('dispose removes the page listeners of a waitReady Engine and stops its worker', () => withWorkers(() => {
    const listeners = new Map<string, Set<unknown>>();
    vi.stubGlobal('addEventListener', (type: string, fn: unknown) => { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type)!.add(fn); });
    vi.stubGlobal('removeEventListener', (type: string, fn: unknown) => { listeners.get(type)?.delete(fn); });
    const count = () => [...listeners.values()].reduce((n, set) => n + set.size, 0);
    const engine = new Engine({ waitReady: true, workClock: true, inline: false });
    expect([...listeners.keys()].sort()).toEqual(['beforeunload', 'pagehide', 'pageshow']);
    expect(count()).toBe(3);
    engine.prepare(new Game(CLASSIC_CHESS));
    engine.dispose();
    expect(ReadyWorker.made[0].terminated).toBe(true);
    expect(count()).toBe(0);
    engine.dispose(); // a second dispose changes nothing
    expect(count()).toBe(0);
  }));

  it('cancelling one Engine leaves the request of a second Engine alive (the coach beside Bot Brain)', () => withWorkers(async () => {
    const bot = new Engine({ waitReady: true, workClock: true }), coach = new Engine({ waitReady: true, workClock: true, inline: false });
    const game = new Game(CLASSIC_CHESS);
    void bot.think(game, { timeMs: 50 });
    const graded = coach.think(game, { timeMs: 60 }, game.pos);
    const [botWorker, coachWorker] = ReadyWorker.made;
    bot.cancel();
    expect(botWorker.terminated).toBe(true);
    expect(coachWorker.terminated).toBe(false);
    const { id } = coachWorker.posted[0] as { id: number };
    coachWorker.dispatchEvent(new MessageEvent('message', { data: { id, move: null, score: 7, depth: 1, nodes: 1 } }));
    expect((await graded).score).toBe(7);
  }));

  it('sends workClock with each search when the option is on', () => withWorkers(() => {
    const engine = new Engine({ workClock: true }), game = new Game(CLASSIC_CHESS);
    void engine.think(game, { timeMs: 800 });
    expect((ReadyWorker.made[0].posted[0] as { opts: { workClock?: boolean } }).opts.workClock).toBe(true);
  }));

  it('does not report a worker that fails while the page unloads (WebKit on a reload); the old engine still reports it', () => withWorkers(() => {
    const page = new EventTarget(), reported: Event[] = [];
    vi.stubGlobal('window', page); vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
    page.addEventListener('kingdown-worker-error', event => reported.push(event));
    const engine = new Engine({ waitReady: true }), old = new Engine();
    engine.prepare(new Game(CLASSIC_CHESS));
    ReadyWorker.made[0].fail();
    expect(reported).toHaveLength(1); // a worker that fails in play is reported
    engine.prepare(new Game(CLASSIC_CHESS));
    void old.think(new Game(CLASSIC_CHESS), { timeMs: 800 });
    page.dispatchEvent(new Event('beforeunload'));
    ReadyWorker.made[1].fail();
    expect(ReadyWorker.made[1].terminated).toBe(true);
    expect(reported).toHaveLength(1);
    ReadyWorker.made[2].fail();
    expect(reported).toHaveLength(2);
  }));
});

describe('the worker and the new page (decision 44)', () => {
  it('the worker sends its "ready" message when its code has loaded, before any search', async () => {
    vi.resetModules();
    const posted: unknown[] = [];
    vi.stubGlobal('self', { postMessage: (message: unknown) => posted.push(message), onmessage: null });
    try { await import('./ai/worker'); } finally { vi.unstubAllGlobals(); }
    expect(posted).toEqual([{ ready: true }]);
  });

  it('the engine of the new page waits for "ready" and reads the clock after long move lists', () => {
    expect(readFileSync('src/interface/play/main.ts', 'utf8')).toMatch(/new Engine\(\{ waitReady: true, workClock: true \}\)/);
  });

  it('the new page starts the engine worker when the board shows', () => {
    expect(readFileSync('src/interface/play/main.ts', 'utf8')).toMatch(/board\.ready\(\)[^]*\bengine\.prepare\(game\)/);
  });
});

describe.each([
  ['rnbqkbnr/pppppppp/S7/8/8/8/8/4K3 w - - 0 1', 0],
  ['1nbqkb2/pppppppp/1SSS4/8/8/1sss4/PPPPPPPP/1NBQKB2 w - - 0 1', 3],
] as const)('search option workClock (decision 44)', (crowded, beastChainMax) => {
  // The clock says "past the deadline" at each read after the start.
  const lateClock = () => { let reads = 0; return vi.spyOn(performance, 'now').mockImplementation(() => (reads++ === 0 ? 0 : 1e9)); };
  afterEach(() => { vi.restoreAllMocks(); setRules(); });

  it('reads the clock at the next node after a long move list', () => {
    setRules({ beastChainMax });
    resetSearchState();
    lateClock();
    const result = search(fromFen(crowded), { timeMs: 800, workClock: true });
    expect(result.charged).toBeLessThan(128);
  });

  it('without the option, reads the clock each 128 nodes only (the old page and the tools)', () => {
    setRules({ beastChainMax });
    resetSearchState();
    lateClock();
    // The clock cadence counts the tick (`charged`): a node at the search horizon ticks twice.
    const result = search(fromFen(crowded), { timeMs: 800 });
    expect(result.charged).toBe(128);
    expect(result.nodes).toBeLessThanOrEqual(128);
  });
});

it('uses the same frozen choice in the worker and after worker startup fails', async () => {
  const { gameBotOptions } = await import('./ai/bot-policy');
  await withWorkers(async () => {
    vi.resetModules();
    const game = new Game(CLASSIC_CHESS);
    game.load(game.context.fromFen('7k/8/8/8/4p3/8/3P4/6K1 w - - 0 20'));
    const options = { ...gameBotOptions(game, 'beginner'), timeMs: undefined, maxDepth: 2 };
    const engine = new Engine({ waitReady: true, workClock: true });
    const workerResult = engine.think(game, options);
    const worker = ReadyWorker.made.at(-1)!;
    const self = {
      onmessage: (_message: MessageEvent) => {},
      postMessage: (data: object) => worker.dispatchEvent(new MessageEvent('message', { data })),
    };
    vi.stubGlobal('self', self);
    try {
      await import('./ai/worker');
      self.onmessage(new MessageEvent('message', { data: structuredClone(worker.posted[0]) }));
      const fromWorker = await workerResult;
      const inline = new Engine({ waitReady: true, workClock: true }).think(game, options);
      ReadyWorker.made.at(-1)!.fail();
      const fallback = await inline;
      const receipt = (r: typeof fallback) => [game.context.toLan(game.pos, r.move!), r.score, r.shortlist?.reason];
      expect(receipt(fallback)).toEqual(receipt(fromWorker));
      expect(fallback.shortlist?.depth).toBe(2);
    } finally { vi.unstubAllGlobals(); }
  });
});
