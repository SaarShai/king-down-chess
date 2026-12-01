import { expect, it, vi } from 'vitest';
import { OnlineError, onlineClient, SEAT_HEADER, seatRoute } from './client';
import { GUEST_ROUTES, SEAT_HEADER as SERVER_SEAT_HEADER } from '../api/http';

const KEY = 'k'.repeat(43), GAME = '0b0f7c1e-3a4b-4c5d-8e9f-0123456789ab';
function recorder(reply: unknown = {}, status = 200) {
  const sent: { url: string; init: RequestInit; headers: Headers }[] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    sent.push({ url: String(input), init, headers: new Headers(init.headers) });
    return new Response(JSON.stringify(reply), { status, headers: { 'Content-Type': 'application/json' } });
  });
  return { sent, fetch };
}

it('names the same header and the same seat routes as the server', () => {
  expect(SEAT_HEADER.toLowerCase()).toBe(SERVER_SEAT_HEADER);
  const id = GAME, sample = (route: string) => { const [method, path] = route.split(' '); return [method, path.replace(':id', id)] as const; };
  for (const route of GUEST_ROUTES) expect(seatRoute(...sample(route)), route).toBe(true);
  for (const [method, path] of [['GET', '/api/me/settings'], ['POST', '/api/invites/preview'], ['POST', '/api/invites/redeem'], ['POST', '/api/games/find'], ['GET', '/api/me/games'],
    ['POST', `/api/games/${id}/accept`], ['POST', `/api/games/${id}/invite`], ['POST', '/api/guest/claim'], ['POST', '/api/reports'], ['GET', '/api/me/record'], ['POST', '/api/games']] as const)
    expect(seatRoute(method, path), `${method} ${path}`).toBe(false);
});

it('an account sends only its token, also with a seat key; a guest sends only the key, and only on a seat route', async () => {
  const account = recorder({ game_id: GAME });
  await onlineClient({ token: async () => 'account-token', seat: () => KEY, fetch: account.fetch }).game(GAME);
  expect(account.sent[0].headers.get('Authorization')).toBe('Bearer account-token');
  expect(account.sent[0].headers.has(SEAT_HEADER)).toBe(false);

  const guest = recorder({ game_id: GAME }), client = onlineClient({ token: async () => null, seat: () => KEY, fetch: guest.fetch, tries: 1 });
  await client.game(GAME, 3);
  await client.seen(GAME);
  await client.command(GAME, 3, { type: 'resign' }, 'command-1');
  await client.previewDraft(GAME, { expected_revision: 3, engine_fingerprint: 'x', actions: [] });
  await client.guestJoin('t'.repeat(43));
  await client.guestStatus();
  expect(guest.sent.map(call => [call.headers.get(SEAT_HEADER), call.headers.has('Authorization')])).toEqual(Array(6).fill([KEY, false]));
  expect(guest.sent.every(call => !call.url.includes(KEY))).toBe(true);
  expect(JSON.parse(String(guest.sent[4].init.body))).toEqual({ token: 't'.repeat(43) });

  // Account routes stay account only: no request goes, as on main.
  for (const run of [() => client.settings(), () => client.preview({ token: 't'.repeat(43) }), () => client.redeem({ token: 't'.repeat(43) }), () => client.games(), () => client.record(), () => client.guestClaim(KEY), () => client.create({ kind: 'friend' } as never)])
    await expect(run()).rejects.toMatchObject({ code: 'UNAUTHENTICATED', status: 401 });
  expect(guest.sent).toHaveLength(6);
  // No key and no token: the local refusal of main.
  const none = recorder();
  await expect(onlineClient({ token: async () => null, seat: () => null, fetch: none.fetch }).game(GAME)).rejects.toBeInstanceOf(OnlineError);
  expect(none.sent).toHaveLength(0);
});

it('the claim sends the account token with the key in the body; the status read sends no credential', async () => {
  const claim = recorder({ games: [GAME] });
  expect(await onlineClient({ token: async () => 'account-token', fetch: claim.fetch }).guestClaim(KEY)).toEqual({ games: [GAME] });
  expect(claim.sent[0].url).toBe('/api/guest/claim');
  expect(claim.sent[0].headers.get('Authorization')).toBe('Bearer account-token'); expect(claim.sent[0].headers.has(SEAT_HEADER)).toBe(false);
  expect(JSON.parse(String(claim.sent[0].init.body))).toEqual({ seat_key: KEY });

  const status = recorder({ account_access: 'open', valid_for_ms: 1000, guest_join: true });
  const token = vi.fn(async () => 'account-token');
  expect((await onlineClient({ token, seat: () => KEY, fetch: status.fetch }).status()).guest_join).toBe(true);
  expect(status.sent[0].url).toBe('/api/status?guest=1');
  expect(status.sent[0].headers.has('Authorization')).toBe(false); expect(status.sent[0].headers.has(SEAT_HEADER)).toBe(false);
  expect(status.sent[0].init.credentials).toBe('omit'); expect(token).not.toHaveBeenCalled();
  // A failed read is "off".
  const down = recorder({ code: 'UNAVAILABLE' }, 503);
  expect((await onlineClient({ token, fetch: down.fetch }).status()).guest_join).toBe(false);
  const lost = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
  await expect(onlineClient({ token, fetch: lost }).status()).rejects.toThrow('Failed to fetch');
});

it('a seat error keeps its code for the host', async () => {
  const refused = recorder({ code: 'SEAT_CLAIMED', message: 'This game moved to an account. Sign in to play it.' }, 409);
  await expect(onlineClient({ token: async () => null, seat: () => KEY, fetch: refused.fetch }).game(GAME)).rejects.toMatchObject({ code: 'SEAT_CLAIMED', status: 409 });
});
