import { getSharedAudioContext, hasSharedAudioContext, traceAudio } from '../../../render/audio-context';
import type { KingName } from '../../../rules/engine';

const lines: Record<KingName, [string, string]> = {
  Shadow: ['shadow-poke-3', 'There is nothing in here. I looked.'],
  Frost: ['frost-tap-2', 'Shut the door. The cold gets out.'],
  Flame: ['flame-tap-2', 'Is something burning? Me.'],
  Stratus: ['sky-tap-4', 'What’s it like… down there?'],
  Spirit: ['spirit-start-1', 'You have much to learn. Sit.'],
  Mud: ['earth-tap-2', 'Mmm… what’s the rush?'],
};
export const greeting = (king: KingName) => lines[king][1];

/** The score stays with the arena. Give only these two cues a release on skip. */
export function sound(whole: boolean, speed: number, voice?: KingName) {
  const request = new AbortController(), { signal } = request;
  const gains: GainNode[] = [];
  const start = performance.now();
  const stop = () => {
    request.abort();
    for (const g of gains) g.gain.setTargetAtTime(0, g.context.currentTime, .012);
  };
  void import('../../../render/sfx').then(async sfx => {
    if (signal.aborted || !sfx.isSoundEnabled() || !hasSharedAudioContext()) return;
    const ctx = getSharedAudioContext();
    if (!ctx || ctx.state !== 'running') return;
    const off = sfx.onSoundChange(on => { if (!on) stop(); });
    signal.addEventListener('abort', off, { once: true });
    function mix(c: BaseAudioContext, out: AudioNode) {
      const gain = c.createGain();
      gain.connect(out);
      gains.push(gain);
      return gain;
    }
    function cue() {
      if (!signal.aborted) sfx.playEndingCue(whole ? 'bossDefeat' : 'bossIntro', { mix, volume: whole ? .8 : .43 });
    }
    if (whole) {
      const timer = setTimeout(cue, 650 * speed);
      signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
    } else cue();
    if (!voice) return;
    const id = 'king-' + lines[voice][0], path = '/audio/cast/' + id + '.mp3';
    const response = await fetch(path, { signal });
    if (!response.ok) return;
    const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
    const elapsed = performance.now() - start;
    if (signal.aborted || elapsed > 800) return;
    const delay = Math.max(0, 580 - elapsed) / 1000;
    const rate = Math.max(1, buffer.duration / (2.94 - elapsed / 1000 - delay));
    if (rate > 1.2) return;
    const source = ctx.createBufferSource(), gain = mix(ctx, sfx.soundOutput(ctx));
    source.buffer = buffer;
    gain.gain.value = .88;
    source.connect(gain);
    source.playbackRate.value = rate;
    source.start(ctx.currentTime + delay);
    const duck = setTimeout(() => sfx.tellSpeech(buffer.duration / rate), delay * 1000);
    signal.addEventListener('abort', () => {
      clearTimeout(duck);
      source.stop(ctx.currentTime + .06);
      sfx.tellSpeech(0);
    }, { once: true });
    traceAudio('voice', id, path, rate, gain.gain.value);
  }).catch(() => {}); // Offline or locked audio still shows the line.
  return stop;
}
