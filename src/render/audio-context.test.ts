import { afterEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { getSharedAudioContext, hasSharedAudioContext, prepareSharedAudioContext, resetSharedAudioContextForTest, traceAudio, unlockSharedAudioContext, useAmbientAudio } from './audio-context';

afterEach(() => { resetSharedAudioContextForTest(); vi.unstubAllGlobals(); });

function fakeContext(state: AudioContextState = 'suspended') {
  const log = { made: 0, resumed: 0 };
  class FakeContext {
    state = state;
    constructor() { log.made++; }
    resume() { log.resumed++; this.state = 'running'; return Promise.resolve(); }
    close() { this.state = 'closed'; return Promise.resolve(); }
  }
  return { log, FakeContext };
}

it('has no imports, so Home can load it before the board code', () => {
  expect(readFileSync(new URL('./audio-context.ts', import.meta.url), 'utf8')).not.toMatch(/^\s*import\s/m);
});

it('returns null with no Web Audio and never throws', () => {
  expect([getSharedAudioContext(), unlockSharedAudioContext(), hasSharedAudioContext()]).toEqual([null, null, false]);
  vi.stubGlobal('AudioContext', class { constructor() { throw new Error('blocked'); } });
  expect(getSharedAudioContext()).toBeNull();
});

it('makes one context, resumes it on unlock and makes a new one only after a close', () => {
  const { log, FakeContext } = fakeContext();
  vi.stubGlobal('AudioContext', FakeContext);
  expect(hasSharedAudioContext()).toBe(false);
  const first = getSharedAudioContext()!;
  expect(getSharedAudioContext()).toBe(first);
  expect([log.made, log.resumed, hasSharedAudioContext()]).toEqual([1, 0, true]);
  expect(unlockSharedAudioContext()).toBe(first);
  expect([log.resumed, first.state]).toEqual([1, 'running']);
  unlockSharedAudioContext();
  expect(log.resumed).toBe(1);                     // a running context does not resume again
  void first.close();
  expect(hasSharedAudioContext()).toBe(false);
  expect(getSharedAudioContext()).not.toBe(first);
  expect(log.made).toBe(2);
});

it('uses webkitAudioContext when there is no AudioContext', () => {
  const { log, FakeContext } = fakeContext('running');
  vi.stubGlobal('AudioContext', undefined);
  vi.stubGlobal('webkitAudioContext', FakeContext);
  expect(getSharedAudioContext()).toBeInstanceOf(FakeContext);
  expect(log.made).toBe(1);
});

it('logs a cue only when the capture harness sets the log array', () => {
  expect(() => traceAudio('foley', 'ui-tick', '/audio/foley/ui-tick.mp3', 1, 1)).not.toThrow();
  const log: unknown[] = [];
  vi.stubGlobal('__kdAudioLog', log);
  traceAudio('foley', 'ui-tick', '/audio/foley/ui-tick.mp3', 1.01, .5);
  expect(log).toEqual([{ tMs: expect.any(Number), kind: 'foley', cue: 'ui-tick', file: '/audio/foley/ui-tick.mp3', pitch: 1.01, volume: .5 }]);
});

it('sets audioSession.type to playback and primes a silent 1-sample buffer once per context', () => {
  const audioSession = { type: 'auto' };
  vi.stubGlobal('navigator', { audioSession });
  const start = vi.fn(), connect = vi.fn();
  class PrimedContext {
    state: AudioContextState = 'suspended';
    sampleRate = 48000;
    destination = {};
    resume() { this.state = 'running'; return Promise.resolve(); }
    createBuffer(ch: number, len: number, sr: number) { return { ch, len, sr }; }
    createBufferSource() { return { buffer: null, connect, start }; }
  }
  vi.stubGlobal('AudioContext', PrimedContext);
  unlockSharedAudioContext();
  unlockSharedAudioContext();
  expect(audioSession.type).toBe('playback');
  expect(connect).toHaveBeenCalledOnce();
  expect(start).toHaveBeenCalledOnce();
});

it('keeps the play page in the ambient category through every unlock', () => {
  const audioSession = { type: 'auto' };
  vi.stubGlobal('navigator', { audioSession });
  vi.stubGlobal('AudioContext', fakeContext().FakeContext);
  useAmbientAudio();
  unlockSharedAudioContext();
  unlockSharedAudioContext();
  expect(audioSession.type).toBe('ambient');
});

it('makes a context ahead of the press that stays unshared until the press takes it', () => {
  const { log, FakeContext } = fakeContext();
  vi.stubGlobal('AudioContext', FakeContext);
  prepareSharedAudioContext();
  prepareSharedAudioContext();
  expect(log.made).toBe(1);
  expect(hasSharedAudioContext()).toBe(false);
  const c = unlockSharedAudioContext();
  expect(log.made).toBe(1);
  expect(log.resumed).toBe(1);
  expect(hasSharedAudioContext()).toBe(true);
  expect(getSharedAudioContext()).toBe(c);
});
