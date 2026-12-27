import { expect, test } from 'vitest';
import { rowLayout } from './row-motion';

for (const phone of [true, false]) {
  for (const [kind, n] of [['card', 11], ['card', 21], ['piece', 12], ['king', 6], ['rule', 3]] as const) {
    test(`${phone ? 'phone' : 'desktop'}: ${n} ${kind} choices and an optional last place`, () => {
      for (const count of [n, n + 1]) {
        const { stops, pitch, width, reveal, nearest } = rowLayout(phone, kind, count);
        const visible = count - stops.length + 1;
        expect(stops.length).toBe(kind === 'rule' ? 1 : count - (kind === 'card' ? 3 : 5) + 1);
        for (const [i, x] of stops.entries()) {
          expect(nearest(x)).toBe(i);
          // Each end shows a substantial slice of the neighbour, including narrow figures.
          const left = i * pitch - x, right = width - left - pitch * visible;
          for (const peek of [...(i ? [left] : []), ...(i + 1 < stops.length ? [right] : [])]) {
            expect(peek).toBeGreaterThanOrEqual(pitch / 2 - (kind === 'card' ? 30 : 10));
            expect(peek).toBeLessThanOrEqual(pitch / 2 + 3);
          }
          for (let j = 0; j < count; j++) {
            const stop = reveal(j, i);
            expect(j * pitch - stops[stop]).toBeGreaterThanOrEqual(0);
            expect((j + 1) * pitch - stops[stop]).toBeLessThanOrEqual(width);
            if (j >= i && j < i + visible) expect(stop).toBe(i);
          }
        }
      }
    });
  }
}
