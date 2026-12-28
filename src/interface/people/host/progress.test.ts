import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { joinMarks, type Marks } from '../../../account/progress';
import { PROGRESS_FOLLOWS } from '../../../account/progress-switch';
import { CAMPAIGN_IDS } from '../../../puzzles/campaign';
import { firstState, loadLearn, recordSolve, saveLearn } from '../../../puzzles/campaign-store';
import { memoryStorage } from '../fake-server';
import { onlineHost } from './index';

const [first, second] = CAMPAIGN_IDS;
let accounts: Record<string, Marks>, asked: { user: string; marks: Marks }[], offline: boolean;
beforeEach(() => {
  accounts = {}; asked = []; offline = false;
  vi.stubGlobal('location', new URL('https://kingdown.test/next.html')); vi.stubGlobal('history', { state: {}, replaceState: vi.fn() });
  vi.stubGlobal('sessionStorage', memoryStorage()); vi.stubGlobal('navigator', {}); vi.stubGlobal('matchMedia', () => ({ matches: false }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

/** `on` false: the owner's switch decides. */
function phone(on = true) {
  const memory = memoryStorage(), keys = () => [...memory.records.keys()];
  const storage = { ...memory, key: (i: number) => keys()[i] ?? null, get length() { return keys().length; } };
  const page = new EventTarget(); vi.stubGlobal('document', page);
  let user = 'ana', session: (s: unknown) => void = () => {};
  const send = async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!String(input).endsWith('/api/me/progress')) return Response.json(String(input).includes('/games') ? { games: [], invitations: [] } : { me: { handle: 'ana', icon: null }, history: [], blocks: [] });
    if (offline) throw new TypeError('offline');
    const who = new Headers(init?.headers).get('Authorization')!.replace('Bearer token-', ''), { marks } = JSON.parse(String(init?.body));
    asked.push({ user: who, marks });
    return Response.json({ marks: accounts[who] = joinMarks(accounts[who] ?? {}, marks) });
  };
  const auth = async () => ({ onSession: (cb: typeof session) => { session = cb; return () => {}; }, readSession: async () => ({ userId: user, accessToken: `token-${user}` }) }) as never;
  const changed = vi.fn(), host = onlineHost({ auth, storage, fetch: send, ...(on && { progress: () => import('../../../account/progress') }), rules: () => 'pieces', setRules() {}, changed, open() {}, home() {}, toast() {} });
  return { host, storage, changed, page, solve: (id: string) => saveLearn(recordSolve(loadLearn(storage) ?? firstState(), id, new Date()), storage),
    as: async (next: string) => { user = next; session({ user: { id: next }, access_token: `token-${next}` }); await host.signIn(); } };
}
const settled = async () => { for (let i = 0; i < 12; i++) await new Promise(done => setTimeout(done)); };

it('brings the lessons of one phone to the next, and Home draws them', async () => {
  const old = phone(); old.solve(first); await old.host.signIn(); void old.host.refresh(); await settled();
  const fresh = phone(); await fresh.host.signIn(); fresh.changed.mockClear(); void fresh.host.refresh(); await settled();
  expect(loadLearn(fresh.storage)?.solved).toEqual([first]);
  expect(fresh.changed).toHaveBeenCalled();
});
it('sends a new solve when Home opens or the page goes away, and otherwise nothing', async () => {
  const one = phone(); await one.host.signIn(); void one.host.refresh(); await settled();
  asked.length = 0;
  void one.host.refresh(); one.page.dispatchEvent(new Event('visibilitychange')); await settled();
  expect(asked).toEqual([]);
  one.solve(first); void one.host.refresh(); await settled();
  one.solve(second); one.page.dispatchEvent(new Event('visibilitychange')); await settled();
  expect(asked).toEqual([{ user: 'ana', marks: { [`l.${first}`]: 1 } }, { user: 'ana', marks: { [`l.${second}`]: 1 } }]);
});
it('tries again after a fault, without a word', async () => {
  const one = phone(); one.solve(first); offline = true;
  await one.host.signIn(); void one.host.refresh(); await settled();
  offline = false; void one.host.refresh(); await settled();
  expect(accounts.ana).toEqual({ [`l.${first}`]: 1 });
}, 20_000);
it('keeps two accounts on one device apart', async () => {
  const tablet = phone(); tablet.solve(first); await tablet.host.signIn(); void tablet.host.refresh(); await settled();
  await tablet.as('ben'); void tablet.host.refresh(); await settled();
  expect(loadLearn(tablet.storage)).toBeNull(); expect(accounts.ben ?? {}).toEqual({});
  await tablet.as('ana'); void tablet.host.refresh(); await settled();
  expect(loadLearn(tablet.storage)?.solved).toEqual([first]);
});
it.skipIf(PROGRESS_FOLLOWS)('does nothing signed out, and nothing while the owner has it off', async () => {
  const out = phone(); out.solve(first); void out.host.refresh(); await settled();
  const off = phone(false); off.solve(first); await off.host.signIn(); void off.host.refresh(); await settled();
  off.page.dispatchEvent(new Event('visibilitychange')); await settled();
  expect(asked).toEqual([]);
});
