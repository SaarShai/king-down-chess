import sharp from 'sharp';
import { expect, it } from 'vitest';
import city from './shadow.json';

it('keeps both lanterns whole even at the ends of their painted swing', async () => {
  const lamps = city.front.filter(part => part.kind === 'swing');
  expect(lamps).toHaveLength(2);
  for (const sheet of lamps[0].sheets!) {
    const { data, info } = await sharp(`public/ui/lands/living/shadow/${sheet}.webp`).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    for (const lamp of lamps) {
      const w = info.width / lamp.poses!, x = lamp.pin![0] - lamp.hold![0];
      const [start, end] = lamp.arc!;
      expect(end - start).toBeGreaterThanOrEqual(8);
      for (let frame = start; frame <= end; frame++) {
        let left = Infinity, right = -Infinity;
        for (let y = 0; y < info.height; y++) for (let u = 0; u < w; u++) {
          if (data[(y * info.width + frame * w + u) * 4 + 3]) {
            left = Math.min(left, x + u); right = Math.max(right, x + u);
          }
        }
        expect(left).toBeGreaterThan(0);
        expect(right).toBeLessThan(city.size[0] - 1);
        expect(right - left).toBeGreaterThan(28);
      }
    }
  }
});

it('leaves space between the title, crescent and tower on the window painting', async () => {
  const moon = city.parts.find(part => part.picture === 'moon')!;
  const halo = city.parts.find(part => part.picture === 'moon-glow')!;
  const { width } = await sharp('public/ui/lands/living/shadow/moon.webp').metadata();
  // The last letter ends at 348 and the clock tower starts at 448.
  expect(moon.at![0]).toBeGreaterThan(348);
  expect(moon.at![0] + width!).toBeLessThan(448);
  expect(halo.at![0]).toBe(moon.at![0] - 5);
});

it('moves the tower hand by a single drawing per second', () => {
  const hand = city.parts.find(part => part.sheet === 'minute')!;
  expect(hand.poses).toBe(60);
  expect(city.loop / hand.turns!).toBe(60000);
  expect(hand.film!.reduce((ms, [, duration]) => ms + duration, 0)).toBe(60000);
});
