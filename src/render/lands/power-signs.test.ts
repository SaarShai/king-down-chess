import { describe, expect, it } from 'vitest';
import { wing } from './power-signs';

/** Every dot that the sign leaves on the picture, with the last colour on it. */
function dots(x: number, y: number, dull: boolean) {
  const at = new Map<string, string>(), g = { fillStyle: '', fillRect(u: number, v: number, w: number, h: number) { expect([w, h]).toEqual([1, 1]); at.set(`${u},${v}`, g.fillStyle); } };
  const room = wing(g as unknown as CanvasRenderingContext2D, x, y, dull);
  const places = [...at.keys()].map(key => key.split(',').map(Number));
  return { room, inks: new Set(at.values()), left: Math.min(...places.map(p => p[0])), right: Math.max(...places.map(p => p[0])), top: Math.min(...places.map(p => p[1])), foot: Math.max(...places.map(p => p[1])), whole: places.every(p => p.every(Number.isInteger)) };
}

describe('the wing of Flight beside the name of the King opposite', () => {
  it('stands on whole dots in its own room, around the middle of the word', () => {
    const { room, left, right, top, foot, whole } = dots(172, 77, false);
    expect(whole).toBe(true);
    expect(left).toBeGreaterThanOrEqual(171);
    expect(right).toBeLessThan(172 + room - 5); // the word begins after a gap
    expect(top).toBeGreaterThanOrEqual(77 - 13); expect(foot).toBeLessThanOrEqual(77 + 13);
  });
  it('has the gold of the bolt while he can use it, and none after that', () => {
    expect(dots(0, 20, false).inks).toContain('#ffc354');
    expect(dots(0, 20, true).inks).toEqual(new Set(['#2e1624', '#aca6ad', '#8b8590', '#d9d4d6']));
  });
});
