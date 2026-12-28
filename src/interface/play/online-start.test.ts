import { readFileSync } from 'node:fs';
import { parseSync, transformSync } from 'rolldown/utils';
import { expect, it, vi } from 'vitest';
import { fixtureService } from '../../../tools/plugin-protocol-fixture';
import { onlineClient } from '../../online/client';
import { peopleController, type PeopleState } from '../people/controller';
import { fakeServer, memoryStorage } from '../people/fake-server';
import { guestRecovery } from '../people/guest';
import { onlineOptions } from '../people/host/index';
import { peopleServer } from '../people/server';

// A game against a person, from the first answer of the server to the board. The page's real functions run here on a
// small stand-in page. Any other name takes any call.
const file = new URL('./main.ts', import.meta.url), source = readFileSync(file, 'utf8'), program = parseSync(file.pathname, source).program.body;
const functions = ['setupHeadline', 'showSetup', 'receiveOnline', 'openOnline', 'onlineRecovery', 'freshBoard', 'start', 'automaticReady'], values = ['refetchCode', 'loadBoardCode', 'automaticReadyAt'];
const code = (own: object) => transformSync(file.pathname, program.filter(node => node.type === 'FunctionDeclaration' ? functions.includes(node.id?.name ?? '') && !(node.id!.name in own)
  : node.type === 'VariableDeclaration' && node.declarations.some(({ id }) => id.type === 'Identifier' && values.includes(id.name)))
  .map(node => source.slice(node.start, node.end)).join('\n').replace(/\bimport\('[^']*\/([\w-]+)'\)/g, "load('$1')")).code;
const soft: any = new Proxy(function () {}, {
  get: (_, key) => key === 'then' ? undefined : key === Symbol.toPrimitive ? () => '' : key === Symbol.iterator ? () => [][Symbol.iterator]() : soft,
  set: () => true, apply: () => soft, construct: () => soft,
});
const el = (tag: string, name = '', words = '') => ({ tag, name, words, dataset: {} as Record<string, string>, attributes: {} as Record<string, string>,
  setAttribute(key: string, value: string) { this.attributes[key] = value; },
  get textContent() { return this.words; }, set textContent(value: string) { this.words = value; },
  children: [] as any[], focus() {}, append(...parts: any[]) { this.children.push(...parts); }, querySelector() { return this.children.find(child => child.tag === 'h1'); } });
function page(own: object = {}) {
  const at: any = {
    arrival: undefined, leaveArrival: () => {}, friendsOn: () => false,
    onlineActive: true, onlineState: undefined, onlineReconnecting: false, mountingOnline: false, rushing: undefined, shownRevision: -1, board: undefined, arrangement: undefined, arrangementGame: '', people: undefined,
    el, button: (words: string) => el('button', '', words), text: { home: 'Home' }, takeOnlineNotice: () => '', onlineActions: () => el('section'),
    root: { page: undefined as any, replaceChildren(shown: any) { this.page = shown; }, querySelector: () => null }, ...own,
  };
  const scope = new Proxy(at, {
    has: (own, key) => typeof key === 'string' && (key in own || !(key in globalThis)),
    get: (own, key) => key === Symbol.unscopables ? undefined : key in own ? own[key as string] : soft,
  });
  return { at, root: at.root, ...new Function('page', `with (page) { ${code(own)}; return { receiveOnline, openOnline }; }`)(scope) };
}

const preparing = ['Getting the match ready', 'You can come back to this match later.'];
const lines = (shown: any[]) => shown.flatMap(part => part.children ?? [part]).filter((part: any) => !['section', 'button'].includes(part.tag)).map((part: any) => part.words ?? part);
it.each([
  [0, [true, false], 'Opponent'], [1, [false, false], 'Opponent'], [0, [false, false], 'Opponent'],
  [1, [true, false], 'Opponent'], [0, [true, false], null],
] as const)('does not infer a closed page from setup flags for seat %i with ready %j and name %s', (seat, ready, handle) => {
  const { at, receiveOnline } = page();
  receiveOnline({ phase: 'setup', connection: 'online', view: { game_id: 'g', status: 'setup', seat, ready }, opponent: { handle } });
  expect(lines([at.root.page])).toEqual(preparing);
});

const settle = async (turns = 30) => { for (let i = 0; i < turns; i++) await new Promise(done => setTimeout(done)); };
const answer = () => ({ phase: 'your-move', connection: 'online', view: { game_id: 'g', status: 'playing', seat: 0, revision: 3 }, game: { context: { rules: { kings: [null, null] } }, pos: { board: [] } }, draft: { position: { board: [] } } });
/** What stands on the page, and the panel that the page puts on it. */
function standing(seen: { panels: number }) {
  const shown: any[] = [];
  const root = { shown, append: (part: any) => { shown.push(part); }, replaceChildren: (...parts: any[]) => { shown.splice(0, shown.length, ...parts); }, querySelector: (name: string) => shown.find(part => name === '.online-recovery' ? part.host : name === '.online-waiting[data-started]' ? part.name === 'online-waiting' && part.dataset.started !== undefined : '.' + part.name === name) ?? null };
  const recoveryPanel = (kind: string, host: object) => { seen.panels++; const panel: any = { kind, host, get isConnected() { return shown.includes(panel); }, remove() { shown.splice(shown.indexOf(panel), 1); }, classList: { add() {} }, append() {}, querySelector: () => soft }; return panel; };
  return { shown, root, recoveryPanel };
}

it('updates only the headline when the friend is late or the line goes away', () => {
  const { root, shown } = standing({ panels: 0 });
  const { receiveOnline } = page({ root, people: undefined });
  const tell = (connection: string) => receiveOnline({ phase: 'setup', connection, view: { game_id: 'g', status: 'setup', seat: 0, ready: [true, false] } });
  tell('online');
  const first = shown[0], headline = first.querySelector('h1'), home = first.children.at(-1);
  expect(headline.attributes['aria-live']).toBe('polite');
  first.dataset.started = String(performance.now() - 30_005);
  tell('online'); expect(headline.textContent).toBe('Waiting for your friend');
  tell('offline'); expect(headline.textContent).toBe('You’re offline');
  tell('down'); expect(headline.textContent).toBe('Can’t reach the match');
  tell('online'); expect(headline.textContent).toBe('Waiting for your friend');
  expect(shown[0].children.at(-1)).toBe(home);
});

it('confirms Black as soon as a poll sees White ready, without replacing the page', () => {
  const { root, shown } = standing({ panels: 0 }), ready = vi.fn();
  const { receiveOnline } = page({ root, people: { controller: { ready }, linkFor: () => undefined } });
  const update = (white: boolean) => receiveOnline({ phase: 'setup', connection: 'online', view: { game_id: 'g', status: 'setup', seat: 1, ready: [white, false] } });
  update(false);
  const first = shown[0];
  expect(ready).not.toHaveBeenCalled();
  update(true);
  expect(ready).toHaveBeenCalledOnce();
  expect(shown[0]).toBe(first);
});

/** A page whose board code answers `load`. A board that opens ends the case: link-start.test.ts plays the rest of start. */
function loading(load: () => Promise<unknown>, recovery = true) {
  const seen = { boards: 0, files: 0, panels: 0 }, freshPage = vi.fn(async (_here: () => boolean) => false), busy: boolean[] = [];
  const { shown, root, recoveryPanel } = standing(seen);
  const people: any = { signedIn: true, seatLost: () => false, guestHolds: () => false, host: { me: () => ({ handle: 'al' }) }, controller: { state: () => answer(), refresh: vi.fn() }, open: async (_: string, hear: (state: object) => void) => hear(answer()) };
  const made = page({
    root, people, loadPeople: async () => people, guestRecovery, freshPage, setButtonState: (_: unknown, state: { busy: boolean }) => busy.push(state.busy), shell: { route: { place: 'online', entry: 'g' }, go() {} },
    starting: 0, boardMisses: 0, gauntletActive: false, gauntletPrompt: null, inApp: false, boardCode: undefined, codeLoad: undefined, codeFailed: false, boardStyle: 'pixel', readSave: () => ({ save: null }), gameJSON: () => '', homeLoadFault() {},
    warmStyleCode: async () => undefined, document: { body: { dataset: { page: 'game' } }, querySelector: () => null, querySelectorAll: () => [{ href: '/assets/a.js' }, { href: '/assets/b.js' }], removeEventListener() {} },
    fetch: async () => { seen.files++; await new Promise(done => setTimeout(done)); }, text: { home: 'Home', loadFailed: 'The board cannot load.' },
    load: async (name: string) => {
      if (name === 'recovery') { if (!recovery) throw new Error('line'); return { recoveryPanel }; }
      if (name === 'board-api') { seen.boards++; await load(); made.at.starting = 1; made.at.onlineActive = false; }
      return soft;
    },
  });
  return { ...made, seen, shown, freshPage, busy, people };
}
const fails = async () => { throw new TypeError('Failed to fetch dynamically imported module'); };

it('stops after a second try when a board file keeps failing, and shows one panel through later answers', async () => {
  const p = loading(fails);
  p.receiveOnline(answer()); await settle();
  const first = { ...p.seen };
  for (let i = 0; i < 3; i++) { p.receiveOnline(answer()); await settle(5); }
  p.at.onlineActive = false; await settle(5); // The page of the fault asks without end.
  expect(first).toEqual({ boards: 2, files: 2, panels: 1 });
  expect(p.seen).toEqual(first);
  expect(p.shown.map((part: any) => part.kind)).toEqual(['down']);
});
it('Try again on that panel loads the page again, and gives the button back when it cannot', async () => {
  const p = loading(fails);
  p.receiveOnline(answer()); await settle();
  const panel = p.shown.find((part: any) => part.host); p.at.onlineActive = !!panel; // Ends the page of the fault.
  panel.host.retry(); await settle(5);
  expect({ busy: p.busy, reads: p.people.controller.refresh.mock.calls.length, boards: p.seen.boards }).toEqual({ busy: [true, false], reads: 0, boards: 2 });
  const here = p.freshPage.mock.calls[0][0];
  expect(here()).toBe(true); p.root.replaceChildren(); expect(here()).toBe(false); // Home in the wait: no reload.
});
it('opens the board when only the first try fails, and tries twice again for a game that opens again', async () => {
  let tries = 0;
  const once = loading(async () => { if (!tries++) await fails(); });
  once.receiveOnline(answer()); await settle();
  expect({ code: !!once.at.boardCode, ...once.seen }).toEqual({ code: true, boards: 2, files: 2, panels: 0 });
  const again = loading(fails);
  again.receiveOnline(answer()); await settle();
  void again.openOnline('g'); await settle();
  again.at.onlineActive = false; await settle(5);
  expect({ ...again.seen, shown: again.shown.filter((part: any) => part.host).length }).toEqual({ boards: 4, files: 6, panels: 2, shown: 1 });
});
it('still gives a line and Home when the panel does not load either', async () => {
  const p = loading(fails, false);
  p.receiveOnline(answer()); await settle();
  p.at.onlineActive = false; await settle(5);
  expect({ boards: p.seen.boards, shown: p.shown.map((part: any) => part.words) }).toEqual({ boards: 2, shown: ['The board cannot load.', 'Home'] });
});

/** The friend of a powers game, with the real controller and game rules: the host sent the link and left the page. Only the start of a board is a stand-in. */
async function friend() {
  const service = fixtureService(), server = fakeServer(service), seen = { boards: 0, panels: 0 }, { shown, root, recoveryPanel } = standing(seen);
  for (const name of ['alice', 'bob']) await service.handle(name, { handle: name });
  const { game_id } = await service.create('alice', { kind: 'friend', colour: 'black', options: onlineOptions('powers') });
  await service.join('bob', (await service.invite('alice', game_id)).token);
  const player = (name: string) => peopleController({ userId: name, storage: memoryStorage(), server: peopleServer(onlineClient({ token: async () => name, fetch: server.fetch, wait: async () => {} })) });
  const bob = player('bob'), alice = player('alice');
  const made = page({
    root, guestRecovery, people: { signedIn: true, seatLost: () => false, guestHolds: () => false, host: { me: () => ({ handle: 'bob' }) }, linkFor: () => undefined, controller: bob }, shell: { route: { place: 'online', entry: game_id }, go() {} },
    boardMisses: 0, boardCode: undefined, load: async () => ({ recoveryPanel }), document: { body: { dataset: { page: 'game' } }, querySelector: () => null },
    start: async () => { seen.boards++; await new Promise(done => setTimeout(done)); if (server.offline) return; made.at.boardCode = {}; made.at.board = soft; root.replaceChildren('board'); },
  });
  bob.subscribe(made.receiveOnline);
  return { ...made, seen, shown, server, bob, game_id, hostOpens: async () => { await alice.open(game_id); await alice.ready(); } };
}

it('a line that was dead before the game started takes no try from its board', async () => {
  const p = await friend(), stop = p.bob.subscribe((state: PeopleState) => { if (state.phase === 'sending') p.server.offline = true; });
  await p.bob.open(p.game_id); await settle(); stop();
  p.server.offline = false; await p.bob.check(); await settle(5);
  await p.hostOpens(); await p.bob.refresh(); await settle();
  expect({ phase: p.bob.state().phase, shown: p.shown.map((part: any) => part.kind ?? part) }).toEqual({ phase: 'your-move', shown: ['board'] });
});

it('keeps one safety check and one message through confirmation, then starts when both seats are ready', async () => {
  const p = await friend(), read: string[] = [], safety = vi.fn(() => []);
  Object.assign(p.at, { safetyShown: () => true, playerSafety: safety });
  p.bob.subscribe((state: PeopleState) => { read.push(`${state.phase} ${state.view?.ready ?? ''}: ${lines(p.shown)[0]}`); });
  await p.bob.open(p.game_id); await settle();
  expect(safety).toHaveBeenCalledTimes(1);
  expect(read.slice(1)).toEqual(['setup false,false: Getting the match ready', 'sending false,false: Getting the match ready', 'setup true,false: Getting the match ready']);
  const [first] = p.shown;
  await p.bob.refresh(); await settle(5);
  expect({ lines: lines(p.shown), boards: p.seen.boards, samePage: p.shown[0] === first }).toEqual({ lines: preparing, boards: 0, samePage: true });
  await p.hostOpens(); await p.bob.refresh(); await settle();
  expect({ phase: p.bob.state().phase, shown: p.shown, boards: p.seen.boards }).toEqual({ phase: 'your-move', shown: ['board'], boards: 1 });
});
it('a choice with no answer keeps its board with Check again, and the page returns when the answer comes', async () => {
  const p = await friend(), stop = p.bob.subscribe((state: PeopleState) => { if (state.phase === 'sending') p.server.fail({ path: /commands/, kind: 'lost', times: 9 }); });
  await p.bob.open(p.game_id); await settle(); stop();
  expect({ phase: p.bob.state().phase, shown: p.shown }).toEqual({ phase: 'checking', shown: ['board'] });
  p.server.clear(); await p.bob.check(); await settle(5);
  expect({ phase: p.bob.state().phase, lines: lines(p.shown), board: p.at.board }).toEqual({ phase: 'setup', lines: preparing, board: undefined });
  await p.hostOpens(); await p.bob.refresh(); await settle();
  expect({ phase: p.bob.state().phase, shown: p.shown }).toEqual({ phase: 'your-move', shown: ['board'] });
});
