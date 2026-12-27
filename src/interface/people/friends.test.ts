import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OnlineError, onlineClient } from '../../online/client';
import { fakeFriends, type FakeFriends } from './fake-friends';
import { fakeServer, type FakeServer } from './fake-server';
import { checkFriends, friendsModel, friendsOn, type FriendsModel, type FriendsOptions } from './friends';
import { ObsoleteAction } from './server';

const people = ['ana', 'ben', 'cyd', 'dee'];
const person = async (actor: string) => ({ user_id: `id-${actor}`, handle: actor, icon: null });
let book: FakeFriends, server: FakeServer, model: FriendsModel, drawn: number;
const api = (actor: string) => onlineClient({ token: async () => actor, fetch: server.fetch });
const open = (options: Partial<FriendsOptions> = {}) => friendsModel({ api: api('ana'), me: () => 'ana', changed: () => { drawn++; }, ...options });
const ask = (from: string, to: string) => api(from).askFriend({ handle: to });
const befriend = async (a: string, b: string) => { await ask(a, b); await ask(b, a); };
const friends = () => model.view().friends.map(f => f.handle), request = () => model.view().request?.player.handle;
const search = async (name: string) => { model.type(name); await model.search(); return model.view().answer; };
/** The answer in the words and the button that the page shows. */
const shown = () => { const { answer } = model.view(); return answer.kind === 'none' ? '' : answer.kind === 'line' ? answer.text : `${answer.player.handle}: ${'say' in answer ? answer.say.text : [answer.action, answer.fault?.text].filter(Boolean).join(', ')}`; };
/** The page reads the list and draws for the first time. */
const arrive = async (options: Partial<FriendsOptions> = {}) => { model = open(options); await model.load(); model.open(); };
const down = (path = /relations/) => server.fail({ path, kind: 'status', status: 503, code: 'UNAVAILABLE' });

beforeEach(() => { book = fakeFriends(people, person); server = fakeServer({} as never, book); model = open(); drawn = 0; });

describe('the build switch', () => {
  it('requires both the build flag and a migrated server, including after a failed read', async () => {
    expect(friendsOn()).toBe(false);
    vi.stubEnv('VITE_FRIENDS', '1');
    await checkFriends(async () => ({})); expect(friendsOn()).toBe(false);
    await checkFriends(async () => ({ friends: true })); expect(friendsOn()).toBe(true);
    await checkFriends(async () => { throw Error(); }); expect(friendsOn()).toBe(false);
    await checkFriends(async () => ({ friends: true }));
    vi.stubEnv('VITE_FRIENDS', '0'); expect(friendsOn()).toBe(false);
    vi.unstubAllEnvs();
  });
});

describe('the list', () => {
  it('picks up acceptance on the same page, without sending an invite or exposing Not now', async () => {
    const invite = vi.fn();
    await arrive({ invite }); await search('ben'); await model.add();
    const before = shown();
    await api('ben').relate('decline', { user_id: 'id-ana' }); await model.checkAsked();
    expect(shown()).toBe(before);
    await ask('ben', 'ana'); await model.checkAsked();
    expect(friends()).toEqual(['ben']); expect(shown()).toBe('ben is your friend now.');
    expect(invite).not.toHaveBeenCalled();
    await model.invite(model.view().friends[0]); expect(invite).toHaveBeenCalledTimes(1);
  });
  it('has no friends yet, which is not the same as a filter that finds none, a list on its way, or a list that failed', async () => {
    expect(model.view()).toMatchObject({ list: 'loading', any: false });
    await model.load();
    expect(model.view()).toMatchObject({ list: 'ready', any: false, friends: [], request: null, slot: false });
    await befriend('ana', 'ben'); await befriend('cyd', 'ana'); await model.load();
    expect(friends()).toEqual(['cyd', 'ben']);
    model.type('B'); expect(friends()).toEqual(['ben']);
    model.type('x'); expect(model.view()).toMatchObject({ list: 'ready', any: true, friends: [] });
    server.fail({ kind: 'status', status: 503, code: 'UNAVAILABLE' }); model = open(); await model.load();
    expect(model.view()).toMatchObject({ list: 'failed', any: false });
    await model.load(); expect(friends()).toEqual(['cyd', 'ben']);
  });
  it('never asks the server while the player types', async () => {
    await model.load(); const before = server.calls.length;
    for (const text of ['b', 'be', 'ben']) model.type(text);
    expect(server.calls.length).toBe(before);
  });
  it('shows the requests that Home knows from the first frame', async () => {
    await ask('ben', 'ana'); model = open({ requests: await book.requests('ana') }); model.open();
    expect([request(), model.view().slot]).toEqual(['ben', true]);
  });
  it('keeps an answer that the player gave while a slow list was on its way', async () => {
    await befriend('ana', 'cyd'); await ask('ben', 'ana'); const known = await book.requests('ana'), real = api('ana'), slow: (() => void)[] = [];
    // The server reads the list before the answer, and its reply comes after it.
    model = open({ requests: known, api: { ...real, friends: async input => { const page = await real.friends(input); if (slow.length < 1) await new Promise<void>(done => slow.push(done)); return page; } } });
    const loaded = model.load(); await vi.waitFor(() => expect(slow).toHaveLength(1)); model.open();
    await model.accept(model.view().request!.player); slow[0](); await loaded;
    expect([friends(), model.view().more, model.view().news]).toEqual([['ben', 'cyd'], false, 'ben is your friend now.']);
  });
  it('says that the list did not come, also when a friend is known already', async () => {
    server.fail({ kind: 'status', status: 503, code: 'UNAVAILABLE' }); await model.load(); await ask('ben', 'ana');
    await search('ben'); await model.add(); expect(model.view()).toMatchObject({ list: 'failed', any: true });
    await model.load(); expect(model.view()).toMatchObject({ list: 'ready', any: true });
  });
  it('sends an invite with one press, and says in the row of the friend why it did not go', async () => {
    await befriend('ana', 'ben'); const invite = vi.fn(async () => {}); model = open({ invite }); await model.load(); const [ben] = model.view().friends;
    expect(await model.invite(ben)).toBe(true);
    expect(invite).toHaveBeenCalledWith(ben); expect(model.view()).toMatchObject({ note: null, busy: null });
    invite.mockRejectedValueOnce(new OnlineError('FORBIDDEN', 403, 'You cannot invite this player now. Choose another friend.'));
    expect(await model.invite(ben)).toBe(false);
    expect(model.view().note).toEqual({ user_id: 'id-ben', text: 'No match here. Share an invite link.', named: false });
    // The account is gone since the page opened: the row is about this friend, not about a wrong name.
    invite.mockRejectedValueOnce(new OnlineError('NOT_FOUND', 404, 'Player not found. Check the handle.')); await model.invite(ben);
    expect(model.view().note?.text).toBe('No match here. Share an invite link.');
    invite.mockRejectedValueOnce(new ObsoleteAction());
    expect([await model.invite(ben), model.view().note]).toEqual([false, null]);
  });
  it('keeps a friend that the server did not remove, with the reason in the row', async () => {
    await befriend('ana', 'ben'); await model.load(); model.edit(true);
    down(); await model.remove(model.view().friends[0]);
    expect([friends(), model.view().note?.text]).toEqual([['ben'], 'No answer yet. Try again.']);
    model.edit(false); expect(model.view().note).toBeNull();
  });
  it('removes a friend on both sides without a word, and the row keeps its place until Done', async () => {
    await befriend('ana', 'ben'); await befriend('ana', 'cyd'); await model.load(); model.edit(true); expect(friends()).toEqual(['cyd', 'ben']);
    await model.remove(model.view().friends[0]);
    expect([friends(), [...model.view().gone], model.view().news]).toEqual([['cyd', 'ben'], [['id-cyd', 'Removed']], '']);
    expect((await api('cyd').friends({ mine: true })).friends).toEqual([]);
    // A block from the menu of a row does the same.
    await api('ana').relate('block', { handle: 'ben' }); model.blocked(model.view().friends[1]);
    expect([friends(), model.view().gone.get('id-ben'), model.view().editing]).toEqual([['cyd', 'ben'], 'Blocked', true]);
    model.edit(false); expect(model.view()).toMatchObject({ any: false, editing: false, friends: [], answer: { kind: 'none' } });
  });
  it('removes a friend whose account is gone', async () => {
    await befriend('ana', 'ben'); await model.load(); model.edit(true);
    server.fail({ path: /relations/, kind: 'status', status: 404, code: 'NOT_FOUND' }); await model.remove(model.view().friends[0]);
    expect([model.view().gone.get('id-ben'), model.view().note]).toEqual(['Removed', null]);
  });
});

describe('a search for a whole name', () => {
  it('gives each state its own words, and one button at most', async () => {
    await model.load();
    await search('ben'); expect(shown()).toBe('ben: add');
    await model.add(); expect(shown()).toBe('ben: You asked ben to be friends. They must accept first.');
    await search('ben'); expect(shown()).toBe('ben: You asked ben to be friends. They must accept first.');
    await ask('cyd', 'ana'); await search('cyd'); expect(shown()).toBe('cyd: accept');
    await search('zed'); expect(shown()).toBe('No match here. Share an invite link.');
    await api('ana').relate('block', { handle: 'dee' }); await search('dee'); expect(shown()).toBe('No match here. Share an invite link.');
  });
  it('says the same for a player who blocks me and for one who takes no invites', async () => {
    const answers: string[] = [];
    for (const close of [() => api('ben').relate('block', { handle: 'ana' }), async () => { await api('ben').unrelate('block', { handle: 'ana' }); book.setInvites('ben', false); }]) {
      await close(); await search('ben'); answers.push(shown());
    }
    expect(answers).toEqual(['No match here. Share an invite link.', 'No match here. Share an invite link.']);
  });
  it('answers my own name, a friend and a name that cannot exist without a call', async () => {
    await befriend('ana', 'ben'); await model.load(); const before = server.calls.length;
    await search('ANA'); expect(shown()).toBe('No match here. Share an invite link.');
    await search('no!'); expect(shown()).toBe('No match here. Share an invite link.');
    await search('be'); expect(shown()).toBe('No match here. Share an invite link.');
    await search(' '); expect(shown()).toBe('');
    await search('Ben'); expect([shown(), friends()]).toEqual(['ben is your friend already.', ['ben']]);
    expect(server.calls.length).toBe(before);
  });
  it('filters permitted names without putting the typed name in a request', async () => {
    const friends = vi.fn(async () => ({ friends: [], requests: [], next_after: null }));
    await arrive({ api: { ...api('ana'), friends } });
    await search('unlisted');
    expect(shown()).toBe('No match here. Share an invite link.');
    for (const args of friends.mock.calls) expect(args).toEqual([{ mine: true }]);
  });
  it('takes a name with an @ and spaces around it', async () => {
    await befriend('ana', 'ben'); await model.load();
    await search(' @Cyd '); expect(shown()).toBe('cyd: add');
    model.type('@be'); expect(friends()).toEqual(['ben']);
    await search('@'); expect(shown()).toBe('');
  });
  it('puts a player who became a friend in the meantime in the list', async () => {
    await model.load(); await befriend('ben', 'ana'); await search('ben');
    expect([shown(), friends()]).toEqual(['ben is your friend already.', ['ben']]);
  });
  it('frees the field after a request, and the answer stays', async () => {
    await befriend('ana', 'cyd'); await model.load(); await search('ben'); expect([model.view().typed, friends()]).toEqual(['ben', []]);
    await model.add(); expect([model.view().typed, shown(), friends()]).toEqual(['', 'ben: You asked ben to be friends. They must accept first.', ['cyd']]);
    model.type('d'); expect(shown()).toBe('');
  });
  it('drops the answer to an older name', async () => {
    model.type('ben'); const first = model.search(); expect(model.view().searching).toBe(true);
    model.type('cyd'); expect(model.view()).toMatchObject({ searching: false, answer: { kind: 'none' } });
    await first; expect(shown()).toBe('');
    await model.search(); expect(shown()).toBe('cyd: add');
  });
  it('says too many tries, and no connection', async () => {
    server.fail({ kind: 'status', status: 429, code: 'RATE_LIMITED' }); await search('ben');
    expect(shown()).toBe('Too many tries. Try again later.');
    await search('ben'); server.fail({ path: /relations/, kind: 'status', status: 429, code: 'RATE_LIMITED' }); await model.add();
    expect(shown()).toBe('ben: add, Too many tries. Try again later.');
    model = open({ online: () => false }); server.offline = true; await search('ben');
    expect(shown()).toBe('No connection. Try again.');
    server.offline = false; model = open(); down(/friends/); await search('ben'); expect(shown()).toBe('No answer yet. Try again.');
  });
  it('shows a player who closed their door between the search and the press', async () => {
    await search('ben'); book.setInvites('ben', false); await model.add();
    expect(shown()).toBe('No match here. Share an invite link.');
    await search('cyd'); server.fail({ path: /relations/, kind: 'status', status: 404, code: 'NOT_FOUND' }); await model.add();
    expect(shown()).toBe('No match here. Share an invite link.');
  });
  it('knows whether a line says the name: a name can be a word of the line', async () => {
    const wants = fakeFriends(['ana', 'friends', 'first'], person); server = fakeServer({} as never, wants); model = open(); await model.load();
    const named = () => { const { answer } = model.view(); return answer.kind === 'player' && ('say' in answer ? answer.say.named : answer.fault?.named); };
    await search('friends'); down(); await model.add(); expect(named()).toBe(false); // "No answer yet. Try again."
    await model.add(); expect(named()).toBe(true);
    await api('ana').relate('block', { handle: 'first' }); await search('first'); expect(shown()).toBe('No match here. Share an invite link.');
  });
});

describe('a request', () => {
  it('makes a friend with one press and says so once', async () => {
    await ask('ben', 'ana'); await arrive(); await model.accept(model.view().request!.player);
    expect([friends(), request(), model.view().news, shown()]).toEqual([['ben'], undefined, 'ben is your friend now.', '']);
    model = open(); await ask('cyd', 'ana'); await search('cyd'); await model.add();
    expect([friends(), shown(), model.view().news]).toEqual([['cyd'], 'cyd is your friend now.', '']);
  });
  it('goes without a word after Not now, and the next one waits for its own press', async () => {
    await ask('ben', 'ana'); await ask('cyd', 'ana'); await arrive(); expect([request(), model.view().more]).toEqual(['cyd', false]);
    await model.notNow(model.view().request!.player);
    expect([request(), model.view().news, model.view().more, model.view().slot]).toEqual([undefined, '', true, true]);
    expect((await api('cyd').friends({ mine: true, handle: 'ana' })).friends[0].state).toBe('asked');
    model.next(); expect([request(), model.view().more]).toEqual(['ben', false]);
    await model.accept(model.view().request!.player); model.next();
    expect([request(), model.view().news, model.view().slot]).toEqual([undefined, '', true]);
  });
  it('never writes the result of one player beside another', async () => {
    await ask('ben', 'ana'); await ask('cyd', 'ana'); await arrive(); await model.accept(model.view().request!.player);
    expect(model.view()).toMatchObject({ news: 'cyd is your friend now.', request: null, more: true });
    model.next(); expect(model.view()).toMatchObject({ news: '', request: { player: { handle: 'ben' }, fault: null } });
  });
  it('that comes while the page is open waits: it never moves the page', async () => {
    await arrive(); await ask('ben', 'ana'); await model.load();
    expect(model.view()).toMatchObject({ slot: false, request: null });
    await arrive(); expect([request(), model.view().slot]).toEqual(['ben', true]);
    // Another one comes after the first drawing: the one in view stays.
    await ask('cyd', 'ana'); await model.load(); expect(request()).toBe('ben');
  });
  it('never sends a new request when the sender withdrew before the yes', async () => {
    await ask('ben', 'ana'); await arrive(); await api('ben').unrelate('follow', { handle: 'ana' });
    await model.accept(model.view().request!.player);
    expect([friends(), request(), model.view().news]).toEqual([[], undefined, 'No match here. Share an invite link.']);
    expect(await book.requests('ben')).toEqual([]);
  });
  it('keeps a refusal on another device when Accept came from an older name search', async () => {
    await ask('ben', 'ana'); await arrive(); await search('ben');
    const player = model.view().request!.player;
    await api('ana').relate('decline', { user_id: player.user_id, request_id: player.request_id });
    await model.add();
    expect(friends()).toEqual([]);
    expect((await book.page('ben', 'ana')).friends[0].state).toBe('asked');
  });
  it('leaves when the player refuses now or is gone', async () => {
    for (const [code, status] of [['NOT_FOUND', 404], ['FORBIDDEN', 403]] as const) {
      await ask('ben', 'ana'); await arrive();
      server.fail({ path: /relations/, kind: 'status', status, code }); await model.accept(model.view().request!.player);
      expect([request(), model.view().news]).toEqual([undefined, 'No match here. Share an invite link.']);
    }
    await arrive(); server.fail({ path: /relations/, kind: 'status', status: 404, code: 'NOT_FOUND' }); await model.notNow(model.view().request!.player);
    expect([request(), model.view().news]).toEqual([undefined, '']);
  });
  it('stays when the server does not answer, with the reason', async () => {
    await ask('ben', 'ana'); await arrive();
    for (const press of [model.accept, model.notNow]) {
      down(); await press(model.view().request!.player);
      expect([request(), model.view().busy, model.view().request?.fault]).toEqual(['ben', null, { text: 'No answer yet. Try again.', named: false }]);
    }
  });
  it('runs one action at a time', async () => {
    await ask('ben', 'ana'); await arrive(); const before = server.calls.length, ben = model.view().request!.player;
    const press = model.accept(ben); expect(model.view().busy).toBe('id-ben');
    await model.notNow(ben); await press;
    expect(server.calls.length).toBe(before + 1); expect(friends()).toEqual(['ben']);
  });
  it('leaves the page with a player that I block', async () => {
    await ask('ben', 'ana'); await arrive(); const ben = model.view().request!.player;
    await search('ben'); model.blocked(ben);
    expect([request(), shown()]).toEqual([undefined, 'No match here. Share an invite link.']);
  });
  it('says nothing when the account changes under it', async () => {
    const gone = async () => { throw new ObsoleteAction(); };
    model = open({ api: { friends: gone, askFriend: gone, relate: gone, unrelate: gone } });
    await model.load(); await search('ben');
    expect(model.view()).toMatchObject({ list: 'loading', searching: false, answer: { kind: 'none' }, news: '' });
  });
});
