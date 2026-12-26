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

it('answers a check of either side: each has a horn of its own', async () => {
  vi.resetModules();
  const param = () => new Proxy({ value: 1 } as any, { get: (own, key) => key in own ? own[key] : () => {}, set: () => true });
  const node = (): any => new Proxy({ connect: (to: unknown) => to } as any, { get: (own, key) => key in own ? own[key] : typeof key === 'string' && /^(gain|frequency|Q|playbackRate|threshold|knee|ratio|attack|release|pan|detune)$/.test(key) ? param() : () => {}, set: () => true });
  const ctx: any = new Proxy({ currentTime: 5, sampleRate: 48_000, state: 'running', destination: {}, resume: async () => {}, createBuffer: () => ({ getChannelData: () => new Float32Array(1) }) } as any, { get: (own, key) => key in own ? own[key] : node });
  vi.stubGlobal('AudioContext', function () { return ctx; });
  vi.stubGlobal('fetch', async () => ({ ok: false, status: 404 }));
  try {
    const { playDaylightSound, setSound } = await import('./sfx'), fresh = (await import('./music')).Music;
    const answer = vi.spyOn(fresh.prototype, 'answer').mockImplementation(() => {});
    const music = new fresh(ctx);
    setSound(true);
    for (const horn of ['check', 'giveCheck'] as const) { answer.mockClear(); playDaylightSound(horn); expect(answer.mock.calls, horn).toEqual([['check']]); }
    music.dispose();
  } finally { vi.unstubAllGlobals(); }
});
