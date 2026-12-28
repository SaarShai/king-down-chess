import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, expect, it, vi } from 'vitest';
import { APP_ORIGIN, createApiHandler, MAX_API_BODY, type ApiOptions } from '../api/http';
import { ideasEnabled, ideaKinds } from './feature';
import { messageProblem } from './message';
import { submitIdea, type IdeaWriter } from './server';

const idea = { kind: 'card', message: 'Move the Rook to a4.', device: randomUUID(), receipt: randomUUID() };
const writer = vi.fn<IdeaWriter>(async () => 'saved' as const);
const close: (() => Promise<void>)[] = [];
afterEach(async () => { for (const stop of close.splice(0)) await stop(); writer.mockClear(); });

async function serve(ideas?: IdeaWriter) {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  close.push(() => new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); }));
  const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  const api = createApiHandler({ publicOrigin: origin, ideas } as ApiOptions);
  server.on('request', api);
  return (body = JSON.stringify(idea), headers: Record<string, string> = {}, method = 'POST', suffix = '') =>
    fetch(origin + '/api/ideas' + suffix, { method, body: method === 'POST' ? body : undefined,
      headers: { Origin: origin, 'Content-Type': 'application/json', ...headers } });
}

it('keeps the inbox closed by default and has no public collection', async () => {
  expect(ideasEnabled).toBe(false);
  expect((await (await serve())()).status).toBe(404);
  const call = await serve(writer);
  expect((await call(undefined, {}, 'GET')).status).toBe(405);
  expect((await call(undefined, {}, 'POST', '?extra=1')).status).toBe(404);
  expect(writer).not.toHaveBeenCalled();
});

it('accepts only the five kinds, without account data, and counts Unicode code points', async () => {
  for (const kind of ideaKinds) expect(await submitIdea(writer, { ...idea, kind, message: '🦉'.repeat(500) })).toBe(204);
  writer.mockClear();
  for (const value of [null, [], {}, { ...idea, kind: 'mode' }, { ...idea, player: 'a' },
    { ...idea, device: '' }, { ...idea, receipt: 'wrong' }, { ...idea, message: '  \n' },
    { ...idea, message: '🦉'.repeat(501) }, { ...idea, message: 2 }]) expect(await submitIdea(writer, value)).toBe(400);
  expect(writer).not.toHaveBeenCalled();
});

it('rejects contact details, links and hidden controls before writing', async () => {
  for (const message of ['https://example.org', 'example.xyz/path', 'hello＠example.com', 'h @ x', '@friend',
    'me at example dot com', 'example[.]com', 'test [dot] org', 'name(at)example(dot)com',
    'name%40example%2ecom', 'test&#64;server', 'site&period;com', '例子。测试', 'a\u200bb', '1-800-555-0123', '１２３４５６７',
    'one two three four five six', '5 Elm Street', '12 Old Mill Road', 'DM me', 'email me', 'my email is on my page', 'example. com', 'me at example dot shop', 'www. example', '555-0123-44', '01.12.23.11.05', '27/12/2026 0123456', '1.example.shop', '127.0.0.1', 'javascript:alert(1)', 'a\u001bb', 'bad\ud800']) {
    expect(messageProblem(message), message).toBeTruthy();
    expect(await submitIdea(writer, { ...idea, message })).toBe(400);
  }
  expect(writer).not.toHaveBeenCalled();
  for (const text of ['Move to a3. Then capture on b4.', 'A 3×3 board.\nAllow 2 Kings.', 'A dot on the board.', 'Le roi peut sauter.',
    'Great game. App freezes when I press Home.', 'Too easy. AI should think longer.', 'I looked at it. The Bot waits.', 'I lost my data. Please help.', 'Look at the dot on the board.', 'Show my number of wins.',
    'A Rook that moves 2 squares along its lane.', 'The Bot guards 1 full lane.', 'I beat 3 kings on the crowns road.', 'Send an email when it is my turn.',
    'It froze on 27/12/2026 10:30.', 'It froze on 2026-12-27.', 'A Bot for 1200-1500 players.', 'After 1.Nf3 Nc6 2.Nc3 the Bot waits.'])
    expect(messageProblem(text), text).toBeUndefined();
});

it('checks origin, framing, method, size and strict fields without echoing failures', async () => {
  const call = await serve(writer);
  expect((await call(undefined, { Origin: 'https://elsewhere.test' })).status).toBe(403);
  expect((await call(undefined, { 'Content-Type': 'text/plain' })).status).toBe(415);
  expect((await call(undefined, { 'X-Kingdown-Seat': 'unexpected' })).status).toBe(400);
  expect((await call('{')).status).toBe(400);
  expect((await call('a'.repeat(MAX_API_BODY + 1))).status).toBe(413);
  expect((await call(JSON.stringify({ ...idea, handle: 'guest' }))).status).toBe(400);
  expect(writer).not.toHaveBeenCalled();
  expect((await call(undefined, { Origin: APP_ORIGIN }, 'OPTIONS')).status).toBe(204);
  const result = await call();
  expect(result.status).toBe(204);
  expect(result.headers.get('cache-control')).toBe('no-store');
  expect(writer).toHaveBeenCalledExactlyOnceWith(idea);
  writer.mockRejectedValueOnce(new Error(idea.message));
  const failed = await call();
  expect([failed.status, await failed.text()]).toEqual([503, '']);
  writer.mockResolvedValueOnce('limited');
  expect((await call()).status).toBe(429);
  writer.mockResolvedValueOnce('conflict');
  expect((await call()).status).toBe(409);
});

it('keeps at most two submissions in flight and releases the slots after a write', async () => {
  let release!: () => void, ready!: () => void, count = 0;
  const busy = new Promise<void>(resolve => { release = resolve; });
  const active = new Promise<void>(resolve => { ready = resolve; });
  const call = await serve(async () => {
    if (++count === 2) ready();
    await busy;
    return 'saved';
  });
  const first = call(), second = call();
  try {
    await active;
    const response = await call();
    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('60');
    expect(count).toBe(2);
  } finally { release(); }
  expect([(await first).status, (await second).status, (await call()).status]).toEqual([204, 204, 204]);
});

it('bounds even invalid attempts by the same peer before consulting the database', async () => {
  const call = await serve(writer);
  for (let i = 0; i < 12; i++) expect((await call('{}')).status).toBe(400);
  expect((await call()).status).toBe(429);
  expect(writer).not.toHaveBeenCalled();
});
