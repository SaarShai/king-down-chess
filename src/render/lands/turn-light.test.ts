import { expect, test, vi } from 'vitest';
import { KingTurn } from './king-turn';
import { LIGHTS, raysAt, stand, TurnLight } from './turn-light';

test('he waits with a low head in the dark, then stands upright in his full light', () => {
  expect(stand(5)).toMatchObject({ head: 14, back: 2, eyes: 1, level: 0, wake: 0 });
  expect(stand(42)).toMatchObject({ head: 0, beard: 0, back: 0, eyes: 3, level: 1, wake: 1, sweep: 1 });
  let low = 14; for (let t = 5; t <= 42; t++) { const { head } = stand(t); expect(head).toBeLessThanOrEqual(low); low = head; }
});
test('only the two Kings whose light Saar approved have one', () => expect(Object.keys(LIGHTS)).toEqual(['spirit', 'frost']));
test('the anvil dims on the first refresh even when the head has not moved a whole dot', () => {
  const light: number[] = [];
  const pen = {
    globalAlpha: 1, clearRect() {}, fillRect() {}, putImageData() {},
    drawImage() { light.push(this.globalAlpha); },
    getImageData: () => ({ data: new Uint8ClampedArray(198 * 138 * 4) }),
  };
  let next!: FrameRequestCallback;
  vi.useFakeTimers();
  vi.stubGlobal('document', { createElement: () => ({ isConnected: true, getContext: () => pen }) });
  vi.stubGlobal('ImageData', class { data = new Uint8ClampedArray(198 * 138 * 4); });
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => { next = frame; return 1; });
  try {
    const turn = new KingTurn(false), now = performance.now();
    turn.set(true, now);
    const anvil = new TurnLight('spirit-w', 'spirit', {} as HTMLImageElement, turn);
    anvil.show();
    expect(turn.at(now + 6).tick).toBe(turn.at(now).tick);
    next(now + 6);
    expect(light.at(-2)).toBeCloseTo(1 - 6 / 360);
    next(now + 360);
    expect(light.at(-2)).toBe(0);
    anvil.rest();
  } finally { vi.unstubAllGlobals(); vi.useRealTimers(); }
});
test('the light turns without an end: after one round it looks the same, and it is never empty', () => {
  const plain = (rays: ReturnType<typeof raysAt>) => rays.map(({ angle, n }) => [n, angle.toFixed(6)].join(' ')).sort();
  for (const light of Object.values(LIGHTS)) for (const side of [1, -1] as const) for (let spin = 0; spin < light.round; spin += 7) {
    expect(plain(raysAt(light, side, spin))).toEqual(plain(raysAt(light, side, spin + light.round)));
    expect(raysAt(light, side, spin).filter(ray => ray.seen > .9).length).toBeGreaterThan(3);
  }
});
