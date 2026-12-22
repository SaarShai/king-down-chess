import { expect, it, vi } from 'vitest';
import { prepareHall } from '../../render/sfx-endings';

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
