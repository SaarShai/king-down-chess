import type { DramaEvents } from '../interface/play/drama';
import { getSharedAudioContext, traceAudio } from './audio-context';
import { isSoundEnabled, makeRoomForCrowd, onAccent, soundOutput } from './sfx';

const reactions = ['ooh', 'murmur', 'breath', 'whoa', 'hush', 'cheer', 'sigh', 'claps'] as const;
type Voice = typeof reactions[number];
type Action = Pick<DramaEvents['moveCommitted'], 'yours' | 'captured' | 'cast' | 'mate'>;
type Reaction = { voice: Voice; strong: boolean };

/** Evaluate only complete, public turns. A compound move produces at most one reaction. */
export function reaction(moves: readonly Action[], check: boolean, gap: number): Reaction | null {
  if (!moves.length || moves.some(move => move.mate)) return null;
  const lost = moves.flatMap(move => move.captured);
  const big = lost.some(({ piece }) => !['pawn', 'bishop', 'knight'].includes(piece));
  if (lost.length >= 2 || moves.some(move => move.cast)) return { voice: 'whoa', strong: true };
  if (big) return { voice: moves[0].yours ? 'murmur' : 'ooh', strong: true };
  if (gap < 3) return null;
  if (check) return { voice: 'breath', strong: false };
  return lost.length ? { voice: moves[0].yours ? 'murmur' : 'ooh', strong: false } : null;
}

const previous = new Map<Voice, string>();
const clips = new Map<string, Promise<AudioBuffer | null>>();
const requests = new Set<AbortController>();
const active = new Set<AudioBufferSourceNode>();
const pending = new Set<ReturnType<typeof setTimeout>>();
let generation = 0, gap = 3, warming = false, hornEnds = 0;
let afterMate: (() => void) | undefined;

onAccent((seconds, cue) => {
  if (cue.startsWith('check-horn')) hornEnds = performance.now() + seconds * 1000;
  if (cue === 'mateImpact') afterMate?.();
});
const file = (voice: Voice, size: string) => `/audio/crowd/${voice}-${size}.mp3`;
const allowed = () => isSoundEnabled() && !document.hidden;

function load(ctx: AudioContext, url: string) {
  const known = clips.get(url);
  if (known) return known;
  const abort = new AbortController(), limit = setTimeout(() => abort.abort(), 8000);
  requests.add(abort);
  const promise = fetch(url, { signal: abort.signal }).then(response => {
    if (!response.ok) throw new Error('Crowd unavailable');
    return response.arrayBuffer();
  }).then(data => ctx.decodeAudioData(data)).catch(() => { clips.delete(url); return null; }).finally(() => { clearTimeout(limit); requests.delete(abort); });
  clips.set(url, promise);
  return promise;
}

/** One request at a time, one size of each reaction first. Never make a move wait. */
export function warm() {
  if (warming || clips.size === reactions.length * 3 || !allowed()) return;
  const ctx = getSharedAudioContext();
  if (!ctx) return;
  const own = generation;
  warming = true;
  void (async () => {
    for (const size of 'bac') for (const voice of reactions) {
      if (own !== generation || !allowed()) return;
      if (!await load(ctx, file(voice, size))) return;
    }
  })().catch(() => {}).finally(() => { warming = false; });
}

function say(voice: Voice, strong: boolean, delay: number) {
  if (!allowed()) return;
  const own = generation, ctx = getSharedAudioContext();
  if (!ctx) return;
  const sizes = [...(strong ? 'ccbba' : 'aabbc')].filter(s => s !== previous.get(voice));
  const size = sizes[Math.floor(Math.random() * sizes.length)], url = file(voice, size);
  const decoded = load(ctx, url), due = performance.now() + delay;
  const timer = setTimeout(() => {
    pending.delete(timer);
    void decoded.then(buffer => {
      if (!buffer || !allowed() || own !== generation || ctx.state !== 'running' || performance.now() - due > 120 || previous.get(voice) === size) return;
      const source = ctx.createBufferSource(), gain = ctx.createGain();
      source.buffer = buffer;
      source.playbackRate.value = .978 + Math.random() * .044;
      // The voices peak near -20 LUFS over 400 ms before the trim and master bus.
      gain.gain.value = voice === 'hush' ? .32 : strong ? .55 : .46;
      source.connect(gain).connect(soundOutput(ctx));
      source.onended = () => { active.delete(source); gain.disconnect(); };
      source.start();
      makeRoomForCrowd(ctx, buffer.duration);
      active.add(source);
      previous.set(voice, size);
      traceAudio('crowd', voice, url, source.playbackRate.value, gain.gain.value);
    }).catch(() => {});
  }, delay);
  pending.add(timer);
}

export function turn(moves: readonly Action[], check: boolean) {
  if (!moves.length) return;
  const cue = reaction(moves, check, ++gap);
  if (!cue) return;
  gap = 0;
  say(cue.voice, cue.strong, Math.max(145, hornEnds - performance.now() - 120));
}

export function end(result: 'win' | 'loss' | 'draw', mate: boolean) {
  stop();
  const react = () => say(result === 'win' ? 'cheer' : result === 'loss' ? 'sigh' : 'claps', result !== 'draw', 180);
  if (!mate) { react(); return; }
  say('hush', false, Math.max(25, hornEnds - performance.now() - 65));
  // A skipped or motionless ending may never play an impact. Use the fallback only then.
  const fallback = setTimeout(() => afterMate?.(), 2600);
  pending.add(fallback);
  afterMate = () => {
    afterMate = undefined;
    clearTimeout(fallback);
    pending.delete(fallback);
    react();
  };
}

export function stop() {
  generation++;
  afterMate = undefined;
  for (const request of requests) request.abort();
  for (const timer of pending) clearTimeout(timer);
  pending.clear();
  for (const source of active) source.stop();
  active.clear();
}

export function reset() { stop(); gap = 3; hornEnds = 0; }
