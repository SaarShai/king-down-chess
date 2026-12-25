import { afterEach, expect, it, vi } from 'vitest';
import { Music } from './music';
import { tellSpeech } from './sfx';

afterEach(() => vi.restoreAllMocks());

it('steps back under a word, comes back softly after it, and comes back at once when the word stops', () => {
  const ramps: [level: number, at: number][] = [];
  const gain = { value: 1, cancelScheduledValues: () => {}, setValueAtTime: () => {}, linearRampToValueAtTime: (level: number, at: number) => { ramps.push([level, at]); } };
  const node = (): any => new Proxy({ gain, connect: (to: unknown) => to, disconnect: () => {} } as any, { get: (own, key) => key in own ? own[key] : { value: 1, setValueAtTime: () => {}, linearRampToValueAtTime: () => {} } });
  const ctx = { currentTime: 5, sampleRate: 48_000, destination: {}, createGain: node, createDynamicsCompressor: node, createBuffer: () => ({ getChannelData: () => new Float32Array(1) }), createBiquadFilter: node, createWaveShaper: node, createConvolver: node, createBufferSource: node } as unknown as AudioContext;
  const music = new Music(ctx);
  Object.assign(music, { requested: 'match', band: { place: 'match', stop() {} } });
  tellSpeech(2);
  expect(ramps).toEqual([[.4, 5.032], [1, 7.9]]); // 8 dB lower, then .9 s to come back
  ramps.length = 0;
  tellSpeech(0);
  expect(ramps.at(-1)![1]).toBeLessThan(5.6);
  Object.assign(music, { band: undefined });
  music.dispose();
});
