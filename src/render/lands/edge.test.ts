import { describe, expect, it } from 'vitest';
import { drawEdge, INKS, type Frame, type Quad } from './edge';
import type { LandName } from './pick';

const LANDS: LandName[] = ['frost', 'shadow', 'flame', 'sky', 'spirit', 'earth'];

/** A tilted board: narrow at the far side, wide at the near side. */
function frame(wide: number): Frame {
  const k = wide / 700, tall = Math.round(720 * k), at = (x: number, y: number) => [x * k, y * k] as const;
  const inner: Quad = [at(90, 60), at(620, 60), at(655, 640), at(48, 640)], outer: Quad = [at(66, 36), at(640, 36), at(680, 672), at(20, 672)];
  const letters = Array.from({ length: 8 }, (_, i) => [...at(70 - i * 5, 95 + i * 72), 7, 10] as const);
  return { wide, tall, inner, outer, keep: letters, gems: [[...at(48, 14), 16 * k, 8 * k], [...at(662, 14), 16 * k, 8 * k]] };
}
const each = (data: Uint8Array, f: Frame, see: (x: number, y: number, ink: number, solid: boolean) => void) => {
  for (let y = 0; y < f.tall; y++) for (let x = 0; x < f.wide; x++) { const i = ((f.tall - 1 - y) * f.wide + x) * 4; if (data[i + 3]) see(x, y, data[i], data[i + 3] === 255); }
};

describe.each(LANDS)('the frame of the %s board', land => {
  it.each([700, 390])('leaves squares, letters and jewels free at %i pixels', wide => {
    const f = frame(wide), { data, inks } = drawEdge(land, f), [a, b, c, d] = f.inner;
    let drawn = 0, solid = 0, wrong = 0;
    each(data, f, (x, y, ink, full) => {
      drawn++; if (full) solid++;
      const t = (y - a[1]) / (d[1] - a[1]), square = t > 0 && t < 1 && x > a[0] + (d[0] - a[0]) * t && x < b[0] + (c[0] - b[0]) * t;
      const kept = [...f.keep, ...f.gems].some(k => Math.abs(x - k[0]) < k[2] && Math.abs(y - k[1]) < k[3]);
      if (square || kept || ink >= inks.length) wrong++;
    });
    expect(wrong).toBe(0);
    expect(drawn).toBeGreaterThan(wide * 1.5);
    // Subtle: what stands on the frame, without the light and shade under it, takes little room.
    expect(solid / (f.wide * f.tall)).toBeLessThan(.08);
    expect(inks.length).toBeLessThanOrEqual(INKS);
  });
  it('draws the same frame each time', () => {
    const f = frame(390);
    expect(Buffer.compare(drawEdge(land, f).data, drawEdge(land, f).data)).toBe(0);
  });
});
