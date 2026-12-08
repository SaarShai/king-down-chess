import { describe, expect, it, vi } from 'vitest';
import { ENDING_CUES, ENDING_SPECTRA, ENDING_TRIM, renderWarmEnding } from './sfx-endings';
import { FEEL_ENDING_AUDIO } from './papercraft/feel-mix';

function richAudioMock() {
  const param = () => ({
    value: 0,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
  });
  const waves: Array<{ re: Float32Array; im: Float32Array }> = [];
  const oscTypes: string[] = [];
  let periodicUses = 0;
  let convolvers = 0;
  let starts = 0;
  const ctx = {
    destination: {},
    currentTime: 1,
    sampleRate: 48000,
    state: 'running',
    resume: () => Promise.resolve(),
    createPeriodicWave(re: Float32Array, im: Float32Array) {
      waves.push({ re, im });
      return { re, im } as unknown as PeriodicWave;
    },
    createConvolver() {
      convolvers++;
      return { normalize: false, buffer: null as AudioBuffer | null, connect() {} };
    },
    createGain() {
      return { gain: param(), connect() {}, disconnect: vi.fn() };
    },
    createDynamicsCompressor() {
      return { threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), connect() {} };
    },
    createOscillator() {
      const osc = {
        type: 'sine',
        frequency: param(),
        detune: param(),
        setPeriodicWave() { periodicUses++; osc.type = 'custom'; },
        connect() {},
        start() { starts++; oscTypes.push(osc.type); },
        stop() {},
      };
      return osc;
    },
    createBuffer(channels: number, length: number) {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return { getChannelData: (ch: number) => data[ch] };
    },
    createBufferSource() {
      return { buffer: null, loop: false, connect: (n: AudioNode) => n, start() { starts++; }, stop() {} };
    },
    createBiquadFilter() {
      return { type: 'lowpass', frequency: param(), Q: param(), gain: param(), connect() {} };
    },
  };
  return {
    ctx: ctx as unknown as AudioContext,
    stats: () => ({ waves: waves.length, periodicUses, convolvers, starts, oscTypes }),
  };
}

describe('warm ending audio (moments 10 to 13)', () => {
  it('exposes the five locked ending cues and harmonic tables', () => {
    expect(ENDING_CUES).toEqual(FEEL_ENDING_AUDIO.cues);
    expect(Object.keys(ENDING_TRIM).sort()).toEqual([...FEEL_ENDING_AUDIO.cues].sort());
    expect(Object.keys(ENDING_SPECTRA).sort()).toEqual(['horn', 'string', 'trumpet']);
  });

  it.each(ENDING_CUES)('%s renders with PeriodicWave voices, a damped hall, and no raw sawtooth/square waves', (cue) => {
    const mock = richAudioMock();
    renderWarmEnding(mock.ctx, mock.ctx.destination, 1.0, cue);
    const s = mock.stats();
    expect(s.starts).toBeGreaterThan(10);
    expect(s.waves).toBeGreaterThan(0);
    expect(s.periodicUses).toBeGreaterThan(0);
    expect(s.convolvers).toBeGreaterThan(0);
    expect(s.oscTypes).not.toContain('sawtooth');
    expect(s.oscTypes).not.toContain('square');
  });

  it('plays every ending cue and victory through sfx.ts and respects setSound(false)', async () => {
    vi.resetModules();
    const mock = richAudioMock();
    const log: Array<{ kind: string; cue: string; volume: number }> = [];
    vi.stubGlobal('AudioContext', function () { return mock.ctx; });
    vi.stubGlobal('__kdAudioLog', log);
    try {
      const { playDaylightSound, playEndingCue, setSound } = await import('./sfx');
      setSound(true);
      for (const cue of ENDING_CUES) playEndingCue(cue);
      playDaylightSound('victory');
      expect(log.map(e => e.cue)).toEqual([...ENDING_CUES, 'kingDown']);
      expect(log.every(e => e.kind === 'ending')).toBe(true);
      log.length = 0;
      setSound(false);
      playEndingCue('bossDefeat');
      playDaylightSound('streakClear');
      expect(log).toHaveLength(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
