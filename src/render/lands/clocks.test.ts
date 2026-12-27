import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { expect, it } from 'vitest';
import { clockTimes, tellTimes } from '../../interface/play/clock-times';
import { newClock, SoloClock } from '../../interface/play/solo-clock';
import { flagOf, hisLeft, matchTime, turnTime } from './clocks';

const size = async (name: string) => { const path = fileURLToPath(new URL(`../../../public/ui/lands/sword/${name}.webp`, import.meta.url)); expect(existsSync(path), name).toBe(true); const { width, height } = await sharp(path).metadata(); return [width, height]; };

it('has the dial awake and at rest, and every picture of the flag', async () => {
  expect(await size('watch-large')).toEqual([122, 61]); expect(await size('flag')).toEqual([46 * 52, 52]);
});

it('says the time as the scroll shows it: a second counts until it has gone', () => {
  expect([24_000, 23_001, 10_000, 1, 0].map(turnTime)).toEqual(['24 s', '24 s', '10 s', '1 s', '0 s']);
  expect([258_000, 240_000, 239_999, 9_100, 0].map(matchTime)).toEqual(['4:18', '4:00', '4:00', '0:10', '0:00']);
});

it('counts the seconds of the Bot down from the length of your turn, and never to an end', () => {
  expect([0, 1_000, 13_200, 14_500, 90_000].map(gone => turnTime(hisLeft(15_000, gone)))).toEqual(['15 s', '14 s', '2 s', '1 s', '1 s']);
});

it('lifts the flag at ten seconds, waves it, and lets it fall at zero', () => {
  expect(flagOf(10_001, false)).toBeUndefined();
  const waves = Array.from({ length: 101 }, (_, i) => flagOf(10_000 - i * 100, false)!); expect(Math.min(...waves)).toBeGreaterThanOrEqual(0); expect(Math.max(...waves)).toBeLessThan(32); expect(new Set(waves).size).toBeGreaterThan(20);
  expect(flagOf(0, false, 0)).toBe(32); expect(flagOf(0, false, 5000)).toBe(45);
  // Without motion it stands still, and it is down at once.
  expect(new Set([9000, 5000, 100].map(ms => flagOf(ms, true))).size).toBe(1); expect(flagOf(0, true, 0)).toBe(45);
});

it('reads a quick turn, the time of a match, or both from the clock that counts', () => {
  const read = (clock: unknown) => { const node = {} as Element; tellTimes(node, () => clock as SoloClock); return clockTimes(node, 1000); };
  expect(read(null)).toBeUndefined(); expect(clockTimes(null)).toBeUndefined();
  const turn = new SoloClock({ ...newClock('turn30')!, started: true }); turn.setRunning(true, 0); expect(read(turn)).toEqual({ turn: 29_000, period: 30_000, running: true });
  expect(read(new SoloClock(newClock('standard')!))).toEqual({ match: 300_000, period: 300_000, running: false });
  expect(read(Object.assign(new SoloClock(newClock('turn15')!), { whole: new SoloClock(newClock('fast')!) }))).toEqual({ turn: 15_000, match: 180_000, period: 15_000, running: false });
  const late = new SoloClock({ ...newClock('turn15')!, leftMs: 500, started: true }); late.setRunning(true, 0); expect(read(late)!.turn).toBe(0);
});
