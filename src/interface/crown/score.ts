import { playEndingCue, type EndingOptions } from '../../render/sfx';
import { sound } from '../play/fx';
import { bounce, echoes, impact, strike, title } from './beats';

type Mix = NonNullable<EndingOptions['mix']>;
type Schedule = (ms: number, action: () => void) => unknown;

// Round just the highest peaks of the drum and brass. Leave the master and other moves alone.
const drive = (strength: number, level: number) => Float32Array.from({ length: 2049 }, (_, i) =>
  level * Math.tanh(strength * (i / 1024 - 1)));
const drum = drive(5.72, .89), brass = drive(3.45, .8);

/** A broken rim has several inharmonic modes. The loose centre stone answers it at a higher pitch. */
function ring(c: BaseAudioContext, out: AudioNode, t: number, pitch: number, gain: number, length: number) {
  for (const [hz, weight, life] of [[434, .62, 1], [799, .54, .94], [1192, 1, .86], [1957, .49, .61], [3301, .3, .36]]) {
    const note = c.createOscillator(), envelope = c.createGain();
    note.frequency.value = hz * pitch;
    envelope.gain.setValueAtTime(0, t);
    envelope.gain.linearRampToValueAtTime(weight * gain, t + .002);
    envelope.gain.exponentialRampToValueAtTime(.0001, t + length * life);
    note.connect(envelope); envelope.connect(out);
    note.start(t); note.stop(t + length * life + .01);
  }
}

/** Stone carries the low impact after the skin of the drum has gone quiet.
 * The upper modes keep the weight audible on speakers that cut the bass. */
function stoneFloor(c: BaseAudioContext, out: AudioNode, t: number, pace: number) {
  for (const [hz, level] of [[83, .067], [167, .056], [242, .041], [362, .033], [531, .018]]) {
    const note = c.createOscillator(), envelope = c.createGain();
    note.frequency.setValueAtTime(hz * 1.16, t);
    note.frequency.exponentialRampToValueAtTime(hz, t + .18 * pace);
    envelope.gain.setValueAtTime(0, t);
    envelope.gain.linearRampToValueAtTime(level, t + .14 * pace);
    envelope.gain.linearRampToValueAtTime(level * .86, t + .263 * pace);
    envelope.gain.exponentialRampToValueAtTime(.0001, t + .49 * pace);
    note.connect(envelope); envelope.connect(out);
    note.start(t); note.stop(t + .5 * pace);
  }
}

export function stageVoice(hit: boolean, pace: number, signal: AbortSignal): Mix {
  return (c, out, t) => {
    const gate = c.createGain();
    if (signal.aborted) return gate;
    if (!c.createWaveShaper) return out;
    gate.connect(out);
    const input = c.createWaveShaper();
    input.curve = hit ? drum : brass;
    input.oversample = '2x';
    input.connect(gate);
    if (hit) {
      const stone = t + (bounce - impact) * pace / 1000;
      stoneFloor(c, input, t, pace);
      ring(c, input, t + .006, .76, .078, .46 * pace);
      ring(c, input, stone, 1, .123, .435 * pace);
      ring(c, input, stone + .181 * pace, 1.14, .055, .17 * pace);
      gate.gain.setValueAtTime(1, t + .36 * pace);
      gate.gain.linearRampToValueAtTime(.58, t + .53 * pace);
      gate.gain.exponentialRampToValueAtTime(.0001, t + .69 * pace);
      gate.gain.setValueAtTime(0, t + .7 * pace);
    }
    signal.addEventListener('abort', () => {
      const now = c.currentTime, current = gate.gain.value;
      gate.gain.cancelScheduledValues(now);
      gate.gain.setValueAtTime(current, now);
      gate.gain.setTargetAtTime(0, now, signal.reason === 'landed' ? .095 : .008);
    }, { once: true });
    return input;
  };
}

/** The blade has a 165 ms lead into its loudest frame. Strike and title have a sharp attack. */
export function fallScore(won: boolean, pace: number, signal: AbortSignal, after: Schedule) {
  after(strike - 240, () => sound('swordWhoosh', { volume: .72, pitch: .7 / pace }));
  after(strike, () => sound('swordCleave', { volume: 1.06, pitch: .86 / Math.sqrt(pace) }));
  after(impact, () => playEndingCue('mateImpact', { mix: stageVoice(true, pace, signal), echoSeconds: echoes.impact }));
  after(title, () => {
    if (won) playEndingCue('kingDown', { dur: 1.95 * pace, mix: stageVoice(false, pace, signal), echoSeconds: echoes.victory });
    else sound('defeat', { volume: .86, pitch: .88 });
  });
}
