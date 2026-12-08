import { describe, expect, it } from 'vitest';
import { ANNOUNCE_MS, GRACE_MS, SPEED_TIMES, SoloClock, clockFace, clockWords, incrementFlash, isSpeedPreset, lowTimeMs, newClock, presetOf, readClock } from './solo-clock';

const fresh = (preset: 'fast' | 'standard' | 'long' = 'fast', started = true) => new SoloClock({ ...newClock(preset)!, started });

describe('Speed Play presets', () => {
  it('match the spec and the LiveClock shape', () => {
    expect(SPEED_TIMES.fast).toMatchObject({ initialMs: 180_000, incrementMs: 3_000 });
    expect(SPEED_TIMES.standard).toMatchObject({ initialMs: 300_000, incrementMs: 5_000 });
    expect(SPEED_TIMES.long).toMatchObject({ initialMs: 900_000, incrementMs: 10_000 });
    expect(newClock('off')).toBeNull();
    expect(newClock('standard')).toEqual({ initialMs: 300_000, incrementMs: 5_000, leftMs: 300_000, started: false });
    expect(isSpeedPreset('fast')).toBe(true); expect(isSpeedPreset('daily')).toBe(false);
    expect(presetOf({ initialMs: 900_000, incrementMs: 10_000 })).toBe('long'); expect(presetOf({ initialMs: 1, incrementMs: 1 })).toBeNull();
  });
  it('use no Daily or Live label', () => {
    for (const { label, words } of Object.values(SPEED_TIMES)) expect(`${label} ${words}`).not.toMatch(/daily|live/i);
  });
  it('low time is the larger of 10 s and 10% of the initial time', () => {
    expect([180_000, 300_000, 900_000].map(lowTimeMs)).toEqual([18_000, 30_000, 90_000]);
    expect(lowTimeMs(30_000)).toBe(10_000);
  });
});

describe('SoloClock', () => {
  it('never runs before both sides have played a turn', () => {
    const c = fresh('fast', false);
    expect(c.setRunning(true, 0)).toBe(false);
    expect(c.leftAt(5_000)).toBe(180_000);
    c.start();
    expect(c.setRunning(true, 5_000)).toBe(true);
    expect(c.leftAt(7_000)).toBe(178_000);
  });
  it('bills only while running and pauses exactly', () => {
    const c = fresh();
    c.setRunning(true, 1_000); c.setRunning(false, 4_000);
    expect(c.leftAt(60_000)).toBe(177_000);
    c.setRunning(true, 60_000); c.setRunning(false, 61_500);
    expect(c.leftAt(99_000)).toBe(175_500);
  });
  it('adds the increment once per turn, however long the turn', () => {
    const c = fresh();
    c.setRunning(true, 0);
    expect(c.turnEnd(10_000)).toEqual({ gainedMs: 3_000 });
    expect(c.running).toBe(false);
    expect(c.leftAt(10_000)).toBe(173_000);
    expect(c.leftAt(50_000)).toBe(173_000);
  });
  it('gives the first turn no increment and no bill', () => {
    const c = fresh('standard', false);
    c.setRunning(true, 0);
    expect(c.turnEnd(40_000)).toEqual({ gainedMs: 0 });
    expect(c.leftAt(40_000)).toBe(300_000);
    c.start();
    c.setRunning(true, 41_000);
    expect(c.turnEnd(42_000).gainedMs).toBe(5_000);
    expect(c.leftAt(42_000)).toBe(304_000);
  });
  it('forgives the grace: 0 shows, a turn that ends inside it starts from 0 plus the increment', () => {
    const c = new SoloClock({ initialMs: 180_000, incrementMs: 3_000, leftMs: 2_000, started: true });
    c.setRunning(true, 0);
    expect(c.expired(2_000 + GRACE_MS - 1)).toBe(false);
    expect(c.leftAt(2_500)).toBe(-500);
    expect(c.state(2_500).leftMs).toBe(0);
    c.turnEnd(2_900);
    expect(c.leftAt(2_900)).toBe(3_000);
  });
  it('ends the game after the grace is spent, and stays ended', () => {
    const c = new SoloClock({ initialMs: 180_000, incrementMs: 3_000, leftMs: 500, started: true });
    c.setRunning(true, 0);
    expect(c.tick(1_499).expired).toBe(false);
    expect(c.tick(1_500).expired).toBe(true);
    expect(c.leftAt(99_999)).toBe(-GRACE_MS);
    expect(c.setRunning(true, 100_000)).toBe(false);
  });
  it('flags low time at the threshold and announces each mark once', () => {
    const c = new SoloClock({ initialMs: 300_000, incrementMs: 5_000, leftMs: 31_000, started: true });
    c.setRunning(true, 0);
    expect(c.tick(500)).toMatchObject({ low: false, crossed: [] });
    expect(c.tick(1_500)).toMatchObject({ low: true, crossed: [30_000] });
    expect(c.tick(2_000).crossed).toEqual([]);
    expect(c.tick(21_500).crossed).toEqual([10_000]);
    expect(ANNOUNCE_MS).toEqual([30_000, 10_000]);
  });
  it('announces again after an increment lifts the clock back over a mark', () => {
    const c = new SoloClock({ initialMs: 300_000, incrementMs: 5_000, leftMs: 31_000, started: true });
    c.setRunning(true, 0); c.tick(2_000); // 29 s
    c.turnEnd(2_000); // 34 s
    c.setRunning(true, 2_000);
    expect(c.tick(6_000).crossed).toEqual([30_000]);
  });
  it('the low-time case of the browser check: a resumed Fast clock runs down, turns low, keeps low after End turn and holds while paused', () => {
    // tools/verify-ui-sweep.mjs part 8 on a fake clock: the save opens with 19.5 s, End turn comes at 14 s or less.
    const c = new SoloClock({ ...newClock('fast')!, leftMs: 19_500, started: true });
    expect(c.setRunning(true, 0)).toBe(true);
    expect(clockFace(c.leftAt(0))).toBe('0:20');
    expect(c.tick(1_400)).toMatchObject({ low: false });
    expect(c.tick(1_500)).toMatchObject({ leftMs: 18_000, low: true });
    expect(clockFace(c.leftAt(5_600))).toBe('0:14');
    expect(c.turnEnd(5_600).gainedMs).toBe(3_000);
    expect(c.running).toBe(false);
    expect(c.leftAt(5_600)).toBeLessThanOrEqual(lowTimeMs(c.initialMs));
    // The Bot's turn: the paused clock bills nothing, however long the Bot thinks.
    expect(c.tick(65_600)).toMatchObject({ leftMs: 16_900, low: true });
    expect(clockFace(c.leftAt(65_600))).toBe('0:17');
  });
  it('saves the exact state for a reload', () => {
    const c = fresh('long');
    c.setRunning(true, 0);
    const saved = c.state(12_345);
    expect(saved).toEqual({ initialMs: 900_000, incrementMs: 10_000, leftMs: 887_655, started: true });
    const back = new SoloClock(readClock(JSON.parse(JSON.stringify(saved)))!);
    expect(back.leftAt(99)).toBe(887_655); expect(back.started).toBe(true); expect(back.running).toBe(false);
  });
});

describe('stored clock and display', () => {
  it('reads a stored clock field by field; bad data means no clock', () => {
    const ok = { initialMs: 180_000, incrementMs: 3_000, leftMs: 100, started: false };
    expect(readClock(ok)).toEqual(ok);
    for (const bad of [null, 1, [], {}, { ...ok, leftMs: 'x' }, { ...ok, started: 1 }, { ...ok, initialMs: 0 }, { ...ok, incrementMs: -1 }, { ...ok, leftMs: NaN }, { ...ok, initialMs: Infinity }]) expect(readClock(bad)).toBeNull();
    expect(readClock({ ...ok, leftMs: -5 })!.leftMs).toBe(0);
  });
  it('shows m:ss, tenths under 10 s, and rounds up', () => {
    expect(clockFace(180_000)).toBe('3:00'); expect(clockFace(65_001)).toBe('1:06'); expect(clockFace(10_000)).toBe('0:10');
    expect(clockFace(9_999)).toBe('0:10.0'); expect(clockFace(9_400)).toBe('0:09.4'); expect(clockFace(50)).toBe('0:00.1');
    expect(clockFace(0)).toBe('0:00.0'); expect(clockFace(-300)).toBe('0:00.0');
  });
  it('speaks times and the increment flash', () => {
    expect(clockWords(90_000)).toBe('1 minute 30 seconds'); expect(clockWords(10_000)).toBe('10 seconds'); expect(clockWords(0)).toBe('0 seconds');
    expect(incrementFlash(3_000)).toBe('+3'); expect(incrementFlash(10_000)).toBe('+10');
  });
});
