import { afterEach, expect, it, vi } from 'vitest';
import { Game } from '../game';
import { memoryStorage } from '../interface/people/fake-server';
import { readStored, rulesOf, SaveWriter, snapshot } from '../interface/play/saved';
import { DraftTurn } from '../interface/play/turn';
import { clearDeletedAccount, openLocalPlayer } from './local';
import { AUTH_KEY } from './session';
import { Sync, type Row } from './sync';

const prefs = { skill: 'beginner', coords: true, sound: false, pace: 'normal' } as const;
function changePlayer(store: Pick<Storage, 'setItem' | 'removeItem'>, id: string | null) {
  if (id) store.setItem(AUTH_KEY, JSON.stringify({ user: { id }, access_token: 'test.' + btoa(JSON.stringify({ sub: id })) + '.test' }));
  else store.removeItem(AUTH_KEY);
}
const browser = () => {
  const store = memoryStorage();
  return (id: string | null) => {
    changePlayer(store, id);
    vi.stubGlobal('localStorage', Object.create(store));
    openLocalPlayer();
  };
};
function saveMove(move: string) {
  const game = new Game('RNBQKBNR', rulesOf('pieces', [null, null], [[], []]));
  game.playLan([move]);
  const writer = new SaveWriter(() => {});
  writer.replace();
  expect(writer.game(snapshot(new DraftTurn(game)), prefs, true)).toBe(true);
  return writer;
}
async function bookmark(userId: string) {
  const pushed: Row[] = [];
  const sync = new Sync(localStorage, { userId, pull: async () => null, push: async row => { pushed.push(row); return row; } },
    () => {}, { blocked: () => false, accepts: () => true });
  try { await sync.pull(); } finally { sync.stop(); }
  return pushed;
}
afterEach(() => vi.unstubAllGlobals());

it('a second player opening the old bookmark never uploads the first player’s solo game', async () => {
  const open = browser();
  open('A');
  saveMove('e2-e4');
  open('B');
  expect(await bookmark('B')).toEqual([]);
  expect(readStored().kind).toBe('none');
  open('A');
  expect(readStored().save?.moves).toEqual(['e2-e4']);
});

it('keeps an ownerless save and its lessons on the device through the first sign-in, a switch and a deletion', async () => {
  const open = browser();
  open(null);
  saveMove('d2-d4');
  localStorage.setItem('kingdown.lessons', JSON.stringify({ done: ['Archer'] }));
  const guest = localStorage.getItem('kingdown.save');
  for (const id of ['A', 'B']) {
    open(id);
    expect(await bookmark(id)).toEqual([]);
    saveMove('e2-e4');
  }
  clearDeletedAccount(localStorage, 'A');
  expect(readStored().save?.moves).toEqual(['e2-e4']);
  clearDeletedAccount(localStorage, 'B');
  open(null);
  expect(localStorage.getItem('kingdown.save')).toBe(guest);
  expect(localStorage.getItem('kingdown.lessons')).toBe(JSON.stringify({ done: ['Archer'] }));
});

it('rejects a delayed Bot move and a setting from A even on identical boards and after switching back', () => {
  browser()('A');
  const old = saveMove('e2-e4'), game = readStored().resume!.game;
  game.playLan(['e7-e5']);
  const late = snapshot(new DraftTurn(game));
  changePlayer(localStorage, 'B');
  expect(old.game(late, prefs)).toBe(false);
  openLocalPlayer();
  saveMove('e2-e4');
  for (const id of ['B', 'A']) {
    changePlayer(localStorage, id);
    openLocalPlayer();
    expect(old.game(late, prefs)).toBe(false);
    expect(old.settings({ ...prefs, sound: true }, () => late)).toBe(false);
    expect(readStored().save).toMatchObject({ moves: ['e2-e4'], sound: false });
  }
});

it('does not send or apply a late pull once storage reports sign-out, even before the page knows', async () => {
  browser()('A');
  saveMove('e2-e4');
  let release!: (row: Row) => void;
  const result = new Promise<Row>(resolve => { release = resolve; });
  const push = vi.fn(async () => null);
  const sync = new Sync(localStorage, { userId: 'A', pull: () => result, push },
    () => {}, { blocked: () => false, accepts: () => true });
  const before = localStorage.getItem('kingdown.save');
  const pending = sync.pull();
  await Promise.resolve();
  changePlayer(localStorage, null);
  release({ saved_game: { at: Date.now() + 1000, v: { moves: ['a2-a3'] } } });
  await pending; await sync.flush(); sync.stop();
  expect(push).not.toHaveBeenCalled();
  expect(localStorage.getItem('kingdown.save')).toBe(before);
  openLocalPlayer();
  expect(readStored().kind).toBe('none');
});

it('hides the old board when a switch cannot be written, then restores it for its player on retry', async () => {
  browser()('A');
  saveMove('e2-e4');
  const before = localStorage.getItem('kingdown.save');
  const write = localStorage.setItem;
  localStorage.setItem = (key, value) => {
    if (key === 'kingdown.local.A') throw new Error('full');
    write(key, value);
  };
  changePlayer(localStorage, 'B');
  expect(openLocalPlayer()).toBe(true);
  expect(readStored().kind).toBe('blocked');
  expect(await bookmark('B')).toEqual([]);
  expect(localStorage.getItem('kingdown.save')).toBe(before);
  localStorage.setItem = write;
  expect(openLocalPlayer()).toBe(true);
  expect(readStored().kind).toBe('none');
  changePlayer(localStorage, 'A');
  expect(openLocalPlayer()).toBe(true);
  expect(localStorage.getItem('kingdown.save')).toBe(before);
});

it('refuses an unreadable account copy instead of replacing a good local game', async () => {
  browser()('A');
  saveMove('e2-e4');
  const before = localStorage.getItem('kingdown.save');
  localStorage.setItem('kingdown.local.B', JSON.stringify({ unexpected: true }));
  changePlayer(localStorage, 'B');
  openLocalPlayer();
  expect(readStored().kind).toBe('blocked');
  expect(await bookmark('B')).toEqual([]);
  expect(localStorage.getItem('kingdown.save')).toBe(before);
});

it('a first pull cannot reselect an account after a second player takes the tab', async () => {
  browser()('A');
  saveMove('e2-e4');
  const pending = bookmark('A');
  changePlayer(localStorage, 'B');
  openLocalPlayer();
  saveMove('d2-d4');
  expect(await pending).toEqual([]);
  expect(readStored().save?.moves).toEqual(['d2-d4']);
  expect(await bookmark('B')).toMatchObject([{ saved_game: { v: { moves: ['d2-d4'] } } }]);
});

it('ignores a cloud reply from the first visit after switching from A to B and back to A', async () => {
  browser()('A');
  saveMove('e2-e4');
  let release!: (row: Row) => void;
  const result = new Promise<Row>(resolve => { release = resolve; });
  const sync = new Sync(localStorage, { userId: 'A', pull: () => result, push: async () => null },
    () => {}, { blocked: () => false, accepts: () => true });
  const pending = sync.pull();
  await Promise.resolve();
  for (const id of ['B', 'A']) { changePlayer(localStorage, id); openLocalPlayer(); }
  saveMove('d2-d4');
  release({ saved_game: { at: Date.now() + 1000, v: { moves: ['e2-e4'] } } });
  await pending; sync.stop();
  expect(readStored().save?.moves).toEqual(['d2-d4']);
});

it('deleting B keeps the device totals and the guest and A replays, including after another visit', () => {
  const open = browser();
  open(null);
  saveMove('a2-a3');
  open('A');
  saveMove('d2-d4');
  open('B');
  saveMove('e2-e4');
  const matches = [
    { at: 1, save: { moves: ['a2-a3'] } },
    { at: 2, save: { moves: ['d2-d4'], archive: { profile: 'first' } } },
    { at: 3, save: { moves: ['e2-e4'], archive: { profile: 'second' } } },
  ];
  localStorage.setItem('kingdown.replay-profile.A', 'first');
  localStorage.setItem('kingdown.replay-profile.B', 'second');
  localStorage.setItem('kingdown.matches', JSON.stringify({ matches, badges: { first_win: 1 } }));
  localStorage.setItem('kingdown.crowns', '{"won":[{"king":"Mud","at":1}]}');
  localStorage.setItem('kingdown.rivals', '{"scores":{"Mud":{"you":2,"draws":1}}}');
  open('B');
  clearDeletedAccount(localStorage, 'B');
  expect(localStorage.getItem('kingdown.crowns')).toBe('{"won":[{"king":"Mud","at":1}]}');
  expect(localStorage.getItem('kingdown.rivals')).toBe('{"scores":{"Mud":{"you":2,"draws":1}}}');
  expect(JSON.parse(localStorage.getItem('kingdown.matches')!)).toEqual({ matches: matches.slice(0, 2), badges: { first_win: 1 } });
  open(null);
  expect(readStored().save?.moves).toEqual(['a2-a3']);
  open('A');
  expect(readStored().save?.moves).toEqual(['d2-d4']);
});

it('a legacy browser with no account history keeps unmarked device records on deletion', () => {
  vi.stubGlobal('localStorage', memoryStorage());
  changePlayer(localStorage, 'B');
  localStorage.setItem('kingdown.sync-owner', JSON.stringify({ userId: 'B' }));
  localStorage.setItem('kingdown.matches', '{"matches":[{"at":1,"save":{"moves":["e2-e4"]}}]}');
  localStorage.setItem('kingdown.crowns', '{"won":[{"king":"Mud","at":2}]}');
  localStorage.setItem('kingdown.rivals', '{"scores":{"Mud":{"king":2}}}');
  const records = () => ['matches', 'crowns', 'rivals'].map(key => localStorage.getItem('kingdown.' + key));
  const before = records();
  openLocalPlayer();
  clearDeletedAccount(localStorage, 'B');
  expect(records()).toEqual(before);
});
