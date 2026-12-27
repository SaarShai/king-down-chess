import { afterEach, expect, it, vi } from 'vitest';
import { playEndingCue } from '../../render/sfx';
import { sound } from '../play/fx';
import { bounce, endingPace, impact, strike, title } from './beats';
import { fallScore, stageVoice } from './score';

vi.mock('../../render/sfx', () => ({ playEndingCue: vi.fn() }));
vi.mock('../play/fx', () => ({ sound: vi.fn() }));
afterEach(() => { vi.clearAllMocks(); });

it.each([true, false])('scores the blade, impact and last chord on the corresponding frames (won %s)', won => {
  const notes: number[] = [];
  fallScore(won, 1, new AbortController().signal, (ms, action) => { notes.push(ms); action(); });
  expect(notes).toEqual([strike - 240, strike, impact, title]);
  expect(vi.mocked(sound).mock.calls.map(([name]) => name)).toEqual(won
    ? ['swordWhoosh', 'swordCleave'] : ['swordWhoosh', 'swordCleave', 'defeat']);
  expect(vi.mocked(playEndingCue).mock.calls.map(([name]) => name)).toEqual(won
    ? ['mateImpact', 'kingDown'] : ['mateImpact']);
});

it('lands the jewel on stone and leaves silence before the title at every speed', () => {
  const start = 5;
  for (const fast of [false, true]) for (const repeat of [false, true]) for (const won of [false, true]) {
    const pace = endingPace(won, fast, repeat);
    const scope = new AbortController(), starts: number[] = [];
    const param = () => ({ value: 1, setValueAtTime: vi.fn(), setTargetAtTime: vi.fn(), cancelScheduledValues: vi.fn(),
      linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() });
    const gate = { gain: param(), connect() {} };
    const c = {
      currentTime: start + .22, createWaveShaper: () => ({ connect() {} }),
      createGain: vi.fn(() => ({ gain: param(), connect() {} })).mockReturnValueOnce(gate),
      createOscillator: () => ({ frequency: param(), connect() {}, start(t: number) { starts.push(t); }, stop() {} }),
    };
    stageVoice(true, pace, scope.signal)(c as unknown as AudioContext, {} as AudioNode, start);
    expect(starts).toContain(start + (bounce - impact) * pace / 1000);
    const quiet = start + .7 * pace;
    expect(gate.gain.setValueAtTime).toHaveBeenCalledWith(0, quiet);
    expect(start + (title - impact) * pace / 1000 - quiet).toBeGreaterThan(.2);
    scope.abort('skipped');
    expect(gate.gain.cancelScheduledValues).toHaveBeenCalledWith(c.currentTime);
    expect(gate.gain.setTargetAtTime).toHaveBeenCalledWith(0, c.currentTime, .008);
  }
});
