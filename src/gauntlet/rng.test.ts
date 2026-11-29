import { describe, expect, it } from 'vitest';
import { DAILY_EPOCH, addDays, dailyNumber, daysBetween, fnv1a, isDateKey, mulberry32, newPracticeSeed, parseGauntletRoute, rngFor, todayKey } from './rng';

const NOW = new Date('2026-12-05T13:00:00Z');

describe('gauntlet rng', () => {
  it('hashes and streams the same numbers for the same seed', () => {
    expect(fnv1a('')).toBe(0x811c9dc5);
    expect(fnv1a('a')).toBe(0xe40c292c);
    const a = mulberry32(42), b = mulberry32(42);
    const xs = Array.from({ length: 100 }, () => a());
    expect(Array.from({ length: 100 }, () => b())).toEqual(xs);
    expect(xs.every(x => x >= 0 && x < 1)).toBe(true);
    expect(rngFor('x', 1)()).toBe(rngFor('x', 1)());
    expect(rngFor('x', 1)()).not.toBe(rngFor('x', 2)());
  });

  it('reads UTC day keys and counts the Daily from 2026-11-29', () => {
    expect(DAILY_EPOCH).toBe('2026-11-29');
    expect(dailyNumber('2026-11-29')).toBe(1);
    expect(dailyNumber('2026-11-30')).toBe(2);
    expect(dailyNumber('2027-11-29')).toBe(366);
    expect(isDateKey('2026-02-30')).toBe(false);
    expect(isDateKey('2028-02-29')).toBe(true);
    expect(isDateKey('2026-1-01')).toBe(false);
    expect(todayKey(new Date('2026-11-29T23:59:59-05:00'))).toBe('2026-11-30');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(daysBetween('2026-11-29', '2026-11-28')).toBe(-1);
    // 10,000 days in a row: each key is real and one day after the last.
    let key = DAILY_EPOCH;
    for (let i = 1; i < 10_000; i++) { const next = addDays(key, 1); expect(daysBetween(key, next)).toBe(1); key = next; }
    expect(dailyNumber(key)).toBe(10_000);
  });

  it('parses the Gauntlet URL', () => {
    expect(parseGauntletRoute('', NOW)).toBeNull();
    expect(parseGauntletRoute('?ai=1&kings=Spirit:Mercy', NOW)).toBeNull();
    expect(parseGauntletRoute('?daily=0', NOW)).toBeNull();
    expect(parseGauntletRoute('?daily=1', NOW)).toEqual({ mode: 'daily', dateKey: '2026-12-05', seed: null, test: false });
    expect(parseGauntletRoute('daily=2026-11-30', NOW)).toEqual({ mode: 'daily', dateKey: '2026-11-30', seed: null, test: false });
    // Before Daily #1, in the future, or not a real date: today's Daily.
    for (const bad of ['2026-11-28', '2026-12-06', '2026-13-01', 'abc']) expect(parseGauntletRoute(`?daily=${bad}`, NOW)?.dateKey).toBe('2026-12-05');
    expect(parseGauntletRoute('?gauntlet=1', NOW)).toEqual({ mode: 'practice', dateKey: null, seed: null, test: false });
    expect(parseGauntletRoute('?gauntlet=seed:abc-123', NOW)).toEqual({ mode: 'practice', dateKey: null, seed: 'abc-123', test: false });
    expect(parseGauntletRoute('?gauntlet=seed:<script>', NOW)?.seed).toBeNull();
    expect(parseGauntletRoute(`?gauntlet=seed:${'x'.repeat(33)}`, NOW)?.seed).toBeNull();
    expect(parseGauntletRoute('?gauntletTest=1', NOW)).toEqual({ mode: 'practice', dateKey: null, seed: 'qa', test: true });
    expect(parseGauntletRoute('?daily=1&gauntletTest=1', NOW)).toEqual({ mode: 'daily', dateKey: '2026-12-05', seed: null, test: true });
    expect(parseGauntletRoute('?daily=1&gauntlet=1', NOW)?.mode).toBe('daily');
  });

  it('makes Practice seeds that the URL accepts', () => {
    const rng = mulberry32(7);
    for (let i = 0; i < 50; i++) {
      const seed = newPracticeSeed(rng);
      expect(seed).toMatch(/^[0-9a-z]{8}$/);
      expect(parseGauntletRoute(`?gauntlet=seed:${seed}`, NOW)?.seed).toBe(seed);
    }
  });
});
