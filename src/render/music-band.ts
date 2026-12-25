import { traceAudio } from './audio-context';
import { HEATS, type Heat } from './music-heat';
import { answerAt, grid, level, lineAfter, loopStart, setting, type Answer, type Place, type Score } from './music-score';

/** Keep the slope up to the requested boundary when another turn arrives during a crossfade.
 * Web Audio's .value describes now, not the value that will be reached at the next bar. */
export class Fader {
  private start = 0;
  private end = 0;
  private from: number;
  private to: number;
  constructor(private param: AudioParam, initial: number) {
    param.value = this.from = this.to = initial;
  }
  fade(to: number, at: number, duration: number) {
    const x = this.end <= at ? 1 : Math.max(0, (at - this.start) / (this.end - this.start));
    const from = this.from + x * (this.to - this.from);
    this.param.cancelScheduledValues(at);
    this.param.linearRampToValueAtTime(from, at);
    this.param.linearRampToValueAtTime(to, at + duration);
    this.from = from;
    this.to = to;
    this.start = at;
    this.end = at + duration;
  }
}

export type Buffers = ReadonlyMap<string, AudioBuffer>;

/** One set of synchronized sources. Heat changes only schedule gains and filters. */
export class Band {
  readonly clock;
  readonly origin: number;
  readonly volume: Fader;
  private output: GainNode;
  private parts;
  private phrase?: { source: AudioBufferSourceNode; event: Answer; at: number };
  private nextAnswer = 0;

  constructor(
    private ctx: AudioContext, bus: AudioNode, readonly place: Place, readonly score: Score,
    private buffers: Buffers, readonly since: number, offset: number, private heat: Heat,
  ) {
    this.clock = grid(score);
    this.origin = since - offset;
    this.output = ctx.createGain();
    this.output.connect(bus);
    this.volume = new Fader(this.output.gain, 0);
    this.parts = score.parts.map(part => {
      const audio = buffers.get(part.file)!;
      const source = ctx.createBufferSource(), trim = ctx.createGain();
      const start = loopStart(score, audio.length);
      source.buffer = audio;
      source.loop = true;
      source.loopStart = start;
      source.loopEnd = start + this.clock.loop;
      const { gain, cutoff } = setting(part, heat, ctx.sampleRate);
      let filter: Fader | undefined;
      if (part.mix.some(m => m !== null && typeof m === 'object')) {
        const low = ctx.createBiquadFilter();
        low.type = 'lowpass'; low.Q.value = -.5;
        source.connect(low).connect(trim);
        filter = new Fader(low.frequency, cutoff);
      } else source.connect(trim);
      trim.connect(this.output);
      return { part, source, gain: new Fader(trim.gain, gain), filter };
    });
    for (const { source } of this.parts) source.start(since, source.loopStart + offset);
    this.volume.fade(1, since, .42);
    traceAudio('music', place + '-' + heat, undefined, score.bpm, 1);
  }

  position(at: number) { return (Math.max(at, this.since) - this.origin) % this.clock.loop; }
  nextBar() { return lineAfter(this.origin, this.clock.bar, this.ctx.currentTime); }

  /** A jump over a mood takes two bars. */
  mix(heat: Heat, bars = Math.abs(HEATS.indexOf(heat) - HEATS.indexOf(this.heat)) > 1 ? 2 : 1) {
    if (heat === this.heat) return;
    const at = this.ctx.currentTime < this.since ? this.since : this.nextBar();
    const seconds = this.clock.bar * bars;
    for (const { part, gain, filter } of this.parts) {
      const next = setting(part, heat, this.ctx.sampleRate);
      gain.fade(next.gain, at, seconds);
      filter?.fade(next.cutoff, at, seconds);
    }
    this.heat = heat;
    traceAudio('music', 'mix-' + heat, undefined, this.score.bpm, bars);
  }

  /** An already decoded phrase answers a blow on a beat, `delay` seconds after it at the earliest. Never queue.
   * One answer a bar; a check takes the place of an answer that has not started. */
  answer(event: Answer, delay = 0) {
    const set = this.score.answers, buffer = set && this.buffers.get(set.file), now = this.ctx.currentTime;
    if (!set || !buffer || now < this.since) return;
    const last = this.phrase, instead = event === 'check' && last && last.event !== 'check' && last.at > now;
    const { at, offset, duration } = answerAt(this.score, event, this.origin, now + delay, buffer.length);
    if (!instead && at < this.nextAnswer - .01) return;
    if (instead) last.source.stop();
    const source = this.ctx.createBufferSource(), gain = this.ctx.createGain(), { level: target, lufs } = set.events[event];
    gain.gain.value = level(target, lufs);
    source.buffer = buffer;
    source.connect(gain).connect(this.output);
    source.onended = () => { if (this.phrase?.source === source) this.phrase = undefined; gain.disconnect(); };
    source.start(at, offset, duration);
    this.phrase = { source, event, at };
    this.nextAnswer = at + this.clock.bar;
    traceAudio('music', 'answer-' + event, set.file, this.score.bpm, gain.gain.value);
  }

  stop(fade = 0) {
    const now = this.ctx.currentTime;
    if (fade) this.volume.fade(0, now, fade);
    for (const { source } of this.parts) source.stop(now + fade);
    this.phrase?.source.stop(now + fade);
    this.parts[0].source.onended = () => this.output.disconnect();
  }
}
