import { traceAudio } from './audio-context';
import { onAccent, onSpeech, soundOutput } from './sfx';
import { Band } from './music-band';
import { Library } from './music-library';
import { boardPressure, musicHeat, opening, type Heat, type PublicTurn } from './music-heat';
import { scores, type Answer, type Place } from './music-score';

type Pressure = Parameters<typeof boardPressure>;
export interface VisibleBoard {
  rules: Pressure[0];
  position: Pressure[1];
  check: boolean;
}

const THINK_MS = 45_000, AFTER_BLOW = .28;

/** The live sound clock schedules every beat. Timers only release silent sources and detect long pauses. */
export class Music {
  private library = new Library();
  private output: GainNode;
  private band?: Band;
  private incoming?: Band;
  private requested?: Place;
  private release?: ReturnType<typeof setTimeout>;
  private retryAt = { menu: 0, match: 0 };
  private cursor = { menu: 0, match: 0 };
  private state = opening;
  private idle?: ReturnType<typeof setTimeout>;
  private expires = 0;
  private quiet = false;
  private blow = 0;
  private speech = 0;

  constructor(readonly ctx: AudioContext) {
    this.output = ctx.createGain();
    this.output.connect(soundOutput(ctx));
    const blows = onAccent((seconds, cue) => {
      this.blow = Math.max(this.blow, ctx.currentTime + Math.min(.85, Math.max(.19, seconds * .62)));
      this.duck();
      if (cue.startsWith('check-horn')) this.answer('check');
    });
    const words = onSpeech(seconds => { this.speech = ctx.currentTime + seconds; this.duck(); }); // 0: the voice was cut
    this.unsubscribe = () => { blows(); words(); };
  }
  private unsubscribe: () => void;
  dispose() { this.stop(); this.unsubscribe(); this.output.disconnect(); }

  /** Start from the board that actually stands, even when a saved game contains a draft. */
  open({ rules, position, check }: VisibleBoard) {
    this.cursor.match = 0;
    this.state = musicHeat(opening, { ...boardPressure(rules, position), captures: 0, cast: false, check });
    this.thinking();
  }

  turn({ rules, position, check }: VisibleBoard, facts: Pick<PublicTurn, 'captures' | 'cast'>) {
    this.state = musicHeat(this.state, { ...boardPressure(rules, position), check, ...facts });
    this.thinking();
    const match = this.incoming ?? this.band;
    if (match?.place !== 'match') return;
    match.mix(this.state.heat);
  }

  /** The music answers a moment on the board: after its blow, on the beat, in the chord of the bar. */
  answer(event: Answer) {
    if (this.requested === 'match' && this.band?.place === 'match' && !this.incoming) this.band.answer(event, AFTER_BLOW);
  }

  private thinking() {
    this.quiet = false;
    this.expires = performance.now() + THINK_MS;
    this.armIdle();
  }

  private armIdle() {
    clearTimeout(this.idle);
    if (this.requested !== 'match' || this.quiet) return;
    this.idle = setTimeout(() => {
      this.quiet = true;
      const match = this.incoming ?? this.band;
      if (match?.place === 'match') match.mix('calm', 2);
    }, Math.max(0, this.expires - performance.now()));
  }

  /** Step back for a blow or a voice. The longer of two overlapping reasons wins. */
  private duck() {
    if (!this.band || this.requested !== 'match') return;
    const gain = this.output.gain, now = this.ctx.currentTime;
    const current = gain.value, spoken = this.speech > now, level = spoken ? .4 : .59, release = Math.max(this.blow, this.speech, now + .032);
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(current, now);
    gain.linearRampToValueAtTime(level, now + .032);
    gain.setValueAtTime(level, release);
    gain.linearRampToValueAtTime(1, release + (spoken ? .9 : .45)); // lower under a word, and back more slowly after it
  }

  /** Resolve a pending cut even if the page was busy when the bar arrived. */
  private settle() {
    const next = this.incoming;
    if (!next || !this.band || this.ctx.currentTime < next.since) return;
    this.cursor[this.band.place] = this.band.position(next.since);
    this.band.stop();
    this.band = next;
    this.incoming = undefined;
    clearTimeout(this.release);
  }

  private begin(place: Place) {
    this.settle();
    const now = this.ctx.currentTime;
    const at = this.band?.nextBar() ?? now + .035;
    const heat: Heat = place === 'menu' || this.quiet ? 'calm' : this.state.heat;
    const start = new Band(this.ctx, this.output, place, scores[place], this.library.buffers, at, this.cursor[place], heat);
    if (!this.band) { this.band = start; return; }
    const fade = Math.min(.58, at - now);
    this.band.volume.fade(0, at - fade, fade);
    this.incoming = start;
    this.release = setTimeout(() => this.settle(), (at - now) * 1000 + 80);
  }

  play(place: Place) {
    this.settle();
    if (this.requested === place || performance.now() < this.retryAt[place]) return;
    this.requested = place;
    this.armIdle();
    if (this.band?.place === place) {
      void this.library.prepare(scores[place]).catch(() => {}); // cancels the other place, and loads answers that a menu cut off
      // Back before a bar line: the old music was still running. Cancel the pending entrance.
      if (this.incoming) {
        clearTimeout(this.release);
        this.incoming.stop();
        this.incoming = undefined;
        this.band.volume.fade(1, this.ctx.currentTime, .18);
      }
      if (place === 'match') this.band.mix(this.quiet ? 'calm' : this.state.heat);
      return;
    }
    void this.library.prepare(scores[place]).then(ready => {
      if (ready && this.requested === place) this.begin(place);
    }).catch(() => {
      if (this.requested === place) {
        this.retryAt[place] = performance.now() + 8000;
        this.stop();
      }
    });
  }

  keep() { if (this.requested) void this.library.keep(); }

  /** A hidden page keeps its musical position. Leaving a match never replays its ending. */
  stop() {
    this.settle();
    clearTimeout(this.idle);
    clearTimeout(this.release);
    this.requested = undefined;
    this.library.cancel();
    this.incoming?.stop();
    this.incoming = undefined;
    if (this.band) {
      this.cursor[this.band.place] = this.band.position(this.ctx.currentTime);
      this.band.stop(.085);
      this.band = undefined;
      traceAudio('music', 'stop', undefined, 1, 0);
    }
  }
}
