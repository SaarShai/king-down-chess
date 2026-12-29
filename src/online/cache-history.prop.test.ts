import { getEventListeners } from 'node:events';
import { afterEach, expect, it, vi } from 'vitest';
import { onlineClient } from './client';

// Synchronous ports let a handoff land between a reply and its promise continuation.
class Channel {
  port1 = { onmessage: null as null | ((event: { data: unknown }) => void), close() {} };
  port2 = { postMessage: (data: unknown) => this.port1.onmessage?.({ data }), close() {} };
}
const worker = (state: string) => Object.assign(new EventTarget(), {
  state, scriptURL: 'https://kingdown.test/sw.js',
  postMessage: vi.fn<(request: { installing?: boolean }, ports: MessagePort[]) => void>(),
});
function proof(target: ReturnType<typeof worker>, installing: boolean, aborted = false) {
  const call = target.postMessage.mock.calls.at(-1);
  // A cancelled client may have stopped requesting proofs. Deliver any already in flight.
  if (aborted && (!call || !!call[0].installing !== installing)) return () => {};
  const [request, [port]] = call!;
  expect(request.installing).toBe(installing || undefined);
  const policy = installing ? 'public-install-v1' : 'public-build-v1';
  return (valid = true) => port.postMessage({ ...request, policy, version: valid ? 'test' : '' });
}
const flush = () => vi.advanceTimersByTimeAsync(0);
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it.each(['lookup', 'register', 'keys', 'recheck', 'delete'])('stops cache work after signing out during %s', async phase => {
  vi.useFakeTimers();
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  const paused = vi.fn(() => hold);
  let lookups = 0;
  const workers = {
    async getRegistration() {
      const step = ++lookups === 1 ? 'lookup' : 'recheck';
      if (phase === step) await paused();
      if (phase === 'register') throw new Error();
    },
    register: vi.fn(() => paused()),
  };
  const caches = {
    async keys() { if (phase === 'keys') await paused(); return ['kingdown-a', 'kingdown-b']; },
    delete: vi.fn(async () => { if (phase === 'delete') await paused(); }),
  };
  vi.stubGlobal('window', {}); vi.stubGlobal('navigator', { serviceWorker: workers }); vi.stubGlobal('caches', caches);
  const account = new AbortController(), fetch = vi.fn(), failed = vi.fn();
  const client = onlineClient({ token: async () => 'test', fetch, session: () => account.signal });
  void client.games().catch(failed);
  await flush();
  expect(paused).toHaveBeenCalledTimes(1);
  account.abort();
  await flush();
  expect(failed).toHaveBeenCalledExactlyOnceWith(account.signal.reason);
  expect(vi.getTimerCount()).toBe(0);
  expect(getEventListeners(account.signal, 'abort')).toHaveLength(0);
  release();
  await flush();
  expect(workers.register).toHaveBeenCalledTimes(Number(phase === 'register'));
  expect(caches.delete).toHaveBeenCalledTimes(Number(phase === 'delete'));
  expect(fetch).not.toHaveBeenCalled();
});

it.each(['controlled', 'reload', 'empty', 'lookup error', 'first install'])('guards each send from %s', async start => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('window', {}); vi.stubGlobal('location', new URL('https://kingdown.test/'));
  vi.stubGlobal('MessageChannel', Channel);
  const first = start === 'first install', cleanup = start === 'empty' || start === 'lookup error';
  const elapsed = first ? 59_000 : 0, installLeft = 60_000 - elapsed;
  const paths = first ? ['early', 'activate'] : ['direct', 'early', 'activate'];
  for (const path of paths) for (const replyFirst of [false, true]) {
    for (const action of ['live', 'abort handoff', 'abort reply', 'invalid']) for (const offset of [-1, 0]) {
      if (action === 'invalid' && offset === 0) continue;
      vi.setSystemTime(0);
      const trace = [start, path, replyFirst, action, offset].join('/');
      const old = worker(first ? 'installing' : 'activated'), next = worker('installing');
      const registration = Object.assign(new EventTarget(), {
        scope: location.href, updateViaCache: 'none', update: async () => {},
        active: first ? null : old, installing: first ? old : null,
      });
      const names = new Set(cleanup ? ['kingdown-old'] : []);
      const workers = Object.assign(new EventTarget(), {
        controller: start === 'controlled' ? old : null, register: vi.fn().mockRejectedValue(new Error()),
        async getRegistration() {
          if (!names.size) return registration;
          if (start === 'lookup error') throw new Error();
        },
      });
      vi.stubGlobal('navigator', { serviceWorker: workers });
      vi.stubGlobal('caches', { keys: async () => [...names], delete: async (key: string) => names.delete(key) });
      const request = new AbortController(), account = new AbortController();
      // Cancel either the request or the current account while the other is still live.
      const owner = replyFirst ? request : account;
      const send = vi.fn(async () => Response.json([]));
      const received = vi.fn(), failed = vi.fn();
      const client = onlineClient({ token: async () => 'test', fetch: send, session: () => account.signal });
      void client.games(request.signal).then(received, failed);
      const pending = async () => { await flush(); expect(send, trace).not.toHaveBeenCalled(); };
      await pending();
      expect(workers.register).toHaveBeenCalledTimes(Number(start === 'lookup error'));
      const stale = proof(old, first), early = path === 'early';
      if (first) vi.advanceTimersByTime(elapsed);
      if (action === 'abort handoff') {
        owner.abort();
        await pending();
        expect(failed, trace).toHaveBeenCalledTimes(1);
        expect(vi.getTimerCount(), trace).toBe(0);
      }
      if (replyFirst) stale();

      if (path !== 'direct') {
        if (first) old.state = 'redundant';
        registration.installing = next;
        registration.dispatchEvent(new Event('updatefound'));
        await pending();
      }
      const installReply = path === 'direct' ? null : proof(next, true, owner.signal.aborted);
      if (path === 'activate') vi.advanceTimersByTime(installLeft - 1);
      if (!early) {
        registration.installing = null; registration.active = next; next.state = 'activated';
        if (workers.controller) { workers.controller = next; workers.dispatchEvent(new Event('controllerchange')); }
        if (!replyFirst || path !== 'direct') { old.state = 'redundant'; old.dispatchEvent(new Event('statechange')); }
        next.dispatchEvent(new Event('statechange'));
      }
      if (!replyFirst) stale();
      await pending();
      if (installReply && !(early && first)) { installReply(); await pending(); }
      const current = proof(early && !first ? old : next, early, owner.signal.aborted);
      vi.advanceTimersByTime((early ? installLeft : 8_000) + offset);
      await pending();
      current(action !== 'invalid');
      if (action === 'abort reply') owner.abort();
      if (action === 'invalid' && early) { await pending(); vi.advanceTimersByTime(1); }
      await flush();
      // An abort after the deadline cannot change a refusal that already settled.
      const aborted = action === 'abort handoff' || (action === 'abort reply' && offset < 0);
      const allowed = action === 'live' && offset < 0;
      expect(send, trace).toHaveBeenCalledTimes(Number(allowed));
      expect(vi.getTimerCount(), trace).toBe(0);
      for (const signal of [request.signal, account.signal]) expect(getEventListeners(signal, 'abort'), trace).toHaveLength(0);
      for (const [target, event] of [[workers, 'controllerchange'], [registration, 'updatefound'], [old, 'statechange'], [next, 'statechange']] as const)
        expect(getEventListeners(target, event), trace).toHaveLength(0);
      expect(failed, trace).toHaveBeenCalledTimes(Number(!allowed));
      if (allowed) expect(received, trace).toHaveBeenCalledWith([]);
      else if (aborted) expect(failed.mock.calls[0][0], trace).toBe(owner.signal.reason);
      else {
        const code = early ? 'CACHE_INSTALL_DEADLINE' : action === 'invalid' ? 'CACHE_PROOF_BAD_PROOF' : 'CACHE_PROOF_DEADLINE';
        expect(failed.mock.calls[0][0], trace).toMatchObject({ code: 'UNAVAILABLE', status: 503, message: expect.stringContaining(code) });
      }
      stale(); current(); await flush();
      expect(vi.getTimerCount(), trace).toBe(0);
      expect(send, trace).toHaveBeenCalledTimes(Number(allowed));
    }
  }
});
