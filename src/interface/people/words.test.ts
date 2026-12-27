import { expect, it } from 'vitest';
import { agoWords, timeLeft, timeWords, urgent } from './words';

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;

it('says the time left in days and hours, one day, hours or less than one hour, and rounds down', () => {
  expect(timeWords(3 * DAY)).toBe('3 days');
  // Ticket 17, point 3: from 2 days, the hours show when they are not 0.
  expect(timeWords(3 * DAY - 1)).toBe('2 days 23 hours');
  expect(timeWords(2 * DAY + HOUR)).toBe('2 days 1 hour');
  expect(timeWords(2 * DAY + 59 * MINUTE)).toBe('2 days');
  expect(timeWords(2 * DAY - 1)).toBe('1 day');
  expect(timeWords(DAY)).toBe('1 day');
  expect(timeWords(DAY - 1)).toBe('23 hours');
  expect(timeWords(8.5 * HOUR)).toBe('8 hours');
  expect(timeWords(HOUR)).toBe('1 hour');
  expect(timeWords(HOUR - 1)).toBe('less than 1 hour');
  expect(urgent(DAY - 1)).toBe(true); expect(urgent(DAY)).toBe(false);
});

it('short words give the nearest whole day from 2 days, never more than 12 hours over the true time', () => {
  expect(timeWords(3 * DAY - 1, true)).toBe('3 days');
  expect(timeWords(2.5 * DAY, true)).toBe('3 days');
  expect(timeWords(2.5 * DAY - 1, true)).toBe('2 days');
  expect(timeWords(2 * DAY, true)).toBe('2 days');
  for (let ms = 2 * DAY; ms < 8 * DAY; ms += 7 * MINUTE) expect(Number(timeWords(ms, true).split(' ')[0]) * DAY - ms).toBeLessThanOrEqual(12 * HOUR);
  // Under 2 days the short words are the same as the long words.
  expect(timeWords(2 * DAY - 1, true)).toBe('1 day');
  expect(timeWords(DAY - 1, true)).toBe('23 hours');
});

it('the game clock shows two units, rounds down and names the time to its next change', () => {
  const words = (ms: number) => { const { short, full } = timeLeft(ms); return [short, full]; };
  expect(words(2 * DAY + 15 * HOUR - 1)).toEqual(['2d 14h', '2 days 14 hours']);
  expect(words(DAY)).toEqual(['1d', '1 day']);
  expect(words(DAY - 1)).toEqual(['23h 59m', '23 hours 59 minutes']);
  expect(words(HOUR + MINUTE)).toEqual(['1h 1m', '1 hour 1 minute']);
  expect(words(HOUR)).toEqual(['1h', '1 hour']);
  expect(words(HOUR - 1)).toEqual(['59m', '59 minutes']);
  expect(words(MINUTE - 1)).toEqual(['<1m', 'less than 1 minute']);
  // The words stay true until `next`, then they change (or the time is up).
  for (const ms of [3 * DAY, 2.6 * DAY, DAY, DAY - 1, 5.5 * HOUR, HOUR, 12.5 * MINUTE, MINUTE, 900]) {
    const { short, next } = timeLeft(ms);
    expect(timeLeft(ms - next + 1).short).toBe(short);
    if (ms > next) expect(timeLeft(ms - next).short).not.toBe(short);
    else expect(ms - next).toBeLessThan(0);
  }
});

it('says the time since a move in minutes, hours or days', () => {
  expect(agoWords(0)).toBe('1 minute');
  expect(agoWords(5 * MINUTE)).toBe('5 minutes');
  expect(agoWords(3 * HOUR + 59 * MINUTE)).toBe('3 hours');
  expect(agoWords(HOUR)).toBe('1 hour');
  expect(agoWords(DAY)).toBe('1 day');
  expect(agoWords(2 * DAY)).toBe('2 days');
});
