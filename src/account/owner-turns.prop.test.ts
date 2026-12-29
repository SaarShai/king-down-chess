import { expect, it, onTestFinished, vi } from 'vitest';
import { memoryStorage } from '../interface/people/fake-server';
import { recordLesson } from '../lesson-store';
import { writeSave } from '../screen/save';
import { deviceOwner } from './local';
import { readLocal, SECTIONS, Sync, type Remote, type Row, type Section } from './sync';

const empty = { settings: null, lessons: null, saved_game: null };
const board = (...moves: string[]) => ({ back: 'RNBQKBNR', fen: '', moves, white: 'human', black: 'human', resigned: null } as const);
function play(gameAt: number, ...moves: string[]) {
  expect(writeSave({ ...board(...moves), coords: true, gameAt })).toBe(true);
}

function device() {
  const store = memoryStorage(), visits: Sync[] = [];
  vi.useFakeTimers({ now: 1000 });
  vi.stubGlobal('localStorage', store);
  onTestFinished(() => {
    for (const sync of visits) sync.stop();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  const rows = new Map<string, Row>();
  return (userId: string) => {
    const pull = vi.fn<Remote['pull']>(async () => rows.get(userId) ?? null);
    const keep = (part: Row) => {
      const row = { ...rows.get(userId) };
      for (const section of SECTIONS) {
        const incoming = part[section];
        if (incoming && incoming.at > (row[section]?.at ?? -1)) row[section] = incoming;
      }
      rows.set(userId, row);
      return row;
    };
    const push = vi.fn<Remote['push']>(async part => keep(part));
    const apply = vi.fn((_down: Section[], _switched?: boolean) => readLocal(store));
    const sync = new Sync(store, { userId, pull, push }, apply, { blocked: () => false, accepts: () => true });
    visits.push(sync);
    return { sync, pull, push, apply, keep };
  };
}

it.each(['coords', 'sound', 'queen', 'threats'] as const)('preserves a newer %s choice while restoring a game to an empty device', async key => {
  const a = device()('A');
  const first = a.keep({ settings: { at: 10, v: { [key]: true } }, saved_game: { at: 10, v: board('e2-e4') } });
  // Another device saves a change while the old download is in flight.
  const latest = a.keep({ settings: { at: 11, v: { [key]: false } } });
  a.pull.mockResolvedValueOnce(first);
  await a.sync.pull();
  expect(readLocal(localStorage)).toMatchObject({ settings: { [key]: true }, saved_game: board('e2-e4') });
  expect(a.keep({})).toEqual(latest);
  await a.sync.pull();
  expect(readLocal(localStorage).settings).toEqual({ [key]: false });
  expect(a.push).not.toHaveBeenCalled();
});

it.each(['settings only', 'partial', 'during apply', 'failed write'])('retains the real settings change after a download (%s)', async kind => {
  const a = device()('A'), settings = { at: 10, v: { coords: true, think: 20 } };
  if (kind === 'settings only') {
    a.keep({ settings });
    await a.sync.pull();
    await a.sync.flush();
    expect(a.push).not.toHaveBeenCalled();
  }
  a.keep({ settings, saved_game: { at: 10, v: board('e2-e4') } });
  if (kind === 'during apply') a.apply.mockImplementation((changed, switched) => {
    if (!switched && changed.includes('settings')) {
      expect(writeSave({ ...board('e2-e4'), coords: true, sound: false, gameAt: 10 })).toBe(true);
    }
    return readLocal(localStorage);
  });
  await a.sync.pull();
  if (kind === 'failed write') {
    a.keep({ settings: { at: 11, v: { coords: false } } });
    const write = localStorage.setItem.bind(localStorage);
    const broken = vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
      if (key === 'kingdown.save') throw new Error('full');
      write(key, value);
    });
    try {
      await a.sync.pull();
      expect(broken.mock.calls.some(([key]) => key === 'kingdown.save')).toBe(true);
      expect(readLocal(localStorage).settings).toEqual({ coords: true });
    } finally { broken.mockRestore(); }
    await a.sync.flush();
    await a.sync.pull();
  }
  await a.sync.flush();
  const expected = kind === 'during apply' ? { coords: true, sound: false } : { coords: kind !== 'failed write' };
  expect(readLocal(localStorage).settings).toEqual(expected);
  if (kind === 'during apply') {
    expect(a.push).toHaveBeenCalledOnce();
    expect(a.push).toHaveBeenCalledWith({ settings: { at: 1000, v: expected } });
  } else expect(a.push).not.toHaveBeenCalled();
});

// Let the request start without advancing the retry or save timers.
async function pause(phase: 'pull' | 'lesson refresh' | 'push') {
  const visit = device(), a = visit('A');
  await a.sync.pull();
  play(1, 'e2-e4');
  expect(recordLesson('Archer')).toBe(true);
  a.sync.changed();
  let release!: (row: Row) => void;
  const reply = new Promise<Row>(resolve => { release = resolve; });
  if (phase === 'push') a.push.mockReturnValueOnce(reply);
  else a.pull.mockReturnValueOnce(reply);
  const pending = phase === 'pull' ? a.sync.pull() : a.sync.flush();
  await vi.advanceTimersByTimeAsync(0);
  expect(a.pull).toHaveBeenCalledTimes(2);
  expect(a.push).toHaveBeenCalledTimes(phase === 'push' ? 1 : 0);
  return { visit, a, answer: async (row: Row) => { release(a.keep(row)); await pending; } };
}

for (const phase of ['pull', 'lesson refresh', 'push'] as const) {
  it.each(['original A', 'B', 'returning A'])(`only the original visit accepts a pending ${phase} reply during %s`, async active => {
    const { visit, a, answer } = await pause(phase);
    if (active !== 'original A') {
      await visit('B').sync.pull();
      play(2, 'd2-d4');
      if (active === 'returning A') {
        await visit('A').sync.pull();
        play(3, 'e2-e4', 'e7-e5');
      }
    }
    const before = readLocal(localStorage);
    const winner = { saved_game: board('a2-a3'), settings: { coords: false }, lessons: { done: ['Archer', 'Guard'] } };
    const newer = (v: unknown) => ({ at: 2000, v });
    await answer({ saved_game: newer(winner.saved_game), settings: newer(winner.settings), lessons: newer(winner.lessons) });
    await a.sync.flush();
    expect(deviceOwner(localStorage)).toBe(active === 'B' ? 'B' : 'A');
    expect(readLocal(localStorage)).toEqual(active === 'original A' ? winner : before);
    expect(a.apply).toHaveBeenCalledTimes(active === 'original A' ? 1 : 0);
    expect(a.push).toHaveBeenCalledTimes(phase === 'push' ? 1 : 0);
  });
}

for (const edit of ['move', 'lesson', 'none']) {
  it.each(['same visit', 'before switch', 'during B', 'on return'])(`keeps the right copy after a pending upload (edit ${edit}, reply %s)`, async timing => {
    const { visit, a, answer } = await pause('push');
    const [sent] = a.push.mock.calls[0];
    expect(sent).toMatchObject({
      saved_game: { at: 1, v: board('e2-e4') }, settings: { v: { coords: true } }, lessons: { v: { done: ['Archer'] } },
    });
    if (edit === 'move') play(2, 'e2-e4', 'e7-e5');
    if (edit === 'lesson') expect(recordLesson('Guard')).toBe(true);
    if (edit !== 'none') a.sync.changed();
    const latest = readLocal(localStorage);
    if (timing === 'same visit' || timing === 'before switch') await answer(sent);
    let current = a;
    if (timing !== 'same visit') {
      for (const id of ['B', 'C', 'D', 'E']) {
        const next = visit(id);
        await next.sync.pull();
        if (id === 'B' && timing === 'during B') await answer(sent);
        expect(readLocal(localStorage)).toEqual(empty);
        expect(next.push).not.toHaveBeenCalled();
        play(3, 'd2-d4');
        next.sync.changed();
        await next.sync.flush();
        expect(next.push).toHaveBeenCalledOnce();
      }
      current = visit('A');
      current.pull.mockRejectedValueOnce(new Error('offline'));
      await current.sync.pull();
      if (timing === 'on return') await answer(sent);
      // Four other players exceed the three-copy limit only for confirmed data.
      const offline = edit === 'none' && timing === 'before switch' ? empty : latest;
      expect(current.pull).toHaveBeenCalledOnce();
      expect(current.apply).toHaveBeenCalledWith([...SECTIONS], true);
      expect(current.apply).toHaveBeenCalledBefore(current.pull);
      expect(current.apply).toHaveReturnedWith(offline);
      expect(readLocal(localStorage)).toEqual(offline);
      expect(current.push).not.toHaveBeenCalled();
    }
    await current.sync.flush();
    expect(readLocal(localStorage)).toEqual(latest);
    const writes = current.push.mock.calls.slice(current === a ? 1 : 0).map(([row]) => row);
    if (edit === 'none') expect(writes).toEqual([]);
    if (edit === 'move') expect(writes).toEqual([{ saved_game: { at: 2, v: board('e2-e4', 'e7-e5') } }]);
    if (edit === 'lesson') {
      expect(writes).toEqual([{ lessons: { at: expect.any(Number), v: { done: ['Archer', 'Guard'] } } }]);
      expect(writes[0].lessons!.at).toBeGreaterThan(sent.lessons!.at);
    }
  });
}
