import { expect, it } from 'vitest';
import { guestSeats, makeSeatKey, SEAT_KEY_FORMAT, SEAT_STORE, visitStorage } from './guest-seat';
import { memoryStorage } from './fake-server';

it('makes a 43-character base64url key from 32 random bytes, a new one each time', () => {
  const keys = new Set(Array.from({ length: 50 }, () => makeSeatKey()));
  expect(keys.size).toBe(50);
  for (const key of keys) expect(key).toMatch(SEAT_KEY_FORMAT);
  // The bytes come from getRandomValues: 32 bytes of 0xff give "_" (base64url for "/") and a last "8", with no padding.
  expect(makeSeatKey({ getRandomValues: <T extends ArrayBufferView | null>(array: T) => { new Uint8Array(array!.buffer).fill(255); return array; } })).toBe('_'.repeat(42) + '8');
});

it('stores the key before any call and gives the same seat again; the record holds no URL and no account', async () => {
  const storage = memoryStorage(), seats = guestSeats({ storage, locks: undefined });
  expect(seats.read()).toBeNull();
  const { seat, saved } = await seats.ensure();
  expect(saved).toBe(true);
  expect(seat.id).toMatch(/^guest-[0-9a-f-]{36}$/);
  expect(JSON.parse(storage.getItem(SEAT_STORE)!)).toEqual({ key: seat.key, id: seat.id, games: [] });
  expect((await seats.ensure()).seat).toEqual(seat);
  await seats.addGame('game-a'); await seats.addGame('game-b'); await seats.addGame('game-a');
  expect(seats.read()!.games).toEqual(['game-b', 'game-a']);
});

it('two tabs on one storage make one key (one lock name for both)', async () => {
  const storage = memoryStorage();
  const [a, b] = await Promise.all([guestSeats({ storage, locks: undefined }).ensure(), guestSeats({ storage, locks: undefined }).ensure()]);
  expect(a.seat.key).toBe(b.seat.key);
  // With Web Locks: the same lock name serializes the two tabs too.
  const names: string[] = [], locks = { request: <T>(name: string, run: () => Promise<T>) => { names.push(name); return run(); } };
  const other = memoryStorage();
  const [c, d] = await Promise.all([guestSeats({ storage: other, locks }).ensure(), guestSeats({ storage: other, locks }).ensure()]);
  expect(c.seat.key).toBe(d.seat.key); expect(new Set(names)).toEqual(new Set(['kingdown.guest-seat']));
});

it('a storage that throws keeps the key in memory for the visit and says that it is not saved', async () => {
  const refusing = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); }, removeItem: () => { throw new Error('denied'); } };
  const seats = guestSeats({ storage: refusing, locks: undefined });
  const { seat, saved } = await seats.ensure();
  expect(saved).toBe(false); expect(seats.unsaved).toBe(true);
  expect(seats.read()?.key).toBe(seat.key);
  expect((await seats.ensure()).seat.key).toBe(seat.key);
  // A full storage (a write that throws) is the same.
  const full = { ...memoryStorage(), setItem: () => { throw new Error('quota'); } };
  const kept = guestSeats({ storage: full, locks: undefined });
  expect((await kept.ensure()).saved).toBe(false); expect(kept.read()).not.toBeNull();
});

it('a failed game list write keeps the local game but a shared key still needs a durable claim', async () => {
  const storage = memoryStorage();
  let full = false;
  const seats = guestSeats({ storage: { ...storage, setItem(key, value) {
    if (full) throw new Error('Storage full');
    storage.setItem(key, value);
  } } });
  const { seat } = await seats.ensure();
  full = true;
  await seats.addGame('game-a', seat.key);
  await expect(seats.beginClaim(seat.key, 'account', null)).rejects.toThrow();
  expect(seats.read()).toEqual({ ...seat, games: ['game-a'] });
  expect(JSON.parse(storage.getItem(SEAT_STORE)!)).toEqual(seat);
  full = false;
  await seats.beginClaim(seat.key, 'account', null);
  expect(guestSeats({ storage }).read()?.claim).toEqual({ account: 'account', receipt: null });
});

it('clears a lost mark written by another tab during the same claim', async () => {
  const storage = memoryStorage(), first = guestSeats({ storage }), second = guestSeats({ storage });
  const { seat } = await first.ensure();
  await first.addGame('game-a');
  await second.drop(seat.key);
  await first.clear(seat.key, seat.id);
  expect(second.lost('game-a')).toBe(false);
  expect(storage.getItem(SEAT_STORE)).toBeNull();
});

it('a claim with a lost answer keeps its key, until a new guest needs this browser', async () => {
  const storage = memoryStorage(), seats = guestSeats({ storage, locks: undefined }), { seat } = await seats.ensure();
  await seats.beginClaim(seat.key, 'account', null);
  expect(await seats.drop(seat.key)).toBe(false); expect(seats.read()?.key).toBe(seat.key);
  expect(await seats.drop(seat.key, true)).toBe(true); expect((await seats.ensure()).seat.key).not.toBe(seat.key);
});

it('a refused key is dropped with the lost mark; a claimed key is removed; another key is never touched', async () => {
  const storage = memoryStorage(), seats = guestSeats({ storage, locks: undefined });
  const first = (await seats.ensure()).seat;
  await seats.addGame('game-a');
  await seats.drop('x'.repeat(43)); expect(seats.read()?.key).toBe(first.key);
  // The lost mark keeps the seat's games: only their pages show the lost state.
  await seats.drop(first.key); expect(seats.read()).toBeNull(); expect(seats.lost('game-a')).toBe(true); expect(seats.lost('game-b')).toBe(false);
  expect(JSON.parse(storage.getItem(SEAT_STORE)!)).toEqual({ lost: true, id: first.id, games: ['game-a'] });
  const second = (await seats.ensure()).seat;
  expect(second.key).not.toBe(first.key); expect(seats.lost('game-a')).toBe(false);
  await seats.clear(first.key); expect(seats.read()?.key).toBe(second.key);
  await seats.clear(second.key); expect(storage.getItem(SEAT_STORE)).toBeNull(); expect(seats.lost('game-a')).toBe(false);
  // An old mark with no game list marks no game.
  storage.setItem(SEAT_STORE, JSON.stringify({ lost: true })); expect(seats.lost('game-a')).toBe(false); expect(seats.read()).toBeNull();
});

it('an unreadable record is no seat', () => {
  for (const raw of ['bad json', '{"key":"short","id":"guest-x","games":[]}', '{"key":"' + 'a'.repeat(43) + '","id":"account-id","games":[]}']) {
    const storage = memoryStorage(); storage.setItem(SEAT_STORE, raw);
    expect(guestSeats({ storage, locks: undefined }).read(), raw).toBeNull();
  }
});

it('the guest records fall back to memory when the storage refuses a write', () => {
  const real = memoryStorage(), store = visitStorage({ ...real, setItem: (key: string, value: string) => { if (key === 'kingdown.refused') throw new Error('quota'); real.setItem(key, value); } });
  store.setItem('kingdown.kept', 'a'); expect(real.getItem('kingdown.kept')).toBe('a');
  store.setItem('kingdown.refused', 'b'); expect(store.getItem('kingdown.refused')).toBe('b'); expect(real.getItem('kingdown.refused')).toBeNull();
  store.removeItem('kingdown.refused'); expect(store.getItem('kingdown.refused')).toBeNull();
  const reads = visitStorage({ getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); }, removeItem: () => { throw new Error('denied'); } });
  expect(reads.getItem('kingdown.x')).toBeNull(); reads.setItem('kingdown.x', '1'); expect(reads.getItem('kingdown.x')).toBe('1');
});
