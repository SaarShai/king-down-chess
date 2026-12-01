import { expect, it, vi } from 'vitest';
import { FUNNEL_PATH, FUNNEL_STORE, landBeacon, utcDay } from './funnel';
import { FUNNEL_SOURCES } from '../match/protocol';
import { memoryStorage } from '../interface/people/fake-server';

const DAY = 86_400_000, noon = Date.parse('2026-12-01T12:00:00Z');

it('sends land one time for each device in a UTC day, with no key, game or path in the body', () => {
  const storage = memoryStorage(), send = vi.fn(() => true);
  let now = noon;
  const beacon = () => landBeacon('friend', { app: false, storage, send, now: () => now });
  expect(beacon()).toBe(true);
  expect(send).toHaveBeenCalledWith(FUNNEL_PATH, JSON.stringify({ e: 'land', s: 'friend', d: '' }));
  expect(beacon()).toBe(false);
  now = Date.parse('2026-12-01T23:59:59Z'); expect(beacon()).toBe(false);
  now = Date.parse('2026-12-02T00:00:00Z'); expect(beacon()).toBe(true);
  expect(send).toHaveBeenCalledTimes(2);
  expect(JSON.parse(storage.getItem(FUNNEL_STORE)!)).toEqual(['land:friend:2026-12-02', 'land:friend:2026-12-01']);
  // The list keeps only recent marks.
  for (let i = 2; i < 40; i++) { now = noon + i * DAY; beacon(); }
  expect(JSON.parse(storage.getItem(FUNNEL_STORE)!)).toHaveLength(16);
  expect(FUNNEL_SOURCES).toContain('friend');
  expect(utcDay(Date.parse('2026-12-01T23:30:00-05:00'))).toBe('2026-12-02');
});

it('sends nothing in the iOS app, with no beacon, or when the device cannot keep the list', () => {
  const send = vi.fn(() => true);
  expect(landBeacon('friend', { app: true, storage: memoryStorage(), send, now: () => noon })).toBe(false);
  expect(landBeacon('friend', { app: false, storage: memoryStorage(), now: () => noon })).toBe(false);
  expect(landBeacon('friend', { app: false, storage: { getItem: () => null, setItem: () => { throw new Error('quota'); } }, send, now: () => noon })).toBe(false);
  expect(landBeacon('friend', { app: false, storage: { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } }, send, now: () => noon })).toBe(false);
  expect(send).not.toHaveBeenCalled();
  // A broken list starts again.
  const storage = memoryStorage(); storage.setItem(FUNNEL_STORE, 'bad json');
  expect(landBeacon('friend', { app: false, storage, send, now: () => noon })).toBe(true);
});
