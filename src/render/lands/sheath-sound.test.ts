import { afterEach, expect, it, vi } from 'vitest';
import { getSharedAudioContext, resetSharedAudioContextForTest } from '../audio-context';
import { setSound } from '../sfx';

let turn: (event: { yours: boolean }) => void;
vi.mock('../../interface/play/drama', () => ({
  onDrama(name: string, run: typeof turn) { if (name === 'handOver') turn = run; },
}));
afterEach(() => { setSound(true); resetSharedAudioContextForTest(); vi.unstubAllGlobals(); });

it('seeks past the first paint, stops at the reply and never delivers a late or muted hit', async () => {
  const start = vi.fn(), stop = vi.fn();
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }));
  vi.stubGlobal('AudioContext', class {
    state = 'running';
    currentTime = 2;
    async decodeAudioData() { return { duration: .5 }; }
    createBufferSource() { return { start, stop, connect() {} }; }
  });
  const fetch = vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) }));
  vi.stubGlobal('fetch', fetch);
  getSharedAudioContext();
  const sound = await import('./sheath-sound');
  const loading = sound.warm();
  sound.play(0);
  await loading;
  sound.play(150);
  expect(start).not.toHaveBeenCalled();
  expect(fetch).toHaveBeenCalledTimes(1);
  sound.play(44);
  expect(start).toHaveBeenCalledWith(2, .044);
  turn({ yours: false });
  expect(stop).not.toHaveBeenCalled();
  turn({ yours: true });
  expect(stop).toHaveBeenCalledTimes(1);
  sound.play(0);
  setSound(false);
  sound.play(0);
  expect(start).toHaveBeenCalledTimes(2);
  expect(stop).toHaveBeenCalledTimes(2);
});
