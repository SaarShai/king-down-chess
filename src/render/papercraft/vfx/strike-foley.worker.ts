import { flapParams, synthFlap } from '../lib/paper-sound.js';
import { plateClatter } from './Clatter';

// Print the three most common paper gestures before play without opening an AudioContext.
for (const size of [0.65, 0.3, 0.45]) {
  const up = size === 0.3;
  for (const seed of [33, 52]) {
    const { pitch, dur, synthSeed } = flapParams({ size, up, seed });
    const pcm = synthFlap({ size, up, pitch, dur, seed: synthSeed, sr: 48000 });
    self.postMessage({ size, pcm }, { transfer: [pcm.buffer] });
  }
}
const pcm = plateClatter();
self.postMessage({ clatter: true, pcm }, { transfer: [pcm.buffer] });
self.postMessage(null);
