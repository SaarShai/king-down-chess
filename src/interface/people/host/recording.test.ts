/** The account host opens the recording of matches only when the server offers it, and only for the session that asked. */
import { afterEach, expect, it, vi } from 'vitest';
import { onlineHost } from './index';
import { memoryStorage } from '../fake-server';
import { PROFILE } from '../../../account/recording-stamp';
import { storedUserId } from '../../../account/session';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
/** A whole device store: the recorder also lists its keys. */
function device() {
  const map = new Map<string, string>();
  return { get length() { return map.size; }, key: (i: number) => [...map.keys()][i] ?? null, getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => { map.set(key, value); }, removeItem: (key: string) => { map.delete(key); } };
}
function setup(archiveVersion?: 1, saved = device()) {
  vi.stubGlobal('location', new URL('https://kingdown.test/next.html')); vi.stubGlobal('history', { state: {}, replaceState() {} });
  vi.stubGlobal('sessionStorage', memoryStorage()); vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('navigator', { onLine: true }); vi.stubGlobal('window', undefined); vi.stubGlobal('addEventListener', vi.fn());
  const at = { actor: 'alice' as string | null, archiveVersion, offline: false };
  let event = (_: unknown) => {};
  const paths: string[] = [];
  const host = onlineHost({ storage: saved, toast() {}, open() {}, home() {}, changed() {}, rules: () => 'powers', setRules() {},
    auth: async () => ({ onSession(call: typeof event) { event = call; }, readSession: async () => at.actor && { userId: at.actor, accessToken: at.actor } }) as never,
    fetch: async input => {
      if (at.offline) throw new TypeError('Failed to fetch');
      const path = new URL(String(input), 'https://kingdown.test').pathname; paths.push(path);
      return Response.json(path.includes('/settings') ? { ...(at.archiveVersion && { archiveVersion: 1 }), me: { handle: at.actor, icon: null }, settings: {} } : {});
    } });
  return { host, at, paths, saved, leave(to: string | null = null) { at.actor = to; event(to && { user: { id: to }, access_token: to }); } };
}

it('opens nothing and writes nothing while the server keeps no matches', async () => {
  const { host, saved, paths } = setup();
  await host.signIn();
  expect(host.recording).toBeUndefined();
  expect(saved.getItem(PROFILE + 'alice')).toBeNull();
  expect(paths.some(path => path.includes('archive'))).toBe(false);
});
it('records for the signed-in player, and stops at a sign-out, a change of player and a closed offer', async () => {
  const { host, at, leave } = setup(1);
  await host.signIn();
  const first = host.recording!;
  expect(first.owner).toBe('alice');
  await host.signIn();
  expect(host.recording).toBe(first);
  leave('bob'); await host.signIn();
  expect(host.recording!.owner).toBe('bob');
  expect(first.begin({ seat: 0, level: 'club' })).toBeUndefined();
  at.archiveVersion = undefined; await host.signIn();
  expect(host.recording).toBeUndefined();
  at.archiveVersion = 1; await host.signIn(); expect(host.recording).toBeDefined();
  leave(); await host.signIn();
  expect(host.recording).toBeUndefined();
});
it('records with no connection on a device that kept matches before, and not on a new one', async () => {
  const known = setup(1); await known.host.signIn();
  for (const saved of [known.saved, device()]) {
    const later = setup(1, saved); later.at.offline = true;
    await later.host.signIn().catch(() => {});
    expect(later.host.recording?.owner).toBe(saved === known.saved ? 'alice' : undefined);
  }
});
it('reads whose session is stored without the account code', () => {
  const token = (body: object) => JSON.stringify({ access_token: 'a.' + btoa(JSON.stringify(body)) + '.b' });
  expect(storedUserId(token({ sub: 'alice' }))).toBe('alice');
  for (const raw of [null, '', '{', '{}', token({}), JSON.stringify({ access_token: 'opaque' })]) expect(storedUserId(raw)).toBeNull();
});
