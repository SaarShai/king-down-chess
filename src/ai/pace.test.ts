import { describe, expect, it } from 'vitest';
import { FORCED_MS, PACE, botPaceMs, paceWaitMs, thinkPauseOn } from './pace';

describe('Bot Brain pace', () => {
  it('pauses Friendly and Focused only', () => {
    expect(botPaceMs('club', 30, 1)).toBe(0);
    expect(botPaceMs('strong', 30, 1)).toBe(0);
    expect(botPaceMs('beginner', 30, 1)).toBeGreaterThan(0);
    expect(botPaceMs('casual', 30, 1)).toBeGreaterThan(0);
  });

  it('gives a log-normal spread inside the bounds, with a median near the set value', () => {
    for (const skill of ['beginner', 'casual'] as const) {
      const p = PACE[skill]!, xs = Array.from({ length: 4000 }, (_, i) => botPaceMs(skill, 35, i * 7919 + 1)).sort((a, b) => a - b);
      expect(xs[0]).toBeGreaterThanOrEqual(p.minMs);
      expect(xs[xs.length - 1]).toBeLessThanOrEqual(p.maxMs);
      const median = xs[2000];
      expect(Math.abs(median - p.medianMs) / p.medianMs).toBeLessThan(0.06);
      // Right skew: the slow tail is longer than the quick tail.
      expect(xs[3800] - median).toBeGreaterThan(median - xs[200]);
      expect(new Set(xs).size).toBeGreaterThan(500);
    }
  });

  it('answers a forced move quickly, repeats for one seed, and counts the search time', () => {
    expect(botPaceMs('beginner', 1, 5)).toBe(FORCED_MS);
    expect(botPaceMs('casual', 20, 99)).toBe(botPaceMs('casual', 20, 99));
    expect(paceWaitMs(1200, 700)).toBe(500);
    expect(paceWaitMs(600, 900)).toBe(0);
  });

  it('is off by default: the saved setting turns it on, and the link wins over the setting', () => {
    expect(thinkPauseOn(null, false)).toBe(false);
    expect(thinkPauseOn(null, true)).toBe(true);
    expect(thinkPauseOn('1', false)).toBe(true);
    expect(thinkPauseOn('0', true)).toBe(false);
    // Any other value of the link leaves the setting in charge.
    for (const query of ['', 'on', '2', 'true']) {
      expect(thinkPauseOn(query, false)).toBe(false);
      expect(thinkPauseOn(query, true)).toBe(true);
    }
  });
});
