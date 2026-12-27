import { describe, expect, it } from 'vitest';
import { ANNOUNCE_MS, choiceOf, pairOf, GRACE_MS, SPEED_PRESETS, SPEED_TIMES, SoloClock, clockFace, clockWords, incrementFlash, isSpeedPreset, lowTimeMs, newClock, presetOf, readClock, speedAtZero, speedSentence } from './solo-clock';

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
    // tools/verify-ui-sweep.mjs part 8 on a fake clock: the save opens with 21 s, End turn comes at 14 s or less.
    const c = new SoloClock({ ...newClock('fast')!, leftMs: 21_000, started: true });
    expect(c.setRunning(true, 0)).toBe(true);
    expect(clockFace(c.leftAt(0))).toBe('0:21');
    expect(c.tick(2_900)).toMatchObject({ low: false });
    expect(c.tick(3_000)).toMatchObject({ leftMs: 18_000, low: true });
    expect(clockFace(c.leftAt(7_100))).toBe('0:14');
    expect(c.turnEnd(7_100).gainedMs).toBe(3_000);
    expect(c.running).toBe(false);
    expect(c.leftAt(7_100)).toBeLessThanOrEqual(lowTimeMs(c.initialMs));
    // The Bot's turn: the paused clock bills nothing, however long the Bot thinks.
    expect(c.tick(67_100)).toMatchObject({ leftMs: 16_900, low: true });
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

describe('Quick turns: the same time for each turn', () => {
  const turn = (preset: 'turn30' | 'turn15' = 'turn15', change = {}) => new SoloClock({ ...newClock(preset)!, started: true, ...change });
  it('has two times, and a stored shape that an older version reads as a generous clock', () => {
    expect(newClock('turn30')).toEqual({ initialMs: 30_000, incrementMs: 30_000, leftMs: 30_000, started: false, eachTurn: true });
    expect(newClock('turn15')).toEqual({ initialMs: 15_000, incrementMs: 15_000, leftMs: 15_000, started: false, eachTurn: true });
    expect('eachTurn' in newClock('fast')!).toBe(false);
    expect(presetOf(newClock('turn15')!)).toBe('turn15');
    for (const preset of SPEED_PRESETS) expect(isSpeedPreset(preset)).toBe(true);
  });
  it('starts each turn full and saves nothing up', () => {
    const c = turn();
    c.setRunning(true, 0);
    expect(c.turnEnd(2_000)).toEqual({ gainedMs: 0 }); expect(c.leftAt(2_000)).toBe(15_000); expect(c.running).toBe(false);
    c.setRunning(true, 9_000); c.tick(23_900);
    expect(c.leftAt(23_900)).toBe(100);
    c.turnEnd(23_950); expect(c.leftAt(60_000)).toBe(15_000);
  });
  it('keeps the first turn free', () => {
    const c = turn('turn30', { started: false });
    expect(c.setRunning(true, 0)).toBe(false);
    c.turnEnd(300_000); expect(c.leftAt(300_000)).toBe(30_000);
    c.start(); c.setRunning(true, 301_000); expect(c.leftAt(311_000)).toBe(20_000);
  });
  it('can count from the first turn on while the time of the match still waits, and another lineup fills it again', () => {
    const c = new SoloClock({ ...newClock('turn15', 'fast')! });
    c.start(false); c.setRunning(true, 0); expect(c.leftAt(6_000)).toBe(9_000); expect(c.whole!.leftAt(6_000)).toBe(180_000);
    c.refill(6_000); expect(c.leftAt(6_000)).toBe(15_000); expect(c.leftAt(10_000)).toBe(11_000);
    expect(c.turnEnd(10_000)).toEqual({ gainedMs: 0 }); // the free first turn of the match earns nothing
    c.start(); c.setRunning(true, 20_000); expect(c.whole!.leftAt(25_000)).toBe(175_000); expect(c.leftAt(25_000)).toBe(10_000);
  });
  it('fills again after a turn that ended at zero or in its grace', () => {
    const c = turn();
    c.setRunning(true, 0); expect(c.tick(15_000)).toMatchObject({ leftMs: 0, expired: false });
    c.turnEnd(15_000); expect(c.leftAt(15_000)).toBe(15_000);
    c.setRunning(true, 20_000); c.tick(35_050); expect(c.tick(35_800).expired).toBe(false);
    c.turnEnd(35_900); expect(c.leftAt(35_900)).toBe(15_000); expect(c.expired(35_900)).toBe(false);
  });
  it('ends one second after zero, not before', () => {
    const c = turn();
    c.setRunning(true, 0); c.tick(14_990); c.tick(15_000);
    expect(c.tick(15_000 + GRACE_MS - 1).expired).toBe(false);
    expect(c.tick(15_000 + GRACE_MS).expired).toBe(true);
  });
  it('one slow frame never spends the grace: the page sees zero first, and then the whole second', () => {
    const c = turn();
    c.setRunning(true, 0); c.tick(14_700);
    expect(c.tick(17_500)).toMatchObject({ leftMs: 0, expired: false });
    expect(c.tick(18_499).expired).toBe(false); expect(c.tick(18_500).expired).toBe(true);
    // The whole-match clock keeps its rule: the same frame ends it.
    const match = new SoloClock({ initialMs: 180_000, incrementMs: 3_000, leftMs: 300, started: true });
    match.setRunning(true, 0); expect(match.tick(2_800).expired).toBe(true);
  });
  it('keeps the time through a pause and a reload: no free refill', () => {
    const c = turn();
    c.setRunning(true, 0); c.setRunning(false, 6_000); expect(c.leftAt(500_000)).toBe(9_000);
    const back = new SoloClock(readClock(JSON.parse(JSON.stringify(c.state(500_000))))!);
    expect(back.eachTurn).toBe(true); expect(back.leftAt(1)).toBe(9_000);
    back.setRunning(true, 1); expect(back.leftAt(4_001)).toBe(5_000);
    back.turnEnd(4_001); expect(back.leftAt(4_001)).toBe(15_000);
  });
  it('is low for the last five seconds only, and says 10 and 5 seconds in every turn', () => {
    expect(turn('turn30').lowMs).toBe(5_000); expect(turn('turn15').lowMs).toBe(5_000); expect(fresh('fast').lowMs).toBe(18_000);
    const c = turn('turn30');
    for (const at of [0, 100_000]) {
      c.setRunning(true, at);
      expect(c.tick(at + 19_900)).toMatchObject({ low: false, crossed: [] });
      expect(c.tick(at + 20_000)).toMatchObject({ low: false, crossed: [10_000] });
      expect(c.tick(at + 24_900).low).toBe(false);
      expect(c.tick(at + 25_000)).toMatchObject({ low: true, crossed: [5_000] });
      expect(c.tick(at + 29_000).crossed).toEqual([]);
      c.turnEnd(at + 29_500);
    }
  });
  it('shows whole seconds', () => {
    expect(clockFace(15_000, false)).toBe('0:15'); expect(clockFace(4_200, false)).toBe('0:05'); expect(clockFace(1, false)).toBe('0:01'); expect(clockFace(-300, false)).toBe('0:00');
  });
  it('reads a stored clock: no time over one turn, and a match that an older version saved is still a quick one', () => {
    const ok = { initialMs: 30_000, incrementMs: 30_000, leftMs: 12_000, started: true, eachTurn: true };
    expect(readClock(ok)).toEqual(ok);
    expect(readClock({ ...ok, leftMs: 900_000 })!.leftMs).toBe(30_000);
    const { eachTurn: _, ...older } = ok; expect(readClock({ ...older, leftMs: 41_000 })).toEqual({ ...ok, leftMs: 30_000 });
    for (const eachTurn of [undefined, 1, 'true', false, null]) expect('eachTurn' in readClock({ ...ok, incrementMs: 3_000, eachTurn })!).toBe(false);
  });
  it('an older version plays on with a clock that gains the time of a turn, and treats the new choices as Off', () => {
    // readClock and the choices as they were before quick turns.
    const oldRead = (v: { initialMs: number; incrementMs: number; leftMs: number; started: boolean }) =>
      ({ initialMs: v.initialMs, incrementMs: v.incrementMs, leftMs: Math.min(v.initialMs + 3_600_000, Math.max(0, v.leftMs)), started: v.started });
    const old = new SoloClock(oldRead({ ...newClock('turn15')!, leftMs: 4_000, started: true }));
    expect(old.eachTurn).toBe(false);
    old.setRunning(true, 0); expect(old.turnEnd(3_000).gainedMs).toBe(15_000); expect(old.leftAt(3_000)).toBe(16_000);
    for (const preset of ['turn30', 'turn15']) expect(['off', 'fast', 'standard', 'long']).not.toContain(preset);
  });
  it('says the time and what happens at zero', () => {
    expect(speedSentence('turn30')).toBe('30 seconds for each turn. At zero, your move is played. No move? One second after zero, you lose.');
    expect(speedSentence('fast')).toBe('3 minutes for the match, plus 3 seconds after each turn except your first. One second after zero, you lose.');
    // The line that everybody sees: at most eight words, and none for Off.
    const quick = 'No move? You lose 1s after zero.', whole = 'You lose 1s after zero.';
    expect(SPEED_PRESETS.map(speedAtZero)).toEqual(['', quick, quick, whole, whole, whole]);
    for (const rule of [quick, whole]) expect(rule.split(' ').length).toBeLessThanOrEqual(8);
  });
});

describe('both times at once', () => {
  const both = (preset: 'turn15' | 'turn30' = 'turn15', whole: 'fast' | 'standard' | 'long' = 'fast') => { const clock = new SoloClock({ ...newClock(preset, whole)! }); clock.start(); return clock; };
  it('each runs as it does alone, over the same thinking time', () => {
    const c = both(); expect(c.setRunning(true, 0)).toBe(true); expect([c.leftAt(5_000), c.whole!.leftAt(5_000)]).toEqual([10_000, 175_000]);
    expect(c.turnEnd(5_000)).toEqual({ gainedMs: 3_000 }); expect([c.leftAt(9_000), c.whole!.leftAt(9_000)]).toEqual([15_000, 178_000]); // a rest between two turns costs nothing
    c.setRunning(true, 10_000); c.setRunning(false, 12_000); expect([c.leftAt(60_000), c.whole!.leftAt(60_000)]).toEqual([13_000, 176_000]);
  });
  it('the one that runs out first counts: the turn ends its turn, the match loses the match', () => {
    const c = both(); c.setRunning(true, 0); expect(c.first(1_000)).toBe(c); expect(c.tick(15_000)).toMatchObject({ leftMs: 0, whole: { leftMs: 165_000, expired: false } }); expect(c.lost(15_000)).toBe(false);
    const late = new SoloClock({ ...newClock('turn30', 'fast')!, whole: { ...newClock('fast')!, leftMs: 4_000, started: true }, started: true }); late.setRunning(true, 0);
    expect(late.first(1_000)).toBe(late.whole); expect(late.lost(4_500)).toBe(false); expect(late.lost(5_000)).toBe(true); expect(late.leftAt(5_000)).toBe(25_000);
  });
  it('alone, a quick turn never loses here, and a match does as before', () => {
    const turn = new SoloClock({ ...newClock('turn15')!, started: true }), match = fresh('fast'); turn.setRunning(true, 0); match.setRunning(true, 0);
    expect([turn.lost(60_000), match.lost(60_000), match.lost(181_000)]).toEqual([false, false, true]); expect([turn.whole, match.whole, turn.first(0), match.first(0)]).toEqual([undefined, undefined, turn, match]);
  });
  it('is saved and read again, and an old save or a wrong one has no second time', () => {
    const c = both('turn30', 'long'); c.setRunning(true, 0); c.setRunning(false, 7_000); const saved = readClock(JSON.parse(JSON.stringify(c.state(7_000))))!;
    expect(saved).toMatchObject({ leftMs: 23_000, eachTurn: true, whole: { initialMs: 900_000, leftMs: 893_000, started: true } }); expect(new SoloClock(saved).whole!.leftAt(0)).toBe(893_000);
    expect(readClock({ ...newClock('turn15')!, whole: { initialMs: 'x' } })).toEqual(newClock('turn15')); expect(readClock({ ...newClock('fast')!, whole: newClock('long') })).toEqual(newClock('fast')); expect(newClock('fast', 'long')).toEqual(newClock('fast'));
  });
  it('the two sliders are the old choice while one of them is Off', () => {
    for (const pair of [{ turn: 'off', match: 'off' }, { turn: 'turn15', match: 'off' }, { turn: 'off', match: 'standard' }, { turn: 'turn30', match: 'long' }] as const) expect(pairOf(choiceOf(pair))).toEqual(pair);
    expect(choiceOf({ turn: 'off', match: 'fast' })).toEqual({ speed: 'fast' }); expect(choiceOf({ turn: 'turn15', match: 'fast' })).toEqual({ speed: 'turn15', whole: 'fast' });
  });
});
