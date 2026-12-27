/**
 * Lane R: the people controller under real-player faults (double clicks, two tabs, a closed tab that comes back, a
 * slow read that comes back late, a lost poll during the opponent's card turn). It runs against the fake server and
 * the protocol fixture's rules, so it proves the client side only; `src/match/online-resilience.test.ts` runs the
 * real service.
 */
import { afterEach, expect, it, vi } from 'vitest';
import { fixtureService } from '../../../tools/plugin-protocol-fixture';
import { DEAL_CARDS, DEFAULT_OPTIONS } from '../../match/setup';
import { onlineClient } from '../../online/client';
import { parseSq, type Move } from '../../rules/engine';
import { toFen } from '../../rules/setup';
import { mulberry32 } from '../../sim/rng';
import { peopleController, type PeopleController } from './controller';
import { fakeServer, memoryStorage, type FakeServer } from './fake-server';
import { peopleServer } from './server';

const CLASSIC = { ...DEFAULT_OPTIONS, fairy: false, arrangement: false, classic: true };
const services: ReturnType<typeof fixtureService>[] = [];
afterEach(async () => { vi.restoreAllMocks(); await Promise.all(services.splice(0).map(s => s.close())); });

async function world(options: object = CLASSIC) {
  const games = fixtureService(); services.push(games);
  for (const name of ['alice', 'bob']) await games.handle(name, { handle: name });
  const server = fakeServer(games);
  const created = await games.create('alice', { kind: 'friend', colour: 'white', options });
  const invite = await games.invite('alice', created.game_id);
  const engine = (await games.create('alice', { kind: 'solo', options })).engine_fingerprint ?? undefined;
  return { games, server, id: created.game_id, token: invite.token, engine };
}
type World = Awaited<ReturnType<typeof world>>;
let ids = 0;
/** One tab: its own controller; two tabs of one account share the storage. */
function tab(w: World, actor: string, storage = memoryStorage(), fetch: typeof globalThis.fetch = w.server.fetch) {
  const api = onlineClient({ token: async () => actor, fetch, wait: async () => {} });
  const controller = peopleController({ server: peopleServer(api), userId: actor, storage, online: () => !w.server.offline, uuid: () => `${actor}-${++ids}`, pageEngine: w.engine });
  return { controller, storage };
}
async function started(options: object = CLASSIC) {
  const w = await world(options), bob = tab(w, 'bob');
  expect(await bob.controller.join({ token: w.token })).toBeUndefined();
  const alice = tab(w, 'alice'); await alice.controller.open(w.id);
  return { ...w, alice, bob };
}
function move(c: PeopleController, from: string, to: string): Move {
  const found = c.state().draft!.at(parseSq(from), parseSq(to))[0];
  expect(found, `${from}-${to}`).toBeTruthy(); return found;
}
const posts = (server: FakeServer, actor: string, type?: string) => server.calls.filter(call => call.method === 'POST' && call.path.split('?')[0].endsWith('/commands') && call.actor === actor
  && (!type || (call.body as { action: { type: string } }).action.type === type));
const applied = async (w: World, type: string) => (await w.games.view('alice', w.id, 0)).last_commands.filter(c => c.action.type === type).length;

it('a double click on Send applies the turn once and leaves no saved command', async () => {
  const w = await started(), c = w.alice.controller, revision = c.state().view!.revision;
  c.stage(move(c, 'e2', 'e4'));
  const results = await Promise.all([c.send(), c.send()]);
  expect(results).toContain(true);
  expect(await applied(w, 'turn')).toBe(1);
  expect((await w.games.view('alice', w.id)).revision).toBe(revision + 1);
  // A second POST may go, but only with the same command ID: the server applies it once.
  expect(new Set(posts(w.server, 'alice').map(call => (call.body as { command_id: string }).command_id)).size).toBe(1);
  expect(c.state()).toMatchObject({ phase: 'their-move', sent: true, check: undefined });
  expect(w.alice.storage.records.size).toBe(0);
});

it('Send and Resign in the same moment: one command goes in, the other does nothing', async () => {
  const w = await started(), c = w.alice.controller, revision = c.state().view!.revision;
  c.stage(move(c, 'e2', 'e4'));
  await Promise.all([c.send(), c.resign()]);
  expect(await applied(w, 'turn') + await applied(w, 'resign')).toBe(1);
  expect((await w.games.view('alice', w.id)).revision).toBe(revision + 1);
  expect(w.alice.storage.records.size).toBe(0);
  expect(c.state().phase === 'their-move' || c.state().phase === 'over').toBe(true);
});

it('two tabs of one account: the stale tab cannot send a second turn, and it shows the new state', async () => {
  const w = await started(), other = tab(w, 'alice', w.alice.storage);
  await other.controller.open(w.id);
  const a = w.alice.controller, b = other.controller;
  a.stage(move(a, 'e2', 'e4')); b.stage(move(b, 'd2', 'd4'));
  expect(await a.send()).toBe(true);
  expect(await b.send()).toBe(false);
  expect(b.state()).toMatchObject({ phase: 'their-move', notice: { kind: 'stale' } });
  expect(toFen(b.state().position!)).toBe((await w.games.view('alice', w.id)).fen);
  expect(await applied(w, 'turn')).toBe(1);
  expect(w.alice.storage.records.size).toBe(0);
});

it('a tab that closes during a send and opens 10 minutes later sends the saved turn once, with its own ID', async () => {
  const w = await started(), c = w.alice.controller;
  c.stage(move(c, 'e2', 'e4'));
  w.server.fail({ path: /\/commands$/, kind: 'network', times: 4 });
  expect(await c.send()).toBe(false);
  expect(c.state().phase).toBe('checking');
  c.stop();
  const saved = posts(w.server, 'alice').map(call => (call.body as { command_id: string }).command_id);
  const back = tab(w, 'alice', w.alice.storage);
  await back.controller.open(w.id);
  // The send note (`sent`) stays off here: open() settles the command before the view loads (a P3 note in the lane report).
  expect(back.controller.state()).toMatchObject({ phase: 'their-move', check: undefined });
  expect(new Set([...saved, ...posts(w.server, 'alice').map(call => (call.body as { command_id: string }).command_id)]).size).toBe(1);
  expect(await applied(w, 'turn')).toBe(1);
  expect(w.alice.storage.records.size).toBe(0);
  await w.bob.controller.refresh();
  expect(w.bob.controller.state().phase).toBe('your-move');
});

it('a tab that closes after the server applied the turn (the reply was lost) sends nothing again', async () => {
  const w = await started(), c = w.alice.controller;
  c.stage(move(c, 'e2', 'e4'));
  w.server.fail({ path: /\/commands$/, kind: 'lost', times: 4 });
  expect(await c.send()).toBe(false);
  c.stop();
  // The opponent moves before the tab comes back.
  await w.bob.controller.refresh(); w.bob.controller.stage(move(w.bob.controller, 'e7', 'e5')); expect(await w.bob.controller.send()).toBe(true);
  const sends = posts(w.server, 'alice').length;
  const back = tab(w, 'alice', w.alice.storage);
  await back.controller.open(w.id);
  expect(posts(w.server, 'alice')).toHaveLength(sends);
  expect(back.controller.state()).toMatchObject({ phase: 'your-move', check: undefined });
  expect(await applied(w, 'turn')).toBe(2);
  expect(w.alice.storage.records.size).toBe(0);
});

it('a slow poll answer that comes back after a send does not take the board back', async () => {
  const w = await world();
  let hold: (() => void) | undefined;
  const slow: typeof globalThis.fetch = async (input, init) => {
    const answer = await w.server.fetch(input, init);
    if (/\?since=/.test(String(input)) && !hold) await new Promise<void>(done => { hold = done; });
    return answer;
  };
  const bob = tab(w, 'bob'); expect(await bob.controller.join({ token: w.token })).toBeUndefined();
  const alice = tab(w, 'alice', memoryStorage(), slow); await alice.controller.open(w.id);
  const c = alice.controller, revision = c.state().view!.revision;
  const late = c.refresh();
  await new Promise(done => setTimeout(done, 0));
  c.stage(move(c, 'e2', 'e4'));
  expect(await c.send()).toBe(true);
  hold!(); await late;
  expect(c.state().view!.revision).toBe(revision + 1);
  expect(c.state()).toMatchObject({ phase: 'their-move', sent: true });
});

it('a lost poll during the opponent card turn: the next read replays the card turn to the server position', async () => {
  // A fixed deal: an unseeded deal can give Black no card that makes a whole turn here.
  vi.spyOn(Math, 'random').mockImplementation(mulberry32(2));
  const w = await started({ ...CLASSIC, cards: true, cardPool: DEAL_CARDS.slice(0, 11) });
  const a = w.alice.controller;
  a.stage(move(a, 'e2', 'e4')); expect(await a.send()).toBe(true);
  // Find one card turn of Black that the rules take: a card, then a move or a pass when the card does not end the turn.
  const view = await w.games.view('bob', w.id), cards = view.legal.filter(lan => lan.startsWith('!'));
  let played: string[] | undefined;
  for (const card of cards) {
    for (const actions of [[card], [card, 'e7-e5'], [card, '--']]) {
      try { await w.games.command('bob', w.id, { command_id: `card-${card}-${actions.length}`, expected_revision: view.revision, action: { type: 'turn', actions } }); played = actions; break; }
      catch { /* not a whole turn here */ }
    }
    if (played) break;
  }
  expect(played, cards.join(' ')).toBeDefined();
  w.server.fail({ path: /\/api\/games\/[^/]+$/, kind: 'network', times: 2 });
  await a.refresh(); await a.refresh();
  expect(a.state().connection).toBe('online');
  await a.refresh();
  const s = a.state(), now = await w.games.view('alice', w.id);
  expect(s.phase).toBe(now.status === 'playing' ? 'your-move' : 'over');
  expect(s.view!.revision).toBe(now.revision);
  expect(toFen(s.game!.pos)).toBe(now.fen);
  if (now.status === 'playing') expect(s.received!.steps.map(step => step.lan)).toEqual(played);
});
