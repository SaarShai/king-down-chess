import { expect, test } from 'vitest';
import { LIGHTS, raysAt, stand } from './turn-light';

test('he waits with a low head in the dark, then stands upright in his full light', () => {
  expect(stand(5)).toMatchObject({ head: 14, back: 2, eyes: 1, level: 0, wake: 0 });
  expect(stand(42)).toMatchObject({ head: 0, beard: 0, back: 0, eyes: 3, level: 1, wake: 1, sweep: 1 });
  let low = 14; for (let t = 5; t <= 42; t++) { const { head } = stand(t); expect(head).toBeLessThanOrEqual(low); low = head; }
});
test('only the two Kings whose light Saar approved have one', () => expect(Object.keys(LIGHTS)).toEqual(['spirit', 'frost']));
test('the light turns without an end: after one round it looks the same, and it is never empty', () => {
  const plain = (rays: ReturnType<typeof raysAt>) => rays.map(({ angle, n }) => [n, angle.toFixed(6)].join(' ')).sort();
  for (const light of Object.values(LIGHTS)) for (const side of [1, -1] as const) for (let spin = 0; spin < light.round; spin += 7) {
    expect(plain(raysAt(light, side, spin))).toEqual(plain(raysAt(light, side, spin + light.round)));
    expect(raysAt(light, side, spin).filter(ray => ray.seen > .9).length).toBeGreaterThan(3);
  }
});
