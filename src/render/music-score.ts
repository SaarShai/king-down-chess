import { HEATS, type Heat } from './music-heat';

export type Place = 'menu' | 'match';
export type Answer = 'capture' | 'loss' | 'check' | 'power';
/** Four events, each in five chords, one after the other in one file. `bars`: the chord of each bar of the loop. */
export interface Answers { file: string; slot: number; chords: number; bars: readonly number[]; events: Readonly<Record<Answer, { row: number; lufs: number; level: number }>> }
interface Clip { file: string; lufs: number }
/** Target LUFS before the shared limiter. A number leaves the instrument unfiltered. Null mutes it. */
type Level = number | { level: number; lowpass: number } | null;
export interface Part extends Clip {
  mix: readonly [calm: Level, tense: Level, battle: Level, last: Level];
}
export interface Score {
  bpm: number;
  beats: number;
  bars: number;
  rate: number;
  guard: number;
  parts: readonly Part[];
  answers?: Answers;
}

/** One table for either four synchronized arrangements or shared instrumental tracks.
 * A shared instrument has several non-null levels, each with an optional low-pass frequency.
 * Each master has a quarter second of the other end wrapped around it before encoding. */
export const scores: Record<Place, Score> = {
  menu: {
    bpm: 92, beats: 4, bars: 32, rate: 24000, guard: .25,
    parts: [{ file: 'gate', lufs: -21.1, mix: [-29, -29, -29, -29] }],
  },
  match: {
    bpm: 105, beats: 4, bars: 16, rate: 24000, guard: .25,
    parts: [
      { file: 'tune-calm',   lufs: -23.4, mix: [-28, null, null, null] },
      { file: 'tune-tense',  lufs: -21.9, mix: [null, -26.5, null, null] },
      { file: 'tune-battle', lufs: -20.7, mix: [null, null, -25, null] },
      { file: 'tune-last',   lufs: -19.9, mix: [null, null, null, -23.5] },
    ],
    answers: {
      file: 'answers', slot: 2.4, chords: 5,
      // Fm 0, Bb 1, Eb 2, Db 3, C7 4
      bars: [0, 1, 2, 4, 0, 3, 1, 4, 3, 2, 0, 1, 0, 2, 3, 4],
      events: { capture: { row: 0, lufs: -21.7, level: -19.5 }, loss: { row: 1, lufs: -23, level: -19.5 }, check: { row: 2, lufs: -23.6, level: -19.5 }, power: { row: 3, lufs: -22.6, level: -20 } },
    },
  },
};

export const level = (target: number, lufs: number) => 10 ** ((target - lufs) / 20);

export function setting(part: Part, heat: Heat, rate: number) {
  const at = part.mix[HEATS.indexOf(heat)];
  return {
    gain: at === null ? 0 : level(typeof at === 'number' ? at : at.level, part.lufs),
    cutoff: at && typeof at === 'object' ? at.lowpass : rate / 2,
  };
}

/** Round once to a complete sample, then subdivide that same loop for every beat and bar. */
export function grid(s: Score) {
  const loop = Math.round(s.bars * s.beats * 60 / s.bpm * s.rate) / s.rate;
  return { loop, bar: loop / s.bars, beat: loop / s.bars / s.beats };
}

/** WebKit retains one leading MPEG frame on these untrimmed files. Chromium removes it.
 * Check the decoded sample count, not the device name. The guard keeps decoder padding outside the loop. */
export function loopStart(score: Score, length: number) {
  return score.guard + lead(score, grid(score).loop, length);
}
function lead(score: Score, seconds: number, length: number) {
  const expected = Math.round((seconds + 2 * score.guard) * score.rate);
  const frame = score.rate > 24000 ? 1152 : 576;
  return length - expected >= frame ? frame / score.rate : 0;
}

/** When an answer starts, and which piece of the file it plays: the first beat after `now`, in the chord of that bar.
 * Only the quick answer to a capture may start on the last beat: a long note would sound over the next chord. */
export function answerAt(score: Score, event: Answer, origin: number, now: number, length: number) {
  const { beat, bar, loop } = grid(score), { slot, chords, bars, events } = score.answers!;
  let step = Math.ceil((now + .025 - origin) / beat);
  if (event !== 'capture' && step % score.beats === score.beats - 1) step++;
  const at = origin + step * beat, chord = bars[Math.floor(((at - origin + beat / 2) % loop) / bar)];
  return { at, offset: score.guard + lead(score, slot * chords * Object.keys(events).length, length) + (events[event].row * chords + chord) * slot, duration: slot };
}

export function lineAfter(origin: number, interval: number, now: number) {
  return origin + Math.ceil((now + .025 - origin) / interval) * interval;
}

// Supplied four-part scores follow the same bars, order and mix as the regular match.
const landLevels: Readonly<Record<string, readonly number[]>> = {
  flame: [-23.9, -22.3, -21.2, -20.4],
  frost: [-23.8, -22.4, -21.1, -20.3],
  earth: [-23.8, -22.3, -21.1, -20.3],
  sky: [-23.8, -22.3, -21.1, -20.4],
  spirit: [-23.9, -22.3, -21.1, -20.4],
  shadow: [-23.8, -22.4, -21.2, -20.3],
};
export function landScore(name: string): Score | undefined {
  if (name === 'mud') name = 'earth';
  if (name === 'stratus') name = 'sky';
  if (!Object.hasOwn(landLevels, name)) return;
  const parts = scores.match.parts.map((part, i) => ({
    ...part, file: part.file.replace(/^tune-/, name + '-'), lufs: landLevels[name][i],
  }));
  return { ...scores.match, parts };
}
