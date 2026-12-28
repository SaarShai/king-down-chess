import { describe, it, expect, vi } from 'vitest';
import { Game } from '../game';
import { gameConfig } from '../rules/game-config';
import { accountData } from './data';
import { clearDeletedAccount } from './local';
import { beginSolo, soloArchive, type Completion } from './match-archive';
import type { SoloRecord } from '../match/archive-format';

function memory() {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    key(i: number) { return [...map.keys()][i] ?? null; },
    getItem(key: string) { return map.get(key) ?? null; },
    setItem(key: string, value: string) { map.set(key, value); },
    removeItem(key: string) { map.delete(key); },
  };
}
function match(): Completion {
  const game = new Game('QRNAKBBS', gameConfig('play').rules('pieces', [null, null], [[], []]));
  game.play(game.legal[0]);
  return { game, seat: 0, level: 'club', ending: 'resigned', finishedMs: 1800000000000, scope: 'full', retry: false, staged: false };
}
const stored = async (_: string, record: SoloRecord) => ({ id: record.id, status: 'stored' as const });
const ticket = beginSolo('one')!;

describe('offline match receipts', () => {
  it('survives reload, duplicate completions and lost replies with the same ID', async () => {
    const store = memory(), data = accountData('one', store), signal = new AbortController().signal;
    const failed = vi.fn(async () => { throw new Error('Offline'); });
    const outbox = soloArchive('one', data, store, signal, failed);
    const result = match();
    expect(await outbox.enqueue(ticket, result)).toBe(true);
    expect(await outbox.enqueue(ticket, { ...result, finishedMs: result.finishedMs + 1, playedMs:501 })).toBe(true);
    await expect(outbox.flush()).rejects.toThrow('Offline');
    expect(store.length).toBe(1);
    const send = vi.fn(stored);
    const retry = soloArchive('one', data, store, signal, send);
    await Promise.all([retry.flush(), retry.flush()]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith('one', expect.objectContaining({ id: ticket.id, finishedMs: result.finishedMs }), signal);
    expect(store.length).toBe(0);
  });
  it('never uploads another owner, a guest game, practice, a retry, a battle or an open move', async () => {
    const store = memory(), queue = soloArchive('one', accountData('one', store), store, new AbortController().signal, stored);
    const result = match();
    expect(await queue.enqueue(beginSolo(null), result)).toBe(false);
    expect(await queue.enqueue(beginSolo('two'), result)).toBe(false);
    for (const change of [{ scope: 'battle' }, { scope: 'practice' }, { scope: 'online' }, { retry: true }, { staged: true }] as const) {
      expect(await queue.enqueue(ticket, { ...result, ...change })).toBe(false);
    }
    expect(store.length).toBe(0);
  });
  it('keeps corrupt, rejected and unacknowledged records without blocking good games', async () => {
    const store = memory(), data = accountData('one', store), signal = new AbortController().signal;
    const tickets = Array.from({ length: 4 }, () => beginSolo('one')!).sort((a,b) => a.id.localeCompare(b.id));
    const queue = soloArchive('one', data, store, signal, async (owner, record) => {
      if (record.id === tickets[0].id) throw Object.assign(new Error(), { status: 400 });
      if (record.id === tickets[1].id) return { id: 'wrong', status: 'stored' };
      if (record.id === tickets[2].id) return { id: record.id, status: 'hidden' };
      return stored(owner, record);
    });
    store.setItem('kingdown.pending-replay.one.0', '{');
    for (const ticket of tickets) await queue.enqueue(ticket, match());
    await expect(queue.flush()).rejects.toThrow('receipt');
    expect(store.length).toBe(4);
    expect(store.getItem('kingdown.pending-replay.one.' + tickets[2].id)).not.toBeNull();
    expect(store.getItem('kingdown.pending-replay.one.' + tickets[3].id)).toBeNull();
  });
  it('does not erase a pending match when an old session gets a late receipt', async () => {
    const store = memory(), abort = new AbortController(), data = accountData('one', store);
    const queue = soloArchive('one', data, store, abort.signal, (...args) => {
      abort.abort(); return stored(args[0], args[1]);
    });
    await queue.enqueue(ticket, match());
    await expect(queue.flush()).rejects.toThrow();
    expect(store.length).toBe(1);
    store.setItem('kingdown.pending-replay.two.other', 'unrelated');
    clearDeletedAccount(store, 'one');
    expect(store.length).toBe(1);
    expect(store.getItem('kingdown.pending-replay.two.other')).toBe('unrelated');
  });
  it('reports a failed write or a conflict before replacing a saved result', async () => {
    const store = memory(), queue = soloArchive('one', accountData('one', store), store, new AbortController().signal, stored);
    const result = match();
    await queue.enqueue(ticket, result);
    await expect(queue.enqueue(ticket, { ...result, level: 'beginner' })).rejects.toThrow('different');
    store.setItem = () => { throw new Error('No space'); };
    await expect(queue.enqueue(beginSolo('one'), result)).rejects.toThrow('No space');
    expect(store.length).toBe(1);
  });
});

it('keeps a finish after session expiry for the original owner only, and respects deletion', async () => {
  const store = memory(), data = accountData('one',store), old = new AbortController();
  const send = vi.fn(stored);
  const original = soloArchive('one',data,store,old.signal,send);
  old.abort();
  expect(await original.enqueue(ticket,match())).toBe(true);
  await expect(original.flush()).rejects.toThrow();
  const fresh = new AbortController().signal;
  expect(await soloArchive('two',accountData('two',store),store,fresh,send).flush()).toBe(0);
  expect(send).not.toHaveBeenCalled();
  expect(await soloArchive('one',data,store,fresh,send).flush()).toBe(1);
  expect(send).toHaveBeenCalledTimes(1);
  await data.close(() => clearDeletedAccount(store,'one'));
  await expect(original.enqueue(ticket,match())).rejects.toThrow();
  expect(store.getItem('kingdown.pending-replay.one.' + ticket.id)).toBeNull();
});

it('keeps a match that an older server cannot name yet, unchanged, and sends it at the next visit', async () => {
  const store = memory(), data = accountData('one',store), signal = new AbortController().signal;
  let newer = false;
  const send = vi.fn(async (owner:string,record:SoloRecord) => {
    if (!newer) throw Object.assign(new Error(),{status:409,code:'MATCH_INCOMPATIBLE'});
    return stored(owner,record);
  });
  await soloArchive('one',data,store,signal,send).enqueue(ticket,match());
  const kept = store.getItem('kingdown.pending-replay.one.' + ticket.id);
  await expect(soloArchive('one',data,store,signal,send).flush()).rejects.toThrow('receipt');
  expect(store.getItem('kingdown.pending-replay.one.' + ticket.id)).toBe(kept);
  newer = true;
  expect(await soloArchive('one',data,store,signal,send).flush()).toBe(1);
  expect(store.length).toBe(0);
});

it('resumes after rate limits and skips rejected matches across reloads', async () => {
  const store = memory(), data = accountData('one',store), signal = new AbortController().signal;
  const tickets = Array.from({length:260},() => beginSolo('one')!).sort((a,b) => a.id.localeCompare(b.id));
  const rejected = new Set(tickets.slice(0,60).map(t => t.id));
  const received = new Set<string>();
  let allowance = 60;
  const wait = vi.fn(async () => { allowance = 60; });
  const send = vi.fn(async (owner:string,record:SoloRecord) => {
    if (!allowance) throw Object.assign(new Error(),{status:429});
    allowance--;
    if (rejected.has(record.id)) throw Object.assign(new Error(),{status:400});
    received.add(record.id);
    return stored(owner,record);
  });
  const queue = soloArchive('one',data,store,signal,send,wait);
  const end = match();
  for (const ticket of tickets) await queue.enqueue(ticket,end);
  await expect(queue.flush()).rejects.toThrow('receipt');
  expect(received.size).toBe(200);
  expect(wait).toHaveBeenCalledTimes(4);
  expect(store.length).toBe(60);
  send.mockClear();
  const next = soloArchive('one',data,store,signal,send,wait);
  await next.enqueue(tickets[0],end);
  await next.enqueue(beginSolo('one'),end);
  await expect(next.flush()).rejects.toThrow('receipt');
  expect(send).toHaveBeenCalledTimes(1);
  expect(received.size).toBe(201);
  expect(store.length).toBe(60);
});
