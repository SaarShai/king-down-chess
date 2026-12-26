import { expect, it, vi } from 'vitest';
import { prepareHall, prepareEcho } from '../../render/sfx-endings';
import { echoes, endingPace, title } from './beats';

it('keeps the same stereo reflections until the last audible frame', () => {
  const c = { sampleRate: 48000, createConvolver() {}, createBuffer(_channels: number, length: number) {
    const samples = [new Float32Array(length), new Float32Array(length)];
    return { getChannelData: (i: number) => samples[i] };
  } } as unknown as AudioContext;
  function build(len: number, span?: number) {
    const work = prepareHall(c, len, span);
    let next = work.next();
    while (!next.done) next = work.next();
    return next.value!;
  }
  expect(echoes.impact).toBeGreaterThan(.7 * endingPace(false, false, false));
  expect(echoes.victory).toBeGreaterThan((4740 - title) / 1000 + 6 * .095);
  for (const [len, span] of [[2.4, echoes.impact], [3.2, echoes.victory]]) {
    const full = build(len), short = build(len, span);
    expect(build(len, span)).toBe(short);
    for (const channel of [0, 1]) {
      const a = full.getChannelData(channel), b = short.getChannelData(channel);
      expect(b.length).toBe(span * c.sampleRate);
      expect(b.every((v, i) => v === a[i])).toBe(true);
    }
  }
});

it('prepares the echo in slices and reuses it for the cue in this room only', () => {
  const allocate = vi.fn((channels: number, n: number) => {
    const data = Array.from({ length: channels }, () => new Float32Array(n));
    return { getChannelData: (i: number) => data[i] };
  });
  const c = { sampleRate: 44100, createBuffer: allocate, createConvolver() {} } as unknown as AudioContext;
  const work = prepareHall(c, 2.4);
  expect(work.next().done).toBe(false);
  let step = work.next();
  while (!step.done) step = work.next();
  expect(step.value!.getChannelData(1)).toHaveLength(105840);
  expect(prepareHall(c, 2.4).next().value).toBe(step.value);
  expect(prepareHall(c, 3.2).next().done).toBe(false);
  expect(allocate).toHaveBeenCalledTimes(2);
});

it('attaches the impulse once and never connects a voice during preparation', () => {
  const node = { normalize: false, buffer: null, connect: vi.fn() };
  const c = { createConvolver: vi.fn(() => node) };
  const impulse = {} as AudioBuffer;
  for (let i = 0; i < 2; i++) prepareEcho(c as unknown as AudioContext, impulse);
  expect(c.createConvolver).toHaveBeenCalledOnce();
  expect(node.buffer).toBe(impulse);
  expect(node.normalize).toBe(true);
  expect(node.connect).not.toHaveBeenCalled();
});
