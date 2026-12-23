import { HEATS, type Heat } from './music-heat';

export type Place = 'menu' | 'match';
export type Answer = 'capture' | 'power' | 'check';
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
  answers?: Partial<Record<Answer, Clip & { level: number }>>;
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
      { file: 'tune-calm',   lufs: -23.4, mix: [-32, null, null, null] },
      { file: 'tune-tense',  lufs: -21.9, mix: [null, -30.5, null, null] },
      { file: 'tune-battle', lufs: -20.7, mix: [null, null, -29, null] },
      { file: 'tune-last',   lufs: -19.9, mix: [null, null, null, -27.5] },
    ],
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
  const expected = Math.round((grid(score).loop + 2 * score.guard) * score.rate);
  const frame = score.rate > 24000 ? 1152 : 576;
  return score.guard + (length - expected >= frame ? frame / score.rate : 0);
}

export function lineAfter(origin: number, interval: number, now: number) {
  return origin + Math.ceil((now + .025 - origin) / interval) * interval;
}
