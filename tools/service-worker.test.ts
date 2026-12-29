import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { CALLBACK_FIELDS } from '../src/account/session';
import { withPrivateCachePolicy } from '../src/online/cache-policy';
import { describe, expect, it, vi } from 'vitest';
import { vercelRoutes } from './plugin-server-build.mjs';

const origin = 'https://kingdown.test';
const version = 'test-build';
const current = `kingdown-${version}`;
const files = ['./', 'index.html', 'assets/main.js', 'assets/main.css', 'assets/workshop.js', 'assets/worker.js', 'ui/pawn.webp'];
const url = (path: string) => new URL(path, `${origin}/`).href;
const template = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
// Keep the deployed worker unchanged so upgrade tests cannot inherit new protocol support.
const liveTemplate = readFileSync(new URL('./fixtures/web-worker/live-70e569bc-sw.js', import.meta.url), 'utf8');

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

/** Node responses have no network URL or basic type. Keep the real body and headers. */
function response(path: string, init: ResponseInit & { type?: ResponseType; redirected?: boolean } = {}, body = 'public bytes') {
  const decorate = (result: Response): Response => {
    const clone = result.clone.bind(result);
    Object.defineProperties(result, {
      url: { value: url(path) }, type: { value: init.type ?? 'basic' }, redirected: { value: init.redirected ?? false },
      clone: { value: () => decorate(clone()) },
    });
    return result;
  };
  return decorate(new Response(body, init));
}

class MemoryCache {
  entries = new Map<string, Response>();
  match = vi.fn(async (request: Request | string) => this.entries.get(typeof request === 'string' ? url(request) : request.url)?.clone());
  put = vi.fn(async (request: Request | string, value: Response) => { this.entries.set(typeof request === 'string' ? url(request) : request.url, value); });
  keys = vi.fn(async () => [...this.entries.keys()].map(key => new Request(key)));
}

function storage() {
  const entries = new Map<string, MemoryCache>();
  return {
    entries,
    keys: vi.fn(async () => [...entries.keys()]),
    delete: vi.fn(async (key: string) => entries.delete(key)),
    open: vi.fn(async (key: string) => {
      if (!entries.has(key)) entries.set(key, new MemoryCache());
      return entries.get(key)!;
    }),
  };
}

type WorkerState = { scriptURL: string; state: ServiceWorkerState };

function worker(caches = storage(), build = version, buildFiles = files, registration = {
  scope: `${origin}/`, installing: null as WorkerState | null, waiting: null as WorkerState | null,
  active: { scriptURL: url('/sw.js'), state: 'activated' } as WorkerState | null,
}, source = template) {
  const script = source.replace("const VERSION = 'dev';", `const VERSION = '${build}';`)
    .replace('const ALLOWLIST = [];', `const ALLOWLIST = ${JSON.stringify(buildFiles)};`)
    .replace('const PRECACHE = [];', `const PRECACHE = ${JSON.stringify(buildFiles.filter(file => file !== 'index.html' && !file.startsWith('audio/')))};`);
  const listeners = new Map<string, (event: any) => void>();
  const fetch = vi.fn(async (request: Request) => response(request.url));
  const claim = vi.fn(async () => {}), skipWaiting = vi.fn(async () => {});
  const timerStarted = deferred();
  let timerId = 0;
  const timers = new Map<number, () => void>();
  // The oldest supported browsers (vite.config.ts buildTarget) have a URL with no canParse. The live worker still needs it.
  class FloorURL extends URL {}
  Object.defineProperty(FloorURL, 'canParse', { value: undefined });
  const saved = { 'kingdown.save': 'saved move', 'kingdown.lessons': 'lesson progress', 'kingdown.workshop': 'design', 'kingdown.sync': 'cloud stamp' };
  const storageAccess = vi.fn(() => { throw new Error('Other storage must stay closed'); });
  runInNewContext(script, {
    Request, Response, URL: source === liveTemplate ? URL : FloorURL, caches, fetch,
    self: { location: new URL(`${origin}/sw.js`), registration, clients: { claim }, skipWaiting, addEventListener: (type: string, listener: (event: any) => void) => listeners.set(type, listener) },
    localStorage: { ...saved, clear: storageAccess, removeItem: storageAccess, setItem: storageAccess },
    sessionStorage: { clear: storageAccess }, indexedDB: { deleteDatabase: storageAccess, open: storageAccess },
    setTimeout: (callback: (value: null) => void, _ms: number, value: null) => {
      const id = ++timerId; timers.set(id, () => callback(value)); timerStarted.resolve(); return id;
    },
    clearTimeout: (id: number) => timers.delete(id),
  });
  const fire = (type: string, fields = {}) => {
    const waits: Promise<unknown>[] = [];
    let result: Promise<Response> | undefined;
    listeners.get(type)!({ ...fields, waitUntil: (promise: Promise<unknown>) => waits.push(promise), respondWith: (promise: Promise<Response>) => { result = promise; } });
    return { response: result, waits, done: async () => { if (result) await result; await Promise.all(waits); } };
  };
  const request = (path: string, init: RequestInit & { mode?: string } = {}) => {
    const req = new Request(url(path), { ...init, mode: init.mode === 'navigate' ? undefined : init.mode as RequestMode });
    if (init.mode === 'navigate') Object.defineProperty(req, 'mode', { value: 'navigate' });
    return fire('fetch', { request: req });
  };
  const message = (fields = {}) => {
    const postMessage = vi.fn();
    const event = fire('message', { data: { type: 'kingdown-cache-policy', requestId: 'fresh-request' }, source: { type: 'window', url: `${origin}/play/` }, ports: [{ postMessage }], ...fields });
    return { ...event, postMessage };
  };
  return { caches, registration, fetch, claim, skipWaiting, fire, request, message, timers, timerStarted, saved, storageAccess };
}

describe('media bypass', () => {
  it.each([
    ['ui/pawn.webp', { Range: 'bytes=0-1' }],
    ['interface/reveal/wide.mp4', {}],
    ['interface/reveal/wide-hevc.mp4', {}],
    ['interface/reveal/wide.webm', {}],
  ] as const)('leaves %s to the browser even on the allowlist', (file, headers) => {
    const w = worker(storage(), version, [...files, file]);
    expect(w.request(file, { headers: new Headers(headers) }).response).toBeUndefined();
    expect(w.fetch).not.toHaveBeenCalled();
  });
});

it('caches painted art at use and leaves uncached banks to the fallback', async () => {
  const w = worker(storage(), version, files);
  const index = 'moments/painted.json';
  const sheet = 'moments/painted/collapse-pawn-white.webp';
  const missing = 'moments/painted/bow-frost-black.webp';
  await w.fire('install').done();
  expect(w.fetch.mock.calls.map(([request]) => request.url)).not.toContain(url(index));
  expect(w.fetch.mock.calls.map(([request]) => request.url)).not.toContain(url(sheet));
  w.fetch.mockImplementation(async request => response(request.url, {
    headers: { 'Content-Type': request.url.endsWith('.json') ? 'application/json; charset=utf-8' : 'image/webp' },
  }));
  await w.request(index).done();
  await w.request(sheet).done();
  w.fetch.mockResolvedValueOnce(response(missing, { headers: { 'Content-Type': 'text/html' } }));
  await w.request(missing).done();
  const cache = await w.caches.open(current);
  expect([...cache.entries.keys()].filter(key => key.includes('/moments/')).sort()).toEqual([url(index), url(sheet)].sort());
  w.fetch.mockRejectedValue(Error('offline'));
  await expect(w.request(index).response).resolves.toHaveProperty('ok', true);
  await expect(w.request(sheet).response).resolves.toHaveProperty('ok', true);
  await expect(w.request(missing).response).rejects.toThrow('offline');
  expect(w.request(sheet + '?token=x').response).toBeUndefined();
  expect(w.request(sheet, { headers: { Authorization: 'test' } }).response).toBeUndefined();
  expect(w.request('moments/other.json').response).toBeUndefined();
});

it.each([
  { controlled: false, installMs: 1000, legacy: false }, { controlled: false, installMs: 12000, legacy: false },
  { controlled: true, installMs: 12000, legacy: false },
  { controlled: true, installMs: 12000, legacy: true }, { controlled: false, installMs: 59000, legacy: true },
])('proves private safety across replacement (controlled: $controlled, install: $installMs ms, live 70e569bc: $legacy)', async ({ controlled, installMs, legacy }) => {
  vi.useFakeTimers();
  const old = Object.assign(new EventTarget(), { scriptURL: url('/sw.js'), state: 'activated' as ServiceWorkerState, postMessage: vi.fn() });
  const next = Object.assign(new EventTarget(), { scriptURL: url('/sw.js'), state: 'installing' as ServiceWorkerState, postMessage: vi.fn() });
  const registration = Object.assign(new EventTarget(), { scope: `${origin}/`, active: old as WorkerState | null, installing: null as WorkerState | null, waiting: null as WorkerState | null, update: vi.fn(async () => {}) });
  const workers = Object.assign(new EventTarget(), { controller: controlled ? old : null, register: vi.fn(async () => registration) });
  const a = worker(storage(), version, files, registration, legacy ? liveTemplate : template);
  await a.fire('install').done(); await a.fire('activate').done();
  const deliveries: Promise<unknown>[] = [];
  const connect = (target: typeof old, runtime: ReturnType<typeof worker>) => target.postMessage.mockImplementation((data, ports) => {
    const event = runtime.fire('message', { data, source: { type: 'window', url: `${origin}/play/` }, ports });
    deliveries.push(event.done().catch(error => error));
  });
  class Port {
    onmessage: ((event: { data: unknown }) => void) | null = null;
    peer!: Port;
    close() { this.onmessage = null; }
    postMessage(data: unknown) { this.peer.onmessage?.({ data }); }
  }
  class Channel {
    port1 = new Port(); port2 = new Port();
    constructor() { this.port1.peer = this.port2; this.port2.peer = this.port1; }
  }
  const flush = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); await Promise.all(deliveries); };
  vi.stubGlobal('window', {}); vi.stubGlobal('navigator', { serviceWorker: workers }); vi.stubGlobal('MessageChannel', Channel); vi.stubGlobal('caches', a.caches);
  connect(old, a);
  try {
    const entry = vi.fn(() => 'account entry allowed');
    expect(await withPrivateCachePolicy(entry)).toBe('account entry allowed');
    expect(entry).toHaveBeenCalledOnce();
    registration.installing = next;
    const b = worker(a.caches, 'next-build', files, registration); connect(next, b);
    await expect(a.message().done()).rejects.toThrow('Worker update in progress');
    const send = vi.fn(() => 'game read sent');
    let outcome: unknown;
    const result = withPrivateCachePolicy(send).catch(error => error.message).then(value => { outcome = value; return value; });
    await flush();
    if (legacy) {
      expect(send).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(installMs);
      expect(outcome).toBeUndefined(); expect(send).not.toHaveBeenCalled();
    } else {
      expect(await result).toBe('game read sent');
      expect(next.state).toBe('installing'); expect(send).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(installMs); expect(send).toHaveBeenCalledOnce();
    }
    await b.fire('install').done();
    registration.installing = null; registration.active = next;
    old.state = 'redundant'; old.dispatchEvent(new Event('statechange'));
    next.state = 'activating';
    if (controlled) { workers.controller = next; workers.dispatchEvent(new Event('controllerchange')); }
    await b.fire('activate').done();
    next.state = 'activated'; next.dispatchEvent(new Event('statechange'));
    await flush(); expect(await result).toBe('game read sent'); expect(send).toHaveBeenCalledOnce();
    if (legacy) expect(next.postMessage.mock.calls.at(-1)![0].installing).toBeUndefined();
    const available = b.message(); await available.done(); expect(available.postMessage).toHaveBeenCalledOnce();
    await flush(); await vi.advanceTimersByTimeAsync(7000);
    expect(await result).toBe('game read sent');
    expect(workers.controller).toBe(controlled ? next : null); expect(next.postMessage).toHaveBeenCalledTimes(legacy ? 2 : 1); expect(send).toHaveBeenCalledOnce();
    expect(a.caches.entries.has(current)).toBe(false);
  } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
});

const privatePaths = ['/api', '/mcp', '/authorize', '/auth', '/oauth', '/consent', '/login', '/logout', '/signin', '/signout', '/callback', '/.well-known', '/internal', '/play', '/g', '/j'];
/** The allowlist with these private paths on it: only the private list of the worker keeps them out of the cache. */
const listed = (...paths: string[]) => [...files, ...paths.map(path => new URL(path, origin).pathname.slice(1))];

describe('private safety during installation', () => {
  it('replies while an offline fetch is held, but keeps activation closed until the complete graph is present', async () => {
    const w = worker(undefined, version, files), started = deferred(), resume = deferred();
    w.fetch.mockImplementationOnce(async request => { started.resolve(); await resume.promise; return response(request.url); });
    const install = w.fire('install'); await started.promise;
    const proof = w.message({ data: { type: 'kingdown-cache-policy', requestId: 'early', installing: true } }); await proof.done();
    expect(proof.postMessage).toHaveBeenCalledExactlyOnceWith({ type: 'kingdown-cache-policy', requestId: 'early', policy: 'public-install-v1', version });
    expect(w.skipWaiting).not.toHaveBeenCalled(); expect(w.claim).not.toHaveBeenCalled();
    await expect(w.fire('activate').done()).rejects.toThrow('Incomplete offline cache');
    resume.resolve(); await install.done(); await w.fire('activate').done(); expect(w.claim).toHaveBeenCalledOnce();
  });
  it.each(['/api/private', '/play/', '/assets/main.js?code=private'])('refuses early proof with a forbidden cache key: %s', async path => {
    const w = worker(undefined, version, listed('/api/private', '/play/')), cache = await w.caches.open(current); cache.entries.set(url(path), response(path));
    const proof = w.message({ data: { type: 'kingdown-cache-policy', requestId: 'early', installing: true } });
    await expect(proof.done()).rejects.toThrow('Forbidden application cache key'); expect(proof.postMessage).not.toHaveBeenCalled();
  });
});

describe('public request boundary', () => {
  const named = [...privatePaths.flatMap(path => [path, `${path}/child`]), '/api/status', '/api/status?muse=1', '/play.html', '/consent.mjs'];
  it.each([...named, '/privacy.html', '/terms.html', '/delete-data.html', '/support.html', '/muse-connector.html', '/googlea1baf648ae09b150.html', '/assets/unknown.js', '/sw.js'])('bypasses %s with queries and navigation', async path => {
    const w = worker(undefined, version, named.includes(path) ? listed(path) : files);
    // The worker answers a navigation to an online page from the network, with its offline page as the fallback.
    const online = /^\/(?:play(?:\/.*)?|g\/[^/]+\/?|j\/?)$/.test(path);
    for (const suffix of ['', '?probe=1']) for (const mode of ['navigate', 'cors'] as const) {
      expect(w.request(path + suffix, { mode }).response === undefined, `${path}${suffix} ${mode}`).toBe(!(online && mode === 'navigate'));
    }
    expect(w.caches.open).not.toHaveBeenCalled();
    expect(w.fetch).toHaveBeenCalledTimes(online ? 2 : 0);
  });

  it.each<RequestInit>([
    { headers: { Authorization: 'Bearer test' } }, { headers: { authorization: '' } },
    { cache: 'no-store' }, { headers: { 'Cache-Control': 'max-age=0, NO-STORE' } },
    { method: 'POST' }, { method: 'PUT' }, { method: 'DELETE' }, { method: 'HEAD' },
  ])('bypasses a public file with %j before cache access', init => {
    const w = worker(undefined, version, files);
    for (const path of ['/assets/main.js', '/?fen=local', '/index.html?fen=local']) {
      expect(w.request(path, init).response).toBeUndefined();
    }
    expect(w.caches.open).not.toHaveBeenCalled();
    expect(w.fetch).not.toHaveBeenCalled();
  });

  it('bypasses foreign URLs and asset queries without a canonical cache read', () => {
    const w = worker(undefined, version, files);
    for (const path of ['https://other.test/assets/main.js', '/assets/main.js?v=1', '/ui/pawn.webp?code=secret']) {
      expect(w.request(path).response).toBeUndefined();
    }
    expect(w.caches.open).not.toHaveBeenCalled();
  });

  it('installs all local files, then takes over, with no other storage change', async () => {
    const w = worker(undefined, version, files);
    const unrelated = await w.caches.open('other-app');
    unrelated.entries.set(url('/private'), response('/private'));
    await w.fire('install').done();
    const cache = w.caches.entries.get(current)!;
    expect([...cache.entries.keys()].sort()).toEqual(files.filter(file => file !== 'index.html').map(url).sort());
    expect(w.skipWaiting).toHaveBeenCalledOnce();
    expect(w.caches.entries.get('other-app')).toBe(unrelated);
    expect(w.saved).toEqual({ 'kingdown.save': 'saved move', 'kingdown.lessons': 'lesson progress', 'kingdown.workshop': 'design', 'kingdown.sync': 'cloud stamp' });
    expect(w.storageAccess).not.toHaveBeenCalled();
  });

  it('bounds concurrent install work and waits for the last public response before takeover', async () => {
    const paths = Array.from({ length: 19 }, (_, index) => `assets/public-${index}.js`);
    const w = worker(undefined, version, paths), held = deferred();
    let active = 0, peak = 0;
    w.fetch.mockImplementation(async request => {
      peak = Math.max(peak, ++active);
      if (request.url === url(paths.at(-1)!)) await held.promise;
      else await Promise.resolve();
      active--; return response(request.url);
    });
    const install = w.fire('install');
    await vi.waitFor(() => expect(w.fetch).toHaveBeenCalledTimes(paths.length));
    expect(peak).toBe(3);
    expect(w.caches.entries.get(current)!.entries.size).toBe(paths.length - 1);
    expect(w.skipWaiting).not.toHaveBeenCalled();
    held.resolve(); await install.done();
    expect([...w.caches.entries.get(current)!.entries.keys()].sort()).toEqual(paths.map(url).sort());
    expect(w.skipWaiting).toHaveBeenCalledOnce();
  });

  it('serves an exact cached asset with Vary ignored and Search kept', async () => {
    const w = worker(undefined, version, files), cache = await w.caches.open(current);
    cache.entries.set(url('/assets/main.js'), response('/assets/main.js', { headers: { Vary: 'Origin' } }));
    const event = w.request('/assets/main.js'); await event.done();
    expect(await event.response).toBeInstanceOf(Response);
    expect(cache.match).toHaveBeenCalledWith(expect.any(Request), { ignoreVary: true });
    expect(w.fetch).not.toHaveBeenCalled();
    expect(cache.put).not.toHaveBeenCalled();
  });

  // index.html is the old page, which is not in the install: "opens the game offline at each public address".
  it.each(['/', '/?game=local#board'])('fetches the actual local URL and keeps the install shell: %s', async path => {
    const w = worker(undefined, version, files);
    await w.fire('install').done();
    const cache = w.caches.entries.get(current)!; cache.put.mockClear(); w.fetch.mockClear();
    w.fetch.mockImplementation(async request => response(request.url.replace(/#.*$/, '')));
    await w.request(path, { mode: 'navigate' }).done();
    expect(w.fetch.mock.calls[0][0].url).toBe(url(path));
    expect(cache.put).not.toHaveBeenCalled();
    w.fetch.mockRejectedValue(new Error('offline'));
    const offline = w.request(path, { mode: 'navigate' }); await offline.done();
    expect(await (await offline.response)!.text()).toBe('public bytes');
  });

  it.each(['code', 'state', 'error', 'error_code', 'error_description', 'sb_flow_id', 'access_token', 'refresh_token', 'id_token', 'token', 'token_hash'])('does not save a root callback with %s', async key => {
    const w = worker(undefined, version, files);
    await w.request(`/?${key}=private`, { mode: 'navigate' }).done();
    expect(w.caches.entries.get(current)!.put).not.toHaveBeenCalled();
  });
});

const badResponses: [string, (path: string) => Response][] = [
  ['no-store', path => response(path, { headers: { 'Cache-Control': 'public, NO-StOrE, max-age=60' } })],
  ['failed status', path => response(path, { status: 500 })],
  ['non-basic type', path => response(path, { type: 'cors' })],
  ['redirect', path => response(path, { redirected: true })],
  ['private destination', () => response('/play.html')],
  ['different public destination', path => response(path === url('/assets/workshop.js') ? '/assets/main.js' : '/assets/workshop.js')],
];

describe('cache writes', () => {
  it.each(badResponses)('refuses %s on install, page and asset writes', async (_name, make) => {
    for (const path of [null, '/', '/assets/main.js']) {
      const w = worker();
      const old = await w.caches.open('kingdown-old'); old.entries.set(url('/api/private?one'), response('/api/private?one'));
      w.fetch.mockImplementation(async request => make(request.url));
      const event = path === null ? w.fire('install') : w.request(path, { mode: path === '/' ? 'navigate' : 'cors' });
      if (path === null) await expect(event.done()).rejects.toThrow('Unsafe offline response');
      else { await event.done(); expect(await event.response).toBeInstanceOf(Response); }
      expect(w.caches.entries.get(current)!.put).not.toHaveBeenCalled();
      expect(w.skipWaiting).not.toHaveBeenCalled();
      expect(w.caches.entries.get('kingdown-old')).toBe(old);
    }
  });

  it('fails install if a required file is missing, with no purge or takeover', async () => {
    const w = worker(); await w.caches.open('kingdown-old');
    w.fetch.mockImplementation(async request => request.url.endsWith('worker.js') ? response(request.url, { status: 404 }) : response(request.url));
    await expect(w.fire('install').done()).rejects.toThrow('Unsafe offline response');
    expect(w.caches.entries.get(current)!.entries.has(url('/assets/main.js'))).toBe(true);
    expect(w.skipWaiting).not.toHaveBeenCalled();
    expect(w.caches.delete).not.toHaveBeenCalled();
    expect(w.caches.entries.has('kingdown-old')).toBe(true);
  });

  it('keeps the old shell and assets after new HTML loads and the new install fails', async () => {
    const a = worker(), shellA = '<script src="/assets/main.js"></script>', shellB = '<script src="/assets/main-B.js"></script>';
    a.fetch.mockImplementation(async request => response(request.url, {}, request.url === url('/') ? shellA : 'A asset'));
    await a.fire('install').done(); await a.fire('activate').done();
    const cache = a.caches.entries.get(current)!; cache.put.mockClear();
    a.fetch.mockResolvedValue(response('/', {}, shellB));
    const online = a.request('/', { mode: 'navigate' }); await online.done();
    expect(await (await online.response)!.text()).toBe(shellB);
    expect(cache.put).not.toHaveBeenCalled();

    a.registration.installing = { scriptURL: url('/sw.js'), state: 'installing' };
    const b = worker(a.caches, 'next-build', files.map(file => file.replace('main.js', 'main-B.js')), a.registration);
    b.fetch.mockImplementation(async request => request.url === url('/') ? response('/', {}, shellB) : response(request.url, { status: 404 }));
    await expect(b.fire('install').done()).rejects.toThrow('Unsafe offline response');
    expect(b.skipWaiting).not.toHaveBeenCalled();
    a.registration.installing = null;
    const policy = a.message(); await policy.done(); expect(policy.postMessage).toHaveBeenCalledOnce();
    a.fetch.mockRejectedValue(new Error('offline'));
    for (const file of files.filter(file => file !== 'index.html' && !file.startsWith('audio/'))) {
      const offline = a.request(file); await offline.done();
      expect(await (await offline.response)!.text()).toBe(file === './' ? shellA : 'A asset');
    }
    expect(a.request('/assets/main-B.js').response).toBeUndefined();
    expect(cache.put).not.toHaveBeenCalled();
  });

  it('fails install on network or cache-write failure', async () => {
    for (const failure of ['network', 'write']) {
      const w = worker(), cache = await w.caches.open(current);
      if (failure === 'network') w.fetch.mockRejectedValue(new Error('network failed'));
      else cache.put.mockRejectedValue(new Error('quota'));
      await expect(w.fire('install').done()).rejects.toThrow();
      expect(w.skipWaiting).not.toHaveBeenCalled();
    }
  });

  it('starts with an empty cache after an install whose cache did not keep its files', async () => {
    const old = await storage().open('kingdown-old'), w = worker(), left = await w.caches.open(current), put = left.put.getMockImplementation()!;
    w.caches.entries.set('kingdown-old', old);
    // WebKit: the cache that an install left when the line broke. It takes this file without an error and does not have it.
    left.put.mockImplementation(async (request, value) => { if (!String(request).endsWith('main.js')) await put(request, value); });
    await expect(w.fire('install').done()).rejects.toThrow('Incomplete offline cache');
    expect(w.skipWaiting).not.toHaveBeenCalled(); expect([...w.caches.entries.keys()]).toEqual(['kingdown-old']);
    const next = worker(w.caches); await next.fire('install').done();
    expect(next.skipWaiting).toHaveBeenCalledOnce(); expect(next.caches.entries.get(current)!.entries.has(url('/assets/main.js'))).toBe(true);
  });

  it('also starts with an empty cache when the code of the Painted board is the part that the cache did not keep', async () => {
    const code = 'assets/painted-board.js', skin = 'interface/stone-refined-light.webp', all = [...files, code, skin];
    const source = template.replace('const PAINTED_CODE = [];', `const PAINTED_CODE = ${JSON.stringify([code])};`).replace('const PRECACHE = [];', `const PRECACHE = ${JSON.stringify(files.filter(file => file !== 'index.html'))};`);
    const w = worker(storage(), version, all, undefined, source), left = await w.caches.open(current), put = left.put.getMockImplementation()!;
    (await w.caches.open('kingdown-old')).entries.set(url(skin), response(skin));
    left.put.mockImplementation(async (request, value) => { if (!(typeof request === 'string' ? request : request.url).endsWith(code)) await put(request, value); });
    await expect(w.fire('install').done()).rejects.toThrow('The code of the Painted board did not come');
    expect(w.skipWaiting).not.toHaveBeenCalled(); expect([...w.caches.entries.keys()]).toEqual(['kingdown-old']);
    const next = worker(w.caches, version, all, undefined, source); await next.fire('install').done();
    expect(next.skipWaiting).toHaveBeenCalledOnce(); expect(next.caches.entries.get(current)!.entries.has(url(code))).toBe(true);
  });

  it('keeps a successful network response when an asset write fails', async () => {
    const w = worker(), cache = await w.caches.open(current);
    cache.put.mockRejectedValue(new Error('quota'));
    const event = w.request('/assets/main.js'); await event.done();
    expect((await event.response)!.status).toBe(200);
    expect(cache.put).toHaveBeenCalledOnce();
  });

  it.each(['/', '/assets/main.js'])('keeps a successful network response when cache access fails: %s', async path => {
    const w = worker(); w.caches.open.mockRejectedValue(new Error('storage blocked'));
    const event = w.request(path); await event.done();
    expect((await event.response)!.status).toBe(200);
  });

  it('waits for asset writes before it completes the fetch', async () => {
    const w = worker(), cache = await w.caches.open(current), write = deferred(), started = deferred();
    cache.put.mockImplementation(async () => { started.resolve(); await write.promise; });
    const event = w.request('/assets/main.js');
    await started.promise;
    let finished = false; event.response!.then(() => { finished = true; });
    await Promise.resolve(); expect(finished).toBe(false);
    write.resolve(); await event.done(); expect(finished).toBe(true);
  });

  it('returns a cached local link on timeout and keeps it after the late response', async () => {
    const w = worker(), cache = await w.caches.open(current), network = deferred<Response>();
    cache.entries.set(url('/'), response('/'));
    w.fetch.mockReturnValue(network.promise);
    const event = w.request('/?game=local', { mode: 'navigate' });
    await w.timerStarted.promise;
    for (const timeout of w.timers.values()) timeout();
    expect((await event.response)!.status).toBe(200);
    expect(event.waits).toHaveLength(1);
    expect(cache.put).not.toHaveBeenCalled();
    network.resolve(response('/?game=local', {}, 'new shell')); await event.done();
    expect([...cache.entries.keys()]).toEqual([url('/')]);
    expect(await cache.entries.get(url('/'))!.clone().text()).toBe('public bytes');
    expect(cache.put).not.toHaveBeenCalled();
  });
});

describe('purge and policy proof', () => {
  it.each([false, true])('keeps offline files after a pending delete removes the incoming cache (fresh A global: %s)', async restart => {
    let a = worker();
    a.fetch.mockImplementation(async request => response(request.url, {}, 'A bytes'));
    await a.fire('install').done(); await a.fire('activate').done();
    if (restart) a = worker(a.caches, version, files, a.registration);
    const incoming = await a.caches.open('kingdown-next-build');
    incoming.entries.set(url('/'), response('/', {}, 'failed B shell'));
    const started = deferred(), deletion = deferred(), opened = deferred(), resume = deferred();
    a.caches.delete.mockImplementationOnce(async key => { started.resolve(); await deletion.promise; return a.caches.entries.delete(key); });
    const policy = a.message(); await started.promise;
    expect(a.caches.delete).toHaveBeenCalledExactlyOnceWith('kingdown-next-build');

    const replacement: WorkerState = { scriptURL: url('/sw.js'), state: 'installing' };
    a.registration.installing = replacement;
    const nextFiles = files.map(file => file.replace('main.js', 'main-B.js'));
    const b = worker(a.caches, 'next-build', nextFiles, a.registration);
    b.fetch.mockImplementation(async request => response(request.url, {}, 'B bytes'));
    b.fetch.mockImplementationOnce(async request => { opened.resolve(); await resume.promise; return response(request.url, {}, 'B bytes'); });
    const install = b.fire('install'); await opened.promise;
    expect(a.caches.entries.get('kingdown-next-build')).toBe(incoming);
    deletion.resolve(); await expect(policy.done()).rejects.toThrow('Worker update in progress');
    expect(policy.postMessage).not.toHaveBeenCalled();
    resume.resolve(); await expect(install.done()).rejects.toThrow('Incomplete offline cache');
    expect(b.skipWaiting).not.toHaveBeenCalled(); expect(b.claim).not.toHaveBeenCalled();
    expect([...incoming.entries.keys()].sort()).toEqual(nextFiles.filter(file => file !== 'index.html').map(url).sort());
    expect([...a.caches.entries.get(current)!.entries.keys()].sort()).toEqual(files.filter(file => file !== 'index.html').map(url).sort());
    expect(a.caches.delete).not.toHaveBeenCalledWith(current);

    replacement.state = 'redundant'; a.registration.installing = null;
    const retained = a.message(); await retained.done(); expect(retained.postMessage).toHaveBeenCalledOnce();
    a.fetch.mockRejectedValue(new Error('offline'));
    for (const file of files.filter(file => file !== 'index.html' && !file.startsWith('audio/'))) {
      const offline = a.request(file); await offline.done();
      expect(await (await offline.response)!.text()).toBe('A bytes');
    }

    const clean: WorkerState = { scriptURL: url('/sw.js'), state: 'installing' };
    a.registration.installing = clean;
    const next = worker(a.caches, 'next-build', nextFiles, a.registration);
    next.fetch.mockImplementation(async request => response(request.url, {}, 'B bytes'));
    await next.fire('install').done(); expect(next.skipWaiting).toHaveBeenCalledOnce();
    a.registration.installing = null; a.registration.waiting = clean; clean.state = 'installed';
    a.registration.active!.state = 'redundant'; a.registration.active = clean; a.registration.waiting = null;
    clean.state = 'activating'; await next.fire('activate').done(); clean.state = 'activated';
    expect(next.claim).toHaveBeenCalledOnce(); expect(a.caches.entries.has(current)).toBe(false);
    expect([...a.caches.entries.get('kingdown-next-build')!.entries.keys()].sort()).toEqual(nextFiles.filter(file => file !== 'index.html').map(url).sort());
    const proof = next.message(); await proof.done();
    expect(proof.postMessage).toHaveBeenCalledExactlyOnceWith({ type: 'kingdown-cache-policy', requestId: 'fresh-request', policy: 'public-build-v1', version: 'next-build' });
    next.fetch.mockRejectedValue(new Error('offline'));
    for (const file of nextFiles.filter(file => file !== 'index.html' && !file.startsWith('audio/'))) {
      const offline = next.request(file); await offline.done();
      expect(await (await offline.response)!.text()).toBe('B bytes');
    }
  });

  it.each(['cache name', ...files.filter(file => file !== 'index.html')])('refuses activation and policy proof with an incomplete own cache: %s', async missing => {
    const w = worker(); await w.fire('install').done();
    if (missing === 'cache name') w.caches.entries.delete(current);
    else w.caches.entries.get(current)!.entries.delete(url(missing));
    await w.caches.open('kingdown-old');
    await expect(w.fire('activate').done()).rejects.toThrow('Incomplete offline cache');
    const policy = w.message(); await expect(policy.done()).rejects.toThrow('Incomplete offline cache');
    expect(w.caches.delete).not.toHaveBeenCalled(); expect(w.claim).not.toHaveBeenCalled();
    expect(w.caches.entries.has('kingdown-old')).toBe(true); expect(policy.postMessage).not.toHaveBeenCalled();
  });

  it('keeps the incoming cache and refuses proof until the new worker takes over', async () => {
    const a = worker(), opened = deferred(), resume = deferred();
    await a.fire('install').done(); await a.fire('activate').done();
    const replacement: WorkerState = { scriptURL: url('/sw.js'), state: 'installing' };
    a.registration.installing = replacement;
    const nextFiles = files.map(file => file.replace('main.js', 'main-B.js'));
    const b = worker(a.caches, 'next-build', nextFiles, a.registration);
    b.fetch.mockImplementationOnce(async request => { opened.resolve(); await resume.promise; return response(request.url); });
    const install = b.fire('install'); await opened.promise;
    const incoming = a.caches.entries.get('kingdown-next-build')!;
    const installing = a.message(); await expect(installing.done()).rejects.toThrow('Worker update in progress');
    expect(installing.postMessage).not.toHaveBeenCalled();
    expect(a.caches.delete).not.toHaveBeenCalled();
    expect(a.caches.entries.get('kingdown-next-build')).toBe(incoming);

    resume.resolve(); await install.done();
    expect(b.skipWaiting).toHaveBeenCalledOnce();
    replacement.state = 'installed'; a.registration.waiting = replacement; a.registration.installing = null;
    const waiting = a.message(); await expect(waiting.done()).rejects.toThrow('Worker update in progress');
    expect(waiting.postMessage).not.toHaveBeenCalled();
    expect(a.caches.delete).not.toHaveBeenCalled();
    expect([...incoming.entries.keys()].sort()).toEqual(nextFiles.filter(file => file !== 'index.html').map(url).sort());

    a.registration.active!.state = 'redundant'; a.registration.active = replacement; a.registration.waiting = null;
    replacement.state = 'activating'; await b.fire('activate').done(); replacement.state = 'activated';
    expect(b.claim).toHaveBeenCalledOnce();
    expect(a.caches.entries.get('kingdown-next-build')).toBe(incoming);
    const stale = a.message(); await expect(stale.done()).rejects.toThrow('Worker update in progress');
    expect(stale.postMessage).not.toHaveBeenCalled();
    const policy = b.message(); await policy.done();
    expect(policy.postMessage).toHaveBeenCalledExactlyOnceWith({ type: 'kingdown-cache-policy', requestId: 'fresh-request', policy: 'public-build-v1', version: 'next-build' });
    expect(a.caches.entries.has(current)).toBe(false);
    b.fetch.mockRejectedValue(new Error('offline'));
    for (const file of nextFiles.filter(file => file !== 'index.html' && !file.startsWith('audio/'))) {
      const offline = b.request(file); await offline.done();
      expect(await (await offline.response)!.text()).toBe('public bytes');
    }
  });

  it.each(['message', 'activate'])('refuses %s if an install starts during cache enumeration', async type => {
    const a = worker(), started = deferred(), resume = deferred();
    await a.fire('install').done();
    await a.caches.open('kingdown-old');
    a.caches.keys.mockImplementationOnce(async () => { const names = [...a.caches.entries.keys()]; started.resolve(); await resume.promise; return names; });
    const event = type === 'message' ? a.message() : a.fire('activate'); await started.promise;
    a.registration.installing = { scriptURL: url('/sw.js'), state: 'installing' };
    const b = worker(a.caches, 'next-build', files, a.registration); await b.fire('install').done();
    resume.resolve(); await expect(event.done()).rejects.toThrow('Worker update in progress');
    expect(a.caches.delete).not.toHaveBeenCalled();
    expect(a.claim).not.toHaveBeenCalled();
    if ('postMessage' in event) expect(event.postMessage).not.toHaveBeenCalled();
    expect([...a.caches.entries.get('kingdown-next-build')!.entries.keys()].sort()).toEqual(files.filter(file => file !== 'index.html').map(url).sort());
  });

  it.each(['message', 'activate'])('stops %s before it deletes a cache that an install uses', async type => {
    const a = worker(), started = deferred(), resume = deferred();
    await a.fire('install').done();
    await a.caches.open('kingdown-old'); await a.caches.open('kingdown-next-build');
    a.caches.delete.mockImplementationOnce(async key => { started.resolve(); await resume.promise; return a.caches.entries.delete(key); });
    const event = type === 'message' ? a.message() : a.fire('activate'); await started.promise;
    a.registration.installing = { scriptURL: url('/sw.js'), state: 'installing' };
    const b = worker(a.caches, 'next-build', files, a.registration); await b.fire('install').done();
    resume.resolve(); await expect(event.done()).rejects.toThrow('Worker update in progress');
    expect(a.caches.delete).toHaveBeenCalledExactlyOnceWith('kingdown-old');
    expect(a.claim).not.toHaveBeenCalled();
    if ('postMessage' in event) expect(event.postMessage).not.toHaveBeenCalled();
    expect([...a.caches.entries.get('kingdown-next-build')!.entries.keys()].sort()).toEqual(files.filter(file => file !== 'index.html').map(url).sort());
  });

  it.each(['current keys', 'final names'])('refuses proof if the active worker changes during %s', async phase => {
    const a = worker(), cache = await a.caches.open(current);
    await a.fire('install').done();
    const replace = async () => {
      a.registration.active = { scriptURL: url('/sw.js'), state: 'activated' };
      await a.caches.open('kingdown-next-build');
    };
    if (phase === 'current keys') cache.keys.mockImplementationOnce(async () => { await replace(); return [...cache.entries.keys()].map(key => new Request(key)); });
    else a.caches.keys.mockImplementationOnce(async () => [...a.caches.entries.keys()])
      .mockImplementationOnce(async () => { await replace(); return [...a.caches.entries.keys()]; });
    const event = a.message(); await expect(event.done()).rejects.toThrow('Worker update in progress');
    expect(event.postMessage).not.toHaveBeenCalled();
    expect(a.caches.entries.has('kingdown-next-build')).toBe(true);
    expect(a.caches.delete).not.toHaveBeenCalled();
  });

  it('purges all old application caches, then claims, without other storage access', async () => {
    const w = worker(); await w.fire('install').done();
    for (const key of ['kingdown-old', 'kingdown-older', 'other-app']) await w.caches.open(key);
    await w.fire('activate').done();
    expect([...w.caches.entries.keys()].sort()).toEqual([current, 'other-app'].sort());
    expect(w.caches.keys).toHaveBeenCalledTimes(2);
    expect(w.claim).toHaveBeenCalledOnce();
    expect(w.storageAccess).not.toHaveBeenCalled();
  });

  it('holds activation and concurrent policy replies until deletion and final checks end', async () => {
    const w = worker(), deletion = deferred<boolean>(), started = deferred();
    await w.fire('install').done();
    await w.caches.open('kingdown-old');
    w.caches.delete.mockImplementation(async key => { started.resolve(); await deletion.promise; return w.caches.entries.delete(key); });
    const activation = w.fire('activate'), first = w.message(), second = w.message({ data: { type: 'kingdown-cache-policy', requestId: 'second-request' } });
    await started.promise;
    expect(w.claim).not.toHaveBeenCalled();
    expect(first.postMessage).not.toHaveBeenCalled(); expect(second.postMessage).not.toHaveBeenCalled();
    expect(w.caches.delete).toHaveBeenCalledOnce();
    deletion.resolve(true); await activation.done(); await first.done(); await second.done();
    expect(first.postMessage).toHaveBeenCalledExactlyOnceWith({ type: 'kingdown-cache-policy', requestId: 'fresh-request', policy: 'public-build-v1', version });
    expect(second.postMessage.mock.calls[0][0].requestId).toBe('second-request');
    expect(w.claim).toHaveBeenCalledOnce();
  });

  it.each(['missing file', 'forbidden key'])('refuses claim and policy proof if the own cache changes during deletion: %s', async failure => {
    const w = worker(), started = deferred(), resume = deferred();
    await w.fire('install').done(); await w.caches.open('kingdown-old');
    w.caches.delete.mockImplementationOnce(async key => { started.resolve(); await resume.promise; return w.caches.entries.delete(key); });
    const activation = w.fire('activate'), policy = w.message(); await started.promise;
    const cache = w.caches.entries.get(current)!;
    if (failure === 'missing file') {
      w.caches.entries.delete(current);
      const replacement = await w.caches.open(current);
      for (const [key, value] of cache.entries) if (key !== url('/assets/worker.js')) replacement.entries.set(key, value);
    } else cache.entries.set(url('/api/private'), response('/api/private'));
    resume.resolve(); await expect(activation.done()).rejects.toThrow(); await expect(policy.done()).rejects.toThrow();
    expect(w.claim).not.toHaveBeenCalled(); expect(policy.postMessage).not.toHaveBeenCalled();
  });

  it.each(['throw', 'false', 'new cache'])('gives no success on a failed purge (%s), then can try again', async failure => {
    const w = worker(); await w.fire('install').done(); await w.caches.open('kingdown-old');
    w.caches.delete.mockImplementationOnce(async key => {
      if (failure === 'throw') throw new Error('delete failed');
      if (failure === 'new cache') { w.caches.entries.delete(key); w.caches.entries.set('kingdown-late', new MemoryCache()); return true; }
      return false;
    });
    const first = w.message(), activation = w.fire('activate');
    await expect(first.done()).rejects.toThrow(); await expect(activation.done()).rejects.toThrow();
    expect(first.postMessage).not.toHaveBeenCalled(); expect(w.claim).not.toHaveBeenCalled();
    const retry = w.message(); await retry.done();
    expect(retry.postMessage).toHaveBeenCalledOnce();
    expect([...w.caches.entries.keys()]).toEqual([current]);
  });

  it('accepts a false delete only when a fresh enumeration proves absence', async () => {
    const w = worker(); await w.fire('install').done(); await w.caches.open('kingdown-old');
    w.caches.delete.mockImplementationOnce(async key => { w.caches.entries.delete(key); return false; });
    const event = w.message(); await event.done();
    expect(w.caches.keys).toHaveBeenCalledTimes(2);
    expect(event.postMessage).toHaveBeenCalledOnce();
  });

  it.each(['/api/game?one', '/api/game?two', '/play.html', '/assets/unknown.js', '/assets/main.js?code=private', '/index.html?game=local'])('refuses a current cache with a forbidden key: %s', async path => {
    const w = worker(), cache = await w.caches.open(current);
    await w.fire('install').done(); await w.caches.open('kingdown-old');
    cache.entries.set(url(path), response(path));
    await expect(w.fire('activate').done()).rejects.toThrow('Forbidden application cache key');
    const event = w.message(); await expect(event.done()).rejects.toThrow('Forbidden application cache key');
    expect(w.caches.delete).not.toHaveBeenCalled(); expect(w.claim).not.toHaveBeenCalled();
    expect(w.caches.entries.has('kingdown-old')).toBe(true);
    expect(event.postMessage).not.toHaveBeenCalled();
  });

  it('holds success until the current cache enumeration ends', async () => {
    const w = worker(), cache = await w.caches.open(current), keys = deferred<Request[]>(), started = deferred();
    await w.fire('install').done();
    cache.keys.mockImplementationOnce(async () => { started.resolve(); return keys.promise; });
    const event = w.message(); await started.promise;
    expect(event.postMessage).not.toHaveBeenCalled();
    keys.resolve([new Request(url('/api/private'))]);
    await expect(event.done()).rejects.toThrow(); expect(event.postMessage).not.toHaveBeenCalled();
  });

  it.each(['cache names', 'current keys'])('refuses proof when enumeration fails: %s', async failure => {
    const w = worker(), cache = await w.caches.open(current);
    await w.fire('install').done();
    if (failure === 'cache names') w.caches.keys.mockRejectedValue(new Error('storage blocked'));
    else cache.keys.mockRejectedValue(new Error('storage blocked'));
    const event = w.message(); await expect(event.done()).rejects.toThrow('storage blocked');
    expect(event.postMessage).not.toHaveBeenCalled();
  });

  it('checks cache names again after the current cache check', async () => {
    const w = worker(), cache = await w.caches.open(current);
    await w.fire('install').done();
    cache.keys.mockImplementationOnce(async () => [...cache.entries.keys()].map(key => new Request(key)))
      .mockImplementationOnce(async () => { await w.caches.open('kingdown-late'); return [...cache.entries.keys()].map(key => new Request(key)); });
    const event = w.message(); await expect(event.done()).rejects.toThrow('Old application cache remains');
    expect(event.postMessage).not.toHaveBeenCalled();
  });

  it('enumerates on each request and after a worker restart', async () => {
    const w = worker(); await w.fire('install').done(); const first = w.message(); await first.done();
    await w.caches.open('kingdown-after-success');
    const second = w.message(); await second.done();
    expect(w.caches.entries.has('kingdown-after-success')).toBe(false);
    await w.caches.open('kingdown-after-restart');
    const restarted = worker(w.caches), third = restarted.message(); await third.done();
    expect(w.caches.entries.has('kingdown-after-restart')).toBe(false);
    expect(third.postMessage).toHaveBeenCalledOnce();
  });

  it('gives no reply to an interrupted purge; a new global proves the retained caches again', async () => {
    const w = worker(), blocked = deferred<boolean>(), started = deferred();
    await w.fire('install').done();
    await w.caches.open('kingdown-old');
    w.caches.delete.mockImplementationOnce(async () => { started.resolve(); return blocked.promise; });
    const interrupted = w.message(); await started.promise;
    expect(interrupted.postMessage).not.toHaveBeenCalled();
    const restarted = worker(w.caches), next = restarted.message(); await next.done();
    expect(next.postMessage).toHaveBeenCalledOnce();
    blocked.reject(new Error('worker stopped'));
    await expect(interrupted.done()).rejects.toThrow('worker stopped');
    expect(interrupted.postMessage).not.toHaveBeenCalled();
  });

  it.each([
    { data: undefined }, { data: { type: 'other', requestId: 'id' } },
    { data: { type: 'kingdown-cache-policy' } }, { data: { type: 'kingdown-cache-policy', requestId: '' } },
    { data: { type: 'kingdown-cache-policy', requestId: 42 } }, { source: null },
    { source: { type: 'worker', url: `${origin}/` } }, { source: { type: 'window', url: 'https://other.test/' } },
    { source: { type: 'window', url: 'invalid' } }, { ports: [] }, { ports: [{}] },
  ])('ignores an invalid policy request: %j', async fields => {
    const w = worker(), event = w.message(fields); await event.done();
    expect(event.waits).toHaveLength(0); expect(event.postMessage).not.toHaveBeenCalled();
    expect(w.caches.keys).not.toHaveBeenCalled(); expect(w.caches.open).not.toHaveBeenCalled();
  });
});

it('opens the installed game when the host fails, and shows the host answer when nothing is installed', async () => {
  const w = worker();
  w.fetch.mockImplementation(async request => response(request.url, { status: 503 }, 'host fault'));
  expect((await w.request('/', { mode: 'navigate' }).response!).status).toBe(503);
  w.fetch.mockImplementation(async request => response(request.url, {}, 'the game'));
  await w.fire('install').done();
  w.fetch.mockImplementation(async request => response(request.url, { status: 503 }, 'host fault'));
  expect(await (await w.request('/', { mode: 'navigate' }).response!).text()).toBe('the game');
});

it('opens the game offline at each public address, and preserves the private-cache proof', async () => {
  // The install keeps one copy of the page, as './'.
  const script = template.replace('const ALLOWLIST = [];', `const ALLOWLIST = ${JSON.stringify([...files, 'next.html'])};`);
  const w = worker(storage(), version, files, undefined, script);
  w.fetch.mockImplementation(async (request: Request) => response(request.url, {}, new URL(request.url).pathname));
  await w.fire('install').done();
  w.fetch.mockRejectedValue(new Error('offline'));
  for (const path of ['/', '/next.html']) {
    const request = w.request(path); expect(await (await request.response!).text()).toBe('/'); await request.done();
  }
  // The old page is not in the install: without a visit, its address goes to the game.
  const old = w.request('/index.html', { mode: 'navigate' }), answer = await old.response!; await old.done();
  expect([answer.status, answer.headers.get('Location')]).toEqual([302, url('/')]);
  for (const path of ['/play', '/g/game', '/j', '/api/status', '/api/status?muse=1', '/authorize']) expect(w.request(path).response).toBeUndefined();
  const proof = w.message(); await proof.done();
  expect(proof.postMessage).toHaveBeenCalledWith(expect.objectContaining({ policy: 'public-build-v1', version }));
  expect(w.storageAccess).not.toHaveBeenCalled();
});

function overlappingDownloads() {
  const path = 'ui/pawn.webp', w = worker();
  return {
    path, w, old: deferred<Response>(), fresh: deferred<Response>(),
    request: () => w.request(path).response!,
    flush: () => new Promise<void>(done => setImmediate(done)),
  };
}

it('uses the first cached copy even when a replacement never finishes', async () => {
  const { path, w, old, fresh, request, flush } = overlappingDownloads();
  w.fetch.mockImplementationOnce(() => old.promise).mockImplementationOnce(() => fresh.promise);
  const first = request();
  await flush();
  const second = request(), early = request();
  const [retry] = w.timers.values();
  retry();
  await flush();
  const late = request();
  expect(w.fetch).toHaveBeenCalledTimes(2);
  expect(w.timers.size).toBe(2);
  old.resolve(response(path, {}, 'first'));
  expect(await (await first).text()).toBe('first');
  await flush();
  expect(w.timers.size).toBe(0);
  for (const promise of [early, late, request()]) expect(await (await promise).text()).toBe('first');
  expect(w.fetch).toHaveBeenCalledTimes(2);
  fresh.resolve(response(path, { status: 503 }, 'busy'));
  expect((await second).status).toBe(503);
});

it.each([true, false])('an older download wakes a new group only if cached: %s', async saved => {
  const { path, w, old, fresh, request, flush } = overlappingDownloads();
  w.fetch.mockImplementationOnce(() => old.promise).mockResolvedValueOnce(response(path, { status: 503 }))
    .mockImplementationOnce(() => fresh.promise);
  const first = request();
  await flush();
  const retry = request();
  const [expire] = w.timers.values();
  expire();
  expect((await retry).status).toBe(503);
  const next = request(), waiter = request();
  await flush();
  expect(w.fetch).toHaveBeenCalledTimes(3);
  if (!saved) (await w.caches.open(current)).put.mockRejectedValueOnce(new Error('quota'));
  old.resolve(response(path, {}, 'first'));
  expect(await (await first).text()).toBe('first');
  await flush();
  const later = request();
  await flush();
  expect(w.timers.size).toBe(saved ? 0 : 2);
  if (!saved) fresh.resolve(response(path, {}, 'next'));
  for (const promise of [waiter, later]) expect(await (await promise).text()).toBe(saved ? 'first' : 'next');
  if (saved) fresh.resolve(response(path, {}, 'next'));
  expect(await (await next).text()).toBe('next');
  expect(w.fetch).toHaveBeenCalledTimes(3);
  expect(w.timers.size).toBe(0);
});

for (const waiting of [false, true]) for (const retry of ['cached', 'no-store', 'no space', 'timeout']) {
  it.each(['offline', 'no-store', 'server error', 'no space'])(`late %s, retry ${retry}, third request already waiting: ${waiting}`, async late => {
    const { path, w, old, fresh, request, flush } = overlappingDownloads();
    const privateReply = { headers: { 'Cache-Control': 'no-store' } };
    w.fetch.mockImplementationOnce(() => old.promise).mockImplementationOnce(() => fresh.promise);
    const first = request();
    await flush();
    const second = request();
    const early = waiting ? request() : undefined;
    const [expireSecond, expireThird] = w.timers.values();
    expireSecond();
    await flush();
    expect(w.fetch).toHaveBeenCalledTimes(2);

    if (late === 'offline') {
      old.reject(new Error('offline'));
      await expect(first).rejects.toThrow('offline');
    } else {
      if (late === 'no space') (await w.caches.open(current)).put.mockRejectedValueOnce(new Error('quota'));
      old.resolve(response(path, late === 'no-store' ? privateReply : { status: late === 'server error' ? 503 : 200 }, 'old'));
      expect(await (await first).text()).toBe('old');
    }
    await flush();
    const third = early ?? request();
    await flush();
    expect(w.fetch).toHaveBeenCalledTimes(2);
    const [timer] = w.timers.values();
    if (waiting) expect(timer).toBe(expireThird);
    if (retry === 'timeout') {
      timer();
      await flush();
      expect(w.fetch).toHaveBeenCalledTimes(3);
    }
    if (retry === 'no space') (await w.caches.open(current)).put.mockRejectedValueOnce(new Error('quota'));
    fresh.resolve(response(path, retry === 'no-store' ? privateReply : {}, 'new'));
    expect(await (await second).text()).toBe('new');
    expect(await (await third).text()).toBe(retry === 'cached' ? 'new' : 'public bytes');
    expect(w.fetch).toHaveBeenCalledTimes(retry === 'cached' ? 2 : 3);
    expect(w.timers.size).toBe(0);
  });
}

it('downloads a file one time for two requests, and asks the line again when the first download is held', async () => {
  const still = 'ui/pieces/rook-w.webp', w = worker(storage(), version, [...files, still]);
  const first = deferred<Response>(); w.fetch.mockImplementationOnce(() => first.promise);
  const one = w.request(still), two = w.request(still); await w.timerStarted.promise;
  first.resolve(response(still)); await Promise.all([one.response, two.response]);
  expect(w.fetch).toHaveBeenCalledTimes(1);
  expect(w.timers.size).toBe(0);
  // The line holds the next download for ever. A reload asks for the same file.
  const other = 'ui/pawn.webp', before = w.timers.size; w.fetch.mockImplementationOnce(() => new Promise(() => {}));
  w.request(other); await vi.waitFor(() => expect(w.fetch).toHaveBeenCalledTimes(2));
  const reload = w.request(other); await vi.waitFor(() => expect(w.timers.size).toBeGreaterThan(before));
  for (const timeout of w.timers.values()) timeout();
  expect((await reload.response!).ok).toBe(true); expect(w.fetch).toHaveBeenCalledTimes(3);
});

it.each([['assets/main.js', 'the old page'], ['assets/main-of-a-later-build.js', 'the game']])('keeps the old page after a visit when its files are of this build: %s gives %s', async (file, shown) => {
  const w = worker();
  await w.fire('install').done();
  const html = `<script type="module" src="/${file}"></script>`;
  w.fetch.mockImplementation(async (request: Request) => response(request.url, {}, html));
  const visit = w.request('/index.html', { mode: 'navigate' }); expect(await (await visit.response!).text()).toBe(html); await visit.done();
  w.fetch.mockRejectedValue(new Error('offline'));
  const again = w.request('/index.html', { mode: 'navigate' }), answer = await again.response!; await again.done();
  if (shown === 'the old page') expect(await answer.text()).toBe(html); else expect(answer.headers.get('Location')).toBe(url('/'));
});

it('does not keep the old page when the line drops before all its code is here', async () => {
  const script = template.replace('const OLD_PAGE = [];', 'const OLD_PAGE = ["assets/old-board.js"];'), w = worker(storage(), version, [...files, 'assets/old-board.js'], undefined, script);
  const visit = async () => { const ask = w.request('/index.html', { mode: 'navigate' }), answer = await ask.response!; await ask.done(); return answer; };
  const line = (drops: boolean) => w.fetch.mockImplementation(async (request: Request) => { if (drops && request.url.endsWith('old-board.js')) throw new Error('offline'); return response(request.url, {}, '<script type="module" src="/assets/main.js"></script>'); });
  line(true); await visit(); w.fetch.mockRejectedValue(new Error('offline'));
  expect((await visit()).headers.get('Location')).toBe(url('/'));
  line(false); await visit(); w.fetch.mockRejectedValue(new Error('offline'));
  expect((await visit()).status).toBe(200);
});

it.each([true, false])('ends the install for a Painted player only with the code of that board, so the version before it plays on: it comes %s', async comes => {
  const skin = 'interface/stone-refined-light.webp', code = 'assets/painted-board-New12345.js';
  const script = template.replace('const ALLOWLIST = [];', `const ALLOWLIST = ${JSON.stringify([...files, skin, code])};`).replace('const PAINTED_CODE = [];', `const PAINTED_CODE = ${JSON.stringify([code])};`);
  const caches = storage(); await (await caches.open('kingdown-old')).put(url(skin), response(skin));
  const w = worker(caches, version, files, undefined, script);
  w.fetch.mockImplementation(async (request: Request) => { if (!comes && request.url === url(code)) throw new Error('offline'); return response(request.url); });
  const install = w.fire('install').done();
  if (comes) await install; else await expect(install).rejects.toThrow('Painted board did not come');
  expect(w.skipWaiting).toHaveBeenCalledTimes(comes ? 1 : 0); expect(caches.entries.has('kingdown-old')).toBe(true);
});

it('recovers an offline online-page navigation without caching private responses', async () => {
 const w = worker(storage(), version, [...files, 'next.html']);
 await w.fire('install').done();
 const cache = await w.caches.open(current), before = [...cache.entries.keys()];
 w.fetch.mockRejectedValue(new Error('offline'));
 for (const path of ['/play', '/play/settings', '/g/game', '/j?code=private']) {
  const navigation = w.request(path, { mode: 'navigate' }), response = await navigation.response!;
  expect(response).toBeDefined(); expect(response.headers.get('Cache-Control')).toBe('no-store');
  const html = await response.text(); expect(html).toContain('You are offline'); expect(html).toContain('href="/next.html"'); expect(html).not.toContain('private');
  await navigation.done();
 }
 expect([...cache.entries.keys()]).toEqual(before);
 for (const path of ['/api/me/games', '/authorize', '/play']) expect(w.request(path).response).toBeUndefined();
});

it('the default worker answers an offline visit of /play with the offline page', async () => {
  const w = worker(storage(), version, [...files, 'next.html'], undefined, template);
  await w.fire('install').done();
  w.fetch.mockRejectedValue(new Error('offline'));
  const navigation = w.request('/play', { mode: 'navigate' });
  expect(await (await navigation.response!).text()).toContain('You are offline');
  await navigation.done();
});

it('knows every sign-in return field of the account code, so a link never drops one offline', () => {
  const auth = new RegExp(template.match(/const AUTH_QUERY = \/(.+)\/i;/)![1], 'i');
  for (const field of CALLBACK_FIELDS) expect(auth.test(field), field).toBe(true);
});

it('sends a shared piece or Daily link to the cached root link offline, and leaves it to the network online', async () => {
  const w = worker(storage(), version, [...files, 'next.html']);
  await w.fire('install').done();
  const links = ['archer', 'beast', 'guard', 'knight', 'maester', 'ogre', 'paladin', 'daily'];
  w.fetch.mockRejectedValue(new Error('offline'));
  for (const name of links) for (const path of [...name === 'daily' ? [] : [`/${name}`], `/${name}.html`, `/${name}.html?ref=share`]) {
    const answer = await w.request(path, { mode: 'navigate' }).response!;
    expect(answer.status, path).toBe(302);
    expect(answer.headers.get('Location'), path).toBe(url(name === 'daily' ? '/?daily=1' : `/?try=${name}`));
  }
  // The redirect target is the cached root page.
  expect(await w.request('/?try=beast', { mode: 'navigate' }).response).toBeDefined();
  // Only a GET navigation to exactly these pages, without sign-in return fields; the host has no clean /daily.
  for (const path of ['/beasts', '/beast/', '/ui/beast.html', '/daily', '/guard?code=x', '/daily.html?error=x', '/knight?access_token=x'])
    expect(w.request(path, { mode: 'navigate' }).response, path).toBeUndefined();
  expect(w.request('/beast.html', { mode: 'cors' }).response).toBeUndefined();
  expect(w.request('/daily.html', { mode: 'navigate', method: 'POST' }).response).toBeUndefined();
  // Online the network answer itself comes back, whatever its status.
  for (const status of [200, 404, 503]) {
    const answer = new Response('page', { status }); w.fetch.mockReset(); w.fetch.mockResolvedValue(answer);
    expect(await w.request('/knight.html', { mode: 'navigate' }).response).toBe(answer);
  }
});

it('gives the offline page exactly for the online pages of the host', async () => {
  const site = mkdtempSync(join(tmpdir(), 'worker-routes-'));
  try {
    writeFileSync(join(site, 'solo-launch.json'), '{}');
    const online = new RegExp(vercelRoutes(site).find(route => route.dest === '/index.html')!.src);
    const w = worker(storage(), version, [...files, 'next.html']);
    w.fetch.mockRejectedValue(new Error('offline'));
    for (const path of ['/', '/play', '/play/', '/play/settings', '/playground', '/g/game', '/g/game/', '/g/a/b', '/j', '/j/', '/j/token', '/next.html', '/missing']) {
      const answer = w.request(path, { mode: 'navigate' }).response;
      const offline = answer ? (await answer.then(page => page.text(), () => '')).includes('You are offline') : false;
      expect(offline, path).toBe(online.test(path));
    }
  } finally { rmSync(site, { recursive: true, force: true }); }
});

it('fault 6: a failed character sound does not stop the install, the activation or the proof', async () => {
  const w = worker(storage(), version, [...files, 'audio/armour/a.wav', 'audio/armour/b.wav']);
  w.fetch.mockImplementation(async (request: Request) => request.url.endsWith('a.wav') ? response(request.url, { status: 404 })
    : request.url.endsWith('b.wav') ? Promise.reject(new Error('offline')) : response(request.url));
  await w.fire('install').done(); await w.fire('activate').done();
  const cache = w.caches.entries.get(current)!;
  expect(w.skipWaiting).toHaveBeenCalledOnce(); expect(w.claim).toHaveBeenCalledOnce();
  expect(cache.entries.has(url('/assets/main.js'))).toBe(true); expect(cache.entries.has(url('/audio/armour/a.wav'))).toBe(false);
  expect(w.fetch.mock.calls.map(([request]) => request.url)).not.toContain(url('/audio/armour/a.wav'));
  expect(w.fetch.mock.calls.map(([request]) => request.url)).not.toContain(url('/audio/armour/b.wav'));
  // The asset handler loads and keeps the missing sound later.
  w.fetch.mockImplementation(async (request: Request) => response(request.url));
  const later = w.request('audio/armour/a.wav'); await later.done();
  expect(cache.entries.has(url('/audio/armour/a.wav'))).toBe(true);
  const proof = w.message(); await proof.done(); expect(proof.postMessage).toHaveBeenCalledOnce();
});

it.each(['', 'not a url', 'https://other.test/'])('ignores a message from a window at %j', async from => {
  const w = worker(), proof = w.message({ source: { type: 'window', url: from } }); await proof.done();
  expect(proof.waits).toHaveLength(0); expect(proof.postMessage).not.toHaveBeenCalled();
});

it('keeps the Pixel files of its own build when a page asks, and no other file', async () => {
  const pixel = ['assets/PixelBoard-New12345.js', 'assets/atlas-New12345.wasm', 'ui/pixel/ogre-w.webp', 'ui/pixel-art/card-burn.webp'];
  const w = worker(storage(), version, [...files, 'ui/pieces/ogre-w.webp']), script = template.replace('const ALLOWLIST = [];', `const ALLOWLIST = ${JSON.stringify([...pixel, 'ui/pieces/ogre-w.webp'])};`);
  await w.fire('message', { data: { type: 'kingdown-keep-pixel' }, source: { type: 'window', url: `${origin}/next.html` }, ports: [] }).done();
  expect(w.fetch).not.toHaveBeenCalled(); // this build has no pixel file
  const own = worker(storage(), version, [], undefined, script);
  own.fetch.mockImplementation(async request => { if (request.url.endsWith('ogre-w.webp')) throw new Error('offline'); return response(request.url); });
  await own.fire('message', { data: { type: 'kingdown-keep-pixel' }, source: { type: 'window', url: 'https://other.test/' }, ports: [] }).done();
  expect(own.fetch).not.toHaveBeenCalled();
  own.registration.active = { scriptURL: url('/sw.js'), state: 'activating' }; // the page asks before the activate event
  await own.fire('message', { data: { type: 'kingdown-keep-pixel' }, source: { type: 'window', url: `${origin}/next.html` }, ports: [] }).done();
  expect(own.fetch.mock.calls.map(([request]) => request.url).sort()).toEqual(pixel.map(url).sort());
  expect([...own.caches.entries.get(current)!.entries.keys()].sort()).toEqual(pixel.filter(file => !file.endsWith('ogre-w.webp')).map(url).sort());
});

it('keeps the painted art of Paper and Painted when a page that shows it asks, and no other file', async () => {
  const pixel = ['assets/PixelBoard-New12345.js', 'ui/pixel/ogre-w.webp'], paper = ['ui/pieces/ogre-w.webp', 'ui/pieces/king-frost-b.webp', 'ui/card-faces/burn.webp', 'ui/stone-board.webp', 'interface/dusk.webp', 'interface/dusk-phone.webp', 'assets/wood-New12345.webp'];
  const skin = 'interface/stone-refined-light.webp', board = 'assets/painted-board-New12345.js';
  const script = template.replace('const ALLOWLIST = [];', `const ALLOWLIST = ${JSON.stringify([...pixel, ...paper, skin, board, 'ui/cards/burn.webp'])};`).replace('const PAINTED_CODE = [];', `const PAINTED_CODE = ${JSON.stringify([board])};`);
  const own = worker(storage(), version, [], undefined, script);
  own.fetch.mockImplementation(async request => response(request.url));
  await own.fire('message', { data: { type: 'kingdown-keep-paper' }, source: { type: 'window', url: 'https://other.test/' }, ports: [] }).done();
  await own.fire('message', { data: { type: 'toString' }, source: { type: 'window', url: `${origin}/next.html` }, ports: [] }).done();
  expect(own.fetch).not.toHaveBeenCalled();
  own.registration.active = { scriptURL: url('/sw.js'), state: 'activated' };
  await own.fire('message', { data: { type: 'kingdown-keep-paper' }, source: { type: 'window', url: `${origin}/next.html` }, ports: [] }).done();
  // A Paper page that loses WebGL2 shows the Painted board, so its code stays too.
  expect(own.fetch.mock.calls.map(([request]) => request.url).sort()).toEqual([...paper, board].map(url).sort());
  expect([...own.caches.entries.get(current)!.entries.keys()].sort()).toEqual([...paper, board].map(url).sort());
  own.fetch.mockClear();
  await own.fire('message', { data: { type: 'kingdown-keep-classic' }, source: { type: 'window', url: `${origin}/next.html` }, ports: [] }).done();
  expect(own.fetch.mock.calls.map(([request]) => request.url)).toEqual([url(skin)]); // the rest is in the cache
});

it('keeps the code of the Daily when a page of its player asks, and no other file', async () => {
  const daily = ['assets/controller-New12345.js', 'assets/controller-New12345.css', 'assets/chronicle-New12345.js'];
  const script = template.replace('const ALLOWLIST = [];', `const ALLOWLIST = ${JSON.stringify([...daily, 'assets/page-New12345.js', 'ui/pieces/ogre-w.webp'])};`);
  const own = worker(storage(), version, [], undefined, script);
  own.fetch.mockImplementation(async request => response(request.url));
  own.registration.active = { scriptURL: url('/sw.js'), state: 'activated' };
  await own.fire('message', { data: { type: 'kingdown-keep-daily' }, source: { type: 'window', url: `${origin}/next.html` }, ports: [] }).done();
  expect([...own.caches.entries.get(current)!.entries.keys()].sort()).toEqual(daily.map(url).sort());
});

it('keeps what a page of this site showed before the worker stood, and no other file', async () => {
  const shown = ['ui/lands/home/phone/a/hall.webp', 'ui/lands/sword/sword.webp', 'assets/hall-New12345.js'];
  const own = worker(storage(), version, [], undefined, template.replace('const ALLOWLIST = [];', `const ALLOWLIST = ${JSON.stringify([...shown, 'ui/cards/burn.webp'])};`));
  own.fetch.mockImplementation(async request => response(request.url));
  own.registration.active = { scriptURL: url('/sw.js'), state: 'activating' };
  const ask = (from: string, sent: unknown) => own.fire('message', { data: { type: 'kingdown-keep-shown', files: sent }, source: { type: 'window', url: from }, ports: [] }).done();
  await ask('https://other.test/', shown.map(url)); await ask(`${origin}/next.html`, 'ui/lands/sword/sword.webp'); expect(own.fetch).not.toHaveBeenCalled();
  await ask(`${origin}/next.html`, [...shown.map(url), url('assets/old-Old12345.js'), 'https://other.test/ui/cards/burn.webp', 7, url('api/account')]);
  expect([...own.caches.entries.get(current)!.entries.keys()].sort()).toEqual(shown.map(url).sort());
});

it('gets the code and the stone of the Painted board before its art', async () => {
  const art = ['ui/pieces/ogre-w.webp', 'ui/card-faces/burn.webp'], skin = 'interface/stone-refined-light.webp', code = ['assets/painted-board-New12345.js', 'assets/PaintedView-New12345.js'];
  const script = template.replace('const ALLOWLIST = [];', `const ALLOWLIST = ${JSON.stringify([...art, skin, ...code])};`).replace('const PAINTED_CODE = [];', `const PAINTED_CODE = ${JSON.stringify(code)};`);
  const own = worker(storage(), version, [], undefined, script), asked: Record<string, number> = {}; let there = 0;
  own.fetch.mockImplementation(async request => { asked[request.url] = there; await new Promise(done => setTimeout(done)); there++; if (request.url === url(skin)) throw new Error('offline'); return response(request.url); });
  own.registration.active = { scriptURL: url('/sw.js'), state: 'activated' };
  await own.fire('message', { data: { type: 'kingdown-keep-classic' }, source: { type: 'window', url: `${origin}/next.html` }, ports: [] }).done();
  // The number of answers before each request: a list starts when the one before it is there. A file that failed does not stop the next.
  expect(asked).toEqual({ [url(skin)]: 0, [url(code[0])]: 0, [url(code[1])]: 0, [url(art[0])]: 3, [url(art[1])]: 3 });
  expect(own.caches.entries.get(current)!.entries.size).toBe(4);
});

it('downloads a file one time when the page and the worker ask for it together, and tries again after a failure', async () => {
  const own = worker(storage(), version, [...files, 'ui/cards/burn.webp']), answers: ((value: Response | Error) => void)[] = [], path = '/ui/cards/burn.webp';
  own.fetch.mockImplementation(() => new Promise((done, fail) => { answers.push(value => value instanceof Error ? fail(value) : done(value)); }));
  const first = own.fire('fetch', { request: new Request(url(path)) }).done(), second = own.fire('fetch', { request: new Request(url(path)) }).response!;
  await vi.waitFor(() => expect(answers.length).toBe(1));
  answers[0](new Error('offline')); await expect(first).rejects.toThrow('offline');
  await vi.waitFor(() => expect(answers.length).toBe(2)); // the second asks itself
  const third = own.fire('fetch', { request: new Request(url(path)) }).response!;
  answers[1](response(url(path), {}, 'one copy'));
  expect(await (await second).text()).toBe('one copy'); expect(await (await third).text()).toBe('one copy');
  expect(own.fetch).toHaveBeenCalledTimes(2);
});

it('asks for a figure of the page as its own request, so that no movement data goes before it', async () => {
  const own = worker(storage(), version, [...files, 'ui/pieces/ogre-w.webp', 'ui/cards/burn.webp']), get = async (path: string) => {
    const request = new Request(url(path)); await own.fire('fetch', { request }).done();
    const sent = own.fetch.mock.lastCall![0]; expect(sent.url).toBe(url(path)); return sent === request;
  };
  expect(await get('/ui/pieces/ogre-w.webp')).toBe(false);
  expect(await get('/ui/cards/burn.webp')).toBe(true);
});

it('carries the painted art of Paper and Painted from the older cache at the install, and nothing else', async () => {
  const still = 'ui/pieces/ogre-w.webp', skin = 'interface/stone-refined-light.webp', other = 'ui/cards/burn.webp';
  const script = template.replace('const ALLOWLIST = [];', `const ALLOWLIST = ${JSON.stringify([...files, still, skin, other])};`)
    .replace('const PRECACHE = [];', `const PRECACHE = ${JSON.stringify(files.filter(file => file !== 'index.html' && !file.startsWith('audio/')))};`);
  const face = 'ui/card-faces/burn.webp', fresh = 'ui/pieces/king-frost-b.webp';
  const script2 = script.replace(JSON.stringify([...files, still, skin, other]), JSON.stringify([...files, still, skin, other, face, fresh]));
  const caches = storage(), old = await caches.open('kingdown-old');
  for (const file of [still, other, 'ui/pieces/not-listed.webp', face]) old.entries.set(url(file), response(url(file), { headers: { ETag: '"old"' } }, 'old bytes'));
  old.entries.set(url(fresh), response(url(fresh), {}, 'old bytes'));
  const w = worker(caches, version, [], undefined, script2);
  w.fetch.mockImplementation(async (request: Request) => {
    if (request.url === url(still)) return response(request.url, { status: 304 }, null as unknown as string); // unchanged
    if (request.url === url(face) || request.url === url(fresh)) return response(request.url, {}, 'new bytes'); // changed, or no tag
    return response(request.url);
  });
  await w.fire('install').done();
  const kept = caches.entries.get(current)!.entries;
  expect(await kept.get(url(still))!.text()).toBe('old bytes');
  expect(await kept.get(url(face))!.text()).toBe('new bytes');
  expect(await kept.get(url(fresh))!.text()).toBe('new bytes');
  for (const file of [other, skin, 'ui/pieces/not-listed.webp']) expect(kept.has(url(file))).toBe(false);
  const asked = w.fetch.mock.calls.map(([request]) => request);
  expect(asked.find(request => request.url === url(still))!.headers.get('If-None-Match')).toBe('"old"');
  expect(asked.find(request => request.url === url(fresh))!.cache).toBe('reload');
});

it.each([true, false])('gets the code of the Painted board at an update when the older cache shows that look (%s)', async shown => {
  const skin = 'interface/stone-refined-light.webp', board = 'assets/painted-board-New12345.js';
  const script = template.replace('const ALLOWLIST = [];', `const ALLOWLIST = ${JSON.stringify([...files, skin, board])};`)
    .replace('const PRECACHE = [];', `const PRECACHE = ${JSON.stringify(files.filter(file => file !== 'index.html' && !file.startsWith('audio/')))};`).replace('const PAINTED_CODE = [];', `const PAINTED_CODE = ${JSON.stringify([board])};`);
  const caches = storage(), old = await caches.open('kingdown-old');
  old.entries.set(url('assets/painted-board-Old12345.js'), response(url('assets/painted-board-Old12345.js')));
  if (shown) old.entries.set(url(skin), response(url(skin), {}, 'old bytes'));
  const w = worker(caches, version, [], undefined, script);
  w.fetch.mockImplementation(async (request: Request) => response(request.url));
  await w.fire('install').done();
  expect(caches.entries.get(current)!.entries.has(url(board))).toBe(shown);
});

it('keeps the old copy of the painted art when the server does not answer at the install', async () => {
  const still = 'ui/pieces/ogre-w.webp';
  const script = template.replace('const ALLOWLIST = [];', `const ALLOWLIST = ${JSON.stringify([...files, still])};`)
    .replace('const PRECACHE = [];', `const PRECACHE = ${JSON.stringify(files.filter(file => file !== 'index.html' && !file.startsWith('audio/')))};`);
  const caches = storage(), old = await caches.open('kingdown-old');
  old.entries.set(url(still), response(url(still), { headers: { ETag: '"old"' } }, 'old bytes'));
  const w = worker(caches, version, [], undefined, script);
  w.fetch.mockImplementation(async (request: Request) => { if (request.url === url(still)) throw new Error('offline'); return response(request.url); });
  await w.fire('install').done();
  expect(await caches.entries.get(current)!.entries.get(url(still))!.text()).toBe('old bytes');
});

it('keeps the other painted art and the old copy when one download breaks at the install', async () => {
  const broken = 'ui/pieces/archer-w.webp', fine = 'ui/pieces/ogre-w.webp';
  const script = template.replace('const ALLOWLIST = [];', `const ALLOWLIST = ${JSON.stringify([...files, broken, fine])};`)
    .replace('const PRECACHE = [];', `const PRECACHE = ${JSON.stringify(files.filter(file => file !== 'index.html' && !file.startsWith('audio/')))};`);
  const caches = storage(), old = await caches.open('kingdown-old');
  for (const file of [broken, fine]) old.entries.set(url(file), response(url(file), { headers: { ETag: '"old"' } }, 'old bytes'));
  // A real cache rejects a put whose body breaks and keeps what it had.
  const fresh = await caches.open(current);
  fresh.put.mockImplementation(async (request: Request | string, value: Response) => {
    if (await value.clone().text() === 'cut off') throw new TypeError('network error');
    fresh.entries.set(typeof request === 'string' ? url(request) : request.url, value);
  });
  const w = worker(caches, version, [], undefined, script);
  w.fetch.mockImplementation(async (request: Request) => response(request.url, {}, request.url === url(broken) ? 'cut off' : 'new bytes'));
  await w.fire('install').done();
  expect(await fresh.entries.get(url(broken))!.text()).toBe('old bytes');
  expect(await fresh.entries.get(url(fine))!.text()).toBe('new bytes');
});

it('shows the small card picture offline when the hand picture was never drawn, and keeps no copy under the wrong name', async () => {
  const small = 'ui/card-faces/freeze.webp', hand = 'ui/hand/freeze.webp', other = 'ui/hand/leap.webp';
  // The install keeps every listed file, so the hand pictures join the list after it, as the build leaves them out.
  const caches = storage();
  await worker(caches, version, [...files, small]).fire('install').done();
  const w = worker(caches, version, [...files, small, hand, other]);
  w.fetch.mockRejectedValue(new Error('offline'));
  expect((await w.request(hand).response)!.url).toBe(url(small));
  await expect(w.request(other).response).rejects.toThrow('offline');
  expect((await caches.open(current)).entries.has(url(hand))).toBe(false);
  // Online again, the real picture arrives and stays.
  w.fetch.mockImplementation(async request => response(request.url));
  const online = w.request(hand); await online.done();
  expect((await online.response)!.url).toBe(url(hand));
  w.fetch.mockRejectedValue(new Error('offline'));
  expect((await w.request(hand).response)!.url).toBe(url(hand));
});
