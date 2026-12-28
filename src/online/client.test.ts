/** The website client: retries keep the command ID; reads go through the private no-store boundary. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LoggedCommand, View } from '../match/protocol';
import { archiveClient, onlineClient, OnlineError } from './client';

afterEach(() => vi.unstubAllGlobals());

const gameId = '33333333-3333-4333-8333-333333333333';
const log = (...seqs: number[]): LoggedCommand[] => seqs.map(seq => ({ seq, seat: 0, action: { type: 'resign' }, at: '' }));
const view = (revision: number, seqs: number[]) => ({ game_id: gameId, revision, last_commands: log(...seqs) }) as View;
const json = (status: number, value: unknown) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });

describe('online client', () => {
 it('sends the session token and retries a lost command with the same command ID', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>()
   .mockRejectedValueOnce(new TypeError('network'))
   .mockResolvedValueOnce(json(503, { code: 'UNAVAILABLE', message: 'busy' }))
   .mockResolvedValueOnce(json(200, { type: 'ack', command_id: 'x', revision: 3, view: view(3, [3]) }));
  const wait = vi.fn(async () => {}), api = onlineClient({ token: async () => 'jwt', fetch, wait });
  expect((await api.command(gameId, 2, { type: 'resign' })).revision).toBe(3);
  const bodies = fetch.mock.calls.map(([, init]) => JSON.parse(init!.body as string));
  expect(new Set(bodies.map(body => body.command_id)).size).toBe(1);
  expect(bodies[0]).toMatchObject({ expected_revision: 2, action: { type: 'resign' } });
  expect(fetch.mock.calls[0][0]).toBe(`/api/games/${gameId}/commands`);
  expect(new Headers(fetch.mock.calls[0][1]!.headers).get('Authorization')).toBe('Bearer jwt');
  expect(wait.mock.calls).toEqual([[500], [1000]]);
 });
 it('keeps the separate notice cursor intact in the private profile read', async () => {
  const page = { notices: [{ id: '9007199254740993', created_at: '2026-10-20T12:00:00Z', kind: 'appeal', action_id: 7, status: 'upheld', text: 'A reason.' }], next_notices_before: null };
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(json(200,page)), api = onlineClient({token:async()=>'jwt',fetch});
  expect(await api.record({notices_before:'9007199254740993'})).toEqual(page);
  expect(fetch.mock.calls[0][0]).toBe('/api/me/record?notices_before=9007199254740993');
 });
 it('joins again when other guests have the places, and not at a real limit', async () => {
  const wait = vi.fn(async () => {}), send = vi.fn<typeof fetch>()
   .mockResolvedValueOnce(json(429, { code: 'RATE_LIMITED', message: 'Too many guest requests. Retry later.', busy: true }))
   .mockResolvedValueOnce(json(200, { game_id: 'g' }))
   .mockResolvedValueOnce(json(429, { code: 'RATE_LIMITED', message: 'Too many guests are joining. Wait one minute, then try again.' }));
  const client = onlineClient({ token: async () => null, seat: () => 'key', fetch: send, wait });
  expect(await client.guestJoin('t')).toMatchObject({ game_id: 'g' }); expect(wait).toHaveBeenCalledTimes(1);
  await expect(client.guestJoin('t')).rejects.toMatchObject({ code: 'RATE_LIMITED' }); expect(send).toHaveBeenCalledTimes(3);
 });
 it('sends a turn again when only the other requests of the player were in its way, and not after a limit for each minute', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>()
   .mockResolvedValueOnce(json(429, { code: 'RATE_LIMITED', message: 'Too many active requests', busy: true }))
   .mockResolvedValueOnce(json(200, { type: 'ack', command_id: 'x', revision: 3, view: view(3, [3]) }))
   .mockResolvedValueOnce(json(429, { code: 'RATE_LIMITED', message: 'Too many moves' }));
  const api = onlineClient({ token: async () => 'jwt', fetch, wait: async () => {} });
  expect((await api.command(gameId, 2, { type: 'resign' })).revision).toBe(3);
  await expect(api.command(gameId, 3, { type: 'resign' })).rejects.toMatchObject({ code: 'RATE_LIMITED', status: 429 });
  expect(fetch).toHaveBeenCalledTimes(3);
 });
 it('does not retry a refusal, stops after its tries and needs a session', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(json(409, { code: 'STALE_REVISION', message: 'The game changed' }));
  const api = onlineClient({ token: async () => 'jwt', fetch, wait: async () => {} });
  await expect(api.command(gameId, 0, { type: 'resign' })).rejects.toMatchObject({ code: 'STALE_REVISION', status: 409 });
  expect(fetch).toHaveBeenCalledTimes(1);
  fetch.mockReset(); fetch.mockRejectedValue(new TypeError('offline'));
  await expect(api.command(gameId, 0, { type: 'resign' }, 'fixed')).rejects.toThrow('offline');
  expect(fetch).toHaveBeenCalledTimes(4);
  await expect(onlineClient({ token: async () => null, fetch }).games()).rejects.toBeInstanceOf(OnlineError);
  expect(fetch).toHaveBeenCalledTimes(4);
 });
 it('guards reads, writes and every retry after the token work, even with an injected fetch', async () => {
  const order: string[] = [], ids: string[] = [];
  const controller = Object.assign(new EventTarget(), { state: 'activated', postMessage: vi.fn((request, ports) => {
   order.push('proof'); ids.push(request.requestId);
   ports[0].postMessage({ ...request, policy: 'public-build-v1', version: 'test' });
  }) });
  const workers = Object.assign(new EventTarget(), { controller, register: async () => new EventTarget() });
  vi.stubGlobal('window', {}); vi.stubGlobal('navigator', { serviceWorker: workers });
  const fetch = vi.fn<typeof globalThis.fetch>(async () => { order.push('send'); return json(200, []); });
  const api = onlineClient({ token: async () => { await Promise.resolve(); order.push('token'); return 'jwt'; }, fetch, wait: async () => {} });
  await api.games(); await api.updateProfile({}); await api.seen(gameId);
  fetch.mockImplementationOnce(async () => { order.push('send'); throw new TypeError('lost'); });
  await api.command(gameId, 0, { type: 'resign' }, 'fixed');
  expect(order).toEqual(Array.from({ length: 5 }, () => ['token', 'proof', 'send']).flat());
  expect(new Set(ids).size).toBe(5);
  expect(fetch.mock.calls.slice(3).map(([, init]) => JSON.parse(init!.body as string).command_id)).toEqual(['fixed', 'fixed']);
 });
 it('returns a clear unavailable error without a private send when proof fails', async () => {
  const controller = Object.assign(new EventTarget(), { state: 'activated', postMessage: (request: object, ports: MessagePort[]) => ports[0].postMessage({ ...request, policy: 'old', version: 'old' }) });
  vi.stubGlobal('window', {}); vi.stubGlobal('navigator', { serviceWorker: Object.assign(new EventTarget(), { controller, register: async () => new EventTarget() }) });
  const fetch = vi.fn();
  await expect(onlineClient({ token: async () => 'jwt', fetch }).games()).rejects.toMatchObject({ code: 'UNAVAILABLE', status: 503 });
  await expect(onlineClient({ token: async () => 'jwt', fetch }).seen(gameId)).rejects.toMatchObject({ code: 'UNAVAILABLE', status: 503 });
  expect(fetch).not.toHaveBeenCalled();
 });
 it('sends explicit activity as an encoded POST with no body and accepts 204', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response(null, { status: 204 }));
  await expect(onlineClient({ token: async () => 'jwt', fetch }).seen('game/id')).resolves.toBeUndefined();
  expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/games/game%2Fid/seen', { method: 'POST', signal: expect.any(AbortSignal), cache: 'no-store', headers: { Authorization: 'Bearer jwt' } });
 });
 it('aborts a stalled request after 12 seconds', async () => {
  vi.useFakeTimers();
  try {
   const fetch = vi.fn<typeof globalThis.fetch>((_url, init) => new Promise((_resolve, reject) => {
    init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason), { once: true });
   }));
   const pending = onlineClient({ token: async () => 'jwt', fetch }).games();
   const rejection = expect(pending).rejects.toMatchObject({ name: 'TimeoutError' });
   await vi.advanceTimersByTimeAsync(12_000);
   await rejection;
  } finally { vi.useRealTimers(); }
 });
 it('uses only GET for full and since reads', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => json(200, view(2, [1, 2]))), api = onlineClient({ token: async () => 'jwt', fetch });
  await api.game(gameId); await api.game(gameId, 0);
  expect(fetch.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([[`/api/games/${gameId}?reads=1`, 'GET'], [`/api/games/${gameId}?since=0`, 'GET']]);
 });
});

it('passes each read signal to the protected fetch', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => json(200, [])), controller = new AbortController(), { signal } = controller;
  const api = onlineClient({ token: async () => 'jwt', fetch });
  await api.games(signal); await api.game(gameId, undefined, signal); await api.game(gameId, 2, signal);
  expect(fetch.mock.calls.map(([path, init]) => [path, init!.signal instanceof AbortSignal, init!.signal!.aborted, init!.cache])).toEqual([
    ['/api/me/games', true, false, 'no-store'], [`/api/games/${gameId}?reads=1`, true, false, 'no-store'], [`/api/games/${gameId}?since=2`, true, false, 'no-store'],
  ]);
  controller.abort();
  expect(fetch.mock.calls.every(([, init]) => init!.signal!.aborted)).toBe(true);
});
it.each([['games', 'token'], ['games', 'policy'], ['game', 'token'], ['game', 'policy']] as const)('does not send an obsolete %s read after the %s wait', async (method, phase) => {
  const abort = new AbortController(), fetch = vi.fn();
  const controller = Object.assign(new EventTarget(), { state: 'activated', postMessage: vi.fn((request: object, ports: MessagePort[]) => {
    abort.abort(); ports[0].postMessage({ ...request, policy: 'public-build-v1', version: 'test' });
  }) });
  const register = vi.fn(async () => new EventTarget());
  vi.stubGlobal('window', {}); vi.stubGlobal('navigator', { serviceWorker: Object.assign(new EventTarget(), { controller, register }) });
  const api = onlineClient({ token: async () => { if (phase === 'token') abort.abort(); return 'jwt'; }, fetch });
  await expect(method === 'games' ? api.games(abort.signal) : api.game(gameId, undefined, abort.signal)).rejects.toMatchObject({ name: 'AbortError' });
  expect(fetch).not.toHaveBeenCalled();
  if (phase === 'token') { expect(register).not.toHaveBeenCalled(); expect(controller.postMessage).not.toHaveBeenCalled(); }
  else { expect(register).toHaveBeenCalledTimes(1); expect(controller.postMessage).toHaveBeenCalledTimes(1); }
});

describe('the signal of the account session', () => {
  const held = () => { let release!: () => void; const promise = new Promise<void>(done => { release = done; }); return { promise, release }; };
  it.each(['the session', 'the caller'] as const)('%s ends a call, also when both give a signal', async owner => {
    for (const phase of ['token', 'fetch', 'empty answer'] as const) {
      const session = new AbortController(), caller = new AbortController(), wait = held(), reached = held();
      const stop = async (at: string) => { if (phase === at || phase === 'empty answer' && at === 'fetch') { reached.release(); await wait.promise; } };
      const fetch = vi.fn<typeof globalThis.fetch>(async () => { await stop('fetch'); return phase === 'fetch' ? json(200, []) : new Response(null, { status: 204 }); });
      const api = onlineClient({ token: async () => { await stop('token'); return 'jwt'; }, session: () => session.signal, fetch });
      const pending = api.games(caller.signal).catch(error => error);
      await reached.promise; (owner === 'the session' ? session : caller).abort(new Error('gone')); wait.release();
      expect((await pending).message).toBe('gone'); expect(fetch).toHaveBeenCalledTimes(phase === 'token' ? 0 : 1);
      if (phase !== 'token') expect(fetch.mock.calls[0][1]!.signal!.aborted).toBe(true);
    }
  });
  it('ends a call in a browser that cannot join two signals', async () => {
    vi.stubGlobal('AbortSignal', class extends AbortSignal { static override any(): never { throw new TypeError('missing'); } });
    for (const owner of [0, 1]) {
      const owners = [new AbortController(), new AbortController()], started = held();
      const fetch = vi.fn<typeof globalThis.fetch>((_url, init) => new Promise((_resolve, reject) => { init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason), { once: true }); started.release(); }));
      const pending = onlineClient({ token: async () => 'jwt', session: () => owners[0].signal, fetch }).games(owners[1].signal).catch(error => error);
      await started.promise; owners[owner].abort(new Error('gone')); expect((await pending).message).toBe('gone');
    }
  });
  it('a command that waits to try again stays with the session that starts it', async () => {
    let session = new AbortController(), token = 'alice';
    const fetch = vi.fn<typeof globalThis.fetch>().mockRejectedValue(new TypeError('network'));
    const wait = vi.fn(async () => { session.abort(new Error('gone')); session = new AbortController(); token = 'bob'; });
    const api = onlineClient({ token: async () => token, session: () => session.signal, fetch, wait });
    await expect(api.command(gameId, 0, { type: 'resign' })).rejects.toThrow('gone'); expect(wait).toHaveBeenCalledOnce();
    expect(fetch.mock.calls.map(([, init]) => new Headers(init!.headers).get('Authorization'))).toEqual(['Bearer alice']);
  });
});

it.each(['list', 'full', 'since'] as const)('rejects a %s read cancelled while its body arrives', async kind => {
  const abort = new AbortController(), response = json(200, kind === 'list' ? [] : view(2, [2]));
  let reading!: () => void, reject!: (reason: unknown) => void;
  const started = new Promise<void>(resolve => { reading = resolve; });
  vi.spyOn(response, 'json').mockImplementation(() => { reading(); return new Promise((_resolve, fail) => { reject = fail; }); });
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(response), api = onlineClient({ token: async () => 'jwt', fetch });
  const result = kind === 'list' ? api.games(abort.signal) : api.game(gameId, kind === 'since' ? 1 : undefined, abort.signal);
  const rejected = expect(result).rejects.toMatchObject({ name: 'AbortError' });
  await started; abort.abort(); reject(abort.signal.reason);
  await rejected; expect(fetch).toHaveBeenCalledTimes(1);
});

it('sends a bounded draft read through the private no-store boundary with its abort signal',async()=>{
 const input={expected_revision:3,engine_fingerprint:'sha256:'+'a'.repeat(64),actions:['Ra1-a4!H']},draft={game_id:gameId,revision:3,positions:[]};
 const fetch=vi.fn<typeof globalThis.fetch>().mockResolvedValue(json(200,draft)),api=onlineClient({token:async()=>'jwt',fetch}),controller=new AbortController();
 expect(await api.previewDraft(gameId,input,controller.signal)).toEqual(draft);
 expect(fetch).toHaveBeenCalledExactlyOnceWith(`/api/games/${gameId}/preview`,expect.objectContaining({method:'POST',cache:'no-store',signal:expect.any(AbortSignal),body:JSON.stringify(input)}));
 expect(fetch.mock.calls[0][1]!.signal!.aborted).toBe(false);
 controller.abort();
 expect(fetch.mock.calls[0][1]!.signal!.aborted).toBe(true);
 expect(new Headers(fetch.mock.calls[0][1]!.headers).get('Authorization')).toBe('Bearer jwt');
});

it('calls named invitation, friend lookup and invitation inbox endpoints on /api', async () => {
 const fetch = vi.fn<typeof globalThis.fetch>(async () => json(200, { games: [], invitations: [], next_before: null }));
 const api = onlineClient({ token: async () => 'jwt', fetch }), { signal } = new AbortController();
 await api.invitations({ limit: 30, before: '2026-11-14T00:00:00Z|abc' }, signal);
 await api.friends({ handle: 'dana', limit: 10 }, signal);
 await api.friends({ mine: true, handle: 'dana' }, signal);
 await api.declineInvite('f'.repeat(64), signal);
 await api.invite(gameId, { recipient_handle: 'dana' }, signal);
 await api.invite(gameId, signal);
 expect(fetch.mock.calls.map(([path, init]) => [path, init!.method, init!.body ?? null])).toEqual([
  ['/api/me/games?invitations=1&before=2026-11-14T00%3A00%3A00Z%7Cabc&limit=30', 'GET', null],
  ['/api/friends?handle=dana&limit=10', 'GET', null],
  ['/api/friends?mine=1&handle=dana', 'GET', null],
  [`/api/invites/${'f'.repeat(64)}/decline`, 'POST', '{}'],
  [`/api/games/${gameId}/invite`, 'POST', JSON.stringify({ recipient_handle: 'dana' })],
  [`/api/games/${gameId}/invite`, 'POST', null],
 ]);
});

it('declares the lineup reader on each way into a match without extending old request bodies', async () => {
  const paths: string[] = [];
  const api = onlineClient({ token: async () => 'test', fetch: async (url, init) => {
    paths.push(String(url));
    expect(JSON.parse(String(init?.body))).not.toHaveProperty('reads');
    return json(200, {});
  } });
  await api.create({ kind: 'friend' });
  await api.redeem({ code: 'code' });
  await api.guestJoin('link');
  await api.find({});
  await api.accept(gameId);
  await api.command(gameId, 2, { type: 'rematch', choice: 'offer' });
  await api.command(gameId, 3, { type: 'choose', choice: { king: null, order: 'RNBQKBNR' }, ready: true });
  expect(paths).toHaveLength(7);
  for (const path of paths) expect(path).toMatch(/\?reads=1$/);
});

it('cancels an archive retry immediately when the session closes during backoff', async () => {
 const session = new AbortController();
 const fetch = vi.fn<typeof globalThis.fetch>(async () => {throw new TypeError('offline');});
 const wait = vi.fn(() => new Promise<void>(() => {}));
 const client=archiveClient({token:async ()=>'test',fetch,wait,session:()=>session.signal});
 const promise=client.hideReplay('owner',{id:gameId,source:'device'});
 await vi.waitFor(()=>expect(wait).toHaveBeenCalledTimes(1));
 session.abort();
 await expect(promise).rejects.toMatchObject({name:'AbortError'});
 expect(fetch).toHaveBeenCalledTimes(1);
});

it('keeps archive calls private, preserves the cursor and never uses a guest seat', async () => {
 const fetch = vi.fn<typeof globalThis.fetch>(async () => json(200, { id: gameId, status: 'hidden' }));
 const client = archiveClient({ token: async () => 'test', fetch });
 await client.archive('device', 'a|b');
 await client.archiveTotals('device');
 await client.replay({ id: gameId, source: 'online' });
 await client.hideReplay('owner', { id: gameId, source: 'device' });
 expect(fetch.mock.calls.map(([url, init]) => [url, init?.method, init?.cache])).toEqual([
  ['/api/me/archive?source=device&before=a%7Cb', 'GET', 'no-store'],
  ['/api/me/archive/totals?source=device', 'GET', 'no-store'],
  ['/api/me/archive/' + gameId + '?source=online', 'GET', 'no-store'],
  ['/api/me/archive/' + gameId + '/hide?source=device', 'POST', 'no-store'],
 ]);
 const guest = archiveClient({ token: async () => null, seat: () => 'guest', fetch });
 await expect(guest.archive('device')).rejects.toMatchObject({ status: 401 });
 expect(fetch).toHaveBeenCalledTimes(4);
});

it('retries a lost receipt on the same account and stops on sign-out or a conflict', async () => {
 const request = { id: gameId } as import('../match/archive-format').SoloRecord;
 const session = new AbortController();
 const fetch = vi.fn<typeof globalThis.fetch>().mockRejectedValueOnce(new TypeError('offline'))
   .mockResolvedValueOnce(json(200, {})).mockResolvedValueOnce(json(200, { id: gameId, status: 'stored' }))
   .mockResolvedValueOnce(json(409, { code: 'COMMAND_CONFLICT' })).mockRejectedValueOnce(new TypeError('offline'));
 const wait = vi.fn(async () => {});
 const client = archiveClient({ token: async () => 'test', fetch, wait, session: () => session.signal });
 expect(await client.saveSolo('owner', request)).toEqual({ id: gameId, status: 'stored' });
 expect(fetch).toHaveBeenCalledTimes(3);
 expect(new Set(fetch.mock.calls.map(([,init]) => init?.body)).size).toBe(1);
 await expect(client.saveSolo('owner', request)).rejects.toMatchObject({ status: 409 });
 expect(wait).toHaveBeenCalledTimes(2);
 wait.mockImplementationOnce(async () => session.abort());
 await expect(client.saveSolo('owner', request)).rejects.toThrow();
 expect(fetch).toHaveBeenCalledTimes(5);
});

it('discards a late replay after switching accounts and accepts a normalized receipt', async () => {
 let session = new AbortController();
 const fetch = vi.fn<typeof globalThis.fetch>(async () => {
  session.abort();
  session = new AbortController();
  return json(200,{frames:['old']});
 });
 const client = archiveClient({token:async ()=>'test',session:()=>session.signal,fetch,tries:1});
 await expect(client.replay({id:gameId,source:'online'})).rejects.toThrow();
 const id = 'aa222222-2222-4222-8222-222222222222';
 fetch.mockResolvedValueOnce(json(200,{id,status:'stored'}));
 expect(await client.saveSolo('owner',{id:id.toUpperCase()} as import('../match/archive-format').SoloRecord))
  .toEqual({id:id.toUpperCase(),status:'stored'});
});
