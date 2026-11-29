/** Seeds, the deterministic random stream, UTC day keys and the Gauntlet URL. */
import type { GauntletRoute } from './types';

/** FNV-1a 32-bit hash of a text. */
export function fnv1a(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Mulberry32: a stream of numbers in [0, 1) from a 32-bit seed. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The stream for a seed and a purpose, e.g. `rngFor(seed, 'ladder')`. The same parts give the same stream. */
export const rngFor = (...parts: readonly (string | number)[]): (() => number) => mulberry32(fnv1a(parts.join('|')));

/** An integer in [0, n). */
export const pickIndex = (rng: () => number, n: number): number => Math.floor(rng() * n);

/** Daily #1 is this UTC day. */
export const DAILY_EPOCH = '2026-11-29';

const DAY_MS = 86_400_000;
const DATE_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The UTC day of `now` as `YYYY-MM-DD`. */
export const todayKey = (now: Date = new Date()): string => now.toISOString().slice(0, 10);

/** True for a real calendar date written `YYYY-MM-DD`. */
export function isDateKey(text: string): boolean {
  const m = DATE_KEY.exec(text);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.toISOString().slice(0, 10) === text;
}

const dayOf = (dateKey: string): number => {
  if (!isDateKey(dateKey)) throw new Error(`bad date key ${dateKey}`);
  return Math.round(Date.parse(`${dateKey}T00:00:00Z`) / DAY_MS);
};

/** Whole UTC days from `from` to `to` (negative when `to` is earlier). */
export const daysBetween = (from: string, to: string): number => dayOf(to) - dayOf(from);

/** The day `n` days after `dateKey`. */
export const addDays = (dateKey: string, n: number): string => new Date((dayOf(dateKey) + n) * DAY_MS).toISOString().slice(0, 10);

/** The Daily number of a date: `DAILY_EPOCH` is #1. Dates before the epoch give 0 or less. */
export const dailyNumber = (dateKey: string): number => daysBetween(DAILY_EPOCH, dateKey) + 1;

const SEED = /^[A-Za-z0-9_-]{1,32}$/;

/** True for a Practice seed that a URL may carry: 1 to 32 letters, digits, `_` or `-`. */
export const isSeed = (text: string): boolean => SEED.test(text);

/** A new Practice seed: 8 base-36 characters. */
export function newPracticeSeed(rng: () => number = Math.random): string {
  let s = '';
  for (let i = 0; i < 8; i++) s += '0123456789abcdefghijklmnopqrstuvwxyz'[pickIndex(rng, 36)];
  return s;
}

/** The fixed seed of `?gauntletTest=1` when no other Gauntlet value is in the URL. */
export const TEST_SEED = 'qa';

/**
 * The Gauntlet in a page URL, or null when the URL asks for none (the default page stays as it is).
 * - `?daily=1` gives today's Daily. `?daily=YYYY-MM-DD` gives that day's Daily; a date that is not real,
 *   before Daily #1 or after today gives today's Daily.
 * - `?gauntlet=1` gives Practice with a new seed (`seed: null`); `?gauntlet=seed:<id>` gives Practice
 *   with that seed (a bad seed gives `seed: null`).
 * - `?gauntletTest=1` sets `test`; alone it gives Practice with `TEST_SEED`.
 * When the URL has both, `daily` wins.
 */
export function parseGauntletRoute(search: string, now: Date = new Date()): GauntletRoute | null {
  const q = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const test = q.get('gauntletTest') === '1';
  const daily = q.get('daily'), gauntlet = q.get('gauntlet');
  if (daily !== null && daily !== '' && daily !== '0') {
    const today = todayKey(now);
    const ok = isDateKey(daily) && dailyNumber(daily) >= 1 && daysBetween(daily, today) >= 0;
    return { mode: 'daily', dateKey: ok ? daily : today, seed: null, test };
  }
  if (gauntlet !== null && gauntlet !== '' && gauntlet !== '0') {
    const id = gauntlet.startsWith('seed:') ? gauntlet.slice(5) : '';
    return { mode: 'practice', dateKey: null, seed: isSeed(id) ? id : null, test };
  }
  if (test) return { mode: 'practice', dateKey: null, seed: TEST_SEED, test };
  return null;
}
